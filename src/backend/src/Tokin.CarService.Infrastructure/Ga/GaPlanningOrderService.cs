using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Domain.Workflow;
using Tokin.CarService.Infrastructure.Persistence;
using static Tokin.CarService.Infrastructure.Ga.GaFleetService;

namespace Tokin.CarService.Infrastructure.Ga;

internal sealed partial class GaPlanningService
{
    internal const string EmployeeOrderEvent = "transport.order.employee";

    public async Task<IReadOnlyList<GaTransportOrder>> OrdersAsync(Guid actor, DateOnly serviceDate, CancellationToken ct)
    {
        await using var db = await factory.CreateDbContextAsync(ct);
        await GaAssignmentService.EnsureAdminAsync(db, actor, ct);
        var orders = await db.PlanningOrders.AsNoTracking().Include(x => x.Outbox).Where(x => x.ServiceDate == serviceDate)
            .OrderByDescending(x => x.CreatedAt).ThenByDescending(x => x.Id).ToListAsync(ct);
        return orders.Select(OrderView).ToArray();
    }

    public async Task<GaTransportOrder> OrderAsync(Guid actor, GaOrderCommand command, CancellationToken ct)
    {
        await using var strategyDb = await factory.CreateDbContextAsync(ct);
        return await strategyDb.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var db = await factory.CreateDbContextAsync(ct);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            await GaAssignmentService.EnsureAdminAsync(db, actor, ct);
            if (command.Action is not ("preview" or "confirm" or "handoff") || command.Kind is not ("provider" or "employee"))
                throw Error("action", "Select a supported order action and recipient kind.");
            if (command.Action != "preview" && !command.Confirmed) throw Error("confirmed", "Explicit confirmation is required.");
            if (command.Action == "handoff" && (command.Kind != "provider" || !command.OrderId.HasValue))
                throw Error("orderId", "Select a prepared provider order.");
            var ids = command.RunIds?.Order().ToArray() ?? [];
            if (ids.Length == 0 || ids.Contains(Guid.Empty) || ids.Distinct().Count() != ids.Length ||
                (command.Kind == "employee" && (ids.Length != 1 || string.IsNullOrWhiteSpace(command.PassengerKey))) ||
                (command.Kind == "provider" && command.PassengerKey != null))
                throw Error("runIds", "Select saved runs and one eligible passenger for an employee notice.");
            var key = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new { command.Kind, ids, command.PassengerKey })));
            var saved = await db.PlanningOrders.Include(x => x.Outbox).SingleOrDefaultAsync(x =>
                x.ServiceDate == command.ServiceDate && x.Version == command.Version && x.SelectionHash == key, ct);
            if (command.Action == "confirm" && saved != null && saved.Body == command.ExpectedBody &&
                saved.Recipient == command.ExpectedRecipient) return OrderView(saved);
            var day = await db.PlanningDays.AsNoTracking().SingleOrDefaultAsync(x => x.ServiceDate == command.ServiceDate, ct);
            if (day == null || day.Version != command.Version) throw StaleOrder();
            var draft = await BuildOrderAsync(db, day, command, ids, ct);
            if (command.Action == "preview")
                return new GaTransportOrder(null, day.ServiceDate, day.Version, command.Kind, draft.Recipient, "preview", null, draft.Body, ids);
            if (command.Action == "confirm" && (command.ExpectedBody != draft.Body || command.ExpectedRecipient != draft.Recipient))
                throw StaleOrder();
            if (saved != null && (saved.Body != draft.Body || saved.Recipient != draft.Recipient ||
                saved.RecipientAccountId != draft.RecipientAccountId || saved.RecipientInboxHash != draft.RecipientInboxHash || saved.ProviderId != draft.ProviderId))
                throw StaleOrder();
            var now = clock.GetUtcNow();
            if (command.Action == "handoff")
            {
                if (saved == null || saved.Id != command.OrderId || saved.ProviderId == null)
                    throw Error("orderId", "Select a prepared external provider order.");
                saved.HandedOffAt ??= now;
                saved.HandedOffBy ??= actor;
            }
            else if (saved == null)
            {
                saved = draft;
                saved.Id = Guid.CreateVersion7();
                saved.CreatedAt = now;
                saved.CreatedBy = actor;
                saved.SelectionHash = key;
                if (command.Kind == "employee")
                {
                    saved.Outbox = new WorkflowOutboxMessage { Id = Guid.CreateVersion7(), TransportRequestId = BookingId(command.PassengerKey!),
                        EventType = EmployeeOrderEvent, PayloadJson = JsonSerializer.Serialize(new { orderId = saved.Id }),
                        DeduplicationKey = $"employee-order:{saved.Id:N}", CorrelationId = saved.Id, Status = OutboxStatus.Pending,
                        CreatedAtUtc = now, UpdatedAtUtc = now, AvailableAtUtc = now };
                }
                db.PlanningOrders.Add(saved);
            }
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
            return OrderView(saved);
        });
    }

    private static GaAssignmentConflictException StaleOrder() =>
        new("The plan, selected runs or recipient changed. Preview the order again.");

    private static GaTransportOrder OrderView(PlanningOrder order)
    {
        var status = order.HandedOffAt != null ? "handed_off" : order.Outbox?.Status switch
        {
            OutboxStatus.Delivered => "accepted",
            OutboxStatus.Failed => "retrying",
            OutboxStatus.DeadLetter => "failed",
            OutboxStatus.Processing when order.Outbox.AttemptCount > 1 => "retrying",
            null => "prepared",
            _ => "queued"
        };
        return new(order.Id, order.ServiceDate, order.Version, order.Kind, order.Recipient, status, order.CreatedAt,
            order.Body, JsonSerializer.Deserialize<Guid[]>(order.RunIdsJson)!);
    }

    private static async Task<PlanningOrder> BuildOrderAsync(CarServiceDbContext db, PlanningDay day, GaOrderCommand command,
        Guid[] ids, CancellationToken ct)
    {
        var all = ReadRuns(day);
        var units = all.Where(x => ids.Contains(x.Id)).OrderBy(x => x.StartTime, StringComparer.Ordinal).ThenBy(x => x.Id).ToArray();
        if (units.Length != ids.Length) throw StaleOrder();
        var allBookingIds = all.SelectMany(x => x.PassengerKeys).Select(BookingId).Distinct().ToArray();
        var requests = await db.TransportRequests.AsNoTracking().Include(x => x.Passengers).Include(x => x.OvertimeRiders)
            .Where(x => allBookingIds.Contains(x.Id) && x.UsingDate == day.ServiceDate &&
                ((x.Status == TransportRequestStatus.Assigned && x.Assignment!.Units.Any(u => u.PlanningRunId != null)) ||
                 (x.Status == TransportRequestStatus.Approved && x.Assignment == null)) &&
                (x.RequestType != TransportRequestType.Overtime || x.OtVerificationStatus == OtVerificationStatus.Verified ||
                 (x.Origin == RequestOrigin.HrDirect && x.OtVerificationMode == OtVerificationMode.ManagerException &&
                  x.OtVerificationStatus == OtVerificationStatus.NotRequired)))
            .AsSplitQuery().ToDictionaryAsync(x => x.Id, ct);
        var frozen = FrozenBookings(all, requests.Keys.ToHashSet());
        if (units.SelectMany(x => x.PassengerKeys).Any(k => frozen.Contains(BookingId(k)))) throw StaleOrder();
        var people = requests.Values.SelectMany(Passengers).ToDictionary(x => x.Key, StringComparer.Ordinal);
        var vehicleIds = units.Select(x => x.VehicleId).Distinct().ToArray();
        var fleet = await db.FleetVehicles.AsNoTracking().Include(x => x.Provider)
            .Where(x => vehicleIds.Contains(x.Id)).ToDictionaryAsync(x => x.Id, ct);
        if (fleet.Count != vehicleIds.Length || fleet.Values.Any(x => !x.Active)) throw StaleOrder();
        var order = new PlanningOrder { ServiceDate = day.ServiceDate, Version = day.Version, Kind = command.Kind,
            PassengerKey = command.PassengerKey, RunIdsJson = JsonSerializer.Serialize(ids) };
        if (command.Kind == "provider")
        {
            var bindings = JsonSerializer.Deserialize<Dictionary<Guid, Guid?>>(day.ProviderBindingsJson)!;
            if (units.Any(run =>
            {
                var current = fleet[run.VehicleId].ProviderId;
                return !bindings.TryGetValue(run.Id, out var provider) || current != provider;
            }))
                throw new GaAssignmentConflictException("The provider assignment changed or its history is unavailable. Create a new run before preparing a provider order.");
            var providers = fleet.Values.Select(x => x.ProviderId).Distinct().ToArray();
            if (providers.Length != 1 || (providers[0] == null && ids.Length != 1) || fleet.Values.Any(x => x.Provider is { Active: false }))
                throw Error("runIds", "Select runs from one active provider, or one internal run.");
            order.ProviderId = providers[0];
            order.Recipient = fleet.Values.First().Provider?.CompanyName ?? "Internal transport";
        }
        else
        {
            var key = command.PassengerKey!;
            if (!units[0].PassengerKeys.Contains(key) || !people.TryGetValue(key, out var passenger))
                throw Error("passengerKey", "Select a passenger on this saved run.");
            var account = await ResolveRecipientAsync(db, requests[passenger.BookingId], key, ct)
                ?? throw Error("passengerKey", "This passenger has no active verified employee recipient.");
            order.RecipientAccountId = account.Id;
            order.RecipientInboxHash = InboxHash(account.Email);
            order.Recipient = account.FullName;
        }
        var lines = new List<string> { $"Transport · {day.ServiceDate.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture)}",
            $"For: {OneLine(order.Recipient)}" };
        foreach (var run in units)
        {
            var vehicle = fleet[run.VehicleId];
            var selected = command.Kind == "employee" ? [command.PassengerKey!] : run.PassengerKeys.ToArray();
            if (selected.Any(k => !people.ContainsKey(k))) throw StaleOrder();
            lines.Add("");
            lines.Add($"{run.StartTime}–{run.EndTime} · {OneLine(vehicle.LicensePlate)} ({OneLine(vehicle.VehicleType)})");
            lines.Add($"Pickup: {OneLine(run.Pickup)}");
            lines.Add($"Destination: {OneLine(command.Kind == "employee" ? people[selected[0]].Destination : run.Destination)}");
            if (run.DriverName.Length != 0)
                lines.Add($"Driver: {OneLine(run.DriverName)}{(run.DriverPhone.Length == 0 || command.Kind == "employee" ? "" : " · " + OneLine(run.DriverPhone))}");
            lines.Add($"Passengers ({selected.Length}): {string.Join(", ", selected.Select(k => OneLine(people[k].Name)))}");
            foreach (var point in selected.Select(k => requests[people[k].BookingId].MeetingPoint)
                .Where(p => p is MeetingPoint.LoadingArea or MeetingPoint.FrontArea).Distinct().Order())
                lines.Add($"Meeting point: {(point == MeetingPoint.LoadingArea ? "Loading area" : "Front area")}");
        }
        order.Body = string.Join("\n", lines);
        return order;
    }

    internal static async Task<(string Email, string Body)?> EmployeeDeliveryAsync(CarServiceDbContext db, Guid orderId,
        Guid outboxId, CancellationToken ct)
    {
        var order = await db.PlanningOrders.AsNoTracking().SingleOrDefaultAsync(x =>
            x.Id == orderId && x.Kind == "employee" && x.OutboxId == outboxId, ct);
        if (order?.RecipientAccountId == null) return null;
        var day = await db.PlanningDays.AsNoTracking().SingleOrDefaultAsync(x => x.ServiceDate == order.ServiceDate, ct);
        if (day == null || day.Version != order.Version) return null;
        var ids = JsonSerializer.Deserialize<Guid[]>(order.RunIdsJson)!;
        var command = new GaOrderCommand("preview", "employee", day.ServiceDate, day.Version, ids, order.PassengerKey);
        PlanningOrder current;
        try { current = await BuildOrderAsync(db, day, command, ids, ct); }
        catch (GaAssignmentConflictException) { return null; }
        catch (Tokin.CarService.Application.PublicRequests.PublicRequestValidationException) { return null; }
        if (current.RecipientAccountId != order.RecipientAccountId || current.RecipientInboxHash != order.RecipientInboxHash || current.Body != order.Body) return null;
        var email = await db.UserAccounts.AsNoTracking().Where(x => x.Id == order.RecipientAccountId && x.IsActive)
            .Select(x => x.Email).SingleOrDefaultAsync(ct);
        return string.IsNullOrWhiteSpace(email) || InboxHash(email) != order.RecipientInboxHash ? null : (email, order.Body);
    }

    private static string InboxHash(string email) => Convert.ToHexString(
        SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(email.Trim().ToLowerInvariant())));

    private static string OneLine(string value) => string.Join(' ', value.Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));

    internal static async Task<UserAccount?> ResolveRecipientAsync(CarServiceDbContext db, TransportRequest request, string key, CancellationToken ct)
    {
        var suffix = key[(key.IndexOf('/', StringComparison.Ordinal) + 1)..];
        var users = db.UserAccounts.AsNoTracking().Where(x => x.IsActive && x.Email.Trim() != "");
        if (request.RequestType == TransportRequestType.Overtime)
        {
            var rider = request.OvertimeRiders.SingleOrDefault(x => x.Id.ToString("D") == suffix && x.TransportRequired);
            if (rider == null || string.IsNullOrWhiteSpace(rider.EmployeeId)) return null;
            return await users.SingleOrDefaultAsync(x => x.EmployeeId == rider.EmployeeId, ct);
        }
        var passenger = request.Passengers.SingleOrDefault(x => x.Id.ToString("D") == suffix);
        var id = passenger?.AccountId;
        if (id == null && suffix == "seat-0" && request.Passengers.Count == 0) id = request.RequesterAccountId;
        return id == null ? null : await users.SingleOrDefaultAsync(x => x.Id == id, ct);
    }
}

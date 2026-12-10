using System.Data;
using System.Globalization;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Infrastructure.Persistence;
using static Tokin.CarService.Infrastructure.Ga.GaFleetService;

namespace Tokin.CarService.Infrastructure.Ga;

internal sealed partial class GaPlanningService(IDbContextFactory<CarServiceDbContext> factory, TimeProvider clock) : IGaPlanningService
{
    public Task<GaPlanningDay> ListAsync(Guid actor, DateOnly serviceDate, CancellationToken ct) =>
        AccessAsync(actor, serviceDate, null, ct);

    public Task<GaPlanningDay> SaveAsync(Guid actor, GaPlanningCommand command, CancellationToken ct) =>
        AccessAsync(actor, command.ServiceDate, command, ct);

    private async Task<GaPlanningDay> AccessAsync(Guid actor, DateOnly date, GaPlanningCommand? command, CancellationToken ct)
    {
        if (date == default) throw Error("serviceDate", "Select a service date.");
        await using var strategyDb = await factory.CreateDbContextAsync(ct);
        return await strategyDb.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var db = await factory.CreateDbContextAsync(ct);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            await GaAssignmentService.EnsureAdminAsync(db, actor, ct);
            var day = await db.PlanningDays.SingleOrDefaultAsync(x => x.ServiceDate == date, ct);
            var version = day?.Version ?? 0;
            if (command != null && command.Version != version)
                throw new GaAssignmentConflictException("Another planner saved this day. Reload before saving.");
            var requests = await db.TransportRequests
                .Include(x => x.Passengers).Include(x => x.OvertimeRiders)
                .Include(x => x.Assignment).ThenInclude(x => x!.Units).ThenInclude(x => x.Riders)
                .Where(x => x.UsingDate == date &&
                    ((x.Status == TransportRequestStatus.Approved && x.Assignment == null) ||
                     (x.Status == TransportRequestStatus.Assigned && x.Assignment!.Units.Any(u => u.PlanningRunId != null))) &&
                    (x.RequestType != TransportRequestType.Overtime || x.OtVerificationStatus == OtVerificationStatus.Verified ||
                    (x.Origin == RequestOrigin.HrDirect && x.OtVerificationMode == OtVerificationMode.ManagerException &&
                     x.OtVerificationStatus == OtVerificationStatus.NotRequired)))
                .OrderBy(x => x.StartTime).ThenBy(x => x.Id).AsSplitQuery().ToListAsync(ct);
            var allRuns = ReadRuns(day);
            var frozenBookings = FrozenBookings(allRuns, requests.Select(x => x.Id).ToHashSet());
            var frozen = allRuns.Where(x => x.PassengerKeys.Any(k => frozenBookings.Contains(BookingId(k)))).ToArray();
            requests.RemoveAll(x => frozenBookings.Contains(x.Id));
            var passengers = requests.SelectMany(Passengers).ToArray();
            var busy = await db.TransportUnits.AsNoTracking().Where(x => x.PlanningRunId == null &&
                x.TransportAssignment.TransportRequest.UsingDate == date &&
                (x.TransportAssignment.TransportRequest.Status == TransportRequestStatus.Assigned ||
                 x.TransportAssignment.TransportRequest.Status == TransportRequestStatus.Scheduled ||
                 x.TransportAssignment.TransportRequest.Status == TransportRequestStatus.InProgress))
                .Select(x => new { x.VehicleId, x.LicensePlate, x.DriverName, x.DriverPhone,
                    x.TransportAssignment.TransportRequest.StartTime, x.TransportAssignment.TransportRequest.EndTime })
                .ToListAsync(ct);
            var reserved = busy.Select(x => new Slot(x.VehicleId, x.LicensePlate, x.DriverName, x.DriverPhone,
                Hour(x.StartTime), Hour(x.EndTime))).ToList();
            var activeFrozen = await ActiveRunsAsync(db, frozen, ct);
            var vehicleIds = (command?.Runs ?? []).Where(x => x != null).Select(x => x.VehicleId)
                .Concat(activeFrozen.Select(x => x.VehicleId)).Distinct().ToArray();
            var roster = await db.FleetVehicles.Include(x => x.Provider).Where(x => vehicleIds.Contains(x.Id))
                .ToDictionaryAsync(x => x.Id, ct);
            reserved.AddRange(activeFrozen.Select(x => new Slot(x.VehicleId, roster[x.VehicleId].LicensePlate, x.DriverName,
                x.DriverPhone, x.StartTime, x.EndTime)));
            var busySlots = reserved.Select(x => new GaPlanningBusy(x.VehicleId, x.Plate, x.Driver, x.Start, x.End)).ToArray();
            var runs = allRuns.Except(frozen).ToArray();
            if (command != null)
            {
                if (command.Runs == null) throw Error("runs", "Supply the day's runs.");
                var frozenIds = frozen.Select(x => x.Id).ToHashSet();
                if (command.Runs.Any(x => x != null && frozenIds.Contains(x.Id)))
                    throw new GaAssignmentConflictException("This run is locked because a booking progressed beyond planning.");
                var eligibleKeys = passengers.Select(x => x.Key).ToHashSet(StringComparer.Ordinal);
                if (runs.SelectMany(x => x.PassengerKeys).Any(key => !eligibleKeys.Contains(key)))
                    throw new GaAssignmentConflictException("A planned booking has changed or progressed beyond planning.");
                var previous = runs;
                runs = ValidateRuns(command.Runs, passengers, roster, reserved);
                var now = clock.GetUtcNow();
                await ProjectAsync(db, requests, previous, runs, roster, actor, now, ct);
                if (day == null)
                {
                    day = new PlanningDay { ServiceDate = date };
                    db.PlanningDays.Add(day);
                }
                day.Version = ++version;
                var bindings = JsonSerializer.Deserialize<Dictionary<Guid, Guid?>>(day.ProviderBindingsJson)!;
                var priorVehicles = allRuns.ToDictionary(x => x.Id, x => x.VehicleId);
                var savedRuns = runs.Concat(frozen).ToArray();
                var savedBindings = new Dictionary<Guid, Guid?>();
                foreach (var run in savedRuns)
                {
                    if (!priorVehicles.TryGetValue(run.Id, out var priorVehicle) || priorVehicle != run.VehicleId)
                        savedBindings[run.Id] = roster[run.VehicleId].ProviderId;
                    else if (bindings.TryGetValue(run.Id, out var provider))
                        savedBindings[run.Id] = provider;
                }
                day.ProviderBindingsJson = JsonSerializer.Serialize(savedBindings);
                day.RunsJson = JsonSerializer.Serialize(savedRuns);
                day.UpdatedBy = actor;
                day.UpdatedAtUtc = now;
                await db.SaveChangesAsync(ct);
            }
            await tx.CommitAsync(ct);
            return new GaPlanningDay(date, version, passengers, runs, busySlots);
        });
    }

    private sealed record Slot(Guid? VehicleId, string Plate, string Driver, string Phone, string Start, string End);

    private static GaPlanningRun[] ValidateRuns(IReadOnlyList<GaPlanningRun> input, GaPlanningPassenger[] passengers,
        Dictionary<Guid, FleetVehicle> vehicles, List<Slot> reserved)
    {
        var ids = new HashSet<Guid>();
        var available = passengers.Select(x => x.Key).ToHashSet(StringComparer.Ordinal);
        var result = new List<GaPlanningRun>();
        foreach (var run in input)
        {
            if (run == null || run.Id == Guid.Empty || !ids.Add(run.Id)) throw Error("runs", "Each run needs a unique ID.");
            if (!vehicles.TryGetValue(run.VehicleId, out var vehicle) || !vehicle.Active)
                throw Error("vehicleId", "Select an active vehicle.");
            if (!IsTime(run.StartTime) || !IsTime(run.EndTime) || !Before(run.StartTime, run.EndTime))
                throw Error("startTime", "Select a same-day time window.");
            if (run.PassengerKeys is not { Count: > 0 }) throw Error("passengerKeys", "Select at least one passenger.");
            if (run.PassengerKeys.Count > vehicle.Capacity) throw Error("vehicleId", "Too many passengers. Add another vehicle.");
            foreach (var key in run.PassengerKeys)
                if (!available.Remove(key)) throw new GaAssignmentConflictException("A passenger is unavailable or appears more than once.");
            var clean = run with { Pickup = Field(run.Pickup, "pickup", 500), Destination = Field(run.Destination, "destination", 500),
                DriverName = Optional(run.DriverName, "driverName", 160) ?? "", DriverPhone = Optional(run.DriverPhone, "driverPhone", 40) ?? "" };
            ValidateDriver(clean.DriverName, clean.DriverPhone);
            if (reserved.Any(x => Before(x.Start, clean.EndTime) && Before(clean.StartTime, x.End) &&
                (x.VehicleId == clean.VehicleId || NormalizePlate(x.Plate) == vehicle.NormalizedPlate ||
                 SameDriver(x.Driver, x.Phone, clean.DriverName, clean.DriverPhone))))
                throw new GaAssignmentConflictException("The vehicle or driver already has an overlapping trip.");
            reserved.Add(new(clean.VehicleId, vehicle.LicensePlate, clean.DriverName, clean.DriverPhone, clean.StartTime, clean.EndTime));
            result.Add(clean);
        }
        return result.ToArray();
    }

    internal static GaPlanningRun[] ReadRuns(PlanningDay? day) =>
        day == null ? [] : JsonSerializer.Deserialize<GaPlanningRun[]>(day.RunsJson)!;

    private static Guid BookingId(string key) => Guid.Parse(key.AsSpan(0, 36));

    // A pooled run and every split of its bookings must keep the same manifest once any booking progresses.
    private static HashSet<Guid> FrozenBookings(GaPlanningRun[] runs, HashSet<Guid> eligible)
    {
        var groups = runs.Select(x => x.PassengerKeys.Select(BookingId).Distinct().ToArray()).ToArray();
        var locked = groups.SelectMany(x => x).Where(id => !eligible.Contains(id)).ToHashSet();
        int oldCount;
        do
        {
            oldCount = locked.Count;
            foreach (var group in groups.Where(g => g.Any(locked.Contains))) locked.UnionWith(group);
        } while (oldCount != locked.Count);
        return locked;
    }

    private static async Task<GaPlanningRun[]> ActiveRunsAsync(CarServiceDbContext db, GaPlanningRun[] runs, CancellationToken ct)
    {
        if (runs.Length == 0) return [];
        var ids = runs.SelectMany(x => x.PassengerKeys).Select(BookingId).Distinct().ToArray();
        var active = (await db.TransportRequests.Where(x => ids.Contains(x.Id) &&
            (x.Status == TransportRequestStatus.Approved || x.Status == TransportRequestStatus.Assigned ||
             x.Status == TransportRequestStatus.Scheduled || x.Status == TransportRequestStatus.InProgress))
            .Select(x => x.Id).ToListAsync(ct)).ToHashSet();
        return runs.Where(x => x.PassengerKeys.Any(k => active.Contains(BookingId(k)))).ToArray();
    }

    internal static async Task GuardFleetChangeAsync(CarServiceDbContext db, FleetVehicle vehicle, int capacity,
        bool active, DateOnly today, CancellationToken ct)
    {
        if (active && capacity >= vehicle.Capacity || !vehicle.Active) return;
        var days = await db.PlanningDays.AsNoTracking().Where(x => x.ServiceDate >= today).ToListAsync(ct);
        var affected = days.SelectMany(ReadRuns).Where(x => x.VehicleId == vehicle.Id &&
            (!active || capacity < x.PassengerKeys.Count)).ToArray();
        if ((await ActiveRunsAsync(db, affected, ct)).Length != 0)
            throw new GaAssignmentConflictException("Reassign the reserved passengers before changing this vehicle.");
    }

    private static bool IsTime(string? value) => TimeOnly.TryParseExact(value, "HH:mm", CultureInfo.InvariantCulture,
        DateTimeStyles.None, out _);
    private static string Hour(TimeOnly time) => time.ToString("HH:mm", CultureInfo.InvariantCulture);
    private static bool Before(string first, string second) => string.CompareOrdinal(first, second) < 0;

    internal static IEnumerable<GaPlanningPassenger> Passengers(TransportRequest request)
    {
        GaPlanningPassenger Passenger(string suffix, string name) => new($"{request.Id:D}/{suffix}", request.Id, request.BookingNumber,
            name, request.PickupLocation, request.Destination, Hour(request.StartTime), Hour(request.EndTime));
        if (request.RequestType == TransportRequestType.Overtime)
        {
            foreach (var rider in request.OvertimeRiders.Where(x => x.TransportRequired).OrderBy(x => x.Sequence))
                yield return Passenger(rider.Id.ToString("D"), rider.EmployeeName) with
                { Destination = string.IsNullOrWhiteSpace(rider.BusStop) ? request.Destination : rider.BusStop };
            yield break;
        }
        foreach (var passenger in request.Passengers.OrderBy(x => x.Sequence))
            yield return Passenger(passenger.Id.ToString("D"), passenger.Name);
        for (var i = request.Passengers.Count; i < Math.Max(1, request.PassengerCount); i++)
            yield return Passenger($"seat-{i}", i == 0 ? request.RequesterName : $"Passenger {i + 1}");
    }

    internal static async Task CheckLegacyAsync(CarServiceDbContext db, TransportRequest request, Guid? vehicle,
        string driver, string phone, CancellationToken ct)
    {
        var day = await db.PlanningDays.AsNoTracking().SingleOrDefaultAsync(x => x.ServiceDate == request.UsingDate, ct);
        var prefix = $"{request.Id:D}/";
        var runs = await ActiveRunsAsync(db, ReadRuns(day), ct);
        if (runs.Any(x => x.PassengerKeys.Any(key => key.StartsWith(prefix, StringComparison.Ordinal))))
            throw new GaAssignmentConflictException("This booking has passengers in Transport Planning.");
        if (runs.Any(x => Before(x.StartTime, Hour(request.EndTime)) && Before(Hour(request.StartTime), x.EndTime) &&
            (x.VehicleId == vehicle || SameDriver(driver, phone, x.DriverName, x.DriverPhone))))
            throw new GaAssignmentConflictException("The vehicle or driver already has an overlapping planned run.");
    }

    private static async Task ProjectAsync(CarServiceDbContext db, List<TransportRequest> requests,
        GaPlanningRun[] previous, GaPlanningRun[] runs, Dictionary<Guid, FleetVehicle> vehicles, Guid actor, DateTimeOffset now, CancellationToken ct)
    {
        var email = await db.UserAccounts.Where(x => x.Id == actor).Select(x => x.Email).SingleAsync(ct);
        foreach (var request in requests)
        {
            var keys = Passengers(request).Select(x => x.Key).ToHashSet(StringComparer.Ordinal);
            var before = previous.Where(x => x.PassengerKeys.Any(keys.Contains)).ToArray();
            var after = runs.Where(x => x.PassengerKeys.Any(keys.Contains)).ToArray();
            if (JsonSerializer.Serialize(before) == JsonSerializer.Serialize(after)) continue;
            var full = keys.Count > 0 && after.SelectMany(x => x.PassengerKeys).Count(keys.Contains) == keys.Count;
            var assignment = request.Assignment;
            var retained = full ? after.Select(x => x.Id).ToHashSet() : [];
            if (assignment != null)
            {
                foreach (var unit in assignment.Units.Where(x => !retained.Contains(x.PlanningRunId!.Value)).ToArray())
                {
                    await db.DriverDispatchEvents.Where(x => x.TransportUnitId == unit.Id)
                        .ExecuteUpdateAsync(s => s.SetProperty(x => x.TransportUnitId, (Guid?)null), ct);
                    db.TransportUnits.Remove(unit);
                    assignment.Units.Remove(unit);
                }
                if (!full) db.TransportAssignments.Remove(assignment);
            }
            if (full)
            {
                if (assignment == null)
                {
                    assignment = new TransportAssignment { Id = Guid.CreateVersion7(), TransportRequestId = request.Id,
                        AssignedByAccountId = actor, AssignedAtUtc = now, CreatedAtUtc = now };
                    db.TransportAssignments.Add(assignment);
                }
                assignment.UpdatedAtUtc = now;
                foreach (var run in after)
                {
                    var vehicle = vehicles[run.VehicleId];
                    var unit = assignment.Units.SingleOrDefault(x => x.PlanningRunId == run.Id);
                    if (unit == null)
                    {
                        unit = new TransportUnit { Id = Guid.CreateVersion7(), PlanningRunId = run.Id,
                            UnitCode = run.Id.ToString("D"), CreatedAtUtc = now };
                        assignment.Units.Add(unit);
                        db.TransportUnits.Add(unit);
                    }
                    else if (JsonSerializer.Serialize(before.SingleOrDefault(x => x.Id == run.Id)) != JsonSerializer.Serialize(run))
                    {
                        unit.DriverRevision++;
                        unit.DriverAccepted = false;
                        unit.DriverAcceptedAtUtc = null;
                    }
                    if (unit.VehicleId != vehicle.Id)
                    {
                        unit.VehicleId = vehicle.Id;
                        unit.VehicleDescription = unit.VehicleType = vehicle.VehicleType;
                        unit.LicensePlate = vehicle.LicensePlate;
                        unit.ContractorName = vehicle.Provider?.CompanyName;
                    }
                    unit.DriverName = run.DriverName;
                    unit.DriverPhone = run.DriverPhone;
                    unit.UpdatedAtUtc = now;
                    var desired = request.OvertimeRiders.Where(r => run.PassengerKeys.Contains($"{request.Id:D}/{r.Id:D}"))
                        .Select(r => r.Id).ToHashSet();
                    foreach (var rider in unit.Riders.Where(x => !desired.Contains(x.OvertimeRiderId)).ToArray())
                        db.TransportUnitRiders.Remove(rider);
                    foreach (var rider in desired.Except(unit.Riders.Select(x => x.OvertimeRiderId)))
                        unit.Riders.Add(new TransportUnitRider { OvertimeRiderId = rider });
                }
            }
            request.Status = full ? TransportRequestStatus.Assigned : TransportRequestStatus.Approved;
            request.RevisionNumber++;
            request.UpdatedAtUtc = now;
            db.RequestRevisions.Add(new RequestRevision { Id = Guid.CreateVersion7(), TransportRequestId = request.Id,
                RevisionNumber = request.RevisionNumber, Status = request.Status, CreatedAtUtc = now,
                ChangeSource = "ga_planning", ChangedByEmail = email, SnapshotJson = JsonSerializer.Serialize(after.Select(x =>
                    new { x.Id, x.VehicleId, x.StartTime, x.EndTime, PassengerKeys = x.PassengerKeys.Where(keys.Contains) })) });
        }
    }
}

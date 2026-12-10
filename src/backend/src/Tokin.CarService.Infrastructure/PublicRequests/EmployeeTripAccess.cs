using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Domain.Security;
using Tokin.CarService.Domain.Workflow;
using Tokin.CarService.Infrastructure.Ga;
using Tokin.CarService.Infrastructure.Persistence;

namespace Tokin.CarService.Infrastructure.PublicRequests;

public sealed class EmployeeTripAccess(IDbContextFactory<CarServiceDbContext> factory,
    IDataProtectionProvider protection, TimeProvider clock)
{
    public async Task<object?> RecoverSummaryAsync(Guid actor, string bookingNo, CancellationToken ct)
    {
        await using var db = await factory.CreateDbContextAsync(ct);
        var email = await db.UserAccounts.AsNoTracking().Where(x => x.Id == actor && x.IsActive)
            .Select(x => x.Email).SingleOrDefaultAsync(ct);
        if (string.IsNullOrWhiteSpace(email)) return null;
        var row = await db.TransportRequests.AsNoTracking().Where(x => x.BookingNumber == bookingNo
                && x.Status != TransportRequestStatus.Draft && x.RequesterEmail == email
                && (x.RequesterAccountId == null || x.RequesterAccountId == actor))
            .Select(x => new { x.BookingNumber, x.Status, x.RequestType, x.UsingDate, x.PickupLocation, x.Destination })
            .SingleOrDefaultAsync(ct);
        if (row is null) return null;
        var overtime = row.RequestType == TransportRequestType.Overtime;
        return new { requestNo = row.BookingNumber, status = JsonNamingPolicy.SnakeCaseLower.ConvertName(row.Status.ToString()),
            requestType = JsonNamingPolicy.SnakeCaseLower.ConvertName(row.RequestType.ToString()), usingDate = row.UsingDate,
            pickupLocation = overtime ? "" : row.PickupLocation, destination = overtime ? "" : row.Destination };
    }

    internal sealed record Grant(Guid RequestId, Guid SourceId, string Source, string Subject, int Revision, DateTimeOffset Expires);
    internal static string Token(IDataProtectionProvider protection, string purpose, Grant grant) =>
        protection.CreateProtector("Tokin.CarService.EmployeeTrip.v1", purpose).Protect(JsonSerializer.Serialize(grant));

    public async Task<object?> ReadAsync(string? token, bool assignment, CancellationToken ct)
    {
        if (string.IsNullOrEmpty(token) || token.Length > 2048) return null;
        Grant? grant;
        try
        {
            var plaintext = protection.CreateProtector("Tokin.CarService.EmployeeTrip.v1", assignment ? "assignment" : "tracking").Unprotect(token);
            grant = JsonSerializer.Deserialize<Grant>(plaintext);
        }
        catch (CryptographicException) { return null; }
        catch (JsonException) { return null; }
        var now = clock.GetUtcNow();
        if (grant == null || grant.Expires <= now) return null;
        await using var strategyContext = await factory.CreateDbContextAsync(ct);
        return await strategyContext.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var db = await factory.CreateDbContextAsync(ct);
            await using var transaction = await db.Database.BeginTransactionAsync(System.Data.IsolationLevel.Serializable, ct);
            var view = await ReadCurrentAsync(db, grant, assignment, ct);
            await transaction.CommitAsync(ct);
            return view;
        });
    }

    private async Task<object?> ReadCurrentAsync(CarServiceDbContext db, Grant grant, bool assignment, CancellationToken ct)
    {
        var request = await db.TransportRequests.AsNoTracking().Include(x => x.Passengers).Include(x => x.OvertimeRiders)
            .Include(x => x.Assignment).ThenInclude(x => x!.Units).ThenInclude(x => x.Riders)
            .AsSplitQuery().SingleOrDefaultAsync(x => x.Id == grant.RequestId, ct);
        if (request == null) return null;
        PlanningOrder? order = null;
        if (grant.Source == "confirmation")
        {
            if (!await db.RequestAccessTokens.AnyAsync(x => x.Id == grant.SourceId && x.TransportRequestId == request.Id &&
                x.TokenType == AccessTokenType.RequesterConfirmation && x.UsedAtUtc != null && x.RevokedAtUtc == null &&
                x.SubjectEmail == grant.Subject, ct)) return null;
        }
        else
        {
            var notice = await db.WorkflowOutbox.AsNoTracking().SingleOrDefaultAsync(x => x.Id == grant.SourceId &&
                x.TransportRequestId == request.Id && x.EventType == grant.Source && x.Status == OutboxStatus.Delivered, ct);
            if (notice == null) return null;
            if (notice.EventType == GaPlanningService.EmployeeOrderEvent)
            {
                order = await db.PlanningOrders.AsNoTracking().SingleOrDefaultAsync(x => x.OutboxId == notice.Id, ct);
                if (order == null || !assignment) return null;
                var delivery = await GaPlanningService.EmployeeDeliveryAsync(db, order.Id, notice.Id, ct);
                if (!delivery.HasValue || !string.Equals(delivery.Value.Email, grant.Subject, StringComparison.OrdinalIgnoreCase)) return null;
            }
        }
        if (order == null && !string.Equals(request.RequesterEmail, grant.Subject, StringComparison.OrdinalIgnoreCase)) return null;
        var status = JsonNamingPolicy.SnakeCaseLower.ConvertName(request.Status.ToString());
        var requestType = JsonNamingPolicy.SnakeCaseLower.ConvertName(request.RequestType.ToString());
        var ready = request.Assignment?.Units.Count > 0 && request.Status is TransportRequestStatus.Assigned
            or TransportRequestStatus.Scheduled or TransportRequestStatus.InProgress or TransportRequestStatus.Completed;
        var summaryOnly = request.RequestType == TransportRequestType.Overtime && order == null;
        if (!assignment)
        {
            return new { requestNo = request.BookingNumber, status, requestType, usingDate = request.UsingDate,
                pickupLocation = summaryOnly ? "" : request.PickupLocation, destination = summaryOnly ? "" : request.Destination, assignmentToken = ready ? Token(protection, "assignment",
                    grant with { Revision = request.RevisionNumber }) : null };
        }
        if (request.RevisionNumber != grant.Revision || (!ready && order == null)) return null;
        var people = summaryOnly ? [] : GaPlanningService.Passengers(request).ToArray();
        var day = await db.PlanningDays.AsNoTracking().SingleOrDefaultAsync(x => x.ServiceDate == request.UsingDate, ct);
        var runs = GaPlanningService.ReadRuns(day);
        var units = request.Assignment?.Units.OrderBy(x => x.UnitCode).ToArray() ?? [];
        var start = request.StartTime.ToString("HH:mm", CultureInfo.InvariantCulture);
        var end = request.EndTime.ToString("HH:mm", CultureInfo.InvariantCulture);
        var pickup = summaryOnly ? "" : request.PickupLocation;
        var destination = summaryOnly ? "" : request.Destination;
        if (order != null)
        {
            var run = runs.SingleOrDefault(x => x.PassengerKeys.Contains(order.PassengerKey!));
            var person = people.SingleOrDefault(x => x.Key == order.PassengerKey);
            if (run == null || person == null) return null;
            var vehicle = await db.FleetVehicles.AsNoTracking().SingleOrDefaultAsync(x => x.Id == run.VehicleId && x.Active, ct);
            if (vehicle == null) return null;
            units = [new TransportUnit { Id = run.Id, PlanningRunId = run.Id, LicensePlate = vehicle.LicensePlate,
                VehicleType = vehicle.VehicleType, DriverName = run.DriverName }];
            people = [person];
            start = run.StartTime;
            end = run.EndTime;
            pickup = run.Pickup;
            destination = person.Destination;
        }
        if (units.Length == 0) return null;
        var first = summaryOnly ? new TransportUnit() : units[0];
        var personal = order != null;
        var transportUnits = units.Where(_ => !summaryOnly).Select(unit =>
        {
            var run = runs.SingleOrDefault(x => x.Id == unit.PlanningRunId);
            var riders = people.Select((person, index) => new { person, index })
                .Where(x => run != null ? run.PassengerKeys.Contains(x.person.Key) :
                    request.RequestType != TransportRequestType.Overtime || unit.Riders.Any(r =>
                        x.person.Key == $"{request.Id:D}/{r.OvertimeRiderId:D}"))
                .Select(x => $"passenger:{x.index}").ToArray();
            return new { unit.LicensePlate, unitId = unit.Id, employeeIds = riders, brand = "", unit.VehicleType,
                unit.DriverName, driverPhone = personal ? "" : unit.DriverPhone,
                startTime = run?.StartTime ?? start, endTime = run?.EndTime ?? end, pickup = run?.Pickup ?? pickup,
                destination };
        }).ToArray();
        return new { expiresAt = grant.Expires, assignment = new {
            requestId = request.Id, requestNo = request.BookingNumber, status = personal ? "assigned" : status, requestType,
            requester = new { name = personal ? "" : request.RequesterName, email = personal ? "" : request.RequesterEmail,
                employeeId = personal ? "" : request.RequesterEmployeeId, department = personal ? "" : request.RequesterDepartmentName },
            usingDate = request.UsingDate, startTime = start, endTime = end, pickupLocation = pickup, destination,
            purpose = personal ? "" : summaryOnly ? "Overtime transport" : request.Purpose, meetingPoint = JsonNamingPolicy.SnakeCaseLower.ConvertName(request.MeetingPoint.ToString()),
            withStaff = !personal && request.WithStaff, numPassengers = summaryOnly ? request.PassengerCount : people.Length,
            passengers = people.Select((p, index) => new { p.Name, seq = index + 1, destination = p.Destination }), overtimeEmployees = Array.Empty<object>(),
            vehicle = new { first.LicensePlate, brand = first.VehicleType, model = "", color = "", capacity = 0 },
            driver = new { name = first.DriverName, phone = personal ? "" : first.DriverPhone }, transportUnits,
            notes = "", assignedAt = order?.CreatedAt ?? request.Assignment!.AssignedAtUtc,
            createdAt = request.CreatedAtUtc, updatedAt = request.UpdatedAtUtc } };
    }
}

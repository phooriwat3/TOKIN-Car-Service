using System.Data;
using System.Globalization;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Domain.Security;
using Tokin.CarService.Infrastructure.Persistence;
using Tokin.CarService.Infrastructure.PublicRequests;

namespace Tokin.CarService.Infrastructure.Ga;

internal sealed class GaBookingService(IDbContextFactory<CarServiceDbContext> factory,
    ISecureActionTokenService tokens, TimeProvider clock) : IGaBookingService
{
    private static IQueryable<UserAccount> Employees(CarServiceDbContext db) =>
        db.UserAccounts.AsNoTracking().Where(x => x.IsActive && x.Department != null && x.Department.IsActive
            && x.FullName.Trim() != "" && x.EmployeeId.Trim() != "" && x.Email.Trim() != "");

    private static async Task<UserAccount> AdminAsync(CarServiceDbContext db, Guid actor, CancellationToken ct) =>
        await db.UserAccounts.AsNoTracking().SingleOrDefaultAsync(x => x.Id == actor && x.IsActive && x.Role == UserRole.Admin, ct)
        ?? throw new UnauthorizedAccessException();

    public async Task<IReadOnlyList<GaBookingEmployee>> EmployeesAsync(Guid actor, string? query, CancellationToken cancellationToken)
    {
        await using var db = await factory.CreateDbContextAsync(cancellationToken);
        await AdminAsync(db, actor, cancellationToken);
        var search = query?.Trim() ?? "";
        return await Employees(db).Where(x => x.FullName.Contains(search) || x.EmployeeId.Contains(search) || x.Email.Contains(search))
            .OrderBy(x => x.FullName).ThenBy(x => x.Id).Take(25)
            .Select(x => new GaBookingEmployee(x.Id, x.EmployeeId, x.FullName, x.Email, x.Department!.Name)).ToListAsync(cancellationToken);
    }

    public async Task<GaBookingPage> ListAsync(Guid actor, GaBookingQuery filters, CancellationToken cancellationToken)
    {
        await using var db = await factory.CreateDbContextAsync(cancellationToken);
        await AdminAsync(db, actor, cancellationToken);
        const int pageSize = 25;
        var query = db.TransportRequests.AsNoTracking();
        if (!string.IsNullOrWhiteSpace(filters.Search))
        {
            var term = filters.Search.Trim();
            const string searchCollation = "Latin1_General_100_CI_AS_SC";
            query = query.Where(x => EF.Functions.Collate(x.BookingNumber, searchCollation).Contains(term)
                || EF.Functions.Collate(x.RequesterName, searchCollation).Contains(term)
                || EF.Functions.Collate(x.RequesterEmployeeId, searchCollation).Contains(term)
                || EF.Functions.Collate(x.Destination, searchCollation).Contains(term)
                || EF.Functions.Collate(x.PickupLocation, searchCollation).Contains(term));
        }
        if (filters.Status is { } status)
        {
            var matching = Enum.GetValues<TransportRequestStatus>().Where(x => WireName(x) == status).ToArray();
            query = query.Where(x => matching.Contains(x.Status));
        }
        if (filters.RequestType is { } requestType)
        {
            var matching = Enum.GetValues<TransportRequestType>().Where(x => WireName(x) == requestType).ToArray();
            query = query.Where(x => matching.Contains(x.RequestType));
        }
        if (filters.UsingDate is { } date) query = query.Where(x => x.UsingDate == date);
        var total = await query.CountAsync(cancellationToken);
        var ordered = filters.Sort switch
        {
            "latest" => query.OrderByDescending(x => x.UsingDate).ThenByDescending(x => x.StartTime),
            "earliest" => query.OrderBy(x => x.UsingDate).ThenBy(x => x.StartTime),
            _ => query.OrderBy(x => x.Status == TransportRequestStatus.PendingOtVerification || x.Status == TransportRequestStatus.Approved ? 0 :
                    x.Status == TransportRequestStatus.Assigned || x.Status == TransportRequestStatus.Scheduled || x.Status == TransportRequestStatus.InProgress ? 1 :
                    x.Status == TransportRequestStatus.PendingApproval || x.Status == TransportRequestStatus.PendingRequesterConfirmation
                    || x.Status == TransportRequestStatus.ChangesRequested ? 2 : 3)
                .ThenBy(x => x.UsingDate).ThenBy(x => x.StartTime)
        };
        var rows = await ordered.ThenBy(x => x.Id)
            .Skip((filters.Page - 1) * pageSize).Take(pageSize)
            .Select(x => new { x.Id, x.BookingNumber, x.Status, x.RequestType, x.RequesterName, x.UsingDate, x.StartTime,
                x.EndTime, x.PickupLocation, x.Destination, x.PassengerCount, x.CreatedByName, x.OtVerificationStatus, x.OtVerificationMode, x.Origin }).ToListAsync(cancellationToken);
        return new GaBookingPage(rows.Select(x => new GaBookingItem(x.Id, x.BookingNumber, WireName(x.Status), WireName(x.RequestType),
            x.RequesterName, x.UsingDate, x.StartTime.ToString("HH:mm", CultureInfo.InvariantCulture),
            x.EndTime.ToString("HH:mm", CultureInfo.InvariantCulture), x.PickupLocation, x.Destination,
            x.PassengerCount, x.CreatedByName, (x.Status is TransportRequestStatus.Approved or TransportRequestStatus.Assigned)
                && (x.RequestType == TransportRequestType.OutsideCompany || x.OtVerificationStatus == OtVerificationStatus.Verified
                    || (x.Origin == RequestOrigin.HrDirect && x.OtVerificationMode == OtVerificationMode.ManagerException
                        && x.OtVerificationStatus == OtVerificationStatus.NotRequired)))).ToList(), filters.Page, pageSize, total);
    }

    public async Task<GaBookingResult> CreateAsync(Guid actor, GaBookingCommand command, CancellationToken cancellationToken)
    {
        var ids = command.EmployeeIds;
        if (command.Key == Guid.Empty) throw Error("key", "A submission key is required.");
        if (ids is not { Length: > 0 and <= 20 } || ids.Contains(Guid.Empty) || ids.Distinct().Count() != ids.Length)
            throw Error("employeeIds", "Select 1 to 20 distinct employees.");
        if (command.RequestType is not ("outside_company" or "overtime")) throw Error("requestType", "Invalid request type.");
        var ot = command.RequestType == "overtime";
        var exception = command.VerificationMode == "manager_exception";
        if (command.VerificationMode is not ("manager_exception" or "tiger_space") || (!ot && exception))
            throw Error("verificationMode", "Choose a valid verification mode for this request.");
        if (ot && !exception && ids.Length > 1)
            throw Error("employeeIds", "Create a separate booking for each employee requiring Tiger Space verification.");
        var start = Time(command.StartTime, "startTime");
        var end = Time(command.EndTime, "endTime");
        if (end <= start) throw Error("endTime", "End time must follow start time.");
        var meeting = command.MeetingPoint switch
        {
            "front_area" => MeetingPoint.FrontArea,
            "loading_area" => MeetingPoint.LoadingArea,
            _ => throw Error("meetingPoint", "Select a meeting point."),
        };
        command = command with { PickupLocation = Required(command.PickupLocation, "pickupLocation", 500),
            Destination = Required(command.Destination, "destination", ot ? 300 : 500), Purpose = Required(command.Purpose, "purpose", 1000) };
        var hash = Convert.ToHexStringLower(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(command)));
        // The slash keeps private keys outside the public endpoint's accepted key alphabet.
        var key = $"ga/bookings/{actor:N}/{command.Key:N}";
        await using var strategy = await factory.CreateDbContextAsync(cancellationToken);
        return await strategy.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var db = await factory.CreateDbContextAsync(cancellationToken);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, cancellationToken);
            var creator = await AdminAsync(db, actor, cancellationToken);
            var saved = await db.ApiIdempotencyRecords.AsNoTracking().SingleOrDefaultAsync(x => x.IdempotencyKey == key, cancellationToken);
            if (saved is not null)
            {
                if (saved.RequestHash != hash) throw new GaAssignmentConflictException("This key was used for another booking.");
                return JsonSerializer.Deserialize<GaBookingResult>(saved.ResponseJson!)!;
            }
            var now = clock.GetUtcNow();
            var today = DateOnly.FromDateTime(now.ToOffset(TimeSpan.FromHours(7)).DateTime);
            if (command.UsingDate < today) throw Error("usingDate", "Choose today or a future date.");
            var roster = await Employees(db).Include(x => x.Department).Where(x => ids.Contains(x.Id)).ToDictionaryAsync(x => x.Id, cancellationToken);
            if (roster.Count != ids.Length || roster.Values.Select(x => x.DepartmentId).Distinct().Count() != 1)
                throw Error("employeeIds", "Select active employees from one active department.");
            var employees = ids.Select(id => roster[id]).ToArray();
            var primary = employees[0];
            var approver = ot ? null : await db.DepartmentApprovers.AsNoTracking()
                .Where(x => x.DepartmentId == primary.DepartmentId && x.IsActive && x.UserAccount.IsActive
                    && x.UserAccount.Role == UserRole.Approver && x.UserAccount.Email.Trim() != "")
                .OrderByDescending(x => x.UserAccount.DepartmentId == primary.DepartmentId).ThenBy(x => x.UserAccountId).Select(x => x.UserAccount)
                .FirstOrDefaultAsync(cancellationToken);
            if (!ot && approver is null) throw Error("employeeIds", "This department has no active approver.");
            var booking = new TransportRequest
            {
                Id = Guid.CreateVersion7(), BookingNumber = await PublicRequestSubmissionService.NextBookingNumberAsync(db, command.UsingDate.Year, cancellationToken),
                RequestType = ot ? TransportRequestType.Overtime : TransportRequestType.OutsideCompany,
                Category = ot ? RequestCategory.OvertimeTransport : RequestCategory.BusinessTrip,
                Status = ot ? (exception ? TransportRequestStatus.Approved : TransportRequestStatus.PendingOtVerification) : TransportRequestStatus.PendingApproval,
                Origin = RequestOrigin.HrDirect, CreatedByAccountId = actor, CreatedByName = creator.FullName,
                DepartmentId = primary.DepartmentId!.Value, RequesterDepartmentName = primary.Department!.Name,
                RequesterAccountId = primary.Id, RequesterEmployeeId = primary.EmployeeId, RequesterEmail = primary.Email, RequesterName = primary.FullName,
                ApproverAccountId = approver?.Id, ApproverEmail = approver?.Email, ApproverName = approver?.FullName,
                UsingDate = command.UsingDate, StartTime = start, EndTime = end, PickupLocation = command.PickupLocation!,
                Destination = command.Destination!, Purpose = command.Purpose!, MeetingPoint = meeting, PassengerCount = employees.Length,
                OtVerificationMode = exception ? OtVerificationMode.ManagerException : OtVerificationMode.TigerSpace,
                OtVerificationStatus = ot && !exception ? OtVerificationStatus.Pending : OtVerificationStatus.NotRequired,
                OtVerificationNote = exception ? "Manager exception confirmed by GA. No Tiger Space entry is required." : null,
                IsAfterHours = ot, LastSubmittedAtUtc = now, CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            for (var i = 0; i < employees.Length; i++)
            {
                var employee = employees[i];
                if (ot)
                    booking.OvertimeRiders.Add(new OvertimeRider { Id = Guid.CreateVersion7(), Sequence = i, EmployeeId = employee.EmployeeId,
                        EmployeeName = employee.FullName, EmployeeEmail = employee.Email, WorkStart = start, WorkEnd = end,
                        WorkDescription = booking.Purpose, BusStop = booking.Destination });
                else booking.Passengers.Add(new RequestPassenger { Id = Guid.CreateVersion7(), Sequence = i, AccountId = employee.Id, Name = employee.FullName });
            }
            db.TransportRequests.Add(booking);
            booking.Revisions.Add(new RequestRevision { Id = Guid.CreateVersion7(), RevisionNumber = 1, Status = booking.Status,
                ChangedByEmail = creator.Email, ChangeSource = "ga_assisted_booking", CreatedAtUtc = now,
                SnapshotJson = JsonSerializer.Serialize(new { command, creatorId = actor,
                    employees = employees.Select(x => new { x.Id, x.EmployeeId, x.FullName, x.Email, x.DepartmentId }) }) });
            PublicRequestConfirmationService.QueueReview(db, booking, tokens, now);
            var result = new GaBookingResult(booking.Id, booking.BookingNumber, WireName(booking.Status));
            db.ApiIdempotencyRecords.Add(new ApiIdempotencyRecord { IdempotencyKey = key, Endpoint = "POST /api/v1/ga/bookings",
                RequestHash = hash, StatusCode = 201, ResponseJson = JsonSerializer.Serialize(result), CreatedAtUtc = now,
                ExpiresAtUtc = now.AddHours(24) });
            await db.SaveChangesAsync(cancellationToken);
            await tx.CommitAsync(cancellationToken);
            return result;
        });
    }

    private static string WireName<T>(T value) where T : struct, Enum =>
        JsonNamingPolicy.SnakeCaseLower.ConvertName(value.ToString());

    private static TimeOnly Time(string? value, string field) =>
        TimeOnly.TryParseExact(value, "HH:mm", CultureInfo.InvariantCulture, DateTimeStyles.None, out var time)
            ? time : throw Error(field, "Enter a time in HH:mm format.");

    private static string Required(string? value, string field, int max) =>
        value?.Trim() is { Length: > 0 } text && text.Length <= max ? text : throw Error(field, $"Enter up to {max} characters.");

    private static PublicRequestValidationException Error(string field, string message) =>
        new(new Dictionary<string, string[]>(StringComparer.Ordinal) { [field] = [message] });
}

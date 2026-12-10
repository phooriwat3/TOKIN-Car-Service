namespace Tokin.CarService.Application.Ga;

public sealed record GaBookingCommand(Guid Key, string? RequestType, Guid[]? EmployeeIds,
    DateOnly UsingDate, string? StartTime, string? EndTime, string? PickupLocation, string? Destination,
    string? Purpose, string? MeetingPoint, string? VerificationMode);
public sealed record GaBookingResult(Guid Id, string BookingNo, string Status);
public sealed record GaBookingEmployee(Guid Id, string EmployeeId, string FullName, string Email, string Department);
public sealed record GaBookingItem(Guid Id, string BookingNo, string Status, string RequestType, string RequesterName,
    DateOnly UsingDate, string StartTime, string EndTime, string PickupLocation, string Destination,
    int PassengerCount, string? CreatedByName, bool AssignmentAvailable);
public sealed record GaBookingPage(IReadOnlyList<GaBookingItem> Items, int Page, int PageSize, int Total);
public sealed record GaBookingQuery(int Page = 1, string? Search = null, string? Status = null,
    DateOnly? UsingDate = null, string? RequestType = null, string? Sort = null);
public interface IGaBookingService
{
    Task<IReadOnlyList<GaBookingEmployee>> EmployeesAsync(Guid actor, string? query, CancellationToken cancellationToken);
    Task<GaBookingPage> ListAsync(Guid actor, GaBookingQuery filters, CancellationToken cancellationToken);
    Task<GaBookingPage> ListAsync(Guid actor, int page, CancellationToken cancellationToken) =>
        ListAsync(actor, new GaBookingQuery(page), cancellationToken);
    Task<GaBookingResult> CreateAsync(Guid actor, GaBookingCommand command, CancellationToken cancellationToken);
}

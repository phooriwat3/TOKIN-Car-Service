using System.Text.Json.Serialization;

namespace Tokin.CarService.Application.Ga;

public sealed record GaPlanningPassenger(string Key, Guid BookingId, string BookingNo, string Name,
    string Pickup, string Destination, string StartTime, string EndTime);
public sealed record GaPlanningRun(Guid Id, Guid VehicleId, string StartTime, string EndTime,
    string Pickup, string Destination, string DriverName, string DriverPhone, IReadOnlyList<string> PassengerKeys);
public sealed record GaPlanningBusy(Guid? VehicleId, string LicensePlate, string DriverName, string StartTime, string EndTime);
public sealed record GaPlanningDay(DateOnly ServiceDate, int Version, IReadOnlyList<GaPlanningPassenger> Passengers,
    IReadOnlyList<GaPlanningRun> Runs, IReadOnlyList<GaPlanningBusy> Busy);
public sealed record GaPlanningCommand(DateOnly ServiceDate, int Version, IReadOnlyList<GaPlanningRun> Runs);

public sealed record GaPlanningHistory(Guid VehicleId, string Pickup, string Destination, int Count);
public sealed record GaVerifiedRoute(string Pickup, string DestinationA, string DestinationB);
public sealed record GaRouteVerification(string Pickup, string DestinationA, string DestinationB, [property: JsonRequired] bool Active);
public sealed record GaPlanningEvidence(IReadOnlyList<GaPlanningHistory> History, IReadOnlyList<GaVerifiedRoute> Routes);

public sealed record GaOrderCommand(string Action, string Kind, DateOnly ServiceDate, [property: JsonRequired] int Version,
    IReadOnlyList<Guid> RunIds, string? PassengerKey = null, Guid? OrderId = null, bool Confirmed = false,
    string? ExpectedBody = null, string? ExpectedRecipient = null);
public sealed record GaTransportOrder(Guid? Id, DateOnly ServiceDate, int Version, string Kind, string Recipient,
    string Status, DateTimeOffset? CreatedAt, string Body, IReadOnlyList<Guid> RunIds);

public interface IGaPlanningService
{
    Task<IReadOnlyList<GaTransportOrder>> OrdersAsync(Guid actor, DateOnly serviceDate, CancellationToken ct);
    Task<GaTransportOrder> OrderAsync(Guid actor, GaOrderCommand command, CancellationToken ct);
    Task<GaPlanningEvidence> EvidenceAsync(Guid actor, DateOnly serviceDate, CancellationToken ct);
    Task VerifyRouteAsync(Guid actor, GaRouteVerification command, CancellationToken ct);
    Task<GaPlanningDay> ListAsync(Guid actor, DateOnly serviceDate, CancellationToken ct);
    Task<GaPlanningDay> SaveAsync(Guid actor, GaPlanningCommand command, CancellationToken ct);
}

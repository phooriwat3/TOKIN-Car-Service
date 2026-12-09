namespace Tokin.CarService.Application.Ga;

public sealed record GaPlanningPassenger(string Key, Guid BookingId, string BookingNo, string Name,
    string Pickup, string Destination, string StartTime, string EndTime);
public sealed record GaPlanningRun(Guid Id, Guid VehicleId, string StartTime, string EndTime,
    string Pickup, string Destination, string DriverName, string DriverPhone, IReadOnlyList<string> PassengerKeys);
public sealed record GaPlanningBusy(Guid? VehicleId, string LicensePlate, string DriverName, string StartTime, string EndTime);
public sealed record GaPlanningDay(DateOnly ServiceDate, int Version, IReadOnlyList<GaPlanningPassenger> Passengers,
    IReadOnlyList<GaPlanningRun> Runs, IReadOnlyList<GaPlanningBusy> Busy);
public sealed record GaPlanningCommand(DateOnly ServiceDate, int Version, IReadOnlyList<GaPlanningRun> Runs);

public interface IGaPlanningService
{
    Task<GaPlanningDay> ListAsync(Guid actor, DateOnly serviceDate, CancellationToken ct);
    Task<GaPlanningDay> SaveAsync(Guid actor, GaPlanningCommand command, CancellationToken ct);
}

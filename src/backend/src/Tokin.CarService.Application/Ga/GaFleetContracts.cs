namespace Tokin.CarService.Application.Ga;

public sealed record GaFleetVehicle(Guid? Id, string LicensePlate, string VehicleType, int Capacity,
    string Ownership, Guid? ProviderId, string? ContactNumber, bool Active);
public sealed record GaFleetProvider(Guid? Id, string CompanyName, string? ContactNumber, bool Active);
public sealed record GaPreviousVehicle(string LicensePlate, string VehicleType);
public sealed record GaFleetDirectory(IReadOnlyList<GaFleetVehicle> Vehicles, IReadOnlyList<GaFleetProvider> Providers,
    IReadOnlyList<GaPreviousVehicle> PreviousVehicles);
public sealed record GaTripDriver(Guid BookingId, Guid? UnitId, string? DriverName, string? DriverPhone);

public interface IGaFleetService
{
    Task<GaFleetDirectory> ListAsync(Guid actor, CancellationToken ct);
    Task<GaFleetVehicle> SaveVehicleAsync(Guid actor, GaFleetVehicle value, CancellationToken ct);
    Task<GaFleetProvider> SaveProviderAsync(Guid actor, GaFleetProvider value, CancellationToken ct);
    Task<GaTripDriver> SaveDriverAsync(Guid actor, GaTripDriver value, CancellationToken ct);
}


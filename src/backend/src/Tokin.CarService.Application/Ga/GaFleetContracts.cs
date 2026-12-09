using System.Text.Json.Serialization;

namespace Tokin.CarService.Application.Ga;

public sealed record GaFleetVehicle(Guid? Id, string LicensePlate, string VehicleType, int Capacity,
    string Ownership, Guid? ProviderId, string? ContactNumber, bool Active);
[JsonUnmappedMemberHandling(JsonUnmappedMemberHandling.Disallow)]
public sealed record GaFleetImportRow(string LicensePlate, string VehicleType, [property: JsonNumberHandling(JsonNumberHandling.Strict)] int Capacity,
    string Ownership = "company", Guid? ProviderId = null, string? ContactNumber = null, bool Active = true);
public sealed record GaFleetImport(IReadOnlyList<GaFleetImportRow> Vehicles);
public sealed record GaFleetImportResult(int Imported);
public sealed record GaFleetProvider(Guid? Id, string CompanyName, string? ContactNumber, bool Active);
public sealed record GaPreviousVehicle(string LicensePlate, string VehicleType);
public sealed record GaFleetDirectory(IReadOnlyList<GaFleetVehicle> Vehicles, IReadOnlyList<GaFleetProvider> Providers,
    IReadOnlyList<GaPreviousVehicle> PreviousVehicles);
public sealed record GaTripDriver(Guid BookingId, Guid? UnitId, string? DriverName, string? DriverPhone);

public interface IGaFleetService
{
    Task<GaFleetDirectory> ListAsync(Guid actor, CancellationToken ct);
    Task<GaFleetImportResult> ImportAsync(Guid actor, GaFleetImport input, CancellationToken ct);
    Task<GaFleetVehicle> SaveVehicleAsync(Guid actor, GaFleetVehicle value, CancellationToken ct);
    Task<GaFleetProvider> SaveProviderAsync(Guid actor, GaFleetProvider value, CancellationToken ct);
    Task<GaTripDriver> SaveDriverAsync(Guid actor, GaTripDriver value, CancellationToken ct);
}


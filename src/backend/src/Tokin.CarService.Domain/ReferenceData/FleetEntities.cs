using Tokin.CarService.Domain.Common;

namespace Tokin.CarService.Domain.ReferenceData;

public sealed class FleetProvider : AuditableEntity
{
    public string CompanyName { get; set; } = string.Empty;
    public string? ContactNumber { get; set; }
    public bool Active { get; set; }
}

public sealed class FleetVehicle : AuditableEntity
{
    public string LicensePlate { get; set; } = string.Empty;
    public string NormalizedPlate { get; set; } = string.Empty;
    public string VehicleType { get; set; } = string.Empty;
    public int Capacity { get; set; }
    public string Ownership { get; set; } = string.Empty;
    public Guid? ProviderId { get; set; }
    public FleetProvider? Provider { get; set; }
    public string? ContactNumber { get; set; }
    public bool Active { get; set; }
}


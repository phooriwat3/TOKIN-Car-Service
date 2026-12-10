using System.Data;
using System.Text.Json;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Infrastructure.Persistence;

namespace Tokin.CarService.Infrastructure.Ga;

internal sealed class GaFleetService(IDbContextFactory<CarServiceDbContext> factory, TimeProvider clock) : IGaFleetService
{
    public async Task<GaFleetDirectory> ListAsync(Guid actor, CancellationToken ct)
    {
        await using var db = await factory.CreateDbContextAsync(ct);
        await GaAssignmentService.EnsureAdminAsync(db, actor, ct);
        var vehicles = await db.FleetVehicles.AsNoTracking().OrderBy(x => x.LicensePlate)
            .Select(x => new GaFleetVehicle(x.Id, x.LicensePlate, x.VehicleType, x.Capacity,
                x.Ownership, x.ProviderId, x.ContactNumber, x.Active)).ToListAsync(ct);
        var providers = await db.FleetProviders.AsNoTracking().OrderBy(x => x.CompanyName)
            .Select(x => new GaFleetProvider(x.Id, x.CompanyName, x.ContactNumber, x.Active)).ToListAsync(ct);
        var seen = vehicles.Select(x => NormalizePlate(x.LicensePlate)).ToHashSet(StringComparer.Ordinal);
        var aliases = db.TransportUnits.AsNoTracking().Where(x => x.VehicleId != null)
            .Select(x => x.LicensePlate).Distinct().AsAsyncEnumerable();
        await foreach (var plate in aliases.WithCancellation(ct)) seen.Add(NormalizePlate(plate));
        var history = db.TransportUnits.AsNoTracking().Where(x => x.VehicleId == null)
            .OrderByDescending(x => x.CreatedAtUtc).ThenByDescending(x => x.Id)
            .Select(x => new GaPreviousVehicle(x.LicensePlate, x.VehicleType)).AsAsyncEnumerable();
        var previousVehicles = new List<GaPreviousVehicle>();
        await foreach (var unit in history.WithCancellation(ct))
        {
            var key = NormalizePlate(unit.LicensePlate);
            if (key.Length > 0 && seen.Add(key)) previousVehicles.Add(unit);
        }
        return new(vehicles, providers, previousVehicles);
    }

    public Task<GaFleetProvider> SaveProviderAsync(Guid actor, GaFleetProvider value, CancellationToken ct) =>
        WriteAsync(actor, async db =>
        {
            var row = value.Id is Guid id ? await db.FleetProviders.SingleOrDefaultAsync(x => x.Id == id, ct)
                ?? throw Error("id", "Unknown provider.") : new FleetProvider { Id = Guid.CreateVersion7(), CreatedAtUtc = clock.GetUtcNow() };
            if (value.Id is null) db.FleetProviders.Add(row);
            row.CompanyName = Field(value.CompanyName, "companyName", 160);
            row.ContactNumber = Optional(value.ContactNumber, "contactNumber", 40);
            row.Active = value.Active;
            row.UpdatedAtUtc = clock.GetUtcNow();
            return new GaFleetProvider(row.Id, row.CompanyName, row.ContactNumber, row.Active);
        }, ct);

    public Task<GaFleetVehicle> SaveVehicleAsync(Guid actor, GaFleetVehicle value, CancellationToken ct) =>
        WriteAsync(actor, async db =>
        {
            var row = value.Id is Guid id ? await db.FleetVehicles.SingleOrDefaultAsync(x => x.Id == id, ct)
                ?? throw Error("id", "Unknown vehicle.") : new FleetVehicle { Id = Guid.CreateVersion7(), CreatedAtUtc = clock.GetUtcNow() };
            if (value.Id is null) db.FleetVehicles.Add(row);
            if (value.ProviderId is Guid providerId && row.ProviderId != providerId &&
                !await db.FleetProviders.AnyAsync(x => x.Id == providerId && x.Active, ct))
                throw Error("providerId", "Select an active provider.");
            if (value.Id != null) await GaPlanningService.GuardFleetChangeAsync(db, row, value.Capacity, value.Active,
                DateOnly.FromDateTime(clock.GetUtcNow().ToOffset(TimeSpan.FromHours(7)).DateTime), ct);
            ApplyVehicle(row, value, clock.GetUtcNow());
            return new GaFleetVehicle(row.Id, row.LicensePlate, row.VehicleType, row.Capacity, row.Ownership,
                row.ProviderId, row.ContactNumber, row.Active);
        }, ct);

    public Task<GaFleetImportResult> ImportAsync(Guid actor, GaFleetImport input, CancellationToken ct) =>
        WriteAsync(actor, async db =>
        {
            if (input.Vehicles is not { Count: >= 1 and <= 100 } || input.Vehicles.Any(x => x == null))
                throw Error("vehicles", "Import between 1 and 100 vehicles.");
            if (input.Vehicles.Any(x => !x.Active)) throw Error("active", "Only active vehicles may be imported.");
            var providers = input.Vehicles.Where(x => x.ProviderId.HasValue).Select(x => x.ProviderId!.Value).Distinct().ToArray();
            if (providers.Length > 0 && await db.FleetProviders.CountAsync(x => providers.Contains(x.Id) && x.Active, ct) != providers.Length)
                throw Error("providerId", "Select an active provider.");
            var now = clock.GetUtcNow();
            foreach (var item in input.Vehicles)
            {
                var row = new FleetVehicle { Id = Guid.CreateVersion7(), CreatedAtUtc = now };
                ApplyVehicle(row, new(null, item.LicensePlate, item.VehicleType, item.Capacity, item.Ownership,
                    item.ProviderId, item.ContactNumber, item.Active), now);
                db.FleetVehicles.Add(row);
            }
            return new GaFleetImportResult(input.Vehicles.Count);
        }, ct);

    private static void ApplyVehicle(FleetVehicle row, GaFleetVehicle value, DateTimeOffset now)
    {
        row.LicensePlate = Field(value.LicensePlate, "licensePlate", 40);
        row.NormalizedPlate = NormalizePlate(row.LicensePlate);
        if (row.NormalizedPlate.Length == 0) throw Error("licensePlate", "Enter a plate number.");
        row.VehicleType = value.VehicleType is "van" or "car" or "pickup" or "other" ? value.VehicleType
            : throw Error("vehicleType", "Select a vehicle type.");
        row.Capacity = value.Capacity is >= 1 and <= 999 ? value.Capacity : throw Error("capacity", "Enter a capacity from 1 to 999.");
        row.Ownership = value.Ownership is "company" or "regular_hire" or "temporary" ? value.Ownership
            : throw Error("ownership", "Select an ownership class.");
        row.ProviderId = value.ProviderId;
        row.ContactNumber = Optional(value.ContactNumber, "contactNumber", 40);
        row.Active = value.Active;
        row.UpdatedAtUtc = now;
    }

    public Task<GaTripDriver> SaveDriverAsync(Guid actor, GaTripDriver value, CancellationToken ct) =>
        WriteAsync(actor, async db =>
        {
            var request = await db.TransportRequests.Include(x => x.Assignment).ThenInclude(x => x!.Units)
                .SingleOrDefaultAsync(x => x.Id == value.BookingId, ct);
            if (request?.Assignment is null || request.Status != TransportRequestStatus.Assigned ||
                (request.RequestType == TransportRequestType.Overtime && request.OtVerificationStatus != OtVerificationStatus.Verified &&
                    !(request.Origin == RequestOrigin.HrDirect && request.OtVerificationMode == OtVerificationMode.ManagerException &&
                      request.OtVerificationStatus == OtVerificationStatus.NotRequired)))
                throw new GaAssignmentConflictException("This trip is unavailable for driver changes.");
            var unit = value.UnitId is Guid id ? request.Assignment.Units.SingleOrDefault(x => x.Id == id)
                : request.Assignment.Units.Count == 1 ? request.Assignment.Units.Single() : null;
            if (unit is null) throw Error("unitId", "Select a vehicle assigned to this trip.");
            if (unit.PlanningRunId.HasValue) throw new GaAssignmentConflictException("Edit the pooled driver in Transport Planning.");
            var name = Optional(value.DriverName, "driverName", 160) ?? string.Empty;
            var phone = Optional(value.DriverPhone, "driverPhone", 40) ?? string.Empty;
            ValidateDriver(name, phone);
            if (name != unit.DriverName || phone != unit.DriverPhone)
            {
                await EnsureAvailableAsync(db, request, unit.VehicleId, unit.LicensePlate, name, phone, unit.Id, ct);
                unit.DriverName = name;
                unit.DriverPhone = phone;
                unit.DriverRevision++;
                unit.DriverAccepted = false;
                unit.DriverAcceptedAtUtc = null;
                unit.UpdatedAtUtc = request.UpdatedAtUtc = clock.GetUtcNow();
                request.RevisionNumber++;
                db.RequestRevisions.Add(new RequestRevision
                {
                    Id = Guid.CreateVersion7(), TransportRequestId = request.Id, RevisionNumber = request.RevisionNumber,
                    Status = request.Status, ChangeSource = "ga_trip_driver", CreatedAtUtc = unit.UpdatedAtUtc,
                    ChangedByEmail = await db.UserAccounts.Where(x => x.Id == actor).Select(x => x.Email).SingleAsync(ct),
                    SnapshotJson = JsonSerializer.Serialize(new { unit.Id, unit.LicensePlate, unit.DriverName, unit.DriverPhone }),
                });
            }
            return new GaTripDriver(request.Id, unit.Id, name, phone);
        }, ct);

    private async Task<T> WriteAsync<T>(Guid actor, Func<CarServiceDbContext, Task<T>> operation, CancellationToken ct)
    {
        await using var strategyDb = await factory.CreateDbContextAsync(ct);
        return await strategyDb.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var db = await factory.CreateDbContextAsync(ct);
            await using var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            await GaAssignmentService.EnsureAdminAsync(db, actor, ct);
            var result = await operation(db);
            try { await db.SaveChangesAsync(ct); }
            catch (DbUpdateException ex) when (ex.InnerException is SqlException { Number: 2601 or 2627 })
            {
                throw new GaAssignmentConflictException("That plate or provider name already exists.");
            }
            await transaction.CommitAsync(ct);
            return result;
        });
    }

    internal static async Task<FleetVehicle?> ResolveAsync(CarServiceDbContext db, Guid? vehicleId, string? plate, CancellationToken ct)
    {
        var key = NormalizePlate(plate ?? string.Empty);
        var vehicle = await db.FleetVehicles.Include(x => x.Provider).SingleOrDefaultAsync(x =>
            vehicleId != null ? x.Id == vehicleId : x.NormalizedPlate == key, ct);
        if (vehicle is { Active: false } || (vehicleId.HasValue && vehicle is null))
            throw Error("vehicleId", "Select an active vehicle.");
        return vehicle;
    }

    internal static async Task EnsureAvailableAsync(CarServiceDbContext db, TransportRequest request, Guid? vehicleId,
        string plate, string driver, string phone, Guid? excludeUnit, CancellationToken ct)
    {
        await GaPlanningService.CheckLegacyAsync(db, request, vehicleId, driver, phone, ct);
        var conflicts = await db.TransportUnits.Where(x => x.PlanningRunId == null && (excludeUnit == null || x.Id != excludeUnit) &&
                x.TransportAssignment.TransportRequest.UsingDate == request.UsingDate &&
                x.TransportAssignment.TransportRequest.StartTime < request.EndTime &&
                request.StartTime < x.TransportAssignment.TransportRequest.EndTime &&
                (x.TransportAssignment.TransportRequest.Status == TransportRequestStatus.Assigned ||
                 x.TransportAssignment.TransportRequest.Status == TransportRequestStatus.Scheduled ||
                 x.TransportAssignment.TransportRequest.Status == TransportRequestStatus.InProgress))
            .Select(x => new { x.VehicleId, x.LicensePlate, x.DriverName, x.DriverPhone }).ToListAsync(ct);
        if (conflicts.Any(x => (vehicleId.HasValue && x.VehicleId == vehicleId) || NormalizePlate(x.LicensePlate) == NormalizePlate(plate) ||
            SameDriver(driver, phone, x.DriverName, x.DriverPhone)))
            throw new GaAssignmentConflictException("The vehicle or driver already has an overlapping trip.");
    }

    internal static void ValidateDriver(string name, string phone)
    {
        if (phone.Length > 0 && name.Length == 0) throw Error("driverName", "Enter a driver name with the phone number.");
    }

    internal static bool SameDriver(string name, string phone, string otherName, string otherPhone) =>
        (name.Length > 0 && string.Equals(name, otherName, StringComparison.OrdinalIgnoreCase)) ||
        (phone.Length > 0 && string.Equals(phone, otherPhone, StringComparison.Ordinal));

    internal static string NormalizePlate(string value) =>
        string.Concat(value.Where(c => c != '-' && !char.IsWhiteSpace(c))).ToUpperInvariant();

    internal static string Field(string? value, string field, int max) =>
        Optional(value, field, max) ?? throw Error(field, $"Enter {field}.");

    internal static string? Optional(string? value, string field, int max)
    {
        var trimmed = value?.Trim();
        if (trimmed?.Length > max) throw Error(field, $"Use up to {max} characters.");
        return string.IsNullOrEmpty(trimmed) ? null : trimmed;
    }

    internal static PublicRequestValidationException Error(string field, string message) =>
        new(new Dictionary<string, string[]>(StringComparer.Ordinal) { [field] = [message] });
}


using System.Data;
using System.Security.Cryptography;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Domain.Audit;
using Tokin.CarService.Domain.Requests;
using static Tokin.CarService.Infrastructure.Ga.GaFleetService;

namespace Tokin.CarService.Infrastructure.Ga;

internal sealed partial class GaPlanningService
{
    public async Task<GaPlanningEvidence> EvidenceAsync(Guid actor, DateOnly serviceDate, CancellationToken ct)
    {
        await using var db = await factory.CreateDbContextAsync(ct);
        await GaAssignmentService.EnsureAdminAsync(db, actor, ct);
        if (serviceDate == default) throw Error("serviceDate", "Select a service date.");
        var today = DateOnly.FromDateTime(clock.GetUtcNow().ToOffset(TimeSpan.FromHours(7)).DateTime);
        var before = serviceDate < today ? serviceDate : today;
        var trips = await db.TransportUnits.AsNoTracking().Where(u =>
                u.TransportAssignment.TransportRequest.Status == TransportRequestStatus.Completed &&
                u.TransportAssignment.TransportRequest.UsingDate < before)
            .Select(u => new { u.VehicleId, u.LicensePlate, u.PlanningRunId, u.TransportAssignment.TransportRequest.UsingDate,
                u.TransportAssignment.TransportRequestId,
                u.TransportAssignment.TransportRequest.PickupLocation, u.TransportAssignment.TransportRequest.Destination })
            .ToListAsync(ct);
        var fleet = await db.FleetVehicles.AsNoTracking()
            .Select(v => new { v.Id, v.NormalizedPlate }).ToListAsync(ct);
        var ids = fleet.Select(v => v.Id).ToHashSet();
        var plates = fleet.ToDictionary(v => v.NormalizedPlate, v => v.Id, StringComparer.Ordinal);
        var counts = new Dictionary<(Guid Vehicle, string Pickup, string Destination), GaPlanningHistory>();
        void Count(Guid vehicle, string pickup, string destination)
        {
            if (ids.Contains(vehicle) && pickup.Length > 0 && destination.Length > 0)
            {
                var key = (vehicle, pickup.ToLowerInvariant(), destination.ToLowerInvariant());
                if (counts.TryGetValue(key, out var old))
                {
                    var firstPickup = string.CompareOrdinal(pickup, old.Pickup) < 0 ? pickup : old.Pickup;
                    var firstDestination = string.CompareOrdinal(destination, old.Destination) < 0 ? destination : old.Destination;
                    counts[key] = new(vehicle, firstPickup, firstDestination, old.Count + 1);
                }
                else counts.Add(key, new(vehicle, pickup, destination, 1));
            }
        }
        var manual = trips.Where(x => x.PlanningRunId == null).Select(x => new
        {
            Vehicle = x.VehicleId ?? plates.GetValueOrDefault(NormalizePlate(x.LicensePlate)),
            x.TransportRequestId, Pickup = Place(x.PickupLocation), Destination = Place(x.Destination)
        }).Distinct();
        foreach (var trip in manual) Count(trip.Vehicle, trip.Pickup, trip.Destination);

        // One pooled run can occur in several booking projections. Its own route is authoritative.
        var projected = trips.Where(x => x.PlanningRunId.HasValue).Select(x => (x.UsingDate, x.PlanningRunId!.Value)).ToHashSet();
        var days = projected.Select(x => x.UsingDate).Distinct().ToArray();
        var plans = await db.PlanningDays.AsNoTracking().Where(x => days.Contains(x.ServiceDate)).ToListAsync(ct);
        foreach (var day in plans)
            foreach (var run in ReadRuns(day).Where(r => projected.Contains((day.ServiceDate, r.Id))))
                Count(run.VehicleId, Place(run.Pickup), Place(run.Destination));

        var routes = await db.VerifiedPlanningRoutes.AsNoTracking().Where(x => x.Active)
            .OrderBy(x => x.Pickup).ThenBy(x => x.DestinationA).ThenBy(x => x.DestinationB)
            .Select(x => new GaVerifiedRoute(x.Pickup, x.DestinationA, x.DestinationB)).ToListAsync(ct);
        return new(counts.Values.OrderBy(x => x.VehicleId).ThenBy(x => x.Pickup, StringComparer.Ordinal)
            .ThenBy(x => x.Destination, StringComparer.Ordinal).ToArray(), routes);
    }

    public async Task VerifyRouteAsync(Guid actor, GaRouteVerification command, CancellationToken ct)
    {
        await using var strategyDb = await factory.CreateDbContextAsync(ct);
        await strategyDb.Database.CreateExecutionStrategy().ExecuteAsync(async () =>
        {
            await using var db = await factory.CreateDbContextAsync(ct);
            await using var tx = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable, ct);
            await GaAssignmentService.EnsureAdminAsync(db, actor, ct);
            var pickup = Field(Place(command.Pickup), "pickup", 500);
            var a = Field(Place(command.DestinationA), "destinationA", 500);
            var b = Field(Place(command.DestinationB), "destinationB", 500);
            if (string.Equals(a, b, StringComparison.OrdinalIgnoreCase)) throw Error("destinationB", "Select two different destinations.");
            if (string.CompareOrdinal(a.ToLowerInvariant(), b.ToLowerInvariant()) > 0) (a, b) = (b, a);
            var key = Convert.ToHexString(SHA256.HashData(JsonSerializer.SerializeToUtf8Bytes(new[] { pickup.ToLowerInvariant(), a.ToLowerInvariant(), b.ToLowerInvariant() })));
            var route = await db.VerifiedPlanningRoutes.SingleOrDefaultAsync(x => x.RouteKey == key, ct);
            if (route?.Active == command.Active) return;
            if (route == null)
            {
                route = new VerifiedPlanningRoute { RouteKey = key, Pickup = pickup, DestinationA = a, DestinationB = b };
                db.VerifiedPlanningRoutes.Add(route);
            }
            route.Active = command.Active;
            db.AuditRecords.Add(new AuditRecord { Id = Guid.CreateVersion7(), TableName = "VerifiedPlanningRoutes",
                RecordId = key, Operation = command.Active ? "verify" : "deactivate", ActorAccountId = actor,
                CorrelationId = Guid.CreateVersion7(), CreatedAtUtc = clock.GetUtcNow(), NewDataJson = JsonSerializer.Serialize(route) });
            await db.SaveChangesAsync(ct);
            await tx.CommitAsync(ct);
        });
    }

    private static string Place(string? value) => string.Join(' ', (value ?? "")
        .Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries));
}

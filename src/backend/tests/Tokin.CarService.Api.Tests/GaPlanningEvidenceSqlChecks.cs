using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Infrastructure.Persistence;
using Xunit;

namespace Tokin.CarService.Api.Tests;

internal static class GaPlanningEvidenceSqlChecks
{
    internal static async Task VerifyAsync(IServiceProvider services, CarServiceDbContext db, Guid actor, Guid source)
    {
        var ct = CancellationToken.None;
        var planning = services.GetRequiredService<IGaPlanningService>();
        var fleet = services.GetRequiredService<IGaFleetService>();
        var assignment = services.GetRequiredService<IGaAssignmentService>();
        var date = new DateOnly(2025, 5, 11);
        var replay = new GaRouteVerification(" HQ  Gate ", " Bang   Na ", "Bang Phli", true);
        var reversed = new GaRouteVerification("hq gate", "bang PHLI", "Bang Na", true);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => planning.EvidenceAsync(Guid.NewGuid(), date, ct));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => planning.VerifyRouteAsync(Guid.NewGuid(), replay, ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => planning.VerifyRouteAsync(actor,
            replay with { DestinationB = "BANG Na" }, ct));
        await Task.WhenAll(planning.VerifyRouteAsync(actor, replay, ct), planning.VerifyRouteAsync(actor, reversed, ct));
        var route = Assert.Single((await planning.EvidenceAsync(actor, date, ct)).Routes);
        Assert.Equal(new GaVerifiedRoute("hq gate", "bang na", "bang phli"), new GaVerifiedRoute(
            route.Pickup.ToLowerInvariant(), route.DestinationA.ToLowerInvariant(), route.DestinationB.ToLowerInvariant()));
        await planning.VerifyRouteAsync(actor, reversed with { Active = false }, ct);
        Assert.Empty((await planning.EvidenceAsync(actor, date, ct)).Routes);
        var audit = await db.AuditRecords.AsNoTracking().Where(x => x.TableName == "VerifiedPlanningRoutes").ToListAsync(ct);
        Assert.Equal(2, audit.Count);
        Assert.All(audit, x => Assert.Equal(actor, x.ActorAccountId));
        Assert.Contains(audit, x => x.Operation == "verify" && x.CreatedAtUtc != default);
        Assert.Contains(audit, x => x.Operation == "deactivate" && x.CreatedAtUtc != default);

        async Task<TransportRequest> Booking(string number, DateOnly day)
        {
            var item = await db.TransportRequests.AsNoTracking().SingleAsync(x => x.Id == source, ct);
            item.Id = Guid.CreateVersion7();
            item.BookingNumber = number;
            item.Status = TransportRequestStatus.Approved;
            item.UsingDate = day;
            item.PassengerCount = 1;
            item.PickupLocation = "HQ  Gate";
            item.Destination = "Bang Na";
            db.TransportRequests.Add(item);
            await db.SaveChangesAsync(ct);
            return item;
        }
        var pooledA = await Booking("EVID-A", date);
        var pooledB = await Booking("EVID-B", date);
        var pooledVehicle = await fleet.SaveVehicleAsync(actor, new(null, "HIST1", "van", 10, "company", null, null, true), ct);
        var roster = await planning.ListAsync(actor, date, ct);
        var run = new GaPlanningRun(Guid.NewGuid(), pooledVehicle.Id!.Value, "10:00", "11:00", "GA   Gate", "BANG NA",
            "", "", roster.Passengers.Select(x => x.Key).ToArray());
        await planning.SaveAsync(actor, new(date, roster.Version, [run]), ct);
        var manual = await Booking("EVID-C", date);
        await assignment.AssignAsync(actor, manual.Id, new(manual.RevisionNumber, "HIST-2", "van", null, null, null), ct);
        var historicVehicle = await fleet.SaveVehicleAsync(actor, pooledVehicle with { Id = null, LicensePlate = "hist 2" }, ct);
        var future = await Booking("EVID-FUTURE", date.AddYears(10));
        await assignment.AssignAsync(actor, future.Id, new(future.RevisionNumber, null, null, null, null, null, historicVehicle.Id), ct);
        var ids = new[] { pooledA.Id, pooledB.Id, manual.Id, future.Id };
        await db.TransportRequests.Where(x => ids.Contains(x.Id)).ExecuteUpdateAsync(s =>
            s.SetProperty(x => x.Status, TransportRequestStatus.Completed), ct);
        Assert.Empty((await planning.EvidenceAsync(actor, date, ct)).History);
        var history = (await planning.EvidenceAsync(actor, date.AddYears(15), ct)).History;
        Assert.Contains(new GaPlanningHistory(pooledVehicle.Id.Value, "GA Gate", "BANG NA", 1), history);
        Assert.Contains(new GaPlanningHistory(historicVehicle.Id!.Value, "HQ Gate", "Bang Na", 1), history);
        Assert.Equal(2, history.Count(x => x.VehicleId == pooledVehicle.Id || x.VehicleId == historicVehicle.Id));
    }
}

using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Infrastructure.Persistence;
using Xunit;

namespace Tokin.CarService.Api.Tests;

internal static class GaPlanningSqlChecks
{
    internal static async Task VerifyAsync(IServiceProvider services, CarServiceDbContext db, Guid actor, Guid source)
    {
        var ct = CancellationToken.None;
        var planning = services.GetRequiredService<IGaPlanningService>();
        var fleet = services.GetRequiredService<IGaFleetService>();
        var assign = services.GetRequiredService<IGaAssignmentService>();
        var date = new DateOnly(2030, 6, 14);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => planning.ListAsync(Guid.NewGuid(), date, ct));
        async Task<TransportRequest> Booking(string number, int seats)
        {
            var row = await db.TransportRequests.AsNoTracking().SingleAsync(x => x.Id == source, ct);
            row.Id = Guid.CreateVersion7();
            row.BookingNumber = number;
            row.UsingDate = date;
            row.StartTime = new(8, 0);
            row.EndTime = new(9, 0);
            row.Status = TransportRequestStatus.Approved;
            row.PassengerCount = seats;
            db.TransportRequests.Add(row);
            await db.SaveChangesAsync(ct);
            return row;
        }
        var first = await Booking("PLAN-A", 2);
        var second = await Booking("PLAN-B", 1);
        var third = await Booking("PLAN-C", 1);
        var v = await fleet.SaveVehicleAsync(actor, new(null, "PLAN-A", "car", 2, "company", null, null, true), ct);
        var spare = await fleet.SaveVehicleAsync(actor, v with { Id = null, LicensePlate = "PLAN-B" }, ct);
        var empty = await planning.ListAsync(actor, date, ct);
        Assert.Equal(4, empty.Passengers.Count);
        var keys = empty.Passengers.Where(x => x.BookingId == first.Id).Select(x => x.Key).ToArray();
        var b = empty.Passengers.Single(x => x.BookingId == second.Id).Key;
        var c = empty.Passengers.Single(x => x.BookingId == third.Id).Key;
        var run = new GaPlanningRun(Guid.NewGuid(), v.Id!.Value, "08:00", "09:00", "Office", "Site", "", "", [keys[0], b]);
        var extra = run with { Id = Guid.NewGuid(), VehicleId = spare.Id!.Value, PassengerKeys = [keys[1]] };
        Task<GaPlanningDay> Save(int version, params GaPlanningRun[] runs) => planning.SaveAsync(actor, new(date, version, runs), ct);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Save(0, run with { PassengerKeys = [keys[0], b, c] }));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Save(0, run, extra with { PassengerKeys = [b] }));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Save(0, run, extra with { VehicleId = v.Id.Value }));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Save(0, run with { DriverName = "Driver" }, extra with { DriverName = "DRIVER" }));
        Assert.Empty((await planning.ListAsync(actor, date, ct)).Runs);
        var partial = await Save(0, run);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => fleet.SaveVehicleAsync(actor, v with { Capacity = 1 }, ct));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => fleet.SaveVehicleAsync(actor, v with { Active = false }, ct));
        Assert.Equal(1, partial.Version);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => assign.AssignAsync(actor, first.Id,
            new(first.RevisionNumber + 1, null, null, null, null, null, spare.Id), ct));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => assign.AssignAsync(actor, third.Id,
            new(third.RevisionNumber, null, null, null, null, null, v.Id), ct));
        var adjacent = extra with { VehicleId = run.VehicleId, StartTime = "09:00", EndTime = "10:00" };
        var completed = await Save(1, run, adjacent);
        Assert.Equal(2, completed.Runs.Count);
        Assert.Equal("Assigned", (await assign.DetailAsync(actor, first.Id, ct))!.Status);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Save(1, run));
        async Task<bool> Contend(GaPlanningRun candidate)
        {
            try { await Save(completed.Version, run, candidate); return true; }
            catch (GaAssignmentConflictException) { return false; }
        }
        Assert.Single(await Task.WhenAll(Contend(extra), Contend(adjacent)), x => x);
        async Task RaceFromEmpty(GaPlanningRun left, GaPlanningRun right)
        {
            var current = await planning.ListAsync(actor, date, ct);
            var reset = await Save(current.Version);
            async Task<bool> TrySave(GaPlanningRun contender)
            {
                try { await Save(reset.Version, contender); return true; }
                catch (GaAssignmentConflictException) { return false; }
            }
            Assert.Single(await Task.WhenAll(TrySave(left), TrySave(right)), x => x);
            Assert.Single((await planning.ListAsync(actor, date, ct)).Runs);
        }
        // The same passenger on distinct vehicles, then distinct passengers sharing one vehicle.
        await RaceFromEmpty(run with { PassengerKeys = [b] }, extra with { PassengerKeys = [b] });
        await RaceFromEmpty(run with { PassengerKeys = [b] }, run with { Id = Guid.NewGuid(), PassengerKeys = [c] });
        var cleared = await Save((await planning.ListAsync(actor, date, ct)).Version);
        Assert.Empty(cleared.Runs);
        Assert.Equal("Approved", (await assign.DetailAsync(actor, first.Id, ct))!.Status);
        var currentThird = await assign.DetailAsync(actor, third.Id, ct);
        var legacy = await assign.AssignAsync(actor, third.Id, new(currentThird!.RevisionNumber, null, null, null, null, null, v.Id), ct);
        Assert.Equal("Assigned", legacy!.Status);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Save(cleared.Version, run));
        Assert.Contains((await planning.ListAsync(actor, date, ct)).Busy, x => x.VehicleId == v.Id);

        var pooled = run with { VehicleId = spare.Id.Value };
        var linked = extra with { StartTime = "09:00", EndTime = "10:00" };
        var beforeProgress = await Save(cleared.Version, pooled, linked);
        await db.TransportRequests.Where(x => x.Id == second.Id).ExecuteUpdateAsync(s =>
            s.SetProperty(x => x.Status, TransportRequestStatus.Completed), ct);
        var frozen = await planning.ListAsync(actor, date, ct);
        Assert.Empty(frozen.Runs);
        Assert.Empty(frozen.Passengers);
        Assert.Equal(2, frozen.Busy.Count(x => x.VehicleId == spare.Id));
        var independent = await Booking("PLAN-D", 1);
        var day = await planning.ListAsync(actor, date, ct);
        var separate = linked with { Id = Guid.NewGuid(), StartTime = "10:00", EndTime = "11:00",
            PassengerKeys = [day.Passengers.Single(x => x.BookingId == independent.Id).Key] };
        await Save(beforeProgress.Version, separate);
        var stored = await db.PlanningDays.AsNoTracking().SingleAsync(x => x.ServiceDate == date, ct);
        Assert.Contains(pooled.Id.ToString(), stored.RunsJson, StringComparison.Ordinal);
        Assert.Contains(linked.Id.ToString(), stored.RunsJson, StringComparison.Ordinal);
        Assert.Equal("Assigned", (await assign.DetailAsync(actor, first.Id, ct))!.Status);

        var racer = await Booking("PLAN-E", 1);
        var raceDay = await planning.ListAsync(actor, date, ct);
        var raceVehicle = await fleet.SaveVehicleAsync(actor, v with { Id = null, LicensePlate = "PLAN-RACE" }, ct);
        var contender = run with { Id = Guid.NewGuid(), VehicleId = raceVehicle.Id!.Value,
            PassengerKeys = [raceDay.Passengers.Single(x => x.BookingId == racer.Id).Key] };
        async Task<bool> TryLegacy()
        {
            try { return await assign.AssignAsync(actor, racer.Id,
                new(racer.RevisionNumber, null, null, null, null, null, raceVehicle.Id), ct) != null; }
            catch (GaAssignmentConflictException) { return false; }
        }
        async Task<bool> TryPlan()
        {
            try { await Save(raceDay.Version, separate, contender); return true; }
            catch (GaAssignmentConflictException) { return false; }
        }
        Assert.Single(await Task.WhenAll(TryLegacy(), TryPlan()), x => x);
        Assert.Single(await db.TransportUnits.AsNoTracking().Where(x => x.VehicleId == raceVehicle.Id).ToListAsync(ct));
    }
}

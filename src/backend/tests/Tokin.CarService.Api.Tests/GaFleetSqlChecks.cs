using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Infrastructure.Persistence;
using Xunit;

namespace Tokin.CarService.Api.Tests;

internal static class GaFleetSqlChecks
{
    internal static async Task<GaFleetVehicle> CreateVehicleAsync(IGaFleetService fleet, Guid actor)
    {
        var ct = CancellationToken.None;
        var provider = await fleet.SaveProviderAsync(actor, new(null, "Bang Na Transport", "0812345678", true), ct);
        var value = new GaFleetVehicle(null, "AB-1234", "van", 12, "regular_hire", provider.Id, null, true);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => fleet.SaveVehicleAsync(Guid.NewGuid(), value, ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => fleet.SaveVehicleAsync(actor, value with { Capacity = 0 }, ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => fleet.SaveVehicleAsync(actor, value with { ProviderId = Guid.NewGuid() }, ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => fleet.SaveVehicleAsync(actor, value with { Ownership = "unknown" }, ct));
        var vehicle = await fleet.SaveVehicleAsync(actor, value, ct);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => fleet.SaveVehicleAsync(actor, value with { LicensePlate = " ab12 34 " }, ct));
        var directory = await fleet.ListAsync(actor, ct);
        Assert.Contains(vehicle, directory.Vehicles);
        Assert.Contains(provider, directory.Providers);
        return vehicle;
    }

    internal static async Task VerifyHistoryAsync(IGaFleetService fleet, IGaAssignmentService offsite, IGaOtAssignmentService overtime,
        CarServiceDbContext db, GaFleetVehicle vehicle, Guid actor, Guid offsiteId, Guid otId, Guid rejectedId)
    {
        var ct = CancellationToken.None;
        var historical = await db.TransportUnits.AsNoTracking().SingleAsync(x => x.LicensePlate == "CD-5678", ct);
        Assert.Null(historical.VehicleId);
        var older = new TransportUnit { Id = Guid.CreateVersion7(), TransportAssignmentId = historical.TransportAssignmentId,
            UnitCode = "old", LicensePlate = "cd 56-78", VehicleType = "Old type", CreatedAtUtc = historical.CreatedAtUtc.AddDays(-1) };
        var alias = new TransportUnit { Id = Guid.CreateVersion7(), TransportAssignmentId = historical.TransportAssignmentId,
            UnitCode = "alias", LicensePlate = "ab 1234", VehicleType = "Van", CreatedAtUtc = older.CreatedAtUtc };
        db.TransportUnits.AddRange(older, alias);
        await db.SaveChangesAsync(ct);
        var previous = Assert.Single((await fleet.ListAsync(actor, ct)).PreviousVehicles);
        Assert.Equal(new GaPreviousVehicle("CD-5678", "Car"), previous);
        var registered = await fleet.SaveVehicleAsync(actor, new(null, "cD56 78", "car", 4, "company", null, null, true), ct);
        Assert.Empty((await fleet.ListAsync(actor, ct)).PreviousVehicles);
        await fleet.SaveVehicleAsync(actor, registered with { Active = false }, ct);
        Assert.Empty((await fleet.ListAsync(actor, ct)).PreviousVehicles);
        var unchanged = await db.TransportUnits.AsNoTracking().SingleAsync(x => x.Id == historical.Id, ct);
        Assert.Null(unchanged.VehicleId);
        Assert.Equal(historical.LicensePlate, unchanged.LicensePlate);
        Assert.Equal(historical.VehicleType, unchanged.VehicleType);
        Assert.Equal(historical.UpdatedAtUtc, unchanged.UpdatedAtUtc);
        var original = await offsite.DetailAsync(actor, offsiteId, ct);
        Assert.True(original!.LineSent);
        var changed = await fleet.SaveDriverAsync(actor, new(offsiteId, null, "Replacement Driver", null), ct);
        Assert.Equal("Replacement Driver", changed.DriverName);
        Assert.False((await offsite.DetailAsync(actor, offsiteId, ct))!.LineSent);
        Assert.True((await offsite.RecordDispatchAsync(actor, offsiteId, new("sent"), ct))!.LineSent);
        Assert.Equal(2, await db.DriverDispatchEvents.CountAsync(x => x.TransportRequestId == offsiteId
            && x.Action == DriverDispatchAction.Sent, ct));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => fleet.SaveDriverAsync(actor,
            new(rejectedId, null, "Invalid", null), ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => fleet.SaveDriverAsync(actor,
            new(otId, null, "Ambiguous", null), ct));
        var copy = await db.TransportRequests.AsNoTracking().SingleAsync(x => x.Id == offsiteId, ct);
        copy.Id = Guid.CreateVersion7();
        copy.BookingNumber = "FLEET-CONFLICT";
        copy.Status = TransportRequestStatus.Approved;
        db.TransportRequests.Add(copy);
        await db.SaveChangesAsync(ct);
        var assign = new GaAssignCommand(copy.RevisionNumber, null, null, null, null, null, vehicle.Id);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => offsite.AssignAsync(actor, copy.Id, assign, ct));
        var renamed = await fleet.SaveVehicleAsync(actor, vehicle with { LicensePlate = "NEW-1234" }, ct);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => offsite.AssignAsync(actor, copy.Id, assign, ct));
        await fleet.SaveVehicleAsync(actor, renamed with { Active = false }, ct);
        Assert.Empty((await fleet.ListAsync(actor, ct)).PreviousVehicles);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => offsite.AssignAsync(actor, copy.Id, assign, ct));
        Assert.Equal("AB-1234", (await offsite.DetailAsync(actor, offsiteId, ct))!.LicensePlate);
        Assert.Equal("AB-1234", (await overtime.DetailAsync(actor, otId, ct))!.Units[0].LicensePlate);
        Assert.False(await db.TransportAssignments.AnyAsync(x => x.TransportRequestId == copy.Id, ct));
        var second = await db.TransportRequests.AsNoTracking().SingleAsync(x => x.Id == copy.Id, ct);
        second.Id = Guid.CreateVersion7();
        second.BookingNumber = "FLEET-RACE";
        db.TransportRequests.Add(second);
        await db.SaveChangesAsync(ct);
        var spare = await fleet.SaveVehicleAsync(actor, vehicle with { Id = null, LicensePlate = "SPARE-1234" }, ct);
        var raced = await Task.WhenAll(TryAssign(copy), TryAssign(second));
        Assert.Single(raced, success => success);
        Assert.Equal(1, await db.TransportUnits.CountAsync(x => x.VehicleId == spare.Id, ct));

        async Task<bool> TryAssign(TransportRequest booking)
        {
            try { return await offsite.AssignAsync(actor, booking.Id, assign with { VehicleId = spare.Id }, ct) is not null; }
            catch (GaAssignmentConflictException) { return false; }
        }

        var provider = (await fleet.ListAsync(actor, ct)).Providers.Single(x => x.Id == vehicle.ProviderId);
        await fleet.SaveProviderAsync(actor, provider with { Active = false }, ct);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => fleet.SaveVehicleAsync(actor,
            vehicle with { Id = null, LicensePlate = "FREE-456" }, ct));
    }
}


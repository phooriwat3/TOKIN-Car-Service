using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Infrastructure.Persistence;
using Xunit;

namespace Tokin.CarService.Api.Tests;

internal static class GaFleetImportSqlChecks
{
    internal static async Task VerifyAsync(IGaFleetService fleet, CarServiceDbContext db, Guid actor)
    {
        var ct = CancellationToken.None;
        var active = await fleet.SaveProviderAsync(actor, new(null, "Import provider", null, true), ct);
        var inactive = await fleet.SaveProviderAsync(actor, new(null, "Archived import provider", null, false), ct);
        var sample = new GaFleetImportRow("IMPORT-UNSAVED", "van", 8, "regular_hire", active.Id);
        Task<GaFleetImportResult> Import(params GaFleetImportRow[] rows) => fleet.ImportAsync(actor, new(rows), ct);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Import());
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Import(Enumerable.Repeat(sample, 101).ToArray()));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Import(sample, sample with { LicensePlate = "IMPORT-INACTIVE", Active = false }));
        Assert.False(await db.FleetVehicles.AnyAsync(x => x.NormalizedPlate == "IMPORTINACTIVE" || x.NormalizedPlate == "IMPORTUNSAVED", ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Import(sample, sample with { LicensePlate = "BAD", Capacity = 0 }));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Import(sample, sample with { ProviderId = inactive.Id }));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Import(sample, sample with { ProviderId = Guid.NewGuid() }));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Import(sample, sample with { LicensePlate = " import un-SAVED " }));
        var archived = await fleet.SaveVehicleAsync(actor, new(null, "Import Archive", "van", 10, "company", null, null, false), ct);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Import(sample, sample with { LicensePlate = "import-archive" }));
        Assert.False(await db.FleetVehicles.AnyAsync(x => x.NormalizedPlate == "IMPORTUNSAVED", ct));
        Assert.False((await db.FleetVehicles.AsNoTracking().SingleAsync(x => x.Id == archived.Id, ct)).Active);
        var hundred = Enumerable.Range(1, 100).Select(i => sample with { LicensePlate = $"IMPORT-BULK-{i}" }).ToArray();
        Assert.Equal(100, (await Import(hundred)).Imported);
        Assert.Equal(100, await db.FleetVehicles.CountAsync(x => x.Active && x.ProviderId == active.Id, ct));
        var gate = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        async Task<bool> Contend(string uniquePlate)
        {
            await gate.Task;
            try { await Import(sample with { LicensePlate = uniquePlate }, sample with { LicensePlate = "IMPORT-RACE" }); return true; }
            catch (GaAssignmentConflictException) { return false; }
        }
        var a = Contend("RACE-PART-A");
        var c = Contend("RACE-PART-B");
        gate.SetResult();
        Assert.Single(await Task.WhenAll(a, c), x => x);
        Assert.Equal(1, await db.FleetVehicles.CountAsync(x => x.NormalizedPlate == "IMPORTRACE", ct));
        Assert.Equal(1, await db.FleetVehicles.CountAsync(x => x.LicensePlate.StartsWith("RACE-PART-"), ct));
    }
}

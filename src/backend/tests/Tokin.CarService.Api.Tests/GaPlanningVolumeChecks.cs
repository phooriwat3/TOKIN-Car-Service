using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Infrastructure.Persistence;
using Xunit;

namespace Tokin.CarService.Api.Tests;

internal static class GaPlanningVolumeChecks
{
    internal static async Task VerifyAsync(CarServiceDbContext db, Guid source, Func<string, string, Task<HttpResponseMessage>> send)
    {
        const string route = "/api/v1/ga/planning";
        var date = new DateOnly(2031, 6, 3);
        var runs = new List<GaPlanningRun>();
        var now = DateTimeOffset.UtcNow;
        for (var i = 0; i < 85; i++)
        {
            var request = await db.TransportRequests.AsNoTracking().SingleAsync(x => x.Id == source);
            request.Id = Guid.NewGuid();
            request.BookingNumber = $"VOLUME-{i:000}";
            request.UsingDate = date;
            request.StartTime = new(8, 0);
            request.EndTime = new(9, 0);
            request.Status = TransportRequestStatus.Approved;
            request.PassengerCount = 10;
            db.TransportRequests.Add(request);
            var vehicle = new FleetVehicle
            {
                Id = Guid.NewGuid(), LicensePlate = $"VOLUME-{i:000}", NormalizedPlate = $"VOLUME{i:000}",
                VehicleType = "van", Capacity = 10, Ownership = "company", Active = true, CreatedAtUtc = now, UpdatedAtUtc = now,
            };
            db.FleetVehicles.Add(vehicle);
            runs.Add(new(Guid.NewGuid(), vehicle.Id, "08:00", "09:00", new string('P', 135), new string('D', 135), "", "",
                Enumerable.Range(0, 10).Select(seat => $"{request.Id:D}/seat-{seat}").ToArray()));
        }
        await db.SaveChangesAsync();
        var command = new GaPlanningCommand(date, 0, runs);
        var body = JsonSerializer.Serialize(command, JsonSerializerOptions.Web);
        Assert.InRange(Encoding.UTF8.GetByteCount(body), 65537, 262144);
        using var smallRoute = await send("/api/v1/ga/planning/orders", body);
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, smallRoute.StatusCode);
        using var oversized = await send(route, body.PadRight(262145));
        Assert.Equal(HttpStatusCode.RequestEntityTooLarge, oversized.StatusCode);
        using var saved = await send(route, body);
        Assert.Equal(HttpStatusCode.OK, saved.StatusCode);
        var plan = await saved.Content.ReadFromJsonAsync<GaPlanningDay>();
        Assert.Equal(850, plan!.Runs.Sum(run => run.PassengerKeys.Count));
        using var stale = await send(route, body);
        Assert.Equal(HttpStatusCode.Conflict, stale.StatusCode);
    }
}

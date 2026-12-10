using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Domain.Workflow;
using Tokin.CarService.Infrastructure.Persistence;
using Tokin.CarService.Infrastructure.Workflow;
using Xunit;

namespace Tokin.CarService.Api.Tests;

public sealed partial class PublicRequestSqlServerTests
{
    private static async Task VerifyOrdersAsync(IServiceProvider services, CarServiceDbContext db,
        WorkflowOutboxProcessor processor, RecordingNotificationSender sender, FixedTimeProvider clock, Guid actor, Guid source, Guid employee)
    {
        var ct = CancellationToken.None;
        var planning = services.GetRequiredService<IGaPlanningService>();
        var fleet = services.GetRequiredService<IGaFleetService>();
        var date = new DateOnly(2030, 7, 11);
        var provider = await fleet.SaveProviderAsync(actor, new(null, "Order provider", null, true), ct);
        var vehicles = new List<Guid>();
        var bookings = new List<Guid>();
        var person = await db.UserAccounts.AsNoTracking().SingleAsync(x => x.Id == employee, ct);
        for (var i = 0; i < 10; i++)
        {
            var vehicle = await fleet.SaveVehicleAsync(actor, new(null, $"ORDER-{i}", "van", 3, "regular_hire",
                i < 6 ? provider.Id : null, null, true), ct);
            vehicles.Add(vehicle.Id!.Value);
            var request = await db.TransportRequests.AsNoTracking().SingleAsync(x => x.Id == source, ct);
            request.Id = Guid.CreateVersion7();
            request.UsingDate = date;
            request.BookingNumber = $"ORDER-BOOK-{i}";
            request.RequesterEmail = "private@example.invalid";
            request.Purpose = "Private business purpose";
            request.Status = TransportRequestStatus.Approved;
            request.PassengerCount = i == 0 ? 3 : 2;
            request.Passengers.Add(new RequestPassenger { Id = Guid.CreateVersion7(), Name = person.FullName,
                AccountId = employee, Sequence = 0 });
            request.Passengers.Add(new RequestPassenger { Id = Guid.CreateVersion7(), Name = $"Other rider {i}", Sequence = 1 });
            db.TransportRequests.Add(request);
            bookings.Add(request.Id);
        }
        await db.SaveChangesAsync(ct);
        var roster = await planning.ListAsync(actor, date, ct);
        var runs = bookings.Select((id, i) => new GaPlanningRun(Guid.NewGuid(), vehicles[i], "08:00", "09:00", "HQ", "Bang Na", $"Driver {i}", $"08000000{i:00}",
            roster.Passengers.Where(x => x.BookingId == id).Take(2).Select(x => x.Key).ToArray())).ToArray();
        var day = await planning.SaveAsync(actor, new(date, 0, runs), ct);
        var select = new GaOrderCommand("preview", "provider", date, day.Version, runs.Take(6).Select(x => x.Id).ToArray());
        Task<GaTransportOrder> Act(GaOrderCommand cmd) => planning.OrderAsync(actor, cmd, ct);
        static GaOrderCommand Confirm(GaOrderCommand cmd, GaTransportOrder preview) =>
            cmd with { Action = "confirm", Confirmed = true, ExpectedBody = preview.Body, ExpectedRecipient = preview.Recipient };
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => planning.OrderAsync(Guid.NewGuid(), select, ct));
        var count = await db.WorkflowOutbox.CountAsync(ct);
        var preview = await Act(select);
        Assert.Equal("preview", preview.Status);
        Assert.Null(preview.Id);
        Assert.Empty(await planning.OrdersAsync(actor, date, ct));
        for (var i = 0; i < 6; i++) Assert.Contains($"ORDER-{i}", preview.Body, StringComparison.Ordinal);
        for (var i = 6; i < 10; i++) Assert.DoesNotContain($"ORDER-{i}", preview.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("Private business", preview.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("@", preview.Body, StringComparison.Ordinal);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Act(select with { RunIds = [runs[0].Id, runs[9].Id] }));
        var confirm = Confirm(select, preview);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Act(confirm with { Confirmed = false }));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Act(confirm with { ExpectedBody = "tampered" }));
        var orders = await Task.WhenAll(Act(confirm), Act(confirm with { RunIds = confirm.RunIds.Reverse().ToArray() }));
        Assert.Equal(orders[0].Id, orders[1].Id);
        Assert.Equal("prepared", orders[0].Status);
        Assert.Equal("handed_off", (await Act(confirm with { Action = "handoff", OrderId = orders[0].Id })).Status);
        Assert.Equal(count, await db.WorkflowOutbox.CountAsync(ct));
        var internalSelection = select with { RunIds = [runs[6].Id] };
        var internalPreview = await Act(internalSelection);
        Assert.Equal("Internal transport", internalPreview.Recipient);
        var internalConfirm = Confirm(internalSelection, internalPreview);
        var internalOrder = await Act(internalConfirm);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Act(internalConfirm with { Action = "handoff", OrderId = internalOrder.Id }));

        var employeeSelection = select with { Kind = "employee", RunIds = [runs[0].Id],
            PassengerKey = roster.Passengers.Single(x => x.BookingId == bookings[0] && x.Name == person.FullName).Key };
        var employeePreview = await Act(employeeSelection);
        Assert.Equal(person.FullName, employeePreview.Recipient);
        Assert.DoesNotContain("Other rider", employeePreview.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("0800000000", employeePreview.Body, StringComparison.Ordinal);
        Assert.DoesNotContain("@", employeePreview.Body, StringComparison.Ordinal);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Act(employeeSelection with {
            PassengerKey = roster.Passengers.Single(x => x.Name == "Other rider 0").Key }));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => Act(employeeSelection with { RunIds = [runs[1].Id] }));
        var employeeConfirm = Confirm(employeeSelection, employeePreview);
        var notice = await Act(employeeConfirm);
        Assert.Equal("queued", notice.Status);
        Assert.Equal(notice.Id, (await Act(employeeConfirm)).Id);
        Assert.Equal(count + 1, await db.WorkflowOutbox.CountAsync(ct));
        await db.WorkflowOutbox.Where(x => x.EventType != "transport.order.employee" && x.Status == OutboxStatus.Pending)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.AvailableAtUtc, clock.GetUtcNow().AddDays(30)), ct);
        sender.FailuresRemaining = 1;
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.Equal("retrying", (await planning.OrdersAsync(actor, date, ct)).Single(x => x.Id == notice.Id).Status);
        clock.Advance(TimeSpan.FromMinutes(3));
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.Equal(person.Email, sender.Sent[^1].RecipientEmail);
        Assert.Equal(employeePreview.Body, sender.Sent[^1].Message);
        Assert.Equal("accepted", (await planning.OrdersAsync(actor, date, ct)).Single(x => x.Id == notice.Id).Status);
        var tripAccess = services.GetRequiredService<Tokin.CarService.Infrastructure.PublicRequests.EmployeeTripAccess>();
        var docToken = sender.Sent[^1].ActionUrl!.Query.Split("token=")[1];
        var projection = System.Text.Json.JsonSerializer.Serialize(await tripAccess.ReadAsync(docToken, true, ct));
        Assert.Contains("ORDER-0", projection, StringComparison.Ordinal);
        Assert.Contains(person.FullName, projection, StringComparison.Ordinal);
        foreach (var privateValue in new[] { "Other rider", "private@example.invalid", "Private business", "0800000000" })
            Assert.DoesNotContain(privateValue, projection, StringComparison.Ordinal);
        Assert.Null(await tripAccess.ReadAsync(docToken, false, ct));
        var other = employeeSelection with { RunIds = [runs[1].Id],
            PassengerKey = roster.Passengers.Single(x => x.BookingId == bookings[1] && x.Name == person.FullName).Key };
        var second = await Act(Confirm(other, await Act(other)));
        sender.FailuresRemaining = 1;
        Assert.True(await processor.ProcessOneAsync(ct));
        await db.UserAccounts.Where(x => x.Id == employee).ExecuteUpdateAsync(s =>
            s.SetProperty(x => x.Email, "changed-inbox@example.invalid"), ct);
        Assert.Null(await tripAccess.ReadAsync(docToken, true, ct));
        var sends = sender.Sent.Count;
        clock.Advance(TimeSpan.FromMinutes(3));
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.Equal(sends, sender.Sent.Count);
        Assert.Equal("failed", (await planning.OrdersAsync(actor, date, ct)).Single(x => x.Id == second.Id).Status);
        await db.UserAccounts.Where(x => x.Id == employee).ExecuteUpdateAsync(s => s.SetProperty(x => x.Email, person.Email), ct);
        var third = employeeSelection with { RunIds = [runs[2].Id],
            PassengerKey = roster.Passengers.Single(x => x.BookingId == bookings[2] && x.Name == person.FullName).Key };
        var thirdConfirmation = Confirm(third, await Act(third));
        var obsolete = await Act(thirdConfirmation);
        await planning.SaveAsync(actor, new(date, day.Version, runs.Where(x => x.Id != runs[2].Id).ToArray()), ct);
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.Equal(sends, sender.Sent.Count);
        Assert.Null(await tripAccess.ReadAsync(docToken, true, ct));
        var history = await planning.OrdersAsync(actor, date, ct);
        Assert.Equal("failed", history.Single(x => x.Id == obsolete.Id).Status);
        Assert.Equal(preview.Body, history.Single(x => x.Id == orders[0].Id).Body);
        Assert.Equal(obsolete.Id, (await Act(thirdConfirmation)).Id);
        var amendedVersion = (await planning.ListAsync(actor, date, ct)).Version;
        var changedVehicle = (await fleet.ListAsync(actor, ct)).Vehicles.Single(v => v.Id == runs[0].VehicleId);
        var alternate = await fleet.SaveProviderAsync(actor, new(null, "Alternate provider", null, true), ct);
        await fleet.SaveVehicleAsync(actor, changedVehicle with { ProviderId = alternate.Id }, ct);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Act(select with { RunIds = [runs[0].Id], Version = amendedVersion }));
        await fleet.SaveVehicleAsync(actor, changedVehicle with { ProviderId = null }, ct);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Act(select with { RunIds = [runs[0].Id], Version = amendedVersion }));
        await fleet.SaveVehicleAsync(actor, changedVehicle, ct);
        await db.PlanningDays.Where(x => x.ServiceDate == date).ExecuteUpdateAsync(s => s.SetProperty(x => x.ProviderBindingsJson, "{}"), ct);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Act(select with { RunIds = [runs[0].Id], Version = amendedVersion }));
        Assert.Equal(actor, (await db.PlanningOrders.AsNoTracking().SingleAsync(x => x.Id == orders[0].Id, ct)).HandedOffBy);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => Act(confirm with { Action = "handoff", OrderId = orders[0].Id }));
    }
}

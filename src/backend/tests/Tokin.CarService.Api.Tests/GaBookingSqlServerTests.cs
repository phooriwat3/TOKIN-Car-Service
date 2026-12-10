using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Infrastructure.Persistence;
using Tokin.CarService.Infrastructure.PublicRequests;
using Tokin.CarService.Infrastructure.Workflow;
using Xunit;

namespace Tokin.CarService.Api.Tests;

public sealed partial class PublicRequestSqlServerTests
{
    private static async Task VerifyAssistedBookingsAsync(IServiceProvider services, CarServiceDbContext db,
        WorkflowOutboxProcessor processor, RecordingNotificationSender sender, Guid actor, Guid specialist)
    {
        var ct = CancellationToken.None;
        var bookings = services.GetRequiredService<IGaBookingService>();
        var assignments = services.GetRequiredService<IGaOtAssignmentService>();
        var approval = services.GetRequiredService<IPublicApprovalService>();
        var roster = await bookings.EmployeesAsync(actor, "Test Approver", ct);
        var employee = Assert.Single(roster);
        Assert.Equal(specialist, employee.Id);
        var foreign = await db.UserAccounts.FirstAsync(x => x.Department!.Code == "ENG", ct);
        var today = DateOnly.FromDateTime(services.GetRequiredService<TimeProvider>().GetUtcNow().DateTime);
        var command = new GaBookingCommand(Guid.NewGuid(), "outside_company", [employee.Id, actor],
            today.AddDays(2), "09:00", "11:00", "HQ", "Customer", "Customer visit", "front_area", "tiger_space");
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => bookings.CreateAsync(specialist, command, ct));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => bookings.EmployeesAsync(specialist, "", ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => bookings.CreateAsync(actor,
            command with { EmployeeIds = [employee.Id, foreign.Id] }, ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => bookings.CreateAsync(actor,
            command with { EmployeeIds = [employee.Id, employee.Id] }, ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => bookings.CreateAsync(actor,
            command with { VerificationMode = "manager_exception" }, ct));
        var inactive = new UserAccount { Id = Guid.CreateVersion7(), EmployeeId = "1234012", FullName = "Inactive GA",
            Email = "inactive-ga@example.invalid", IsActive = false, Role = UserRole.Admin, DepartmentId = foreign.DepartmentId };
        db.UserAccounts.Add(inactive);
        await db.SaveChangesAsync(ct);
        Assert.Empty(await bookings.EmployeesAsync(actor, inactive.EmployeeId, ct));
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() => bookings.CreateAsync(inactive.Id, command, ct));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => bookings.CreateAsync(actor,
            command with { EmployeeIds = [inactive.Id] }, ct));

        var submissions = await Task.WhenAll(bookings.CreateAsync(actor, command, ct), bookings.CreateAsync(actor, command, ct));
        Assert.Equal(submissions[0], submissions[1]);
        var result = submissions[0];
        Assert.Equal("pending_approval", result.Status);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => bookings.CreateAsync(actor, command with { Purpose = "Changed" }, ct));
        var request = await db.TransportRequests.AsNoTracking().Include(x => x.Passengers).SingleAsync(x => x.Id == result.Id, ct);
        Assert.Equal(actor, request.CreatedByAccountId);
        Assert.Equal(employee.Id, request.RequesterAccountId);
        Assert.Null(request.RequesterConfirmedAtUtc);
        Assert.Equal(RequestOrigin.HrDirect, request.Origin);
        Assert.Equal(2, request.Passengers.Count);
        Assert.Equal(1, await db.WorkflowOutbox.CountAsync(x => x.TransportRequestId == result.Id, ct));
        Assert.True(await processor.ProcessOneAsync(ct));
        var review = sender.Sent[^1];
        Assert.Equal("request.approval.requested", review.Event);
        var token = Regex.Match(review.ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)").Groups[1].Value;
        Assert.NotNull(await approval.ReadAsync(token, ct));

        var tiger = command with { Key = Guid.NewGuid(), RequestType = "overtime" };
        var before = await db.WorkflowOutbox.CountAsync(ct);
        var rejectedGroup = await Assert.ThrowsAsync<PublicRequestValidationException>(() => bookings.CreateAsync(actor, tiger, ct));
        Assert.Contains("employeeIds", rejectedGroup.Errors.Keys);
        Assert.Equal(before, await db.WorkflowOutbox.CountAsync(ct));
        var ot = await bookings.CreateAsync(actor, tiger with { EmployeeIds = [employee.Id] }, ct);
        Assert.Equal("pending_ot_verification", ot.Status);
        Assert.Null(await assignments.DetailAsync(actor, ot.Id, ct));
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.Equal("request.ot_verification.requested", sender.Sent[^1].Event);
        var exception = await bookings.CreateAsync(actor, command with { Key = Guid.NewGuid(), RequestType = "overtime",
            VerificationMode = "manager_exception" }, ct);
        Assert.Equal("approved", exception.Status);
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.Equal("request.ot_assignment.ready.ga", sender.Sent[^1].Event);
        var assignable = await assignments.DetailAsync(actor, exception.Id, ct);
        Assert.Equal(2, assignable!.Riders.Count);
        var rider = assignable.Riders[0];
        await db.OvertimeRiders.Where(x => x.Id == rider.Id)
            .ExecuteUpdateAsync(s => s.SetProperty(x => x.BusStop, "Bang Na stop"), ct);
        var planning = services.GetRequiredService<IGaPlanningService>();
        var rosterDay = await planning.ListAsync(actor, command.UsingDate, ct);
        Assert.Contains(rosterDay.Passengers, x => x.BookingId == exception.Id && x.Name == rider.EmployeeName &&
            x.Destination == "Bang Na stop");
        Assert.DoesNotContain(rosterDay.Passengers, x => x.BookingId == result.Id);
        var decision = await approval.DecideAsync(new(token, "approve", "Site visit approved"), ct);
        Assert.Equal("Approved", decision?.Status);
        Assert.Null(await approval.DecideAsync(new(token, "approve", "Replay"), ct));
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.True(await processor.ProcessOneAsync(ct));
        var approvedDay = await planning.ListAsync(actor, command.UsingDate, ct);
        var passengers = approvedDay.Passengers.Where(x => x.BookingId == result.Id).ToArray();
        Assert.Equal(2, passengers.Length);
        var vehicleId = await db.FleetVehicles.Where(x => x.NormalizedPlate == "PILOT100").Select(x => x.Id).SingleAsync(ct);
        var run = new GaPlanningRun(Guid.NewGuid(), vehicleId, command.StartTime!, command.EndTime!, command.PickupLocation!,
            command.Destination!, "", "", passengers.Select(x => x.Key).ToArray());
        var saved = await planning.SaveAsync(actor, new(command.UsingDate, approvedDay.Version, [.. approvedDay.Runs, run]), ct);
        var preview = new GaOrderCommand("preview", "employee", saved.ServiceDate, saved.Version, [run.Id],
            passengers.Single(x => x.Name == employee.FullName).Key);
        var notice = await planning.OrderAsync(actor, preview, ct);
        var confirm = preview with { Action = "confirm", Confirmed = true, ExpectedBody = notice.Body, ExpectedRecipient = notice.Recipient };
        var queued = await planning.OrderAsync(actor, confirm, ct);
        Assert.Equal("queued", queued.Status);
        Assert.Equal(queued.Id, (await planning.OrderAsync(actor, confirm, ct)).Id);
        Assert.True(await processor.ProcessOneAsync(ct));
        Assert.Equal("transport.order.employee", sender.Sent[^1].Event);
        Assert.Equal("approver@yageo.com", sender.Sent[^1].RecipientEmail);
        Assert.Equal(notice.Body, sender.Sent[^1].Message);
        Assert.Equal("accepted", (await planning.OrdersAsync(actor, saved.ServiceDate, ct)).Single(x => x.Id == queued.Id).Status);
        Assert.Equal(1, await db.WorkflowOutbox.CountAsync(x => x.TransportRequestId == result.Id && x.EventType == "transport.order.employee", ct));
        Assert.Contains((await bookings.ListAsync(actor, 1, ct)).Items, x => x.Id == result.Id);
        var tracking = services.GetRequiredService<EmployeeTripAccess>();
        Assert.NotNull(await tracking.RecoverSummaryAsync(specialist, result.BookingNo, ct));
        Assert.Null(await tracking.RecoverSummaryAsync(actor, result.BookingNo, ct));
        Assert.Null(await tracking.RecoverSummaryAsync(inactive.Id, result.BookingNo, ct));
        Assert.Null(await tracking.RecoverSummaryAsync(specialist, "UAT-MISSING", ct));
        await VerifyBookingQueueVolumeAsync(bookings, db, actor, specialist, today.AddDays(35), ct);
    }

    private static async Task VerifyBookingQueueVolumeAsync(IGaBookingService bookings, CarServiceDbContext db,
        Guid actor, Guid employee, DateOnly serviceDate, CancellationToken ct)
    {
        const int volume = 1200;
        var department = await db.UserAccounts.Where(x => x.Id == employee).Select(x => x.DepartmentId).SingleAsync(ct)
            ?? throw new InvalidOperationException("The synthetic employee must have a department.");
        db.TransportRequests.AddRange(Enumerable.Range(1, volume).Select(i => new TransportRequest
        {
            Id = Guid.CreateVersion7(),
            BookingNumber = $"UAT-QUEUE-{i:D4}",
            RequesterAccountId = employee,
            DepartmentId = department,
            RequesterName = "UAT logistics employee",
            RequesterEmail = "uat-logistics@example.invalid",
            RequesterDepartmentName = "Logistics",
            RequestType = TransportRequestType.OutsideCompany,
            Status = i < 8 ? TransportRequestStatus.Approved : TransportRequestStatus.Completed,
            UsingDate = serviceDate,
            StartTime = new TimeOnly(8, 30),
            EndTime = new TimeOnly(10, 0),
            PickupLocation = "UAT main office",
            Destination = "UAT distribution centre",
            Purpose = "Synthetic queue volume check",
            PassengerCount = 1
        }));
        await db.SaveChangesAsync(ct);
        var filters = new GaBookingQuery(UsingDate: serviceDate, Search: "DISTRIBUTION", RequestType: "outside_company");
        var first = await bookings.ListAsync(actor, filters, ct);
        var last = await bookings.ListAsync(actor, filters with { Page = 48 }, ct);
        Assert.Equal(volume, first.Total);
        Assert.Equal(25, first.Items.Count);
        Assert.Equal(25, last.Items.Count);
        Assert.All(first.Items.Take(7), item => Assert.Equal("approved", item.Status));
        Assert.Empty(first.Items.Select(item => item.Id).Intersect(last.Items.Select(item => item.Id)));
        var exact = await bookings.ListAsync(actor, filters with { Search = "uat-queue-1200", Status = "completed" }, ct);
        Assert.Equal("UAT-QUEUE-1200", Assert.Single(exact.Items).BookingNo);
    }
}

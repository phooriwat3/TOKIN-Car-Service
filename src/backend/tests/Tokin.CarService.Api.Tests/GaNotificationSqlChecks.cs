using System.Net;
using System.Text.Json;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Domain.Workflow;
using Tokin.CarService.Infrastructure.Persistence;
using Xunit;

namespace Tokin.CarService.Api.Tests;

internal static class GaNotificationSqlChecks
{
    public static async Task VerifyAsync(CarServiceDbContext db, Guid bookingId,
        Func<string, HttpMethod, string, string?, Task<HttpResponseMessage>> send)
    {
        const string inbox = "/api/v1/ga/notifications";
        const string admin = "ga.admin@yageo.com";
        const string other = "other.ga@example.test";
        db.UserAccounts.Add(new UserAccount
        {
            Id = Guid.CreateVersion7(),
            EmployeeId = "INBOX-GA",
            Email = other,
            FullName = "Second GA",
            Role = UserRole.Admin,
        });
        var rejected = await FixtureBookingAsync("INBOX-REJECTED", TransportRequestStatus.Rejected, TransportRequestType.OutsideCompany);
        var pending = await FixtureBookingAsync("INBOX-PENDING", TransportRequestStatus.PendingOtVerification, TransportRequestType.Overtime);
        var exception = await FixtureBookingAsync("INBOX-EXCEPTION", TransportRequestStatus.Approved, TransportRequestType.Overtime);
        var cases = new[]
        {
            (rejected, "request.approval.decided.ga"), (pending, "request.ot_verification.requested"),
            (exception, "request.ot_assignment.ready.ga"), (exception, "admin.request_ready"), (exception, "admin.workflow_exception"),
        };
        var fixtures = Enumerable.Range(0, 25).Select(i => new WorkflowOutboxMessage
        {
            Id = Guid.CreateVersion7(),
            TransportRequestId = cases[i % cases.Length].Item1.Id,
            EventType = cases[i % cases.Length].Item2,
            DeduplicationKey = $"inbox-test:{i}",
            Status = OutboxStatus.Delivered,
            AvailableAtUtc = DateTimeOffset.UtcNow,
            CreatedAtUtc = DateTimeOffset.UtcNow,
        }).ToArray();
        db.WorkflowOutbox.AddRange(fixtures);
        await db.SaveChangesAsync();
        var outboxCount = await db.WorkflowOutbox.CountAsync();
        var deliveries = await db.WorkflowDeliveries.CountAsync();
        using var denied = await send("approver@yageo.com", HttpMethod.Get, inbox, null);
        Assert.Equal(HttpStatusCode.Forbidden, denied.StatusCode);
        using var invalid = await send(admin, HttpMethod.Get, inbox + "?page=-1", null);
        Assert.Equal(HttpStatusCode.BadRequest, invalid.StatusCode);
        var page = await ReadAsync(admin, "?page=0");
        Assert.Equal(25, page.GetProperty("items").GetArrayLength());
        foreach (var (fixture, eventType) in cases)
        {
            Assert.Contains(page.GetProperty("items").EnumerateArray(), x =>
                x.GetProperty("event_type").GetString() == eventType && x.GetProperty("booking_id").GetGuid() == fixture.Id);
            var linked = await ReadAsync(admin, $"/bookings/{fixture.Id:D}");
            Assert.Equal(fixture.BookingNumber, linked.GetProperty("bookingNumber").GetString());
            Assert.Equal(fixture.Status.ToString(), linked.GetProperty("status").GetString());
        }
        var next = await ReadAsync(admin, "?page=1");
        Assert.Contains(next.GetProperty("items").EnumerateArray(), x =>
            x.GetProperty("event_type").GetString() == "request.approval.decided.ga");
        var total = page.GetProperty("total").GetInt32();
        Assert.Equal(total, page.GetProperty("unread").GetInt32());
        var id = page.GetProperty("items")[0].GetProperty("id").GetGuid();
        var path = $"{inbox}/{id:D}/read";
        var reads = await Task.WhenAll(send(admin, HttpMethod.Post, path, """{"read":true}"""),
            send(admin, HttpMethod.Post, path, """{"read":true}"""));
        foreach (var response in reads)
        {
            using (response) Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        }
        Assert.Equal(1, await db.GaNotificationReads.CountAsync(x => x.OutboxMessageId == id));
        Assert.Equal(total - 1, (await ReadAsync(admin, "")).GetProperty("unread").GetInt32());
        Assert.Equal(total, (await ReadAsync(other, "")).GetProperty("unread").GetInt32());
        using var clear = await send(admin, HttpMethod.Post, path, """{"read":false}""");
        Assert.Equal(HttpStatusCode.OK, clear.StatusCode);
        Assert.Equal(total, (await ReadAsync(admin, "")).GetProperty("unread").GetInt32());
        var excluded = await db.WorkflowOutbox.Where(x => x.EventType == "request.confirmation.requested").Select(x => x.Id).FirstAsync();
        using var excludedRead = await send(admin, HttpMethod.Post, $"{inbox}/{excluded:D}/read", """{"read":true}""");
        Assert.Equal(HttpStatusCode.NotFound, excludedRead.StatusCode);
        var booking = await ReadAsync(admin, $"/bookings/{bookingId:D}");
        Assert.Equal(await db.TransportRequests.Where(b => b.Id == bookingId).Select(b => b.BookingNumber).SingleAsync(),
            booking.GetProperty("bookingNumber").GetString());
        Assert.Equal(outboxCount, await db.WorkflowOutbox.CountAsync());
        Assert.Equal(deliveries, await db.WorkflowDeliveries.CountAsync());
        await db.WorkflowOutbox.Where(x => x.DeduplicationKey.StartsWith("inbox-test:")).ExecuteDeleteAsync();
        await db.TransportRequests.Where(x => x.Id == rejected.Id || x.Id == pending.Id || x.Id == exception.Id).ExecuteDeleteAsync();

        async Task<TransportRequest> FixtureBookingAsync(string number, TransportRequestStatus status, TransportRequestType type)
        {
            var copy = await db.TransportRequests.AsNoTracking().SingleAsync(x => x.Id == bookingId);
            copy.Id = Guid.CreateVersion7();
            copy.BookingNumber = number;
            copy.Status = status;
            copy.RequestType = type;
            db.TransportRequests.Add(copy);
            return copy;
        }

        async Task<JsonElement> ReadAsync(string actor, string suffix)
        {
            using var response = await send(actor, HttpMethod.Get, inbox + suffix, null);
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync());
            return json.RootElement.Clone();
        }
    }
}

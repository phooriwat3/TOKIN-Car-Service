using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Domain.Workflow;
using Tokin.CarService.Infrastructure.Persistence;

namespace Tokin.CarService.Api.Ga;

internal static class GaNotificationEndpoints
{
    // These are the original GA-directed deliveries. Reading the inbox never creates an outbox message.
    private static readonly string[] AudienceEvents =
    [
        "request.approval.decided.ga", "request.ot_verification.requested", "request.ot_assignment.ready.ga",
        "admin.request_ready", "admin.workflow_exception",
    ];

    private static IQueryable<WorkflowOutboxMessage> History(CarServiceDbContext db) =>
        db.WorkflowOutbox.AsNoTracking().Where(x => x.TransportRequestId != null && AudienceEvents.Contains(x.EventType));

    public static void MapGaNotifications(this IEndpointRouteBuilder endpoints)
    {
        var group = endpoints.MapGroup("/api/v1/ga/notifications");
        group.MapGet("", ListAsync).RequireRateLimiting("public-reference-read");
        group.MapPost("/{id:guid}/read", SetReadAsync).RequireRateLimiting("public-request-submit");
        group.MapGet("/bookings/{id:guid}", BookingAsync).RequireRateLimiting("public-reference-read");
    }

    private static async Task<IResult> ListAsync(int? page, HttpContext context,
        [FromServices] IDbContextFactory<CarServiceDbContext> factory, CancellationToken cancellationToken)
    {
        if (page is < 0 or > int.MaxValue / 25) return Results.BadRequest();
        var admin = (Guid)context.Items[GaGatewayMiddleware.ActorKey]!;
        await using var db = await factory.CreateDbContextAsync(cancellationToken);
        var rows = from e in History(db)
                   join r in db.GaNotificationReads.Where(x => x.AdminId == admin)
                       on e.Id equals r.OutboxMessageId into receipts
                   from r in receipts.DefaultIfEmpty()
                   select new
                   {
                       e.Id,
                       BookingId = e.TransportRequestId,
                       e.TransportRequest!.BookingNumber,
                       e.EventType,
                       e.CreatedAtUtc,
                       e.Status,
                       ReadAt = (DateTimeOffset?)r.ReadAtUtc,
                   };
        var counts = await rows.GroupBy(_ => 1).Select(g => new
        {
            Total = g.Count(),
            Unread = g.Count(x => x.ReadAt == null),
        }).SingleOrDefaultAsync(cancellationToken);
        var items = await rows.OrderByDescending(x => x.CreatedAtUtc).ThenByDescending(x => x.Id)
            .Skip((page ?? 0) * 25).Take(25).ToArrayAsync(cancellationToken);
        return Results.Ok(new
        {
            total = counts?.Total ?? 0,
            unread = counts?.Unread ?? 0,
            items = items.Select(x => new
            {
                id = x.Id,
                booking_id = x.BookingId,
                booking_no = x.BookingNumber,
                event_type = x.EventType,
                created_at = x.CreatedAtUtc,
                read_at = x.ReadAt,
                delivery_status = x.Status == OutboxStatus.DeadLetter ? "dead_letter" : x.Status.ToString().ToLowerInvariant(),
            }),
        });
    }

    internal sealed record ReadChange(bool? Read);

    private static async Task<IResult> SetReadAsync(Guid id, ReadChange change, HttpContext context,
        [FromServices] IDbContextFactory<CarServiceDbContext> factory, CancellationToken cancellationToken)
    {
        if (change.Read == null) return Results.BadRequest();
        var admin = (Guid)context.Items[GaGatewayMiddleware.ActorKey]!;
        await using var db = await factory.CreateDbContextAsync(cancellationToken);
        if (!await History(db).AnyAsync(x => x.Id == id, cancellationToken)) return Results.NotFound();
        if (change.Read.Value)
        {
            // A range lock on the composite primary key makes concurrent retries a single receipt.
            await db.Database.ExecuteSqlInterpolatedAsync($"""
                INSERT INTO workflow.GaNotificationReads (AdminId, OutboxMessageId)
                SELECT {admin}, {id} WHERE NOT EXISTS (
                    SELECT 1 FROM workflow.GaNotificationReads WITH (UPDLOCK, HOLDLOCK)
                    WHERE AdminId = {admin} AND OutboxMessageId = {id})
                """, cancellationToken);
        }
        else
        {
            await db.GaNotificationReads.Where(x => x.AdminId == admin && x.OutboxMessageId == id)
                .ExecuteDeleteAsync(cancellationToken);
        }
        return Results.Ok(new { read = change.Read.Value });
    }

    private static async Task<IResult> BookingAsync(Guid id, [FromServices] IDbContextFactory<CarServiceDbContext> factory,
        CancellationToken cancellationToken)
    {
        await using var db = await factory.CreateDbContextAsync(cancellationToken);
        var history = History(db);
        var booking = await db.TransportRequests.AsNoTracking()
            .Where(b => b.Id == id && history.Any(e => e.TransportRequestId == b.Id))
            .Select(b => new { b.BookingNumber, b.RequesterName, b.UsingDate, b.PickupLocation, b.Destination, Status = b.Status.ToString() })
            .SingleOrDefaultAsync(cancellationToken);
        return booking == null ? Results.NotFound() : Results.Ok(booking);
    }
}

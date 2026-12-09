using Microsoft.AspNetCore.Mvc;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;

namespace Tokin.CarService.Api.Ga;

internal static class GaPlanningEndpoints
{
    internal static void MapPlanning(this RouteGroupBuilder ga)
    {
        var planning = ga.MapGroup("/planning");
        planning.AddEndpointFilter(async (context, next) =>
        {
            try { return await next(context); }
            catch (PublicRequestValidationException ex) { return Results.ValidationProblem(ex.Errors); }
            catch (GaAssignmentConflictException ex) { return Results.Conflict(new { error = ex.Message }); }
        });
        planning.MapGet("/orders", (DateOnly date, HttpContext context, [FromServices] IGaPlanningService service, CancellationToken ct) =>
            service.OrdersAsync((Guid)context.Items[GaGatewayMiddleware.ActorKey]!, date, ct)).RequireRateLimiting("public-reference-read");
        planning.MapPost("/orders", (GaOrderCommand command, HttpContext context, [FromServices] IGaPlanningService service, CancellationToken ct) =>
            service.OrderAsync((Guid)context.Items[GaGatewayMiddleware.ActorKey]!, command, ct)).RequireRateLimiting("public-request-submit");
        planning.MapGet("/evidence", (DateOnly date, HttpContext context, [FromServices] IGaPlanningService service, CancellationToken ct) =>
            service.EvidenceAsync((Guid)context.Items[GaGatewayMiddleware.ActorKey]!, date, ct)).RequireRateLimiting("public-reference-read");
        planning.MapPost("/routes", async (GaRouteVerification command, HttpContext context, [FromServices] IGaPlanningService service, CancellationToken ct) =>
        {
            await service.VerifyRouteAsync((Guid)context.Items[GaGatewayMiddleware.ActorKey]!, command, ct);
            return Results.Ok(new { });
        }).RequireRateLimiting("public-request-submit");
        planning.MapGet("", (DateOnly date, HttpContext context, [FromServices] IGaPlanningService service, CancellationToken ct) =>
            service.ListAsync((Guid)context.Items[GaGatewayMiddleware.ActorKey]!, date, ct)).RequireRateLimiting("public-reference-read");
        planning.MapPost("", (GaPlanningCommand command, HttpContext context, [FromServices] IGaPlanningService service, CancellationToken ct) =>
            service.SaveAsync((Guid)context.Items[GaGatewayMiddleware.ActorKey]!, command, ct)).RequireRateLimiting("public-request-submit");
    }
}

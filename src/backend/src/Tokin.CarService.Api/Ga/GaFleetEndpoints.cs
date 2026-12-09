using Microsoft.AspNetCore.Mvc;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;

namespace Tokin.CarService.Api.Ga;

internal static class GaFleetEndpoints
{
    internal static void MapFleet(this RouteGroupBuilder ga)
    {
        var fleet = ga.MapGroup("/fleet");
        fleet.AddEndpointFilter(async (context, next) =>
        {
            try { return await next(context); }
            catch (PublicRequestValidationException ex) { return Results.ValidationProblem(ex.Errors); }
            catch (GaAssignmentConflictException ex) { return Results.Conflict(new { error = ex.Message }); }
        });
        fleet.MapGet("", (HttpContext context, [FromServices] IGaFleetService service, CancellationToken ct) =>
            service.ListAsync(Actor(context), ct)).RequireRateLimiting("public-reference-read");
        fleet.MapPost("/vehicles", (GaFleetVehicle body, HttpContext context, [FromServices] IGaFleetService service, CancellationToken ct) =>
            service.SaveVehicleAsync(Actor(context), body, ct)).RequireRateLimiting("public-request-submit");
        fleet.MapPost("/providers", (GaFleetProvider body, HttpContext context, [FromServices] IGaFleetService service, CancellationToken ct) =>
            service.SaveProviderAsync(Actor(context), body, ct)).RequireRateLimiting("public-request-submit");
        fleet.MapPost("/trip-driver", (GaTripDriver body, HttpContext context, [FromServices] IGaFleetService service, CancellationToken ct) =>
            service.SaveDriverAsync(Actor(context), body, ct)).RequireRateLimiting("public-request-submit");
    }

    private static Guid Actor(HttpContext context) => (Guid)context.Items[GaGatewayMiddleware.ActorKey]!;
}


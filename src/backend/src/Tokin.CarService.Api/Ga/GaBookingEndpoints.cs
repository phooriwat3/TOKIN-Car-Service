using Microsoft.AspNetCore.Mvc;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.PublicRequests;

namespace Tokin.CarService.Api.Ga;

internal static class GaBookingEndpoints
{
    public static void MapBookings(this RouteGroupBuilder group)
    {
        group.MapGet("/booking-employees", async (string? q, HttpContext context, [FromServices] IGaBookingService service,
            CancellationToken ct) => q?.Length > 160 ? Results.BadRequest() : Results.Ok(await service.EmployeesAsync(Actor(context), q, ct)))
            .RequireRateLimiting("public-reference-read");
        group.MapGet("/bookings", async (int? page, string? search, string? status, DateOnly? usingDate,
            string? requestType, string? sort, HttpContext context, [FromServices] IGaBookingService service,
            CancellationToken ct) =>
            {
                if (page is < 1 or > 10000 || search?.Length > 100 || status?.Length > 40
                    || requestType is not (null or "outside_company" or "overtime")
                    || sort is not (null or "priority" or "earliest" or "latest"))
                    return Results.BadRequest();
                return Results.Ok(await service.ListAsync(Actor(context),
                    new GaBookingQuery(page ?? 1, search, status, usingDate, requestType, sort), ct));
            })
            .RequireRateLimiting("public-reference-read");
        group.MapPost("/bookings", CreateAsync).RequireRateLimiting("public-request-submit");
    }

    private static Guid Actor(HttpContext context) => (Guid)context.Items[GaGatewayMiddleware.ActorKey]!;

    private static async Task<IResult> CreateAsync(GaBookingCommand command, HttpContext context,
        [FromServices] IGaBookingService service, CancellationToken ct)
    {
        try
        {
            return Results.Json(await service.CreateAsync(Actor(context), command, ct), statusCode: StatusCodes.Status201Created);
        }
        catch (PublicRequestValidationException exception) { return Results.ValidationProblem(exception.Errors); }
        catch (GaAssignmentConflictException exception)
        {
            return Results.Problem(statusCode: StatusCodes.Status409Conflict, title: "Booking conflict", detail: exception.Message);
        }
    }
}

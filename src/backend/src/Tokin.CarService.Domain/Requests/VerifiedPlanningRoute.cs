namespace Tokin.CarService.Domain.Requests;

public sealed class VerifiedPlanningRoute
{
    public string RouteKey { get; set; } = string.Empty;
    public string Pickup { get; set; } = string.Empty;
    public string DestinationA { get; set; } = string.Empty;
    public string DestinationB { get; set; } = string.Empty;
    public bool Active { get; set; }
}

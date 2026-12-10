namespace Tokin.CarService.Domain.Requests;

public sealed class PlanningDay
{
    public DateOnly ServiceDate { get; set; }
    public int Version { get; set; }
    public string ProviderBindingsJson { get; set; } = "{}";
    public string RunsJson { get; set; } = "[]";
    public Guid UpdatedBy { get; set; }
    public DateTimeOffset UpdatedAtUtc { get; set; }
}

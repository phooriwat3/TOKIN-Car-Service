using Tokin.CarService.Domain.Workflow;

namespace Tokin.CarService.Domain.Requests;

public sealed class PlanningOrder
{
    public Guid Id { get; set; }
    public DateOnly ServiceDate { get; set; }
    public int Version { get; set; }
    public string SelectionHash { get; set; } = string.Empty;
    public string Kind { get; set; } = string.Empty;
    public string Recipient { get; set; } = string.Empty;
    public Guid? RecipientAccountId { get; set; }
    public string? RecipientInboxHash { get; set; }
    public Guid? ProviderId { get; set; }
    public string? PassengerKey { get; set; }
    public string RunIdsJson { get; set; } = "[]";
    public string Body { get; set; } = string.Empty;
    public Guid CreatedBy { get; set; }
    public DateTimeOffset CreatedAt { get; set; }
    public Guid? HandedOffBy { get; set; }
    public DateTimeOffset? HandedOffAt { get; set; }
    public Guid? OutboxId { get; set; }
    public WorkflowOutboxMessage? Outbox { get; set; }
}

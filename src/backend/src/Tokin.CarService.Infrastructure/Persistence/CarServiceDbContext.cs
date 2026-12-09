using Microsoft.EntityFrameworkCore;
using Tokin.CarService.Domain.Audit;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Domain.Security;
using Tokin.CarService.Domain.Workflow;

namespace Tokin.CarService.Infrastructure.Persistence;

public sealed class CarServiceDbContext(DbContextOptions<CarServiceDbContext> options)
    : DbContext(options)
{
    public DbSet<VerifiedPlanningRoute> VerifiedPlanningRoutes => Set<VerifiedPlanningRoute>();
    public DbSet<PlanningOrder> PlanningOrders => Set<PlanningOrder>();
    public DbSet<PlanningDay> PlanningDays => Set<PlanningDay>();
    public DbSet<Department> Departments => Set<Department>();
    public DbSet<UserAccount> UserAccounts => Set<UserAccount>();
    public DbSet<DepartmentApprover> DepartmentApprovers => Set<DepartmentApprover>();
    public DbSet<EmployeeDirectoryEntry> EmployeeDirectory => Set<EmployeeDirectoryEntry>();
    public DbSet<TransportRequest> TransportRequests => Set<TransportRequest>();
    public DbSet<RequestPassenger> RequestPassengers => Set<RequestPassenger>();
    public DbSet<OvertimeRider> OvertimeRiders => Set<OvertimeRider>();
    public DbSet<ApprovalRecord> ApprovalRecords => Set<ApprovalRecord>();
    public DbSet<RequestRevision> RequestRevisions => Set<RequestRevision>();
    public DbSet<BookingYearCounter> BookingYearCounters => Set<BookingYearCounter>();
    public DbSet<TransportAssignment> TransportAssignments => Set<TransportAssignment>();
    public DbSet<FleetVehicle> FleetVehicles => Set<FleetVehicle>();
    public DbSet<FleetProvider> FleetProviders => Set<FleetProvider>();
    public DbSet<TransportUnit> TransportUnits => Set<TransportUnit>();
    public DbSet<TransportUnitRider> TransportUnitRiders => Set<TransportUnitRider>();
    public DbSet<DriverDispatchEvent> DriverDispatchEvents => Set<DriverDispatchEvent>();
    public DbSet<RequestAccessToken> RequestAccessTokens => Set<RequestAccessToken>();
    public DbSet<ApiIdempotencyRecord> ApiIdempotencyRecords => Set<ApiIdempotencyRecord>();
    public DbSet<PublicRequestAttempt> PublicRequestAttempts => Set<PublicRequestAttempt>();
    public DbSet<WorkflowOutboxMessage> WorkflowOutbox => Set<WorkflowOutboxMessage>();
    public DbSet<WorkflowDelivery> WorkflowDeliveries => Set<WorkflowDelivery>();
    public DbSet<GaNotificationRead> GaNotificationReads => Set<GaNotificationRead>();
    public DbSet<AuditRecord> AuditRecords => Set<AuditRecord>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        ArgumentNullException.ThrowIfNull(modelBuilder);

        ModelConfiguration.ConfigureReferenceData(modelBuilder);
        ModelConfiguration.ConfigureRequests(modelBuilder);
        modelBuilder.Entity<VerifiedPlanningRoute>(route =>
        {
            route.ToTable("VerifiedPlanningRoutes", "transport");
            route.HasKey(x => x.RouteKey);
            route.Property(x => x.RouteKey).HasMaxLength(64).IsUnicode(false);
            route.Property(x => x.Pickup).HasMaxLength(500);
            route.Property(x => x.DestinationA).HasMaxLength(500);
            route.Property(x => x.DestinationB).HasMaxLength(500);
        });
        modelBuilder.Entity<PlanningOrder>(order =>
        {
            order.ToTable("PlanningOrders", "transport");
            order.HasKey(x => x.Id);
            order.Property(x => x.SelectionHash).HasMaxLength(64).IsUnicode(false);
            order.Property(x => x.RecipientInboxHash).HasMaxLength(64).IsUnicode(false);
            order.Property(x => x.Kind).HasMaxLength(12);
            order.Property(x => x.PassengerKey).HasMaxLength(100);
            order.HasIndex(x => new { x.ServiceDate, x.Version, x.SelectionHash }).IsUnique();
            order.HasOne(x => x.Outbox).WithMany().HasForeignKey(x => x.OutboxId).OnDelete(DeleteBehavior.Restrict);
        });
        modelBuilder.Entity<PlanningDay>(day =>
        {
            day.ToTable("PlanningDays", "transport", t => t.HasCheckConstraint("CK_PlanningDays_RunsJson", "ISJSON([RunsJson]) = 1"));
            day.HasKey(x => x.ServiceDate);
            day.Property(x => x.ProviderBindingsJson).HasDefaultValue("{}");
            day.Property(x => x.Version).IsConcurrencyToken();
        });
        ModelConfiguration.ConfigureAssignments(modelBuilder);
        ModelConfiguration.ConfigureSecurity(modelBuilder);
        ModelConfiguration.ConfigureWorkflowAndAudit(modelBuilder);
    }
}

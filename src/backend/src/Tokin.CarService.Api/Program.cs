using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Tokin.CarService.Api.Health;
using Tokin.CarService.Api.Ga;
using Tokin.CarService.Api.PublicRequests;
using Tokin.CarService.Api.ReferenceData;
using Tokin.CarService.Api.Workflow;
using Tokin.CarService.Application;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Infrastructure;
using Tokin.CarService.Infrastructure.ReferenceData;
using Tokin.CarService.Infrastructure.Workflow;

var builder = WebApplication.CreateBuilder(args);

builder.Configuration.AddJsonFile(
    "appsettings.Local.json",
    optional: true,
    reloadOnChange: false);

builder.Services
    .AddApplication()
    .AddInfrastructure(builder.Configuration, requireProtectedKeyRing: !builder.Environment.IsDevelopment());
var deliveryEndpoint = builder.Configuration["WorkflowDelivery:TeamsEndpointUrl"];
var deliveryBaseUrl = builder.Configuration["WorkflowDelivery:AppBaseUrl"];
var deliverySecret = builder.Configuration["WorkflowDelivery:SharedSecret"];
var gaNotificationEmail = builder.Configuration["WorkflowDelivery:GaNotificationEmail"];
var deliveryConfigured = Uri.TryCreate(deliveryEndpoint, UriKind.Absolute, out var endpointUri)
    && endpointUri.Scheme == Uri.UriSchemeHttps
    && endpointUri.UserInfo.Length == 0
    && endpointUri.Fragment.Length == 0
    && Uri.TryCreate(deliveryBaseUrl, UriKind.Absolute, out var baseUri)
    && baseUri.Scheme == Uri.UriSchemeHttps
    && baseUri.UserInfo.Length == 0
    && baseUri.Query.Length == 0
    && baseUri.Fragment.Length == 0
    && baseUri.AbsolutePath == "/"
    && !string.IsNullOrWhiteSpace(deliverySecret)
    && deliverySecret.Length >= 32
    && !string.IsNullOrWhiteSpace(gaNotificationEmail)
    && gaNotificationEmail.Contains('@', StringComparison.Ordinal)
    && !gaNotificationEmail.Any(char.IsWhiteSpace);
var deliveryPartiallyConfigured = !string.IsNullOrWhiteSpace(deliveryEndpoint)
    || !string.IsNullOrWhiteSpace(deliveryBaseUrl)
    || !string.IsNullOrWhiteSpace(deliverySecret)
    || !string.IsNullOrWhiteSpace(gaNotificationEmail);
if ((!builder.Environment.IsDevelopment() || deliveryPartiallyConfigured) && !deliveryConfigured)
{
    throw new InvalidOperationException("Hosted workflow delivery requires a Teams HTTPS endpoint, HTTPS app base URL, a shared secret of at least 32 characters, and a GA Teams account.");
}
if (deliveryConfigured)
{
    builder.Services.AddWorkflowDelivery();
    builder.Services.AddHostedService<WorkflowDeliveryHostedService>();
}
builder.Services.AddProblemDetails();
builder.Services.AddSingleton(new CompanyDirectoryTransport(new HttpClient(new HttpClientHandler { AllowAutoRedirect = false }) { Timeout = TimeSpan.FromSeconds(10) }));
builder.Services.Configure<PublicRequestOptions>(
    builder.Configuration.GetSection(PublicRequestOptions.SectionName));
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("public-request-submit", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 20,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true,
            }));
    options.AddPolicy("public-reference-read", context =>
        RateLimitPartition.GetFixedWindowLimiter(
            context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
            _ => new FixedWindowRateLimiterOptions
            {
                PermitLimit = 60,
                Window = TimeSpan.FromMinutes(1),
                QueueLimit = 0,
                AutoReplenishment = true,
            }));
});

var app = builder.Build();

if (app.Environment.IsDevelopment()
    && app.Configuration.GetValue<bool>("DevelopmentData:SeedReferenceData"))
{
    await app.Services.SeedDevelopmentReferenceDataAsync();
}

app.UseExceptionHandler();
app.Use(async (context, next) =>
{
    context.Response.Headers.XContentTypeOptions = "nosniff";
    context.Response.Headers["Referrer-Policy"] = "no-referrer";
    await next(context);
});
app.UseRateLimiter();
app.UseWhen(context => context.Request.Path.StartsWithSegments("/api/v1/ga")
    || context.Request.Path == "/api/v1/employee/tracking-recovery",
    branch => branch.UseMiddleware<GaGatewayMiddleware>());

app.MapGet("/api/health", () => Results.Ok(HealthResponse.Create()))
    .WithName("GetHealth")
    .AllowAnonymous();
app.MapPublicRequestEndpoints();
app.MapPublicApprovalEndpoints();
app.MapPublicRequestChangeEndpoints();
app.MapGaAssignmentEndpoints();
app.MapGaOtAssignmentEndpoints();
app.MapGaNotifications();
app.MapPublicReferenceDataEndpoints();
app.MapCompanyDirectory();

app.Run();

public partial class Program;

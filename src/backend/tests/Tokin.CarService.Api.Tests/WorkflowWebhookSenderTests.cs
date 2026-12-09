using System.Net;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Tokin.CarService.Infrastructure.Workflow;
using Xunit;

namespace Tokin.CarService.Api.Tests;

public sealed class WorkflowWebhookSenderTests
{
    [Fact]
    public async Task SendsATeamsCardWithSecretAndDeduplicationKey()
    {
        var handler = new RecordingHandler();
        using var client = new HttpClient(handler);
        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["WorkflowDelivery:TeamsEndpointUrl"] = "https://teams.example.invalid/trigger",
                ["WorkflowDelivery:EndpointUrl"] = "https://email.example.invalid/trigger",
                ["WorkflowDelivery:SharedSecret"] = "disposable-teams-test-secret-value",
            })
            .Build();
        var sender = new WebhookNotificationSender(client, configuration);

        var result = await sender.SendAsync(new WorkflowNotification(
            "request-confirmation:sample:1",
            "request.confirmation.requested",
            "employee@example.invalid",
            "Confirm request",
            "Test message",
            new Uri("https://transport.example.invalid/request/confirm"),
            "Confirm request"), CancellationToken.None);

        Assert.True(result.Delivered);
        Assert.Equal(202, result.HttpStatus);
        Assert.Equal("disposable-teams-test-secret-value", handler.SharedSecret);
        Assert.Equal("request-confirmation:sample:1", handler.IdempotencyKey);
        Assert.Equal("teams.example.invalid", handler.Endpoint?.Host);
        using var body = JsonDocument.Parse(handler.Body!);
        Assert.Equal("teams", body.RootElement.GetProperty("channel").GetString());
        Assert.Equal("request.confirmation.requested", body.RootElement.GetProperty("event").GetString());
        Assert.Equal("employee@example.invalid",
            body.RootElement.GetProperty("recipient").GetProperty("email").GetString());
        Assert.Equal("AdaptiveCard", body.RootElement.GetProperty("adaptiveCard").GetProperty("type").GetString());
        Assert.Equal("https://transport.example.invalid/request/confirm",
            body.RootElement.GetProperty("adaptiveCard").GetProperty("actions")[0].GetProperty("url").GetString());
        Assert.False(body.RootElement.TryGetProperty("emailSubject", out _));
        Assert.False(body.RootElement.TryGetProperty("emailBodyHtml", out _));
    }

    private sealed class RecordingHandler : HttpMessageHandler
    {
        public string? SharedSecret { get; private set; }
        public string? IdempotencyKey { get; private set; }
        public string? Body { get; private set; }
        public Uri? Endpoint { get; private set; }

        protected override async Task<HttpResponseMessage> SendAsync(
            HttpRequestMessage request,
            CancellationToken cancellationToken)
        {
            SharedSecret = request.Headers.GetValues("x-workflow-secret").Single();
            IdempotencyKey = request.Headers.GetValues("Idempotency-Key").Single();
            Endpoint = request.RequestUri;
            Body = await request.Content!.ReadAsStringAsync(cancellationToken);
            return new HttpResponseMessage(HttpStatusCode.Accepted);
        }
    }
}

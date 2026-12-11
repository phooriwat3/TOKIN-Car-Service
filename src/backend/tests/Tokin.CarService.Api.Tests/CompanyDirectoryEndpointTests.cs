using System.Net;
using System.Net.Http.Json;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Tokin.CarService.Api.ReferenceData;
using Xunit;

namespace Tokin.CarService.Api.Tests;

public sealed class CompanyDirectoryEndpointTests
{
    [Fact]
    public async Task SearchAuthenticatesAndMapsEmployeeNumberWithoutLeakingCredentials()
    {
        var handler = new DirectoryHandler();
        using var factory = new DirectoryFactory(handler);
        using var client = factory.CreateClient();
        using var response = await client.PostAsJsonAsync("/api/v1/reference/company-users", new { query = "employee" });
        var body = await response.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains("2345678", body, StringComparison.Ordinal);
        Assert.DoesNotContain("A12345678", body, StringComparison.Ordinal);
        Assert.DoesNotContain("test-secret", body, StringComparison.Ordinal);
        Assert.True(handler.TokenRequested && handler.FlowAuthenticated);
        Assert.Equal("no-store", response.Headers.CacheControl?.ToString());
    }

    private sealed class DirectoryFactory(DirectoryHandler handler) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder)
        {
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["AZURE_TENANT_ID"] = "11111111-1111-1111-1111-111111111111",
                ["AZURE_CLIENT_ID"] = "22222222-2222-2222-2222-222222222222",
                ["AZURE_CLIENT_SECRET"] = "test-secret",
                ["POWER_AUTOMATE_USER_SEARCH_FLOW_URL"] = "https://test.logic.azure.com/trigger",
            }));
            builder.ConfigureServices(services =>
            {
                services.RemoveAll<CompanyDirectoryTransport>();
                services.AddSingleton(new CompanyDirectoryTransport(new HttpClient(handler)));
            });
        }
    }

    private sealed class DirectoryHandler : HttpMessageHandler
    {
        public bool TokenRequested { get; private set; }
        public bool FlowAuthenticated { get; private set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (request.RequestUri?.Host == "login.microsoftonline.com")
            {
                var content = await request.Content!.ReadAsStringAsync(cancellationToken);
                TokenRequested = content.Contains("grant_type=client_credentials", StringComparison.Ordinal) && content.Contains("test-secret", StringComparison.Ordinal);
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { access_token = "test-token" }) };
            }
            FlowAuthenticated = request.Headers.Authorization?.Scheme == "Bearer" && request.Headers.Authorization.Parameter == "test-token";
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { users = new[] { new { displayName = "Test Employee", mail = "employee@yageo.com", department = "IT", jobTitle = "", employeeId = "A12345678" } } }) };
        }
    }
}

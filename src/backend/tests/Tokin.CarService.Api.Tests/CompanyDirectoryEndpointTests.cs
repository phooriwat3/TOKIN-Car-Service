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
    public async Task LiveOAuthSearchesBothDirectoryModesWhenConfigured()
    {
        if (Environment.GetEnvironmentVariable("TOKIN_RUN_LIVE_DIRECTORY_TEST") != "1") return;
        var names = new[] { "AZURE_TENANT_ID", "AZURE_CLIENT_ID", "AZURE_CLIENT_SECRET", "POWER_AUTOMATE_USER_SEARCH_FLOW_URL" };
        var config = names.ToDictionary(name => name, name => Environment.GetEnvironmentVariable(name));
        if (config.Values.Any(string.IsNullOrWhiteSpace)) throw new InvalidOperationException("Live directory test configuration is incomplete.");
        using var factory = new LiveDirectoryFactory(config);
        using var client = factory.CreateClient();
        foreach (var searchBy in new[] { "email", "displayName" })
        {
            using var response = await client.PostAsJsonAsync("/api/v1/reference/company-users", new { query = "t", page = 1, searchBy });
            Assert.Equal(HttpStatusCode.OK, response.StatusCode);
            using var document = await System.Text.Json.JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync());
            var root = document.RootElement;
            Assert.True(root.GetProperty("users").ValueKind == System.Text.Json.JsonValueKind.Array);
            Assert.True(root.GetProperty("users").GetArrayLength() > 0);
            Assert.True(root.GetProperty("hasMore").ValueKind is System.Text.Json.JsonValueKind.True or System.Text.Json.JsonValueKind.False);
            foreach (var item in root.GetProperty("users").EnumerateArray())
            {
                var matches = item.GetProperty(searchBy == "email" ? "mail" : "displayName").GetString()!.StartsWith("t", StringComparison.OrdinalIgnoreCase);
                Assert.True(matches);
                Assert.False(item.TryGetProperty("employeeId", out _));
            }
        }
    }

    private sealed class LiveDirectoryFactory(Dictionary<string, string?> settings) : WebApplicationFactory<Program>
    {
        protected override void ConfigureWebHost(IWebHostBuilder builder) =>
            builder.ConfigureAppConfiguration((_, config) => config.AddInMemoryCollection(settings));
    }

    [Theory]
    [InlineData("E", "email", "employee@yageo.com")]
    [InlineData("A", "email", "approver@yageo.com")]
    [InlineData("Test E", "displayName", "employee@yageo.com")]
    [InlineData("Test A", "displayName", "approver@yageo.com")]
    public async Task SearchAuthenticatesAndDoesNotExposeEmployeeNumberOrCredentials(string query, string searchBy, string expectedEmail)
    {
        var handler = new DirectoryHandler();
        using var factory = new DirectoryFactory(handler);
        using var client = factory.CreateClient();
        using var response = await client.PostAsJsonAsync("/api/v1/reference/company-users", new { query, page = 2, searchBy });
        var body = await response.Content.ReadAsStringAsync();
        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Contains(expectedEmail, body, StringComparison.Ordinal);
        Assert.DoesNotContain("2345678", body, StringComparison.Ordinal);
        Assert.DoesNotContain("A12345678", body, StringComparison.Ordinal);
        Assert.DoesNotContain("test-secret", body, StringComparison.Ordinal);
        Assert.True(handler.TokenRequested && handler.FlowAuthenticated);
        Assert.True(handler.PaginationForwarded);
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
        public bool PaginationForwarded { get; private set; }
        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            if (request.RequestUri?.Host == "login.microsoftonline.com")
            {
                var content = await request.Content!.ReadAsStringAsync(cancellationToken);
                TokenRequested = content.Contains("grant_type=client_credentials", StringComparison.Ordinal) && content.Contains("test-secret", StringComparison.Ordinal);
                return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { access_token = "test-token" }) };
            }
            FlowAuthenticated = request.Headers.Authorization?.Scheme == "Bearer" && request.Headers.Authorization.Parameter == "test-token";
            var search = await request.Content!.ReadFromJsonAsync<System.Text.Json.JsonElement>(cancellationToken: cancellationToken);
            PaginationForwarded = search.GetProperty("page").GetInt32() == 2 && search.GetProperty("pageSize").GetInt32() == 10;
            return new HttpResponseMessage(HttpStatusCode.OK) { Content = JsonContent.Create(new { users = new[] { new { displayName = "Test Employee", mail = "employee@yageo.com", department = "IT", jobTitle = "", employeeId = "A12345678" }, new { displayName = "Test Approver", mail = "approver@yageo.com", department = "IT", jobTitle = "", employeeId = "A12345678" } }, hasMore = false }) };
        }
    }
}

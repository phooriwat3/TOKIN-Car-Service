using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json;

namespace Tokin.CarService.Api.ReferenceData;

public sealed record DirectoryQuery(string? Query, int Page = 1, string SearchBy = "email");
public sealed record DirectoryUser(string DisplayName, string Mail, string Department, string JobTitle);
public sealed class CompanyDirectoryTransport(HttpClient client)
{
    public HttpClient Client { get; } = client;
}

public static class CompanyDirectoryEndpoints
{
    public static IEndpointRouteBuilder MapCompanyDirectory(this IEndpointRouteBuilder endpoints)
    {
        endpoints.MapPost("/api/v1/reference/company-users", SearchAsync)
            .RequireRateLimiting("public-reference-read").AllowAnonymous();
        return endpoints;
    }

    private static async Task<IResult> SearchAsync(DirectoryQuery body, HttpContext context, IConfiguration config, CompanyDirectoryTransport transport, CancellationToken ct)
    {
        context.Response.Headers.CacheControl = "no-store";
        var query = body.Query?.Trim() ?? "";
        if (query.Length is < 1 or > 100 || body.Page is < 1 or > 20 || body.SearchBy is not ("email" or "displayName")) return Results.BadRequest(new { error = "Invalid search." });
        var tenant = config["AZURE_TENANT_ID"];
        var client = config["AZURE_CLIENT_ID"];
        var secret = config["AZURE_CLIENT_SECRET"];
        var scope = config["POWER_AUTOMATE_USER_SEARCH_SCOPE"] ?? "https://service.flow.microsoft.com//.default";
        var flow = config["POWER_AUTOMATE_USER_SEARCH_FLOW_URL"];
        if (!Guid.TryParse(tenant, out _) || !Guid.TryParse(client, out _) || string.IsNullOrEmpty(secret) || string.IsNullOrEmpty(scope)
            || !Uri.TryCreate(flow, UriKind.Absolute, out var uri) || uri.Scheme != Uri.UriSchemeHttps
            || !string.IsNullOrEmpty(uri.UserInfo) || !string.IsNullOrEmpty(uri.Fragment)
            || !(uri.Host.EndsWith(".logic.azure.com", StringComparison.OrdinalIgnoreCase) || uri.Host.EndsWith(".api.powerplatform.com", StringComparison.OrdinalIgnoreCase)))
            return Results.Json(new { error = "Company directory is unavailable." }, statusCode: 503);
        try
        {
            using var form = new FormUrlEncodedContent(new Dictionary<string, string> { ["grant_type"] = "client_credentials", ["client_id"] = client!, ["client_secret"] = secret, ["scope"] = scope });
            using var tokenResponse = await transport.Client.PostAsync($"https://login.microsoftonline.com/{tenant}/oauth2/v2.0/token", form, ct);
            if (!tokenResponse.IsSuccessStatusCode) return Unavailable();
            using var tokenJson = await JsonDocument.ParseAsync(await tokenResponse.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            if (!tokenJson.RootElement.TryGetProperty("access_token", out var token) || token.ValueKind != JsonValueKind.String) return Unavailable();
            using var request = new HttpRequestMessage(HttpMethod.Post, uri) { Content = JsonContent.Create(new { query, page = body.Page, pageSize = 10, searchBy = body.SearchBy }) };
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token.GetString());
            using var response = await transport.Client.SendAsync(request, ct);
            if (!response.IsSuccessStatusCode) return Unavailable();
            using var data = await JsonDocument.ParseAsync(await response.Content.ReadAsStreamAsync(ct), cancellationToken: ct);
            var root = data.RootElement;
            var entries = root.ValueKind == JsonValueKind.Object && root.TryGetProperty("users", out var users) ? users : default;
            if (entries.ValueKind != JsonValueKind.Array || entries.GetArrayLength() > 10 || !root.TryGetProperty("hasMore", out var hasMore) || hasMore.ValueKind is not (JsonValueKind.True or JsonValueKind.False)) return Unavailable();
            var domains = (config["COMPANY_EMAIL_DOMAINS"] ?? "yageo.com").Split(',', StringSplitOptions.TrimEntries | StringSplitOptions.RemoveEmptyEntries).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var result = entries.EnumerateArray().Where(x => x.ValueKind == JsonValueKind.Object).Select(x => new DirectoryUser(
                Text(x, "displayName"), Text(x, "mail").ToLowerInvariant(), Text(x, "department"), Text(x, "jobTitle")))
                .Where(x => x.DisplayName.Length > 0 && (body.SearchBy == "email" ? x.Mail : x.DisplayName).StartsWith(query, StringComparison.OrdinalIgnoreCase) && x.Mail.LastIndexOf('@') > 0 && domains.Contains(x.Mail[(x.Mail.LastIndexOf('@') + 1)..]))
                .DistinctBy(x => x.Mail, StringComparer.OrdinalIgnoreCase).ToArray();
            return Results.Ok(new { users = result, hasMore = hasMore.GetBoolean() && body.Page < 20 });
        }
        catch (Exception ex) when (ex is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException)
        {
            return Unavailable();
        }
    }

    private static string Text(JsonElement element, string name) => element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString()?.Trim() ?? "" : "";
    private static IResult Unavailable() => Results.Json(new { error = "Company directory is unavailable." }, statusCode: 503);
}

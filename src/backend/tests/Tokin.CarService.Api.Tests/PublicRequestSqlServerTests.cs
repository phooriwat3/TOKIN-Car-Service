using System.Text.Json;
using System.Text.RegularExpressions;
using System.Net;
using System.Net.Http.Json;
using System.Security.Cryptography;
using System.Text;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Tokin.CarService.Application.PublicRequests;
using Tokin.CarService.Application.Ga;
using Tokin.CarService.Application.ReferenceData;
using Tokin.CarService.Domain.ReferenceData;
using Tokin.CarService.Domain.Requests;
using Tokin.CarService.Domain.Workflow;
using Tokin.CarService.Infrastructure;
using Tokin.CarService.Infrastructure.Persistence;
using Tokin.CarService.Infrastructure.ReferenceData;
using Tokin.CarService.Infrastructure.Workflow;
using Xunit;

namespace Tokin.CarService.Api.Tests;

public sealed partial class PublicRequestSqlServerTests
{
    private static readonly (string Action, string Reason, string Status)[] OtherDecisions =
    [
        ("reject", "Trip is not authorized.", "Rejected"),
        ("request_changes", "Please correct the destination.", "ChangesRequested"),
    ];

    [Fact]
    public async Task SubmissionIsAtomicSecureAndIdempotentWhenSqlServerIsAvailable()
    {
        if (!string.Equals(
                Environment.GetEnvironmentVariable("TOKIN_RUN_SQLSERVER_INTEGRATION"),
                "1",
                StringComparison.Ordinal))
        {
            return;
        }

        var connectionString = Environment.GetEnvironmentVariable("TOKIN_TEST_SQLSERVER_CONNECTION");
        if (string.IsNullOrWhiteSpace(connectionString))
        {
            throw new InvalidOperationException(
                "TOKIN_TEST_SQLSERVER_CONNECTION is required when SQL Server integration tests are enabled.");
        }

        var configuration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["ConnectionStrings:PrimaryDatabase"] = connectionString,
            })
            .Build();
        var services = new ServiceCollection();
        services.AddInfrastructure(configuration);
        services.Configure<PublicRequestOptions>(configuration.GetSection(PublicRequestOptions.SectionName));
        services.RemoveAll<TimeProvider>();
        var clock = new FixedTimeProvider(DateTimeOffset.Parse(
                "2026-10-27T03:00:00Z",
                System.Globalization.CultureInfo.InvariantCulture));
        services.AddSingleton<TimeProvider>(clock);

        await using var provider = services.BuildServiceProvider();
        var factory = provider.GetRequiredService<IDbContextFactory<CarServiceDbContext>>();
        await using (var setup = await factory.CreateDbContextAsync())
        {
            await setup.Database.MigrateAsync();
            await SeedReferenceDataAsync(setup);
        }
        await provider.SeedDevelopmentReferenceDataAsync();
        await provider.SeedDevelopmentReferenceDataAsync();

        using var scope = provider.CreateScope();
        var service = scope.ServiceProvider.GetRequiredService<IPublicRequestSubmissionService>();
        var referenceDataService = scope.ServiceProvider.GetRequiredService<IPublicReferenceDataService>();
        var selectedApprover = (await referenceDataService.GetDepartmentApproversAsync("GA", CancellationToken.None))!
            .Approvers.Single(x => x.DisplayName == "Test Approver");
        var resolvedApprover = await referenceDataService.ResolveApproverAsync("GA", "approver@yageo.com", CancellationToken.None);
        Assert.NotNull(resolvedApprover);
        Assert.Equal("Test Approver", resolvedApprover.DisplayName);
        Assert.Null(await referenceDataService.ResolveApproverAsync("GA", "other@yageo.com", CancellationToken.None));
        Assert.Null(await referenceDataService.ResolveApproverAsync("IT", "approver@yageo.com", CancellationToken.None));
        var command = PublicRequestValidatorTests.CreateValidCommand() with
        {
            Approver = new PublicApproverInput(null, null, resolvedApprover.Reference),
        };
        const string key = "sql-integration-00000001";
        const string fingerprint = "a11ce00000000000000000000000000000000000000000000000000000000000";

        var first = await service.SubmitAsync(
            command,
            key,
            fingerprint,
            CancellationToken.None);
        var replay = await service.SubmitAsync(
            command,
            key,
            fingerprint,
            CancellationToken.None);

        Assert.Equal(first, replay);
        Assert.Equal("CSR-2026-000001", first.RequestNo);

        var tampered = command with
        {
            Approver = command.Approver! with { Reference = selectedApprover.Reference + "invalid" },
        };
        var badReference = await Assert.ThrowsAsync<PublicRequestValidationException>(
            () => service.SubmitAsync(tampered, "sql-integration-bad-ref-0001", fingerprint, CancellationToken.None));
        Assert.Contains("approver.reference", badReference.Errors.Keys);

        var departments = await referenceDataService.GetDepartmentsAsync(CancellationToken.None);
        var departmentApprovers = await referenceDataService.GetDepartmentApproversAsync(
            "ga",
            CancellationToken.None);
        Assert.Contains(departments, x => x.Code == "GA" && x.Name == "General Affairs");
        Assert.Equal(3, departments.Count);
        Assert.NotNull(departmentApprovers);
        Assert.Contains(
            departmentApprovers.Approvers,
            x => x.DisplayName == "Test Approver"
                && !string.IsNullOrWhiteSpace(x.Reference)
                && !Guid.TryParse(x.Reference, out _));

        await using var verification = await factory.CreateDbContextAsync();
        Assert.Equal(1, await verification.TransportRequests.CountAsync());
        Assert.Equal(2, await verification.RequestPassengers.CountAsync());
        Assert.Equal(1, await verification.RequestRevisions.CountAsync());
        Assert.Equal(1, await verification.RequestAccessTokens.CountAsync());
        Assert.Equal(1, await verification.WorkflowOutbox.CountAsync());
        Assert.Equal(1, await verification.ApiIdempotencyRecords.CountAsync());
        Assert.Equal(1, await verification.PublicRequestAttempts.CountAsync());
        var initialRevision = await verification.RequestRevisions.SingleAsync();
        var historicalSnapshot = System.Text.Json.Nodes.JsonNode.Parse(initialRevision.SnapshotJson)!.AsObject();
        historicalSnapshot["isImmediate"] = true;
        historicalSnapshot["isLateOt"] = false;
        historicalSnapshot["urgentReason"] = "Legacy reason";
        initialRevision.SnapshotJson = historicalSnapshot.ToJsonString();
        var replayRecord = await verification.ApiIdempotencyRecords.SingleAsync();
        replayRecord.RequestHash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(initialRevision.SnapshotJson)));
        await verification.SaveChangesAsync();
        Assert.Equal(first, await service.SubmitAsync(command, key, fingerprint, CancellationToken.None));
        Assert.Equal(
            3,
            await verification.UserAccounts.CountAsync(
                x => x.Email.EndsWith("@example.invalid")));

        var token = await verification.RequestAccessTokens.SingleAsync();
        var outbox = await verification.WorkflowOutbox.SingleAsync();
        using var payload = JsonDocument.Parse(outbox.PayloadJson);
        var protectedToken = payload.RootElement.GetProperty("protectedToken").GetString();
        Assert.Matches("^[0-9a-f]{64}$", token.TokenHash);
        Assert.False(string.IsNullOrWhiteSpace(protectedToken));
        Assert.NotEqual(token.TokenHash, protectedToken);

        var changed = PublicRequestValidatorTests.CreateValidCommand() with
        {
            Destination = "Different destination",
        };
        await Assert.ThrowsAsync<PublicRequestConflictException>(
            () => service.SubmitAsync(changed, key, fingerprint, CancellationToken.None));
        Assert.Equal(1, await verification.TransportRequests.CountAsync());

        var notificationSender = new RecordingNotificationSender { FailuresRemaining = 1 };
        var deliveryConfiguration = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["WorkflowDelivery:AppBaseUrl"] = "https://transport.example.invalid/",
                ["WorkflowDelivery:GaNotificationEmail"] = "ga@example.invalid",
            })
            .Build();
        var processor = new WorkflowOutboxProcessor(
            factory,
            provider.GetRequiredService<IDataProtectionProvider>(),
            notificationSender,
            deliveryConfiguration,
            scope.ServiceProvider.GetRequiredService<TimeProvider>());
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Equal(OutboxStatus.Failed,
            (await verification.WorkflowOutbox.AsNoTracking().SingleAsync()).Status);
        clock.Advance(TimeSpan.FromMinutes(3));
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        var confirmationEmail = notificationSender.Sent[1];
        Assert.Equal("phooriwat.pungpech@yageo.com", confirmationEmail.RecipientEmail);
        var match = Regex.Match(confirmationEmail.ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
        Assert.True(match.Success);
        var confirmationService = scope.ServiceProvider.GetRequiredService<IPublicRequestConfirmationService>();
        var confirmed = await confirmationService.ConfirmAsync(match.Groups[1].Value, CancellationToken.None);
        Assert.Equal(first.RequestNo, confirmed?.RequestNo);
        Assert.Equal("PendingApproval", confirmed?.Status);
        var tripAccess = scope.ServiceProvider.GetRequiredService<Tokin.CarService.Infrastructure.PublicRequests.EmployeeTripAccess>();
        var trackingToken = confirmed!.TrackingUrl!.Split("token=")[1];
        var ctRead = CancellationToken.None;
        Assert.NotNull(await tripAccess.ReadAsync(trackingToken, false, ctRead));
        Assert.Null(await tripAccess.ReadAsync(trackingToken, true, ctRead));
        Assert.Null(await tripAccess.ReadAsync(match.Groups[1].Value, false, ctRead));
        Assert.Null(await tripAccess.ReadAsync("invalid", true, ctRead));
        Assert.Null(await confirmationService.ConfirmAsync(match.Groups[1].Value, CancellationToken.None));
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Equal(3, notificationSender.Sent.Count);
        Assert.Equal("approver@yageo.com", notificationSender.Sent[2].RecipientEmail);
        Assert.Equal(2, await verification.WorkflowOutbox.CountAsync());
        Assert.Equal(3, await verification.WorkflowDeliveries.CountAsync());
        Assert.Equal(2, await verification.RequestRevisions.CountAsync());

        var approvalService = scope.ServiceProvider.GetRequiredService<IPublicApprovalService>();
        await DecideAndVerifyAsync(
            notificationSender.Sent[2], "approve", "", "Approved", first.RequestNo);

        var gaService = scope.ServiceProvider.GetRequiredService<IGaAssignmentService>();
        var gaId = Guid.Parse("019a2aa0-0000-7000-8000-000000000003");
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            gaService.ListAsync(Guid.NewGuid(), 1, CancellationToken.None));
        Assert.Contains((await gaService.ListAsync(gaId, 1, CancellationToken.None)).Items,
            x => x.Id == first.RequestId && x.Status == "Approved");
        var gaDetail = await gaService.DetailAsync(gaId, first.RequestId, CancellationToken.None);
        Assert.Equal("Approved", gaDetail?.Status);
        var fleet = scope.ServiceProvider.GetRequiredService<IGaFleetService>();
        var vehicle = await GaFleetSqlChecks.CreateVehicleAsync(fleet, gaId);
        var assigned = await gaService.AssignAsync(gaId, first.RequestId,
            new GaAssignCommand(gaDetail!.RevisionNumber, null, null, null, null, "Test notes", vehicle.Id),
            CancellationToken.None);
        Assert.Equal("Assigned", assigned?.Status);
        Assert.Contains("AB-1234", assigned!.LineMessage);
        Assert.Equal(vehicle.Id, assigned.VehicleId);
        Assert.Equal(string.Empty, assigned.DriverName);
        await Assert.ThrowsAsync<PublicRequestValidationException>(() => gaService.RecordDispatchAsync(gaId, first.RequestId,
            new GaDispatchCommand("sent"), CancellationToken.None));
        await fleet.SaveDriverAsync(gaId, new(first.RequestId, null, "Test Driver", "0812345678"), CancellationToken.None);
        var travelDate = DateOnly.ParseExact(assigned.UsingDate, "yyyy-MM-dd", System.Globalization.CultureInfo.InvariantCulture);
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            gaService.ScheduleAsync(Guid.NewGuid(), travelDate, CancellationToken.None));
        var schedule = await gaService.ScheduleAsync(gaId, travelDate, CancellationToken.None);
        var trip = Assert.Single(schedule, item => item.Id == first.RequestId);
        Assert.Equal("AB-1234", Assert.Single(trip.Units).LicensePlate);
        Assert.Equal(vehicle.Id, Assert.Single(trip.Units).VehicleId);
        Assert.DoesNotContain(await gaService.ScheduleAsync(gaId, travelDate.AddDays(1), CancellationToken.None),
            item => item.Id == first.RequestId);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() =>
            gaService.AssignAsync(gaId, first.RequestId,
                new GaAssignCommand(gaDetail.RevisionNumber, "XX-9999", "Car", "Other", "0800000000", null),
                CancellationToken.None));
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Equal("phooriwat.pungpech@yageo.com", notificationSender.Sent[^1].RecipientEmail);
        Assert.Contains("AB-1234", notificationSender.Sent[^1].Message);
        var documentToken = notificationSender.Sent[^1].ActionUrl!.Query.Split("token=")[1];
        var document = System.Text.Json.JsonSerializer.Serialize(await tripAccess.ReadAsync(documentToken, true, ctRead));
        Assert.Contains("AB-1234", document, StringComparison.Ordinal);
        Assert.DoesNotContain("Test notes", document, StringComparison.Ordinal);
        Assert.Null(await tripAccess.ReadAsync(documentToken, false, ctRead));
        var tracked = System.Text.Json.JsonSerializer.SerializeToElement(await tripAccess.ReadAsync(trackingToken, false, ctRead));
        Assert.NotNull(await tripAccess.ReadAsync(tracked.GetProperty("assignmentToken").GetString(), true, ctRead));
        Assert.False((await gaService.RecordDispatchAsync(gaId, first.RequestId,
            new GaDispatchCommand("copied"), CancellationToken.None))?.LineSent);
        Assert.True((await gaService.RecordDispatchAsync(gaId, first.RequestId,
            new GaDispatchCommand("sent"), CancellationToken.None))?.LineSent);
        await gaService.RecordDispatchAsync(gaId, first.RequestId,
            new GaDispatchCommand("sent"), CancellationToken.None);
        Assert.Equal(1, await verification.DriverDispatchEvents.CountAsync(x =>
            x.TransportRequestId == first.RequestId && x.Action == DriverDispatchAction.Sent));
        const string gatewaySecret = "isolated-ga-gateway-secret-at-least-32-chars";
        using (var apiFactory = new WebApplicationFactory<Program>().WithWebHostBuilder(builder =>
        {
            builder.ConfigureAppConfiguration((_, settings) => settings.AddInMemoryCollection(
                new Dictionary<string, string?>
                {
                    ["ConnectionStrings:PrimaryDatabase"] = connectionString,
                    ["GaGateway:SharedSecret"] = gatewaySecret,
                }));
            builder.ConfigureServices(services =>
            {
                services.AddInfrastructure(configuration);
                services.AddSingleton<TimeProvider>(clock);
            });
        }))
        using (var client = apiFactory.CreateClient())
        {
            var docEndpoint = "/api/v1/public/requests/assignment/access";
            foreach (var wrongScope in new[] { "", trackingToken, match.Groups[1].Value })
            {
                using var denied = await client.PostAsJsonAsync(docEndpoint, new { token = wrongScope });
                Assert.Equal(HttpStatusCode.NotFound, denied.StatusCode);
                Assert.True(denied.Headers.CacheControl?.NoStore);
            }
            using var currentDoc = await client.PostAsJsonAsync(docEndpoint, new { token = documentToken });
            Assert.Equal(HttpStatusCode.OK, currentDoc.StatusCode);
            Assert.Contains("AB-1234", await currentDoc.Content.ReadAsStringAsync(), StringComparison.Ordinal);
            using var unsigned = await client.GetAsync("/api/v1/ga/requests");
            Assert.Equal(HttpStatusCode.Unauthorized, unsigned.StatusCode);
            using var wrongRole = await SendSignedAsync("approver@yageo.com", HttpMethod.Get,
                "/api/v1/ga/requests", null);
            Assert.Equal(HttpStatusCode.Forbidden, wrongRole.StatusCode);
            using var authorized = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                "/api/v1/ga/requests", null);
            Assert.Equal(HttpStatusCode.OK, authorized.StatusCode);
            using var paged = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                "/api/v1/ga/requests?page=1", null);
            Assert.Equal(HttpStatusCode.OK, paged.StatusCode);
            using var tamperedGateway = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Post,
                $"/api/v1/ga/requests/{first.RequestId:D}/dispatch", "{\"action\":\"copied\"}",
                "{\"action\":\"sent\"}");
            Assert.Equal(HttpStatusCode.Unauthorized, tamperedGateway.StatusCode);
            using var signedPost = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Post,
                $"/api/v1/ga/requests/{first.RequestId:D}/dispatch", "{\"action\":\"sent\"}");
            Assert.Equal(HttpStatusCode.OK, signedPost.StatusCode);
            using var unsignedOt = await client.GetAsync("/api/v1/ga/ot-assignments");
            Assert.Equal(HttpStatusCode.Unauthorized, unsignedOt.StatusCode);
            using var wrongOtRole = await SendSignedAsync("approver@yageo.com", HttpMethod.Get,
                "/api/v1/ga/ot-assignments", null);
            Assert.Equal(HttpStatusCode.Forbidden, wrongOtRole.StatusCode);
            using var authorizedOt = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                "/api/v1/ga/ot-assignments", null);
            Assert.Equal(HttpStatusCode.OK, authorizedOt.StatusCode);

            using var bookingList = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                "/api/v1/ga/bookings?page=1", null);
            Assert.Equal(HttpStatusCode.OK, bookingList.StatusCode);
            using var employees = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                "/api/v1/ga/booking-employees?q=Approver", null);
            Assert.Equal(HttpStatusCode.OK, employees.StatusCode);
            using var staleBooking = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Post,
                "/api/v1/ga/bookings", "{}", ageSeconds: 120);
            Assert.Equal(HttpStatusCode.Unauthorized, staleBooking.StatusCode);
            using var specialistBooking = await SendSignedAsync("approver@yageo.com", HttpMethod.Post,
                "/api/v1/ga/bookings", "{}");
            Assert.Equal(HttpStatusCode.Forbidden, specialistBooking.StatusCode);

            const string planningRoute = "/api/v1/ga/planning";
            using var planningList = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                planningRoute + "?date=2031-06-01", null);
            Assert.Equal(HttpStatusCode.OK, planningList.StatusCode);
            const string savePlan = """{"serviceDate":"2031-06-01","version":0,"runs":[]}""";
            using var planningDenied = await SendSignedAsync("approver@yageo.com", HttpMethod.Post, planningRoute, savePlan);
            Assert.Equal(HttpStatusCode.Forbidden, planningDenied.StatusCode);
            using var planningSaved = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Post, planningRoute, savePlan);
            Assert.Equal(HttpStatusCode.OK, planningSaved.StatusCode);
            using var planningStale = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Post, planningRoute, savePlan);
            Assert.Equal(HttpStatusCode.Conflict, planningStale.StatusCode);

            using var orderHistory = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                planningRoute + "/orders?date=2031-06-01", null);
            Assert.Equal(HttpStatusCode.OK, orderHistory.StatusCode);
            using var orderDenied = await SendSignedAsync("approver@yageo.com", HttpMethod.Post, planningRoute + "/orders", "{}");
            Assert.Equal(HttpStatusCode.Forbidden, orderDenied.StatusCode);
            using var evidence = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get,
                planningRoute + "/evidence?date=2031-06-01", null);
            Assert.Equal(HttpStatusCode.OK, evidence.StatusCode);
            using var routeDenied = await SendSignedAsync("approver@yageo.com", HttpMethod.Post, planningRoute + "/routes",
                """{"pickup":"HQ","destinationA":"A","destinationB":"B","active":true}""");
            Assert.Equal(HttpStatusCode.Forbidden, routeDenied.StatusCode);
            using var fleetList = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Get, "/api/v1/ga/fleet", null);
            Assert.Equal(HttpStatusCode.OK, fleetList.StatusCode);
            Assert.Contains("AB-1234", await fleetList.Content.ReadAsStringAsync());
            using var unsignedFleet = await client.PostAsJsonAsync("/api/v1/ga/fleet/providers", new { companyName = "Unsigned", active = true });
            Assert.Equal(HttpStatusCode.Unauthorized, unsignedFleet.StatusCode);
            using var forbiddenFleet = await SendSignedAsync("approver@yageo.com", HttpMethod.Post, "/api/v1/ga/fleet/providers", "{}");
            Assert.Equal(HttpStatusCode.Forbidden, forbiddenFleet.StatusCode);
            using var signedFleet = await SendSignedAsync("ga.admin@yageo.com", HttpMethod.Post, "/api/v1/ga/fleet/providers",
                """{"companyName":"Gateway Provider","active":true}""");
            Assert.Equal(HttpStatusCode.OK, signedFleet.StatusCode);
            await GaNotificationSqlChecks.VerifyAsync(verification, first.RequestId,
                (email, method, path, body) => SendSignedAsync(email, method, path, body));

            // Give the import contract its own host and per-client rate-limit window.
            using var importFactory = apiFactory.WithWebHostBuilder(_ => { });
            using var importClient = importFactory.CreateClient();
            const string importRoute = "/api/v1/ga/fleet/import";
            Task<HttpResponseMessage> ImportSigned(string email, string body) =>
                SendSignedAsync(email, HttpMethod.Post, importRoute, body, sendClient: importClient);
            const string importRow = """{"licensePlate":"PILOT-100","capacity":4,"vehicleType":"car"}""";
            var importBody = """{"vehicles":[""" + importRow + "]}";
            using var unsignedImport = await importClient.PostAsync(importRoute, new StringContent(importBody, Encoding.UTF8, "application/json"));
            Assert.Equal(HttpStatusCode.Unauthorized, unsignedImport.StatusCode);
            using var forbiddenImport = await ImportSigned("approver@yageo.com", importBody);
            Assert.Equal(HttpStatusCode.Forbidden, forbiddenImport.StatusCode);
            using var foreignId = await ImportSigned("ga.admin@yageo.com",
                importBody.Replace("{\"licensePlate", "{\"id\":\"00000000-0000-0000-0000-000000000123\",\"licensePlate", StringComparison.Ordinal));
            Assert.Equal(HttpStatusCode.BadRequest, foreignId.StatusCode);
            using var archivedImport = await ImportSigned("ga.admin@yageo.com",
                """{"vehicles":[{"licensePlate":"PILOT-100","capacity":4,"vehicleType":"car","active":false}]}""");
            Assert.Equal(HttpStatusCode.BadRequest, archivedImport.StatusCode);
            using var quotedCapacity = await ImportSigned("ga.admin@yageo.com",
                """{"vehicles":[{"licensePlate":"PILOT-100","capacity":"4","vehicleType":"car"}]}""");
            Assert.Equal(HttpStatusCode.BadRequest, quotedCapacity.StatusCode);
            using var imported = await ImportSigned("ga.admin@yageo.com", importBody);
            Assert.Equal(HttpStatusCode.OK, imported.StatusCode);
            Assert.Equal(new GaFleetImportResult(1), await imported.Content.ReadFromJsonAsync<GaFleetImportResult>());
            var pilotVehicle = await verification.FleetVehicles.AsNoTracking().SingleAsync(x => x.NormalizedPlate == "PILOT100");
            Assert.True(pilotVehicle.Active);
            Assert.Equal("company", pilotVehicle.Ownership);
            Assert.Null(pilotVehicle.ProviderId);

            using var capacityFactory = apiFactory.WithWebHostBuilder(_ => { });
            using var capacityClient = capacityFactory.CreateClient();
            await GaPlanningVolumeChecks.VerifyAsync(verification, first.RequestId,
                (path, body) => SendSignedAsync("ga.admin@yageo.com", HttpMethod.Post, path, body, sendClient: capacityClient));

            async Task<HttpResponseMessage> SendSignedAsync(
                string email, HttpMethod method, string path, string? body, string? signedBody = null, int ageSeconds = 0, HttpClient? sendClient = null)
            {
                var timestamp = DateTimeOffset.UtcNow.AddSeconds(-ageSeconds).ToUnixTimeSeconds().ToString(
                    System.Globalization.CultureInfo.InvariantCulture);
                var hash = Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(signedBody ?? body ?? string.Empty)));
                var canonical = $"{method.Method}\n{path}\n{hash}\n{timestamp}\n{email}";
                var signature = Convert.ToHexStringLower(HMACSHA256.HashData(
                    Encoding.UTF8.GetBytes(gatewaySecret), Encoding.UTF8.GetBytes(canonical)));
                using var message = new HttpRequestMessage(method, path);
                message.Headers.Add("x-ga-email", email);
                message.Headers.Add("x-ga-timestamp", timestamp);
                message.Headers.Add("x-ga-signature", signature);
                if (body is not null) message.Content = new StringContent(body, Encoding.UTF8, "application/json");
                return await (sendClient ?? client).SendAsync(message);
            }
        }

        foreach (var scenario in OtherDecisions)
        {
            var next = await service.SubmitAsync(
                command with { Destination = scenario.Status + " destination" },
                "sql-integration-" + scenario.Action + "-0001",
                fingerprint,
                CancellationToken.None);
            Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
            var nextConfirmation = Regex.Match(notificationSender.Sent[^1].ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
            Assert.True(nextConfirmation.Success);
            Assert.NotNull(await confirmationService.ConfirmAsync(nextConfirmation.Groups[1].Value, CancellationToken.None));
            Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
            var notices = await DecideAndVerifyAsync(
                notificationSender.Sent[^1], scenario.Action, scenario.Reason, scenario.Status, next.RequestNo);
            if (scenario.Action == "request_changes")
            {
                var requesterNotice = Assert.Single(notices, x => x.RecipientEmail == "phooriwat.pungpech@yageo.com");
                var manageLink = Regex.Match(requesterNotice.ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
                Assert.True(manageLink.Success);
                var manageToken = manageLink.Groups[1].Value;
                var changeService = scope.ServiceProvider.GetRequiredService<IPublicRequestChangeService>();
                var editable = await changeService.ReadAsync(manageToken, CancellationToken.None);
                Assert.Equal(next.RequestNo, editable?.RequestNo);
                Assert.Equal(scenario.Reason, editable?.Reason);
                var correctedCommand = new PublicRequestChangeCommand(
                    manageToken, editable!.UsingDate, editable.StartTime, editable.EndTime,
                    editable.PickupLocation, "Corrected destination", editable.Purpose,
                    editable.MeetingPoint, editable.WithStaff,
                    ["Updated passenger"]);
                await Assert.ThrowsAsync<PublicRequestValidationException>(() =>
                    changeService.ResubmitAsync(correctedCommand with { UsingDate = "2000-01-01" }, CancellationToken.None));
                Assert.NotNull(await changeService.ReadAsync(manageToken, CancellationToken.None));
                var resubmitted = await changeService.ResubmitAsync(correctedCommand, CancellationToken.None);
                Assert.Equal("PendingApproval", resubmitted?.Status);
                Assert.Equal("Updated passenger", (await verification.RequestPassengers.AsNoTracking()
                    .SingleAsync(x => x.TransportRequestId == next.RequestId)).Name);
                Assert.Null(await changeService.ReadAsync(manageToken, CancellationToken.None));
                Assert.Null(await changeService.ResubmitAsync(correctedCommand, CancellationToken.None));
                Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
                Assert.Equal("approver@yageo.com", notificationSender.Sent[^1].RecipientEmail);
                var newApprovalLink = Regex.Match(notificationSender.Sent[^1].ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
                Assert.True(newApprovalLink.Success);
                Assert.Equal("Corrected destination", (await approvalService.ReadAsync(
                    newApprovalLink.Groups[1].Value, CancellationToken.None))?.Destination);
            }
        }

        Assert.Equal(3, await verification.ApprovalRecords.CountAsync());
        Assert.Equal(15, await verification.WorkflowDeliveries.CountAsync());

        var otCommand = command with
        {
            RequestType = "overtime", Approver = null, TigerSpaceConfirmed = true, StartTime = "12:00", EndTime = "19:00",
            OvertimeEmployees =
            [
                new PublicOvertimeRiderInput("7654321", "Test OT Rider", "rider@yageo.com",
                    "0800000000", "Inventory closing", "17:00", "19:00", 40, true, "Bang Na"),
                new PublicOvertimeRiderInput("7654323", "Second OT Rider", "second.rider@yageo.com",
                    "0811111111", "Stock count", "17:00", "19:00", 40, true, "Samut Prakan"),
            ],
        };
        var ot = await service.SubmitAsync(otCommand, "sql-integration-ot-0001", fingerprint, CancellationToken.None);
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        var otConfirmation = Regex.Match(notificationSender.Sent[^1].ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
        Assert.True(otConfirmation.Success);
        Assert.Equal("PendingOtVerification", (await confirmationService.ConfirmAsync(
            otConfirmation.Groups[1].Value, CancellationToken.None))?.Status);
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Equal("ga@example.invalid", notificationSender.Sent[^1].RecipientEmail);
        Assert.Equal("/admin/ot-verification", notificationSender.Sent[^1].ActionUrl?.AbsolutePath);
        Assert.Equal(string.Empty, notificationSender.Sent[^1].ActionUrl?.Query);
        var otQueue = await gaService.ListOtAsync(gaId, 1, CancellationToken.None);
        Assert.Contains(otQueue.Items, x => x.Id == ot.RequestId);
        var otDetail = await gaService.OtDetailAsync(gaId, ot.RequestId, CancellationToken.None);
        Assert.Equal(2, otDetail!.Riders.Count);
        Assert.Contains(otDetail.Riders, x => x.EmployeeName == "Test OT Rider");
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            gaService.ListOtAsync(Guid.NewGuid(), 1, CancellationToken.None));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() =>
            gaService.VerifyOtAsync(gaId, ot.RequestId,
                new GaOtVerifyCommand(otDetail.RevisionNumber, "not_found", ""), CancellationToken.None));
        var notFound = await gaService.VerifyOtAsync(gaId, ot.RequestId,
            new GaOtVerifyCommand(otDetail.RevisionNumber, "not_found", "No matching Tiger Space entry."),
            CancellationToken.None);
        Assert.Equal("PendingOtVerification", notFound?.Status);
        Assert.Equal("NotFound", notFound?.VerificationStatus);
        Assert.Contains((await gaService.ListOtAsync(gaId, 1, CancellationToken.None)).Items,
            x => x.Id == ot.RequestId && x.VerificationStatus == "NotFound");
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() =>
            gaService.VerifyOtAsync(gaId, ot.RequestId,
                new GaOtVerifyCommand(otDetail.RevisionNumber, "verified", null), CancellationToken.None));
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Contains("not found", notificationSender.Sent[^1].Message, StringComparison.OrdinalIgnoreCase);
        var verified = await gaService.VerifyOtAsync(gaId, ot.RequestId,
            new GaOtVerifyCommand(notFound!.RevisionNumber, "verified", "Matched Tiger Space."),
            CancellationToken.None);
        Assert.Equal("Approved", verified?.Status);
        Assert.Equal("Verified", verified?.VerificationStatus);
        Assert.DoesNotContain((await gaService.ListOtAsync(gaId, 1, CancellationToken.None)).Items,
            x => x.Id == ot.RequestId);
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Contains("approved", notificationSender.Sent[^1].Message, StringComparison.OrdinalIgnoreCase);
        Assert.Equal(4, await verification.RequestRevisions.CountAsync(x => x.TransportRequestId == ot.RequestId));

        var otAssignmentService = scope.ServiceProvider.GetRequiredService<IGaOtAssignmentService>();
        await Assert.ThrowsAsync<UnauthorizedAccessException>(() =>
            otAssignmentService.ListAsync(Guid.NewGuid(), 1, CancellationToken.None));
        Assert.Contains((await otAssignmentService.ListAsync(gaId, 1, CancellationToken.None)).Items,
            x => x.Id == ot.RequestId && x.Status == "Approved");
        var otAssignmentDetail = await otAssignmentService.DetailAsync(gaId, ot.RequestId, CancellationToken.None);
        Assert.Equal(2, otAssignmentDetail?.Riders.Count);
        var firstRiderId = otAssignmentDetail!.Riders[0].Id;
        var secondRiderId = otAssignmentDetail.Riders[1].Id;
        await Assert.ThrowsAsync<PublicRequestValidationException>(() =>
            otAssignmentService.AssignAsync(gaId, ot.RequestId,
                new GaOtAssignCommand(otAssignmentDetail.RevisionNumber,
                    [new GaOtAssignUnitCommand("AB-1234", "Van", "Driver A", "0812345678", [firstRiderId])], null),
                CancellationToken.None));
        await Assert.ThrowsAsync<PublicRequestValidationException>(() =>
            otAssignmentService.AssignAsync(gaId, ot.RequestId,
                new GaOtAssignCommand(otAssignmentDetail.RevisionNumber,
                    [new GaOtAssignUnitCommand("AB-1234", "Van", "Driver A", "0812345678",
                        [firstRiderId, firstRiderId, secondRiderId])], null), CancellationToken.None));
        var otAssigned = await otAssignmentService.AssignAsync(gaId, ot.RequestId,
            new GaOtAssignCommand(otAssignmentDetail.RevisionNumber,
            [
                new GaOtAssignUnitCommand(null, null, null, null, [firstRiderId], vehicle.Id),
                new GaOtAssignUnitCommand("CD-5678", "Car", "Driver B", "0898765432", [secondRiderId]),
            ], "Two routes"), CancellationToken.None);
        Assert.Equal("Assigned", otAssigned?.Status);
        Assert.Equal(2, otAssigned!.Units.Count);
        Assert.Contains("Test OT Rider", otAssigned.Units[0].LineMessage);
        Assert.DoesNotContain("Second OT Rider", otAssigned.Units[0].LineMessage);
        Assert.Contains("Second OT Rider", otAssigned.Units[1].LineMessage);
        Assert.Equal(2, await verification.TransportUnitRiders.CountAsync(x =>
            x.TransportUnit.TransportAssignment.TransportRequestId == ot.RequestId));
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() =>
            otAssignmentService.AssignAsync(gaId, ot.RequestId,
                new GaOtAssignCommand(otAssignmentDetail.RevisionNumber,
                    [new GaOtAssignUnitCommand("XX-9999", "Car", "Other Driver", "0800000000",
                        [firstRiderId, secondRiderId])], null), CancellationToken.None));
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Equal("phooriwat.pungpech@yageo.com", notificationSender.Sent[^1].RecipientEmail);
        var otDocumentToken = notificationSender.Sent[^1].ActionUrl!.Query.Split("token=")[1];
        var otDocument = System.Text.Json.JsonSerializer.Serialize(await tripAccess.ReadAsync(otDocumentToken, true, ctRead));
        Assert.Contains("Overtime transport", otDocument, StringComparison.Ordinal);
        foreach (var privateValue in new[] { "Test OT Rider", "Second OT Rider", "Bang Na", "AB-1234", "CD-5678", "Driver B", "0898765432" })
        {
            Assert.DoesNotContain(privateValue, otDocument, StringComparison.Ordinal);
            Assert.DoesNotContain(privateValue, notificationSender.Sent[^1].Message, StringComparison.Ordinal);
        }
        Assert.Equal(vehicle.Id, otAssigned.Units[0].VehicleId);
        Assert.Equal(string.Empty, otAssigned.Units[0].DriverName);
        await Assert.ThrowsAsync<GaAssignmentConflictException>(() => fleet.SaveDriverAsync(gaId,
            new(ot.RequestId, otAssigned.Units[0].Id, "Driver B", null), CancellationToken.None));
        await fleet.SaveDriverAsync(gaId, new(ot.RequestId, otAssigned.Units[0].Id, "Driver A", "0812345678"), CancellationToken.None);
        Assert.False((await otAssignmentService.RecordDispatchAsync(gaId, ot.RequestId,
            otAssigned.Units[0].Id, new GaDispatchCommand("copied"), CancellationToken.None))?.Units[0].LineSent);
        Assert.True((await otAssignmentService.RecordDispatchAsync(gaId, ot.RequestId,
            otAssigned.Units[0].Id, new GaDispatchCommand("sent"), CancellationToken.None))?.Units[0].LineSent);
        Assert.True((await otAssignmentService.RecordDispatchAsync(gaId, ot.RequestId,
            otAssigned.Units[1].Id, new GaDispatchCommand("sent"), CancellationToken.None))?.Units[1].LineSent);
        await otAssignmentService.RecordDispatchAsync(gaId, ot.RequestId,
            otAssigned.Units[0].Id, new GaDispatchCommand("sent"), CancellationToken.None);
        Assert.Equal(2, await verification.DriverDispatchEvents.CountAsync(x =>
            x.TransportRequestId == ot.RequestId && x.Action == DriverDispatchAction.Sent));
        Assert.Equal(6, await verification.RequestRevisions.CountAsync(x => x.TransportRequestId == ot.RequestId));
        var rejectedOt = await service.SubmitAsync(otCommand with { Purpose = "Unapproved OT work" },
            "sql-integration-ot-reject-0001", fingerprint, CancellationToken.None);
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        var rejectedConfirmation = Regex.Match(notificationSender.Sent[^1].ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
        Assert.True(rejectedConfirmation.Success);
        Assert.NotNull(await confirmationService.ConfirmAsync(rejectedConfirmation.Groups[1].Value, CancellationToken.None));
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        var rejectedDetail = await gaService.OtDetailAsync(gaId, rejectedOt.RequestId, CancellationToken.None);
        var rejected = await gaService.VerifyOtAsync(gaId, rejectedOt.RequestId,
            new GaOtVerifyCommand(rejectedDetail!.RevisionNumber, "rejected", "OT entry was declined."),
            CancellationToken.None);
        Assert.Equal("Rejected", rejected?.Status);
        Assert.Equal("Rejected", rejected?.VerificationStatus);
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        Assert.Contains("OT entry was declined.", notificationSender.Sent[^1].Message);

        await service.SubmitAsync(
            command with { Destination = "Inactive approver destination" },
            "sql-integration-inactive-0001", fingerprint, CancellationToken.None);
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        var finalConfirmation = Regex.Match(notificationSender.Sent[^1].ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
        Assert.True(finalConfirmation.Success);
        Assert.NotNull(await confirmationService.ConfirmAsync(finalConfirmation.Groups[1].Value, CancellationToken.None));
        Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
        var finalApproval = Regex.Match(notificationSender.Sent[^1].ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
        Assert.True(finalApproval.Success);
        var approverId = Guid.Parse("019a2aa0-0000-7000-8000-000000000002");
        await verification.DepartmentApprovers
            .Where(x => x.UserAccountId == approverId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.IsActive, false));
        Assert.Null(await approvalService.ReadAsync(finalApproval.Groups[1].Value, CancellationToken.None));
        Assert.Null(await approvalService.DecideAsync(
            new PublicApprovalActionCommand(finalApproval.Groups[1].Value, "approve", ""),
            CancellationToken.None));
        await verification.DepartmentApprovers
            .Where(x => x.UserAccountId == approverId)
            .ExecuteUpdateAsync(setters => setters.SetProperty(x => x.IsActive, true));
        clock.Advance(TimeSpan.FromHours(73));
        Assert.Null(await approvalService.ReadAsync(finalApproval.Groups[1].Value, CancellationToken.None));

        await GaFleetImportSqlChecks.VerifyAsync(fleet, verification, gaId);
        await VerifyAssistedBookingsAsync(scope.ServiceProvider, verification, processor, notificationSender, gaId, approverId);
        await GaFleetSqlChecks.VerifyHistoryAsync(fleet, gaService, otAssignmentService, verification, vehicle,
            gaId, first.RequestId, ot.RequestId, rejectedOt.RequestId);

        await GaPlanningSqlChecks.VerifyAsync(scope.ServiceProvider, verification, gaId, first.RequestId);
        await GaPlanningEvidenceSqlChecks.VerifyAsync(scope.ServiceProvider, verification, gaId, first.RequestId);
        await VerifyOrdersAsync(scope.ServiceProvider, verification, processor, notificationSender, clock, gaId, first.RequestId, approverId);

        clock.Advance(TimeSpan.FromDays(31));
        Assert.Null(await tripAccess.ReadAsync(trackingToken, false, ctRead));
        Assert.Null(await tripAccess.ReadAsync(documentToken, true, ctRead));

        async Task<WorkflowNotification[]> DecideAndVerifyAsync(
            WorkflowNotification notification,
            string action,
            string reason,
            string expectedStatus,
            string expectedNumber)
        {
            var link = Regex.Match(notification.ActionUrl!.AbsoluteUri, "token=([A-Za-z0-9_-]+)");
            Assert.True(link.Success);
            var approvalToken = link.Groups[1].Value;
            var preview = await approvalService.ReadAsync(approvalToken, CancellationToken.None);
            Assert.Equal(expectedNumber, preview?.RequestNo);
            var decision = await approvalService.DecideAsync(
                new PublicApprovalActionCommand(approvalToken, action, reason), CancellationToken.None);
            Assert.Equal(expectedStatus, decision?.Status);
            Assert.Null(await approvalService.ReadAsync(approvalToken, CancellationToken.None));
            Assert.Null(await approvalService.DecideAsync(
                new PublicApprovalActionCommand(approvalToken, action, reason), CancellationToken.None));
            var sentBefore = notificationSender.Sent.Count;
            Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
            Assert.True(await processor.ProcessOneAsync(CancellationToken.None));
            var notices = notificationSender.Sent.Skip(sentBefore).ToArray();
            var recipients = notices.Select(x => x.RecipientEmail).ToArray();
            Assert.Contains("phooriwat.pungpech@yageo.com", recipients);
            Assert.Contains("ga@example.invalid", recipients);
            return notices;
        }
    }

    private static async Task SeedReferenceDataAsync(CarServiceDbContext context)
    {
        if (await context.Departments.AnyAsync())
        {
            return;
        }

        var timestamp = DateTimeOffset.Parse(
            "2026-10-27T03:00:00Z",
            System.Globalization.CultureInfo.InvariantCulture);
        var department = new Department
        {
            Id = Guid.Parse("019a2aa0-0000-7000-8000-000000000001"),
            Code = "GA",
            Name = "General Affairs",
            IsActive = true,
            CreatedAtUtc = timestamp,
            UpdatedAtUtc = timestamp,
        };
        var approver = new UserAccount
        {
            Id = Guid.Parse("019a2aa0-0000-7000-8000-000000000002"),
            EmployeeId = "7654321",
            FullName = "Test Approver",
            Email = "approver@yageo.com",
            DepartmentId = department.Id,
            Role = UserRole.Approver,
            IsActive = true,
            CreatedAtUtc = timestamp,
            UpdatedAtUtc = timestamp,
        };
        var gaAdmin = new UserAccount
        {
            Id = Guid.Parse("019a2aa0-0000-7000-8000-000000000003"),
            EmployeeId = "7654322", FullName = "Test GA Admin",
            Email = "ga.admin@yageo.com", DepartmentId = department.Id,
            Role = UserRole.Admin, IsActive = true,
            CreatedAtUtc = timestamp, UpdatedAtUtc = timestamp,
        };
        context.Departments.Add(department);
        context.UserAccounts.Add(approver);
        context.UserAccounts.Add(gaAdmin);
        context.DepartmentApprovers.Add(new DepartmentApprover
        {
            DepartmentId = department.Id,
            UserAccountId = approver.Id,
            IsActive = true,
            CreatedAtUtc = timestamp,
            UpdatedAtUtc = timestamp,
        });
        await context.SaveChangesAsync();
    }

    private sealed class FixedTimeProvider(DateTimeOffset utcNow) : TimeProvider
    {
        private DateTimeOffset _utcNow = utcNow;
        public override DateTimeOffset GetUtcNow() => _utcNow;
        public void Advance(TimeSpan duration) => _utcNow = _utcNow.Add(duration);
    }

    private sealed class RecordingNotificationSender : IWorkflowNotificationSender
    {
        public List<WorkflowNotification> Sent { get; } = [];
        public int FailuresRemaining { get; set; }

        public Task<WorkflowDeliveryResult> SendAsync(
            WorkflowNotification notification,
            CancellationToken cancellationToken)
        {
            Sent.Add(notification);
            if (FailuresRemaining > 0)
            {
                FailuresRemaining--;
                return Task.FromResult(new WorkflowDeliveryResult(false, 503, "Notification provider rejected the request."));
            }
            return Task.FromResult(new WorkflowDeliveryResult(true, 200, null));
        }
    }
}

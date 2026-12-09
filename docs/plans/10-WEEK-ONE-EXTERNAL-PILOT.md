# TOKIN Car Service one-week external pilot

## December 22 delivery target

Aim to have the first external test ready by **Tuesday, December 15, 2026** and close the pilot by **Tuesday, December 22, 2026**. The time in between is for tester feedback, fixes, and a final run from outside the company network.

| Date | Milestone |
| --- | --- |
| December 10 | Confirm the online backend, hosting, employee access, and the company Teams test workflows. Netlify and Supabase remain the recommended starting point. An online SQL Server pilot depends on having an approved API host and dedicated test database available at this checkpoint. |
| December 15 | Have an HTTPS URL ready for invited employees, verify home-screen installation on Android and iPhone, and complete the synthetic off-site booking from submission through GA assignment. |
| December 16–21 | Collect off-network tester feedback, fix issues that block the booking or compromise access or data integrity, and rerun the affected checks. |
| December 22 | Repeat the full booking from outside the company network and record the deployed revision, test results, and open issues. |

## Pilot outcome

Give designated employees an HTTPS URL they can open outside the company network. Use synthetic records for one off-site business trip. An employee submits and confirms the request, an approver makes a decision, and a GA administrator assigns a vehicle and driver. The requester verifies the final status or assignment notification. Collect feedback on the existing forms and GA queue before deciding which screens or features to redesign.

The off-site workflow is the proposed starting scope. OT, Tiger Space verification, reporting, contractor billing, and automated LINE delivery can be evaluated after this pilot.

## Booking workflow and feature scope

Employees request a date, time, and preferred vehicle. The designated approver reviews the request, then GA confirms the actual vehicle and driver. Each role sees the status relevant to their work. At trip completion, mileage and expenses contribute to fleet usage and cost reports.

| Requirement | Current project and work to plan |
| --- | --- |
| Web and phone booking | The off-site form already collects date, time, pickup, and destination. The app has phone home-screen installation metadata. Add a vehicle preference to the employee form if needed. For the pilot, GA assigns the actual vehicle after approval. The OT form currently applies an 08:00–16:00 Thailand-time submission window. |
| Configurable approvals and Teams alerts | The off-site path uses one designated approver. The Teams-only contract covers confirmation, approval and assignment notifications. Confirm whether the supervisor and manager are alternatives or must approve in sequence, and under which conditions. |
| GA assignment and booking status | GA can assign a vehicle and driver. The existing flow has status views and workflow notifications. Add and test live status updates for authorized requesters, approvers, GA, and drivers on the selected backend. |
| Instant LINE driver notifications | GA can copy dispatch details into LINE and record that they were sent. Automatic driver messages are additional work. |
| Vehicle usage and expenses | The existing project includes a fleet calendar, mileage and fuel, toll, and parking fields, plus Excel and PDF report screens. Verify trip completion and the usage and cost totals on the selected backend. |
| Thai, English, and Japanese | The current UI contains English and some Thai copy. Plan a language selector and translations for screens, validation messages, and notifications in all three languages. |

For December 22, use one off-site request with a single department approval, GA assignment, and requester status confirmation as the acceptance workflow. Include employee-only booking access and phone installation in the pilot. Treat the approval chain, preferred vehicle options, automatic LINE messages, report scope, and languages as product decisions to confirm.

## Desktop and phone access

Use one installable web app for all devices. On a PC or laptop, open the HTTPS URL in a browser. On Android, open the URL in Chrome and select **Install** from the menu. On iPhone, open the URL in Safari, choose **Add to Home Screen**, and turn on **Open as Web App** if shown. The phone icon opens the same app. Hosting within the free quotas avoids a new subscription, and browser installation avoids app-store accounts and fees. [Android installation](https://support.google.com/chrome/answer/9658361?co=GENIE.Platform%3DAndroid) · [iPhone installation](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/ios)

Employees and approvers use secure links in Microsoft Teams. A requester receives a Teams confirmation card and a link to view their booking. The designated approver receives a separate Teams approval card. GA administrators sign in to assign vehicles and drivers. The company email field identifies the employee's Microsoft 365 Teams account. [Teams delivery runbook](../runbooks/WORKFLOW_OUTBOX_OPERATIONS.md)

For employee-only use, check requester eligibility on the server against the approved pilot roster before sending confirmation and verify that request and approval actions require the appropriate scoped link. The current form is reachable by anyone with its URL, and company-domain validation alone does not establish pilot eligibility. Check that links reach the intended private Teams chats and that anonymous visitors cannot browse booking records or employee directory data.

### Mobile interface and notifications

The booking home page puts off-site requests, OT transport, and request tracking at the top. The tracking screen accepts the secure link from Teams and displays the current booking through the existing management page. Verify both screens in a desktop browser and on an installed phone. At a 320 × 568 viewport, all three booking actions and the tracking input should be reachable on the first screen of their respective pages.

For the pilot, use Teams chat notifications on desktop or web and on the Teams mobile app. Verify that a test employee receives the confirmation, approval outcome, and assignment card on both devices and can open each secure action. Decide whether TOKIN Transport should send its own background push alerts in a later build. That would require opt-in permission and a way to link the device subscription to an authorized booking or employee. [Teams notification settings](https://support.microsoft.com/en-us/teams/notifications-settings/manage-notifications-in-microsoft-teams)

## Choose the online backend on day one

| Path | Setup | Week-one trade-off |
| --- | --- | --- |
| **Recommended for the fastest online test** | Separate Netlify Next.js site and Supabase project. Use the complete migration chain, relevant Edge Functions, synthetic tester accounts, and a test workflow delivery endpoint. Exercise the .NET migration in parallel against disposable local SQL Server. | Uses the existing staging architecture and tests the complete hosted workflow. Provides separate evidence for SQL Server behavior. |
| **Online .NET and SQL Server** | Separate Next.js site, dedicated SQL Server database and .NET API host, plus Supabase Auth for GA sign-in. Use matching active GA accounts, server-side gateway signing, protected persistent Data Protection keys, and an HTTPS delivery endpoint. | Exercises the migration online. The API host, database, storage, certificate, and delivery endpoint must be available early in the week. Start with the existing off-site flow and review any linked page that still reads Supabase data. |

SQL Server is the recorded production target. The staging implementation is also a reference for migration parity. [ADR-008](../ADR-008-sql-server-dotnet-migration.md)

Netlify's credit-based Free plan has a hard limit of 300 monthly credits. The Supabase Free plan includes 500 MB of database space and can pause a project after seven days of low activity. Check that the company account has a spare free project and confirm the actual Netlify account plan before creating a site. [Netlify pricing](https://www.netlify.com/pricing/) · [Supabase billing](https://supabase.com/docs/guides/platform/billing-on-supabase) · [Supabase project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)

Netlify's credit-based Free plan limits private projects to the team owner. With Netlify Free, the app and backend must enforce access to booking actions and protected data before opening the pilot to the employee group. If the entry page itself must be private, choose a host or access layer that can admit the intended audience. [Netlify project visibility](https://docs.netlify.com/manage/security/secure-access-to-sites/project-visibility/)

For the SQL Server path, first check whether IT already has an approved nonproduction host with a private SQL Server. Azure SQL Database's free offer is a fallback candidate. Validate the EF migrations, workload behavior, and network connectivity against Azure SQL before selecting it. Set the database to pause at its monthly cap. Azure Container Apps has a compute allowance, but an always-running delivery worker and persistent storage can incur charges. Confirm the whole setup fits a zero-cost budget before provisioning. [Azure SQL Free offer](https://learn.microsoft.com/en-us/azure/azure-sql/database/free-offer) · [Container Apps pricing](https://azure.microsoft.com/en-us/pricing/details/container-apps/) · [Container Apps persistent storage](https://learn.microsoft.com/en-us/azure/container-apps/storage-mounts)

## Seven-day sequence

| Day | Frontend | Backend and testing |
| --- | --- | --- |
| 1 | Establish the TypeScript, production build, and browser smoke baselines. Confirm the off-site entry page and GA login. | Select the online backend. Confirm the pilot environment owner and approved test delivery route. Run .NET tests with a fresh SQL Server. |
| 2 | Configure a separate HTTPS preview using the provider URL. Set the frontend backend mode and approved Microsoft 365 account domain. | Replay migrations into a clean pilot database, provision synthetic roles and reference data, and configure private Teams delivery. Verify application and database readiness separately. |
| 3 | Run the off-site form at desktop and mobile widths. Fix submission errors and unclear confirmation or status messages encountered in the walkthrough. | Send a synthetic request through confirmation and an approval decision. Verify saved state, one-time links, and delivery to the test Teams accounts. |
| 4 | Open the GA queue and assign a vehicle and driver. Verify the requester sees the resulting status or receives the assignment message. | Check that the assignment and audit entry persist after a reload or restart. Verify a retry leaves one request or assignment and that access is enforced for GA roles. |
| 5 | Run the browser smoke suite against the HTTPS URL. Verify the whole flow from a phone using mobile data. | Rehearse the release and rollback. Check rejected and expired actions, delivery retry behavior, and readiness after a restart. |
| 6 | Give the walkthrough to designated testers and record the steps they get stuck on. | Triage defects by impact on access, workflow completion, or data integrity. Fix and rerun the affected tests. |
| 7 | Rerun the off-network walkthrough and publish the pilot result to the project team. | Record the deployed revision, test evidence, known gaps, and decision to extend or close the pilot. Use the evidence to prioritize the next feature discussion. |

## Release evidence

- Record the HTTPS URL, deployment commit, and frontend and backend verification results. The current Next.js health endpoint checks Supabase readiness. In SQL Server mode, verify `/api/transport/reference/departments` against seeded pilot departments as well. The .NET `/api/health` endpoint checks process liveness. [SQL Server pilot guide](../../deploy/pilot/README.md)
- Complete the same synthetic booking in a browser through submission, confirmation, approval, and GA assignment. Record the booking number, state transitions, and delivery result. Verify the mobile layout and an understandable error message when a required field is missing.
- Confirm that anonymous users and ordinary users cannot open the GA queue or assign vehicles. Verify expired or already-used workflow links cannot change the booking again, and that a submitted booking keeps its identity when retried.
- Use dedicated pilot secrets, accounts, and synthetic data throughout. Route workflow messages to approved test Teams accounts. Verify both the public base URL embedded in action links and the actual recipient routing. Exercise a Teams delivery failure and verify it appears in the operator's delivery history. [Workflow outbox runbook](../runbooks/WORKFLOW_OUTBOX_OPERATIONS.md)
- Keep the pilot URL restricted to the intended audience with the access controls available on the chosen host. Verify the protection from outside the company network and rehearse disabling the pilot site and delivery schedule. Confirm remaining dependency advisories are addressed or explicitly accepted before opening the pilot to testers.

## Running the browser smoke checks

```powershell
npm ci --ignore-scripts
npx playwright install --no-shell chromium
npm run test:e2e
```

The default command starts a local Next.js development server on `127.0.0.1:3100` with demo mode enabled and Supabase variables cleared. It verifies the off-site form at mobile width, the OT booking window, the GA entry page, and the health response for a disconnected database. To check a deployed pilot, set `$env:BASE_URL` to its HTTPS origin before running `npm run test:e2e`. The deployed check requires Supabase readiness and verifies that an anonymous request for the GA queue is redirected to sign-in. Run it from an environment that can reach the pilot URL.

## Test baseline on 7 December 2026

- TypeScript passed, all 102 Vitest tests passed, and the Next.js production build passed with CI-style placeholder public credentials.
- All four Playwright smoke checks passed against local Next.js. The PR quality gate now runs these checks.
- All 23 .NET tests passed, including the opt-in integration test with a fresh, disposable SQL Server 2022 database and a fake sender. The test executes submission, confirmation, approval, and GA workflow operations.
- The production dependency scan reports six moderate findings in the Excel export dependency chain. Updating the PDF library's DOMPurify dependency resolved the high-severity finding.
- The hosted URL, real test delivery route, and off-network walkthrough still need to be verified in the selected pilot environment.

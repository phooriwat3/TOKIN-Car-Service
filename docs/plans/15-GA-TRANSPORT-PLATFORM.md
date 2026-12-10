# GA transport platform roadmap

## Baseline before Phase 1

The deployed-stack reference is Next.js with Supabase Auth, PostgreSQL row-level security, and atomic workflow functions. The SQL Server pilot uses a separate .NET service and a signed GA gateway. Its private hosting and approved HTTPS ingress requirements are documented in [the pilot runbook](../../deploy/pilot/README.md). Public employee tracking and approval links already carry their own access credentials.

Bookings and Schedule already cover GA review, overtime verification, daily vehicle and driver entry, date and plate filters, and opening a service day from an assignment. The Supabase direct OT RPC checks the admin role, resolves the active employee, and records both the employee and the creating administrator. Its Tiger Space and documented manager-exception paths are distinct. Off-site booking on behalf of an employee and SQL Server direct creation need separate work.

Existing vehicle and driver records, remembered transport units, request-level passenger assignments, batch grouping, and dispatch history provide starting points. The existing batch UI saves separate booking updates. A pooled trip needs a single transactional write across all affected bookings. A vehicle roster, remembered vehicle/driver combinations, and immutable trip snapshots serve different purposes.

Teams sends already flow through the workflow outbox with deduplication and retry state. The legacy personal notifications table stores user-addressed messages. GA-ready events are shared operational events and already contain their own identity and delivery history. Phase 1 stores only each administrator's read receipt against that event.

## Implementation sequence

| Phase | Deliverable | Verification before moving on |
| --- | --- | --- |
| 1 · GA notification center | Supabase and local demo. GA menu, unread count, chronological history, Bangkok timestamps, booking links, delivery state and individual read/unread. | Verify active-admin authorization, isolation between admins, retry-safe read changes, paging, mobile layout and zero new outbound events. |
| 2 · Assisted booking and backend parity | Extend the existing on-behalf flow to off-site requests with department approval. Add SQL pilot parity for assisted booking and notifications. Preserve employee identity, authenticated creator identity, HR verification and historical records. Review authorized remote access against the pilot runbook. | Exercise admin, specialist, inactive and expired sessions. Check normal approval, direct OT verification and authorized exceptions separately. Verify concurrent retries create one request and one intended notification. Validate HTTPS and private database access only in an approved test deployment. |
| 3 · Vehicles and service providers | Add, edit, find, reuse and archive fleet vehicles and providers. Add vehicles during assignment and maintain the driver on each trip. | Verify archive and restore, retained trip details, normalized plate uniqueness, optional providers, assignment without a driver, later driver edits and backend parity. Excel import is deferred. |
| 4 · Transport Planning | Assemble unassigned requests and riders into editable vehicle runs. Support several requests in one vehicle and splits by passenger. Show occupied and remaining seats. Offer inline vehicle creation and allow the driver to be supplied later. Add desktop drag-and-drop and mobile multi-select/tap using the same save command. | Test exact capacity, overcapacity, additional-vehicle guidance, duplicate passengers, removal, regrouping and reassignment. Run simultaneous saves against one seat, one passenger, and overlapping vehicle bookings. Roll back the entire failed command. Test adjacent trips, driver availability, and assignment with no driver. |
| 5 · Recommendations | Rank available vehicles and compatible passenger groups using service date, pickup window, normalized destination or explicitly verified routes, remaining seats, route history and provider. Show the reason for each suggestion. GA can select another suitable vehicle or add one. | Use matching, near-matching and unknown routes, including a Bang Na history fixture. Exclude unavailable and overcapacity candidates. Confirm that a suggestion only changes the plan after GA edits or accepts and saves it. |
| 6 · Consolidated orders | Preview, copy and export selected runs, grouped by provider. Include trip times, vehicle, available driver details, pickup, destination, passenger count and list, and instructions. Preserve separate orders or employee notices for remaining vehicles. Record order revisions and delivery history. | Select six of ten vehicles for one provider. Verify the other four are excluded, recipient access is checked, only necessary passenger details appear, and external delivery requires explicit confirmation. Test accepted, failed, retry and duplicate delivery states. |

Expose each menu only when its backing workflow is implemented for the active backend. The intended order is Bookings, Transport Planning, Schedule, Vehicles, Service Providers, Notifications. Future phases retain the employee portal, GA-only writes, existing APIs and Teams workflows.

## Phase 1 handoff

The history endpoint returns 25 events per page, sorted by timestamp and event ID, plus the total and unread count. It returns booking references and workflow delivery state. Payloads, recipients, secure-link tokens and delivery errors stay out of the response. PostgreSQL resolves the reader from the authenticated session. Closing a browser or changing a read receipt has no effect on delivery. “Workflow accepted” describes the existing worker acknowledgement.

The center reflects retained GA outbox events. A booking with no GA event has no corresponding notification. Events follow the existing booking/outbox retention policy. The SQL pilot menu is hidden until phase 2. Browser screenshots use local demo data. Actual Teams receipt, hosted sign-in, remote ingress and SQL Server parity are outside the Phase 1 verification.

### Files

| Area | Files |
| --- | --- |
| Navigation and backend selection | `app/layout.tsx`, `components/app-shell.tsx`, `app/admin/notifications/page.tsx` |
| Inbox and read controls | `components/ga-notifications.tsx` |
| Database | `supabase/migrations/20261209090000_ga_notification_center.sql` |
| Verification | `scripts/test-ga-notification-history.sql`, `lib/route-access.test.ts`, `e2e/admin-operations.spec.ts`, `e2e/ga-notifications.spec.ts` |
| Handoff | This roadmap and the three captures in `docs/test-results/ga-platform-phase-1/` |

### Screenshots

[Desktop, 1440px](../test-results/ga-platform-phase-1/notifications-desktop.png) · [Tablet, 820px](../test-results/ga-platform-phase-1/notifications-tablet.png) · [Phone, 390px](../test-results/ga-platform-phase-1/notifications-mobile.png)

### Verification results

- TypeScript passed. All 114 unit tests and 19 Chromium tests passed. The three inbox browser cases used the local demo and verified read/unread, reload persistence, related-request navigation and viewport fit.
- Applied the complete repository migration chain to a disposable, network-isolated PostgreSQL 18 instance with local Supabase auth roles and identity helpers. The rollback-only SQL regression passed with 27 GA events, one employee event, two admins and all five outbox states.
- Verified page boundaries, exact unread counts, the absence of payloads in history, denial for inactive and non-admin readers, restricted direct table access, idempotent read changes, and separate receipts per admin. Outbox counts and delivery states survived read/unread operations.
- Capacity, competing assignments, availability conflicts and route-recommendation tests are acceptance gates for phases 3–5. Phase 1 introduces no allocator or route inference.

## Phase 2 handoff — implemented and verified locally

**Bookings → Create booking** opens one responsive form for Off-site and Overtime. GA can search the active employee directory by name or employee ID. The first employee is the requester. Up to 20 employees in one department can share the journey, purpose and applicable verification route. GA can remove passengers before submission. Both backends resolve employees and the creating administrator on the server. A successful submission returns to Bookings, including requests that still require review.

| Request | Gate and resulting work |
| --- | --- |
| Off-site | Both backends select an active approver from the department mapping, record the group, and enter pending approval. A missing mapping stops creation. The existing approval action and secure review link govern the decision. |
| Overtime with Tiger OpenSpace verification | Submit one employee per request because the existing Tiger report matches the requester. Supabase retains its established HR-direct lifecycle of approved transport with a separate pending HR check. SQL Server places the request in its existing pending OT verification queue. Each backend retains its assignment rules. |
| Overtime manager exception | GA explicitly selects the exception for the whole group. Both backends record the exception, mark verification as unnecessary and make the approved ride eligible for assignment. |

The submission key covers a single intended request. The form reuses it on retry and can recover it from the same browser tab after a reload. A transaction records the request, roster, authenticated creator, workflow event and command receipt. Replaying a command returns the prior result. Reusing its key with different content fails. Each backend keeps delivery retries in its existing outbox. The Supabase worker builds the approval card with the existing callback and registers the review-token hash at delivery time.

SQL Server Notifications now shows chronological GA event history, Bangkok timestamps, delivery state, related bookings and per-admin unread counts. A read receipt affects only its administrator. Related requests open even after rejection or while awaiting OT verification. The two database migrations add nullable roster identity and command receipts in PostgreSQL, and per-admin notification receipts in SQL Server. Historical bookings retain their existing data.

### Files changed for Phase 2

| Area | Files |
| --- | --- |
| Shared booking flow | `app/admin/bookings/new/page.tsx`, `components/admin-direct-booking-form.tsx`, `components/admin-bookings-home.tsx`, `components/sql-ga-assignments.tsx`, `components/app-provider.tsx`, `components/booking-detail.tsx`, `components/request-form-details.tsx`, `lib/types.ts`, `lib/supabase/repository.ts` |
| SQL gateway and notification UI | `app/api/transport/ga/{booking-employees,bookings,notifications}/`, `app/admin/notifications/`, `app/layout.tsx`, `components/app-shell.tsx`, `components/ga-notifications.tsx`, `components/notification-booking.tsx` |
| PostgreSQL and Teams | `supabase/migrations/20261209090001_ga_assisted_booking.sql`, `supabase/functions/process-workflow-outbox/index.ts`, `supabase/functions/_shared/assisted-delivery.ts`, `supabase/functions/_shared/assisted-review-token.ts` |
| SQL Server API and domain | Under `src/backend/src`: `GaBookingEndpoints.cs`, `GaNotificationEndpoints.cs`, `Program.cs`, `GaBookingContracts.cs`, `WorkflowEntities.cs` |
| SQL Server persistence and workflow | `GaBookingService.cs`, `GaAssignmentService.cs`, `GaOtAssignmentService.cs`, `DependencyInjection.cs`, `PublicRequestSubmissionService.cs`, `PublicRequestConfirmationService.cs`, `WorkflowDelivery.cs`, `CarServiceDbContext.cs`, `ModelConfiguration.cs`, the `20261209072511_AddGaNotificationReads` migration and designer, and `CarServiceDbContextModelSnapshot.cs` |
| Verification | `scripts/test-ga-assisted-booking.sql`, `GaBookingSqlServerTests.cs`, `GaNotificationSqlChecks.cs`, `lib/sqlserver-notifications.test.ts`, `lib/assisted-review-token.test.ts`, `e2e/ga-assisted-booking.spec.ts`, `e2e/ga-notifications.spec.ts`, `e2e/admin-operations.spec.ts` |

### Local verification

- TypeScript and the production-mode Next.js build passed. All 119 Vitest cases and 21 Chromium browser tests passed. The desktop test created a two-person off-site booking and the phone test created an overtime booking. Both checked that the request appeared immediately and survived reloading Bookings.
- The complete migration chain and both GA SQL regressions passed in disposable PostgreSQL 18.4. Twelve concurrent clients submitted one command 24 times. The database held one booking, two passengers, one approval action and one outbox event. Tests also exercised actual approval, HR exceptions, incompatible groups, invalid dates, creator spoofing and restricted access.
- All 24 .NET tests passed with SQL Server integration enabled against disposable LocalDB databases. Coverage included concurrent retries, missing or inactive authorization, expired gateway signatures, notification paging, per-admin receipt isolation and booking links across all five GA event types.
- Browser screenshots use local demo employees. [Desktop off-site group booking](../test-results/ga-platform-phase-2/assisted-desktop.png) · [Mobile overtime booking](../test-results/ga-platform-phase-2/assisted-mobile.png)

### Remaining verification and later phases

Hosted sign-in, authorized remote ingress, private database connectivity in the deployment environment, and receipt by a live Teams recipient require an approved test deployment. Local checks exercised the signed gateway, database workflows, card construction and delivery state. No external messages were sent and no production data was changed. Vehicle management, cross-request passenger pooling, seat allocation, recommendations and consolidated orders remain in phases 3–6.

## Phase 3 handoff — flexible vehicles and service providers

GA now has **Vehicles** and **Service Providers** alongside Bookings, Schedule and Notifications. Vehicles have a plate, type, passenger seating capacity and ownership class. Company-owned, regularly hired and temporary vehicles all use the same assignment workflow. The provider and contact number are optional. Providers have a company name, optional contact number and a list of associated active vehicles.

GA can search, edit, archive and restore records. Archived plates remain reserved, including case, space and hyphen variants. An unregistered plate from a past manual assignment can be found through vehicle search or the plate field in **Add vehicle**. GA confirms its type and enters its seat count before saving. A renamed vehicle’s previously linked plate is excluded from these suggestions. Historical records supply the observed plate and type only.

### Assignment and history

- Off-site and OT assignment can select an active roster vehicle or open **Add vehicle** inline. The saved vehicle is selected immediately and the booking draft stays open. A vehicle can be assigned while its trip driver is pending.
- **Save trip driver** updates the individual trip unit. Driver handoff requires saved driver details. Existing department approval and HR verification gates still apply.
- Assignment stores the roster ID and trip details captured at assignment time. Edits and archival retain the booking, service date, route, vehicle and driver history. Schedule uses stable vehicle IDs for availability and retains historical trip rows.
- Supabase reuses the vehicle master and its assignment records. The migration preserves existing near-duplicate legacy plates and their separate IDs, prevents new duplicates, and snapshots older relational assignments. Existing unclassified roster entries default to company-owned. GA can correct their ownership class.
- SQL Server adds the reusable roster and providers to the transport schema. Existing transport units keep their trip snapshots. An additive vehicle reference connects new assignments to the roster. Trip-driver changes preserve prior dispatch history.

### Changed files

| Area | Main files |
| --- | --- |
| Navigation and administration | `components/app-shell.tsx`, `app/admin/vehicles/page.tsx`, `app/admin/service-providers/page.tsx`, `app/admin/calendar/setup/page.tsx`, `components/admin-daily-transport-setup.tsx` |
| Fleet directory and inline editor | `lib/use-fleet.ts`, `components/fleet-directory.tsx`, `components/fleet-editor.tsx`, `components/fleet-vehicle-picker.tsx`, `app/api/transport/ga/fleet/` |
| Trip assignment and display | `components/admin-assignment-panel.tsx`, `components/admin-batch-assignment-modal.tsx`, `components/sql-ga-assignments.tsx`, `components/sql-ga-ot-assignments.tsx`, `components/sql-trip-driver-editor.tsx`, `components/booking-detail.tsx`, `components/booking-table.tsx`, `components/driver-dispatch-slip-modal.tsx`, `components/fleet-calendar.tsx`, `components/fleet-timeline-view.tsx`, `lib/assignment-pdf.ts` |
| Client data and rules | `components/app-provider.tsx`, `lib/types.ts`, `lib/demo-trip-assignment.ts`, `lib/operations-queue.ts`, `lib/supabase/repository.ts` |
| PostgreSQL | `supabase/migrations/20261209090002_ga_fleet_directory.sql`, `scripts/test-ga-fleet.sql` |
| SQL Server | Fleet endpoints, contracts, entities and service; GA and OT assignment services and contracts; workflow delivery, EF configuration and snapshot. Migrations `20261209074337_AddGaFleet` and `20261209074750_TrackTripDriverDispatch` under `src/backend/src/Tokin.CarService.Infrastructure/Persistence/Migrations/`. |
| Regression tests | `e2e/ga-fleet.spec.ts`, `e2e/admin-operations.spec.ts`, `lib/demo-trip-assignment.test.ts`, `lib/route-access.test.ts`, `lib/sqlserver-notifications.test.ts`, `GaFleetSqlChecks.cs` and `PublicRequestSqlServerTests.cs` |

### Screenshots

[Vehicle directory, desktop](../test-results/ga-platform-phase-3/vehicles-desktop.png) · [Vehicle directory, phone](../test-results/ga-platform-phase-3/vehicles-mobile.png) · [Vehicle editor, phone](../test-results/ga-platform-phase-3/vehicle-editor-mobile.png) · [Service providers, desktop](../test-results/ga-platform-phase-3/providers-desktop.png)

### Verification and remaining issues

- All 127 Vitest cases and 25 Chromium browser tests passed. Desktop and mobile cases exercised provider creation, vehicle editing, normalized duplicate rejection, search, archive, restore and persistence. Browser tests also created a temporary vehicle inside an assignment, saved the driver after a reload, reopened the archived vehicle’s trip and registered an older manually entered plate.
- All 24 .NET tests passed with SQL Server integration enabled. The complete migration chain and the first three GA regression suites passed on PostgreSQL 18.4. Both databases rejected competing assignments to the same vehicle. Coverage included adjacent bookings, capacity, conflicting drivers, archived vehicles, legacy history and late driver edits. PostgreSQL also exercised simultaneous duplicate registration and independent edits to two trip units.
- The production-mode Next.js build and TypeScript checks passed locally. No deployment or production data changes were performed.

Browser captures and browser workflow tests use local demo records. The database suites run independently against disposable PostgreSQL and SQL Server LocalDB. Hosted sign-in, remote ingress and live Teams delivery still require an approved test environment. The historical record for a pre-migration master-only assignment captures the vehicle details available at migration time; earlier edits cannot be reconstructed from a missing snapshot. Excel import, new passenger grouping, the planning workspace and recommendations remain deferred.

## Phase 4 handoff

Transport Planning opens from the GA navigation. Select a service date to see eligible passengers grouped by destination and departure window. Select passengers to start a run, or drag passengers between runs. Adding a vehicle uses the fleet editor. Saving applies the entire day's changes together and checks the version opened by the administrator.

A partial allocation reserves seats while the request remains approved. Completing all eligible riders projects the units into the booking's existing assignment. The administrator can edit the shared run in Transport Planning. Both database adapters validate passenger availability, vehicle capacity, and overlapping vehicle and driver assignments. Service times use the existing same-day booking window.

Browser coverage includes desktop pooling and splitting, mobile multi-select, inline vehicle creation, optional drivers, overcapacity feedback and persistence after reload. Database coverage exercises the authoritative save independently of the browser demo.

The phase passed 132 frontend unit tests, the production build, all 24 .NET tests with LocalDB integration, all six GA PostgreSQL scripts, 90 pgTAP assertions and three Deno tests. All 27 Chromium scenarios passed across the full run and the focused desktop/mobile rerun. The initial desktop drag target fell below the viewport.

[Desktop planning](../test-results/ga-platform-phase-4/planning-desktop.png) and [mobile planning](../test-results/ga-platform-phase-4/planning-mobile.png).

## Phase 5 handoff

Suggestions use a shared pickup, a departure window of up to 30 minutes, and either the same destination or an explicitly verified destination pair. GA can verify or retire a pair inside Planning. Pair compatibility is symmetric and specific to its pickup. Each stop in a suggested group must be compatible with every other stop.

The ranking favors vehicles that can take the group, then completed trip history for the route, then verified compatible route history and seat fit. Existing bookings, draft runs and earlier suggestions reserve their vehicles for the proposed window. The board shows the reason and seat count. Applying a suggestion edits the draft. GA can then merge, split, change the vehicle, or discard the draft before saving.

Phase 5 passed 136 frontend unit tests, the production build, all 29 Chromium cases, 24 .NET tests with LocalDB integration, seven GA PostgreSQL scripts, 90 pgTAP assertions and three Deno tests. The Phase 4 board also passed a subsequent uninterrupted run of all 27 browser cases.

[Desktop recommendations](../test-results/ga-platform-phase-5/recommendations-desktop.png) and [mobile recommendations](../test-results/ga-platform-phase-5/recommendations-mobile.png).

## Phase 6 handoff

GA can prepare an order from saved runs on a service day, select a subset belonging to one provider, and prepare separate orders for the remaining vehicles. A single vehicle without a provider can have an internal order. Each preview is built from the current saved plan. Confirmation checks the plan version, recipient and exact preview text before recording the snapshot.

Provider orders support plain-text copy and export after GA verifies the intended recipient. Recording a handoff is a separate GA action. Employee notices use one passenger on one run and a verified account. The notice excludes other passengers' names. The outbox records queue, retry, failure and provider acceptance states. A provider's manual handoff and a Teams workflow's acceptance have distinct labels in the order history.

The order history and recipient information are restricted to GA administrators. Test fixtures use synthetic providers, employees and vehicles. The existing workflow scheduler is outside this phase.

Phase 6 passed the production build, 142 frontend and worker unit tests, all 31 Chromium cases on the first attempt, the 24-test .NET suite with fresh LocalDB migrations, all eight GA PostgreSQL scripts, 90 pgTAP assertions and three Deno tests. Browser tests selected six of ten vehicles, verified the exact copied and downloaded content, and checked that an individual employee notice excluded another rider. The worker tests used recording senders.

Runs with ambiguous historical provider ownership require a new run or vehicle reassignment before external provider use. Hosted sign-in and real Teams delivery remain outside local verification. Excel import remains deferred.

[Provider order preview](../test-results/ga-platform-phase-6/provider-preview-desktop.png) and [individual employee notice](../test-results/ga-platform-phase-6/employee-notice-mobile.png).

## Controlled pilot checkpoint after Phase 6

From **Vehicles > Import Excel**, GA can download a blank template, preview every vehicle and confirm a batch of up to 100. Plate, type and passenger seats are required. Blank ownership defaults to company-owned and the preview shows that choice. Provider and phone are optional. Phone cells use text to preserve leading zeros. Active and archived vehicles reserve their plates. An invalid or competing batch rolls back together. Import adds vehicles to the existing roster for immediate planning and assignment.

The SQL Server API uses the existing fleet schema. Supabase requires migration `20261209123442_ga_import_fleet_vehicles.sql`. Deploy the matching API or migration before enabling the updated interface in a pilot environment. Recommendations and order history are requested when their planning tabs open. The order queue polls for updates while its tab is visible.

The browser suite covers the six GA screens and imported-vehicle selection. Separate disposable database journeys cover assisted booking, approval, assignment to an imported vehicle and one confirmed employee notification. The PostgreSQL journey verifies the queued event and replay. The SQL Server journey exercises delivery with a recording sender. Real GA and requester sign-in, profile row access, batch rollback and the signed SQL gateway have a separate [local authenticated pilot runbook](../runbooks/LOCAL_AUTHENTICATED_GA_PILOT.md).

Before pilot rollout, rehearse migration and restore on a disposable copy, configure the approved staff-only HTTPS origin and authentication redirects, verify the GA and requester accounts on the chosen backend, and agree who monitors failed deliveries and retries. Confirm the intended scheduler and a test recipient in an approved environment before enabling outbound delivery. This local verification leaves remote ingress, organizational identity settings, external delivery and production-volume timing for that rehearsal.

Local verification passed 149 frontend unit tests, 34 Playwright cases, 24 .NET tests with a disposable LocalDB, 90 pgTAP assertions, 11 GA PostgreSQL scripts and three Deno permission tests. The production build completed with one static-generation worker after the default parallel build exhausted host resources. At 320px the Planning and Service Providers breadcrumbs truncate; their full headings and primary actions remain visible.

Docker Desktop previously logged an out-of-disk write failure. After generated-cache cleanup its restart timed out waiting for WSL processes. The authenticated tests therefore ran against the official Auth and PostgREST binaries on loopback. Docker-based reproducibility still needs a host with sufficient free disk and memory.

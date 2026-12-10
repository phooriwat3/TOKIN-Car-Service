# TOKIN Transport controlled pilot release review

## Remediation candidate and pilot checklist

- [ ] **Database and storage owners** verify the candidate's Supabase migration ledger in an independent restoration and apply the role/privacy migration before building the client against it. The SQL Server candidate requires updated API code and a persistent, recoverable .NET Data Protection key ring and certificate. Compare row counts, select representative historical bookings and verify outstanding links through an approved restored environment.
- [ ] **HR and privacy owner** decide who may receive operational multi-rider information. The requester summary and individual notice represent the permitted local baseline. Full manifests require a specific approved audience and channel.
- [ ] **IT** confirm a dedicated test project and SQL instance, environment-specific URLs and keys, HTTPS redirects, content and cache restrictions, least-privilege accounts, rollback ownership and recovery targets.
- [ ] **GA and IT** run the UAT scenarios below over the pilot origin with representative desktop and mobile devices. Include an expired or revoked link, a disabled GA, a large planning date and a requester attempting to read someone else's details.
- [ ] **Delivery owner** use a recording receiver first. Approve the designated Teams test account and record receiver idempotency and reconciliation procedures before enabling external delivery. Preserve pending records and delivery acknowledgements across rollback.
- [ ] **Release owner** confirm the reviewed application SHA, lockfile and migration checks before moving from synthetic to real data.

The sections below retain the original December 9 audit and local baselines. The December 10 evidence at the end records the fixes and tests performed after that audit.

**Application under review:** `542b170` on `feature/ga-transport-planning`, 9 December 2026. **Decision:** synthetic UAT can continue. Hold staff-data onboarding and external delivery until the responsible owners close the gates below. This review did not deploy, run migrations against a company database or contact a real employee or provider.

## Release gates

| Gate | Owner and acceptance evidence |
| --- | --- |
| Inactive GA access | Engineering: the SQL gateway checks role and active state. The Supabase function `notify-requester-assignment` reads only role before using privileged operations. Require a current active profile for each privileged operation and a regression showing that disabling a GA prevents new links, revocations and notifications. |
| Directory privacy | Engineering and privacy owner: the initial `drivers_read` and `vehicles_read` policies allow every authenticated account to select rows. The shared repository selects all driver columns. Restrict reads and returned fields to the operational need of each role. Verify with synthetic requester, disabled GA and active GA accounts. Navigation hiding cannot enforce this. |
| OT roster recipients | HR: the legacy multi-rider requester assignment can include other riders and stops, and the Supabase assignment document can identify employees. Approve a role and purpose for full manifests or minimize these paths. Test both the requester document and the individually addressed employee notice. |
| SQL employee tracking | Product and engineering: SQL request management supports changes-requested resubmission. General post-approval tracking and assignment/PDF retrieval do not have equivalent SQL-backed screens. Test each advertised link against the selected backend before inviting employees. |
| Workbook dependency | Engineering: production npm audit reports two high and five moderate affected package entries. ExcelJS brings in vulnerable unzipper. The GA UI loads the workbook into memory in the browser; this review found no server-side workbook extraction in that path. Validate patched dependency resolution and workbook round-trip, or record a scoped security disposition before real-data imports. Avoid a forced downgrade. [Upstream advisory](https://github.com/advisories/GHSA-2756-j7rr-9464) |
| Delivery, recovery and capacity | IT and GA: approve receiver identity, deduplication, rollback owner, tolerated data loss and recovery time. Time the selected hosted topology under realistic concurrency on desktop and cellular clients. The local review workstation experienced resource exhaustion. |

## Recommended pilot topology and environment

Use a dedicated Next.js build behind an organization-controlled HTTPS access layer with an invite list. For initial employee UAT, select a **dedicated Supabase project** as the booking system of record. Use its Auth, PostgreSQL policies/RPCs, REST and version-matched Edge Functions. This provides the widest existing employee tracking coverage. Use synthetic identities until the first three gates are closed. Keep Excel import behind the GA role. Use an approved test tenant and a recording receiver before any operator enables a Teams destination.

For SQL-target UAT, use a separate frontend and origin, Supabase Auth with active profiles, a server-only signed gateway to the private .NET API, and a dedicated SQL Server database. The GA email must match an active SQL account. Provision an application login with least privilege and a separate migration identity. Persist the .NET Data Protection key ring and its encryption certificate outside the container, with restricted and separately recoverable backups. Running two frontends against different stores is suitable for parity testing. Sending a single employee cohort through two writable stores makes reconciliation unsafe. Keep enduring production architecture decisions with the SQL migration owner.

- Use the npm lockfile, Node 22.12 or newer, npm 10 or newer, .NET 10 and the pinned EF tool (10.0.14). Record the exact SDK and runtime image used for release. Set the backend selector explicitly. Use the correct public Supabase URL and publishable key at **build time**, disable demo mode, and verify the allowed callback/recovery origins and session expiry on the pilot origin.
- Keep database credentials, delivery, scheduler, callback and SQL gateway secrets in the environment-specific secret store. Use separate values per purpose and environment. Do not put them in browser variables, tickets, screenshots or access logs. Mask query strings, tokens, passenger lists, contact details and exported order contents in observability and support.
- Use separate test employee, department approver, HR verifier, GA, finance and audit identities. Check revoked access as well as sign-in and sign-out. Keep private service destinations reachable only from the required components and verify TLS and origin settings.
- For the SQL API, Staging refuses to start without complete delivery configuration, and valid delivery configuration starts its hosted worker. Use an isolated HTTPS recording receiver and restricted egress for dry runs. A blank Teams URL is suitable only for the isolated Development review launcher.

## Migration and recovery checklist

1. Record the candidate SHA, image digest, dependency lock and target environment identity. Compare the actual migration ledger with all **62 Supabase migrations** or **nine EF migrations** in this release. The pinned EF tool reported no pending model changes. The target's applied ledger still needs a fresh check by the pilot DBA. Fleet import needs the final Supabase RPC migration and the corresponding SQL API build.
2. Take a pre-change backup, record size/time/checksum and restore into an independent target. For Supabase verify Auth/profile links, policies/grants, required extensions, functions and schema history. Track service settings, Edge Function versions and secrets separately. Back up storage objects separately if used. [Supabase backup guide](https://supabase.com/docs/guides/platform/backups)
3. For SQL, review an idempotent EF migration script from the pinned checkout. Restore the SQL database and separately recover the certificate and application key ring. Validate a previously issued synthetic link without exposing its token. A successful database restore alone cannot establish key recovery.
4. Disable ingress for pilot writes and suspend delivery while promoting or recovering. Record in-flight leases, queued event IDs, last accepted event and outstanding bookings. Rehearse migrations on the restored target first. Compare booking, passenger, fleet, assignment and outbox counts and run a role-sensitive read. The process health endpoint alone is insufficient.
5. If a release fails before new writes, return traffic to the earlier compatible application after a smoke test. After writes, preserve the failing database and queue, restore side by side and reconcile all accepted bookings, assignments and external message IDs. Prefer a forward correction where reverting loses valid writes. Reopen only after GA and the DBA sign off. Keep external delivery paused until accepted messages are reconciled with the receiver.

## Scheduler reconciliation

GitHub main was verified read-only at `24c8fe3`. At the application checkpoint the feature branch is 34 commits ahead and one behind. The remote-side change from the common ancestor adds the same workflow path. Both schedules run every five minutes and permit manual dispatch. Main hardcodes one project URL. The candidate validates `SUPABASE_PROJECT_REF`, requires the invocation secret, and sets connection/request timeouts. Neither cron expression establishes which project should receive pilot traffic.

1. Open a separate reconciliation branch only when authorized. Review both workflow blobs and runbook with the integration owner. Keep the candidate's validated target and timeouts, least-privilege workflow permissions and a single serialized scheduler per outbox.
2. Inventory GitHub cron, database cron, external orchestrators and the SQL hosted worker. Assign one trigger to each authoritative store, and bind secrets and the project allowlist to the matching environment. GitHub scheduled workflows run from the default branch; a feature branch cron file alone cannot validate scheduled delivery.
3. Verify a synthetic queue using manual invocation against the authorized isolated receiver, including retries, expired leases, dead letters and replay. Compare the receiver's idempotency key and delivery history. A 2xx records receiver acceptance. Teams visibility requires a separate authorized test.
4. Enable one schedule only after an explicit pilot go decision. Watch at least two intervals and reconcile counts. To back out, pause the trigger and preserve the queue and receiver history. Do not replay accepted IDs blindly. No workflow changes were made by this audit.

## UAT and daily operations

| Actor and scenario | Pass condition |
| --- | --- |
| Employee on phone | Create, confirm, track and, when permitted, amend a synthetic off-site booking. Reload preserves the state. Expired links reveal no trip details. |
| GA-assisted booking and department approver | Create requests for two people. Creator is recorded, approver receives the right request, and one decision unlocks only its booking. Replay produces no second decision. |
| HR and overtime | Request ordinary OT with multiple stops. Missing HR verification blocks assignment. Verify, reject and exercise the documented exception separately with eligible staff. |
| GA planner on desktop and mobile | Pool approved riders, split/reassign, include a temporary vehicle without a driver, save and reload. Overcapacity, duplicate riders and overlapping runs fail without partial writes. Two editors must resolve the stale plan. |
| Fleet and provider admin | Preview/import a workbook, verify archived plate conflicts roll back the whole batch, assign the imported vehicle immediately and preserve historical plates after archive. |
| GA order operator | Select only runs for the chosen provider, preview recipients and fields, confirm, copy/export and record manual handoff. Send one separate employee notice to the recorder and verify exactly one acceptance and no other rider's identity. |
| Access and support | Check finance/audit direct links and GA denials, requester isolation, disabled profiles, signed-out navigation, read/unread isolation, recovery and logout on a shared device. |
| Operations team | Restore a backup, compare the queue with the receiver ledger, simulate transient/delayed/repeated responses and recover an expired lease without duplicate acceptance. |

Before opening each day, check login, database-backed reads, oldest pending event, retry/dead-letter counts, last accepted event and free disk. GA reconciles unassigned riders and failed deliveries against saved runs. Record the request ID, plan version, event ID, timestamps and failure category in restricted incident notes. On a suspected misdelivery, pause the sender, revoke outstanding links, retain the delivery audit and notify the pilot owner through the approved incident channel. Resume after the owner verifies recipients and queue state. [Outbox operations](WORKFLOW_OUTBOX_OPERATIONS.md) / [Authenticated test setup](LOCAL_AUTHENTICATED_GA_PILOT.md) / [SQL pilot configuration](../../deploy/pilot/README.md)


## Verification evidence at the application checkpoint

- The production npm graph resolves from the lockfile. NuGet reported zero known vulnerable packages across all five projects including transitive dependencies. npm's seven findings are affected package entries and include shared chains. Determine reachability and verify a supported fix before signing off.
- All 149 frontend unit tests passed. Chromium passed 33/34 in the first browser run and the remaining desktop drag-and-reload case passed when repeated alone after a workstation resource error. All six GA screens rendered at 320px and 390px without page-level horizontal overflow or console errors. Those tests used demo state. The previous checkpoint verified a production build using one static-generation worker.
- All 24 .NET tests passed with SQL integration enabled on freshly migrated LocalDB. Existing coverage includes approval, HR verification, transactions, capacity and conflict checks, duplicate imports, confirmation replay and a recording delivery sender. Prior checkpoint evidence includes 90 pgTAP assertions, 11 GA SQL scripts and three Deno permission tests.
- The restarted frontend reported application SHA `542b170` with 17 synthetic bookings, six vehicles and two providers. The separate local SQL API was republished from the same worktree. Its health and database-backed department endpoints returned 200 and unsigned GA fleet access returned 401. The review URL deliberately uses browser demo data and the separate API has delivery disabled.

### Volume and recoverability

Local SQL Server Express 2019 LocalDB contained 10,000 bookings, 20,000 off-site passenger records, 5,000 overtime rider records, 200 vehicles and 20 providers. The busy service date contained 400 bookings and 850 planner-visible passengers. Timings are 20 warm sequential .NET service calls on one host, excluding HTTP, mobile rendering and contention.

| Operation | Median ms | p95 ms |
| --- | ---: | ---: |
| First booking page / page 400 | 46 / 45 | 84 / 125 |
| Employee search / fleet directory | 6 / 38 | 22 / 113 |
| Planning day / weekly schedule | 209 / 17 | 441 / 44 |
| Route evidence / six-run order preview | 178 / 27 | 268 / 147 |

The day response was 258,479 bytes. A full-day save of 850 eligible riders in 92 valid runs would send 86,605 bytes. Both the signed Next gateway and .NET middleware enforce 65,536 bytes. A partial plan measured 12,369 bytes. Saving smaller edits repeatedly will still encounter the ceiling because the payload contains the whole day. **SQL capacity gate:** measure the complete serialized pilot day including long names/keys and future edits. Before supporting larger days, address and test the contract end to end with appropriate request and concurrency limits. There is no fixed safe passenger count.

Separately, the actual recommendation function was timed for 20 warm Node executions with 12 destinations, overlapping time windows, active vehicles and matching history. For 100 riders and 40 vehicles, median/p95 was 13/17 ms. For 850 riders and 200 vehicles it was 178/203 ms. Each rider appeared exactly once in the generated suggestions. These figures exclude device rendering. Check mobile interaction latency on representative hardware.

SQL backup with COPY_ONLY and CHECKSUM produced 44,425,216 bytes in 255 ms. VERIFYONLY took 65 ms, restoration into a second database using MOVE took 725 ms, and CHECKDB took 712 ms. Booking, planning, fleet, evidence, order and pending-outbox application digests matched. The backup included one pending notice with zero delivery attempts. These measurements demonstrate local recovery under SIMPLE recovery. They do not establish off-host disaster recovery, a log-chain recovery point, key/certificate recovery or hosted RTO/RPO.


The Supabase Bookings screen passes the shared app-data result to the table. The repository orders bookings by newest first, includes passenger, OT, approval and assignment details, and does not page this query. The environment's REST row limit can therefore make older bookings absent from client-side searches, while increasing that limit makes initial loads larger. Before a large pilot, test retrieval of a known older request above the configured row cap, in addition to measuring the daily planner RPC. See `components/admin-bookings-home.tsx` and `lib/supabase/repository.ts`.


## Continuous authenticated browser journey

On a new isolated Supabase database, the GA signed in and created two off-site bookings on behalf of synthetic employees through the normal browser form. Each manager review link was opened in a fresh browser context. The real public approval handlers committed both decisions and the delivery worker recorded both approval events against the local receiver. During setup the worker correctly retained messages for retry when the configured review URL was HTTP; the successful run used local HTTPS.

In Transport Planning the GA selected both approved riders, assigned a two-seat vehicle and saved. The provider order preview included both riders and was prepared in the UI. A separate employee preview contained only the intended passenger. Confirming generated one assignment event. The real Deno outbox worker posted to the isolated recording receiver, received HTTP 202 on its first assignment-notice attempt, and a second invocation produced no duplicate. Reloading Orders showed **Delivery accepted**. This is acceptance by a controlled receiver. Human receipt in Teams, organizational identity and provider handoff need an authorized tenant rehearsal.

This uninterrupted browser journey used Supabase. SQL Server has transactional journey and recording-sender evidence and prior authenticated signed-gateway coverage. A matching continuous SQL browser journey and employee tracking parity have not been established.


### PostgreSQL recovery and service-day timing

PostgreSQL 18.4 produced a 486,337-byte custom-format backup in 1.32 seconds. A restore into a separate empty template0 database took 2.62 seconds. Counts and content fingerprints matched for ten tables covering Auth users, approvals, passenger grouping, orders, outbox, delivery attempts and audit. The restored database enforced requester profile RLS and anonymous RPC denial; the order function fingerprint matched. Hosted Auth configuration, storage objects and external service credentials are separate recovery responsibilities.

A warm PostgreSQL fixture with 120 riders, 20 vehicles and 20 five-rider runs returned the planning day in 7.34 ms median and 10.13 ms p95 across 30 reads. Ten full-day replacements measured 110.96 ms median and 214.12 ms p95. PostgreSQL and SQL Server used different fixture sizes; the figures size the tested operations and cannot rank the two platforms. The disposable databases, backups, credentials, recording receiver and test services were removed. The existing synthetic review demo remains available.

## December 10 remediation

The planning write limit is now 256 KiB on the exact signed planning POST at both the Next gateway and the SQL API. Other GA endpoints retain 64 KiB. The Next handler reads the body with a byte bound before signing it. The service still performs atomic full-day replacement, checks the expected version and enforces eligibility, unique riders, capacity and overlap. Budget for the largest actual service day before pilot sign-off. Infrastructure limits and request timeouts must accommodate that day.

ExcelJS remains at its existing major version. Its unzipper dependency is pinned to 0.12.4. Browser XLSX callers use ExcelJS's browser distribution. Vehicle import validates a single-disk workbook archive, distinct entries, bounded actual inflation and workbook structure before parsing. The compressed upload remains limited to 10 MiB, with at most 256 archive entries, 8 MiB per inflated entry and 32 MiB total. The user confirmation still precedes every write. Five moderate npm advisory entries remain in the legacy packaging chain. Resolve them through a compatible maintained upstream change and rerun the workbook checks.

Rechecked the remote main SHA as 24c8fe3. The scheduler code and recommendation above are unchanged. Resolve the duplicate workflow path in a separate approved integration. Before cutover, verify the project binding and receiver in isolation and resume one trigger only.

Supabase migration `202612100001_ga_access_privacy.sql` is transactional policy and function DDL. It changes no rows. Active GA checks precede dispatch side effects. Driver directory access is scoped to GA, and limited fleet labels support existing booking views. The bearer routes and notification cards return only an overtime summary after the booking is operational. Editable request forms still show the submitted input. Retain the new database restrictions if reverting the application. Reverting the policies would reopen the reviewed exposure.

SQL read links use purpose-specific, expiring Data Protection grants. Assignment retrieval rechecks booking or rider eligibility against current data and the source of the grant. The HTML and uncached PDF use the same authorized view. An OT requester sees a summary. The employee-order recipient sees only their assigned trip. Retain the key ring and certificate across changes to instances. Rehearse old and newly issued synthetic links after restoring database and keys before accepting pilot writes.

The full SQL LocalDB suite passed 24 tests, including signed HTTP acceptance of 850 passengers and rejection above the route limit or with a stale version. The PostgreSQL check passed 91 assertions across eight pgTAP files, eight transactional GA scripts and three concurrency scripts. Five offline Deno tests passed. Type checking, 157 frontend tests and the one-worker production build passed.

A local SQL gateway smoke test uses a canonical localhost origin. The intended HTTPS reverse proxy must preserve the browser-facing origin for signed GA writes; test a real same-origin POST through it during environment acceptance.

The refreshed loopback demo passed all 34 Chromium regressions, including mobile booking, workbook import, pooling and order preview. The early runs exposed a server-bundle incompatibility with the patched unzipper and an outdated demo date. Using the browser workbook build and refreshing the fixture resolved both.

### Authenticated SQL browser and retry rehearsal

A fresh GA logged in through GoTrue. Next signed the writes to a disposable SQL API. GA created two requests through the booking form, and a separate browser context approved each via the worker-issued manager link. GA imported a vehicle, grouped both approved riders into one run and saved it, then prepared the provider order. The employee notice preview contained one rider. The genuine .NET worker received 503 on its first request to the loopback receiver and 202 on the scheduled retry. The recorder saw exactly two attempts with one idempotency key and a single 202. The local API substituted a certificate-pinned HttpClient for the isolated receiver. There was no external delivery.

At 390px the employee pasted the signed assignment link into Track Request, saw their assignment and downloaded a one-page PDF. The rendered document included the assigned plate and excluded the second rider. Keep the actual Teams/UI receipt, employee identity provisioning, hosted reverse proxy, organization-specific disclosure policy and off-host recovery on the acceptance checklist.

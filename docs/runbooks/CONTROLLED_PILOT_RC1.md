# TOKIN Transport v0.9.0-rc.1

The application baseline is `4b41909da8246562f3e9a79de518e9d20cc444d9`. This release candidate adds deployment preparation only. Use the annotated local Git tag for the release identity. The npm package version remains internal. Keep the RC available locally for synthetic UAT until the release approvals below are recorded.

## Git and repository review

GitHub reports that origin is public, with default branch `main` at `24c8fe3`. The application baseline is 41 commits ahead and one behind. The remote had neither the feature branch nor the proposed RC tag when checked. The feature tree contained the privacy migration, SQL tracking and planning code, database tests, browser tests and runbooks. The repository contains 63 Supabase migrations and nine EF migrations.

The tracked-tree and reachable-history pattern checks found no obvious private keys or common live token formats. This was a targeted audit, not proof that the entire history is free of sensitive material. Tracked documentation and the default-branch scheduler contain environment identifiers and company references. Fifteen phase screenshots were visually reviewed; they show demo bookings, rider names, plates and provider fields. Keep review captures synthetic, and get company approval for public source, branding, operational material and screenshots before publishing the candidate. If a real credential is identified, revoke it and escalate to the repository owner before any history cleanup. Restrict the deployment artifact and container context to runtime inputs. Keep docs, screenshots, database dumps, credentials and local test outputs outside the served tree.

The December 10 npm production audit found five moderate dependency entries and zero high or critical. The existing release report records the workbook safeguards and NuGet audit (rechecked, zero known vulnerable packages). Review the residual npm chain again before distribution. [Detailed acceptance evidence](PILOT_RELEASE_READINESS.md)

Read-only commands for operators:

~~~powershell
git status --short --branch
git ls-remote origin HEAD refs/heads/main refs/heads/feature/ga-transport-planning refs/tags/v0.9.0-rc.1
git log --left-right --oneline HEAD...origin/main
git diff origin/main HEAD -- .github/workflows/workflow-outbox.yml
git show --stat v0.9.0-rc.1
git rev-parse 'v0.9.0-rc.1^{commit}'
~~~

## Pilot environment

Use a dedicated Supabase pilot project and a separate Next frontend as the initial employee UAT environment. Use Linux with Node 22.12 or newer installed at /usr/bin/node, npm 10 or newer, and a noninteractive `tokin-pilot` service account. Start sizing at 2 vCPU, 4 GiB RAM and 10 GiB free disk for a small pilot and validate with representative load. Build on a separate worker if the rollout host cannot build and serve concurrently. Record exact runtime versions and the built artifact digest.

Use the [frontend environment template](../../deploy/pilot/frontend.env.example) at build and runtime and the [systemd unit](../../deploy/pilot/tokin-pilot-frontend.service) for a Linux host. Build the approved tag using `npm ci --ignore-scripts` followed by `npm run build` with the pilot's public URL and key exported. Install the artifact and required production dependencies under a release directory such as `/srv/tokin-pilot/releases/v0.9.0-rc.1`. Point `/srv/tokin-pilot/current` there during the approved cutover. Install the systemd unit with mode 0644. Keep the environment file under `/etc/tokin-pilot` with restricted access. Give the service account access to the runtime cache it actually writes. The unit listens on loopback. Place the approved HTTPS staff access gateway on the same host or use a separately reviewed private upstream binding.

Require the gateway to authenticate an invited staff group on all routes, including tracking and approval links. A staff session grants ingress. App roles and individual expiring links govern the actions and data. Preserve the browser-facing HTTPS host and scheme, verify same-origin GA writes, restrict Auth redirects to the canonical origin, and test expired, signed-out and suspended sessions. Redact query strings and passenger details in gateway and application logs. Store service credentials in the pilot secret store. Browser configuration contains only the public Supabase URL and publishable key.

If IT chooses SQL Server for separate parity UAT, use the existing [SQL API package](../../deploy/pilot/README.md) with its own environment, private TLS API, dedicated SQL database and matched GA profiles. Configure the SQL API's Staging worker only with an isolated HTTPS recorder and constrain egress. Persist and back up the Data Protection key ring, certificate and password separately. Use T-SQL application and migration identities with separate privileges. Verify whole-day payload limits through the real gateway. Keep one booking system of record per pilot cohort.

## Cutover and recovery

1. Confirm the pilot project and database identifiers with the owner. Capture the migration ledger and take an encrypted backup. Restore to a third disposable target, compare record counts, verify Auth profiles and role restrictions, and validate synthetic links. Record recovery time and data loss tolerance. Managed Auth, secrets, Edge versions and storage objects require their own inventory. SQL requires a separate key-ring and certificate recovery check.
2. Review and apply only the missing repository migrations to the isolated target using the DBA identity. Include `202612100001_ga_access_privacy.sql` and, for the integrated pilot candidate, `202612100002_revoke_direct_employee_directory_grants.sql` for Supabase. Deploy the version-matched Edge Functions if approved. Seed synthetic staff and requests, then verify login, role access and a database-backed booking read.
3. Point the private HTTPS frontend at the approved backend. Verify the artifact revision and auth redirects. Run the role checklist below with the sender paused or pointed at the recording receiver. Inspect queue age, retry counts, dead letters, recipient scope and idempotency.
4. If cutover fails, pause writes and delivery. Preserve the current database and queue. Roll back to the prior compatible frontend and API where possible, retaining the privacy migration. If a restore is needed, restore side by side, reconcile new writes and accepted notification keys, then move traffic after DBA and GA sign-off. A code rollback alone cannot undo writes or recipient acceptance.

## Outbox reconciliation

Both branches define the same GitHub workflow with five-minute scheduling. Main hardcodes a Supabase destination. The candidate validates a configured project ref and applies bounded network timeouts. GitHub schedules run on the default branch. A local tag on this branch does not start a scheduler. [GitHub scheduling reference](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule)

After integration approval, use a separate branch from the latest main to resolve the workflow path. Preserve the validated target, required secret and timeouts. Keep notification scheduling disabled during reconciliation and verify the selected environment against an isolated receiver. Inventory GitHub Actions, other cron triggers and the SQL worker, and assign one trigger to each outbox. Before enabling delivery, confirm the receiver deduplicates by key, verify failure and retry behavior, and record how to pause and reconcile delivery. [Operating instructions](WORKFLOW_OUTBOX_OPERATIONS.md)

## Role UAT

- [ ] Employee on mobile creates and confirms a synthetic off-site booking, opens its tracking link, downloads the assigned PDF and confirms unrelated passengers are absent.
- [ ] Department approver opens the assigned request, tests approve and request changes on separate bookings, and confirms an expired or repeated link cannot create another decision.
- [ ] HR verifies and rejects separate overtime requests. Confirm unverified requests cannot be assigned and an employee-facing summary omits the operational roster.
- [ ] GA creates an assisted request, imports a fleet workbook, plans and reassigns pooled riders, confirms an overlapping or stale save is rejected, and prepares the provider order. Verify the recorder accepts one scoped employee notice after a simulated retry.
- [ ] IT checks staff gateway access, disabled GA denial, private database connectivity, backup restore and outbox pause. GA signs off mobile and desktop usability.

## Approvals before distribution

Repository owner approves an authorized distribution destination and the historical public materials. IT approves the host, HTTPS access and identity, isolated environments and restore targets. DBA approves the exact migration and recovery rehearsal. HR and the privacy owner approve passenger fields and recipients. GA and the delivery owner approve UAT evidence, the test receiver and scheduler activation separately. Real employee data and live Teams delivery require explicit authorization.

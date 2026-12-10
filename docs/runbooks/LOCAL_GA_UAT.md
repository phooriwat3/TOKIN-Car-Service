# Local employee and GA acceptance review

Run the Next development server on loopback with demo mode and the UAT fixtures enabled. Leave Supabase, the SQL gateway, and delivery configuration unset. The UAT fixtures are loaded only in development demo mode without a configured Supabase client. They use their own browser data key. The existing demo on port 3210 uses its ordinary fixture.

~~~powershell
$env:NEXT_PUBLIC_ENABLE_DEMO_MODE = 'true'
$env:NEXT_PUBLIC_ENABLE_UAT_FIXTURES = 'true'
$env:CAR_SERVICE_BACKEND = 'supabase'
npm.cmd run dev -- --hostname 127.0.0.1 --port 3220
~~~

On Windows use the workspace’s hidden UAT launcher for a persistent local server with redirected logs. A fresh browser profile starts with the fixture. Existing reviewer edits stay in that browser. Seed dates use Bangkok time. After midnight use the original service date or a fresh browser profile to start a new review.

| Scenario | Where to start | Expected result |
| --- | --- | --- |
| Employee off-site request | `/request/car-service`. Use Narin Srisuk, IT, a seven-digit sample ID, Bang Na supplier campus, and Lat Krabang sample lab as the second stop. | Employee and approver details survive editing. Both stops appear in the review. Use example addresses that satisfy the local form’s company-domain setting. |
| Employee overtime | `/request/overtime`. Within the Bangkok submission window, enter Bang Na Km.5 and a synthetic phone number. | Review shows the OT trip and the drop-off point. The trip still needs verification before dispatch. |
| Employee tracking and assignment | `/request/track`. Try a request number by itself. | The form explains that it needs the full secure link and gives a recovery path. A valid scoped link and assigned PDF need the authenticated pilot. |
| Approval and changes | `/admin/bookings`. Compare UAT-004 with UAT-005. | The queue distinguishes awaiting approval from requested changes. The saved reason on UAT-005 explains the revised departure time. Test actual approver submission and employee resubmission in the authenticated pilot. |
| GA-assisted booking | `/admin/bookings/new`. Create both off-site and OT requests using the synthetic employees. | Off-site follows approval. OT follows Tiger Space verification or the authorized exception. Reopen the saved request to check requester and creator. |
| OT verification and dispatch | Open UAT-006 in Bookings. | One of two roster members requires transport. Confirmation stays blocked while verification is pending. Use the assigned baseline OT request for the dispatch screen. |
| Scheduling and pooling | `/admin/calendar` and `/admin/planning`. Compare UAT-001 and UAT-002 with UAT-003. | The first two requests share UAT-VAN-01. UAT-003 is still unassigned and overlaps with the van. Try scheduling that rider on UAT-CAR-01 and compare the queue, plan, and calendar. |
| Provider handoff and employee notice | Open Orders in Planning on the fixture day. | The UAT Eastern Shuttle order shows that van and its three riders. The employee preview for Narin shows only the employee’s own trip. Keep previews and handoff evidence local. |
| Fleet data and Excel import | `/admin/vehicles` and `/admin/service-providers`. Download the workbook template. | Try plate UAT-IMP-01, Van, 8 seats, Regularly hired, UAT Eastern Shuttle and an empty contact. Add a second row with the same plate and 0 seats. Preview identifies the invalid rows before any import. |
| Notifications and reporting | `/admin/notifications` and `/admin/reports`. | Mark a sample event read, reopen its booking, and compare assigned requests in Reports. Treat demo notification statuses as samples. |

For the authenticated pass, follow the [local pilot runbook](LOCAL_AUTHENTICATED_GA_PILOT.md) with disposable data and a recording receiver. Include real sign-in, access denial across roles, expired and replayed links, scoped PDF access, failed delivery, and a two-user planning conflict.

## Authenticated tracking recovery

Apply the two GA queue and tracking recovery migrations to the disposable Supabase project. Both backend modes use its verified employee session and durable recovery rate limiter. In SQL Server mode the matching employee must also be active in the disposable SQL Server database. Set a locally generated server-only `TRACKING_RECOVERY_SECRET` of at least 32 characters.

Use a verified owner account to recover a link for its own booking from Tracking. Open it, then try the same link in a signed-out window and as a different verified employee. Check the original account after 15 minutes. The recovered link shows status and the off-site itinerary when present. Existing assignment and PDF links retain their own permissions. Recovery issues the tracking link in the signed-in browser and does not send a notification.

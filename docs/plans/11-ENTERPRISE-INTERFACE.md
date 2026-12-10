# TOKIN Transport interface redesign

1. Keep the existing Next.js routes and backend adapters. Reuse TOKIN branding, Lucide icons, and shared controls. Replace decorative banners with compact page headings and use consistent focus states and status labels.
2. Put the three employee tasks first. Keep the current required fields and submission gates, allow optional details on demand, and surface review, current status, and next actions.
3. Bring the operations queue forward. Show actionable counts, preserve the SQL and Supabase paths, and make booking and schedule details readable on mobile.
4. Validate the rendered UI with the existing local demo and browser tests. Use isolated browser fixtures where actual signed links or backend responses are required. Run the existing checks and capture comparison screenshots.

## Design references

- The employee request and operations queues follow the handoffs between requester, approver, and GA. [EZBooking](https://iconext.co.th/2024/06/28/company-car-booking-system/)
- The day timeline groups trips by vehicle and driver. Availability is based on the roster and scheduled trips for the selected day. [Fleetster](https://www.fleetster.net/fleet-software/motor-pool-management) · [Prolius](https://www.prolius.com/company-car-management-software)
- Neutral chrome, compact filters, predictable focus, and consistent status indicators help staff scan the operational screens. [Linear](https://linear.app/now/how-we-redesigned-the-linear-ui) · [shadcn/ui](https://ui.shadcn.com/examples/dashboard) · [Fluent 2](https://fluent2.microsoft.design/)

## Files changed in the redesign

- Employee home, forms, review, and tracking
  - `app/request/assignment/page.tsx`
  - `components/public-request-landing.tsx`
  - `components/public-request-form.tsx`
  - `components/public-car-service-request-form.tsx`
  - `components/public-overtime-request-form.tsx`
  - `components/public-confirm-request.tsx`
  - `components/public-track-request.tsx`
  - `components/public-manage-request.tsx`
  - `components/request-status-timeline.tsx`
  - `components/transport-booking-ui.tsx`
- Operations, request details, and fleet planning
  - `app/dashboard/page.tsx`
  - `app/admin/calendar/page.tsx`
  - `components/admin-bookings-home.tsx`
  - `components/booking-table.tsx`
  - `components/booking-detail.tsx`
  - `components/fleet-timeline-view.tsx`
  - `components/sql-ga-assignments.tsx`
- Shared navigation, visual components, and access screens
  - `app/access-denied/page.tsx`
  - `components/app-shell.tsx`
  - `components/brand.tsx`
  - `components/login-portal.tsx`
  - `components/page-header.tsx`
  - `components/ui.tsx`
- Browser regression coverage in `e2e/requisition-flows.spec.ts`
- Signed tracking route selection in `lib/request-tracking.ts` and `lib/request-tracking.test.ts`

## Backend boundaries

Supabase requester management links follow the existing token lifecycle. The separate signed assignment link delivered through Teams opens the vehicle and driver document. SQL Server signed management links support request corrections. SQL Server assignment search and filters apply to the pages loaded in the queue. The fleet calendar uses the existing roster and booking feed.

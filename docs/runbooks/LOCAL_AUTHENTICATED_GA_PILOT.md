# Local authenticated GA pilot

Run this opt-in check against a disposable PostgreSQL database and a disposable SQL Server pilot. It uses two real password grants through the administration login screen. It creates one uniquely named vehicle in PostgreSQL per successful run. Its SQL Server calls only read the fleet.

## Prepare the local services

1. Start a local Supabase stack with Auth, PostgREST and the repository migrations. Use a clean local database so the normal Auth schema, application triggers, grants and RLS policies are present. In a CLI-managed stack, use the local status command to obtain the API origin and public client key.
2. Through the local Auth admin API or local Studio, create two confirmed email/password accounts. Set one corresponding active profile to role `admin` and leave the other active with role `requester`. The requester must have ordinary profile RLS. The GA email must also match an active GA account in the disposable SQL Server fixture.
3. Start the SQL API with its GA gateway shared secret and a local test database. Leave Teams and email delivery unconfigured. Verify that this endpoint is the disposable API before continuing.
4. Start a separate Next development server with the following environment. The public Supabase URL must expose both `/auth/v1` and `/rest/v1`. The gateway secret must match the local SQL API.

| Next environment variable | Value |
| --- | --- |
| NEXT_PUBLIC_SUPABASE_URL | Local Supabase HTTP origin |
| NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY | Local public client key |
| NEXT_PUBLIC_ENABLE_DEMO_MODE | false |
| CAR_SERVICE_BACKEND | sqlserver |
| CAR_SERVICE_API_URL | Local SQL API HTTP origin |
| GA_GATEWAY_SHARED_SECRET | Local server-side gateway secret |

## Run the browser check

From the repository root, install the project dependencies and the Chromium browser used by Playwright. Set the following variables for the test process. Supply fixture passwords through the process environment.

| Test environment variable | Value |
| --- | --- |
| PILOT_APP_URL | Origin of the local Next application |
| PILOT_SUPABASE_URL | Same origin as NEXT_PUBLIC_SUPABASE_URL |
| PILOT_SQL_API_URL | Same origin as CAR_SERVICE_API_URL |
| PILOT_ANON_KEY | Same public key as NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY |
| PILOT_ADMIN_EMAIL, PILOT_ADMIN_PASSWORD | Confirmed local GA account |
| PILOT_REQUESTER_EMAIL, PILOT_REQUESTER_PASSWORD | Confirmed local requester account |
| PILOT_BROWSER_CHANNEL | Optional installed Playwright Chromium channel, default chromium |

```powershell
node scripts/test-local-authenticated-ga.mjs
```

The harness accepts loopback HTTP origins and keeps user access tokens in memory. It verifies the requester can see only their own profile, the GA can see the requester, and the fleet import RPC enforces their different permissions. A duplicate import must return HTTP 409 and leave its other candidate plate absent. A direct unsigned SQL API request must return HTTP 401. The Next gateway must reject an anonymous session with HTTP 401 and the requester session with HTTP 403. The signed-in GA Vehicles screen must display a result from the signed SQL gateway.

### Verify a workbook through the Supabase-backed UI

Restart the development frontend with `CAR_SERVICE_BACKEND=supabase` and the same local public URL and key. Run the workbook variant from the repository root.

```powershell
node scripts/test-local-authenticated-ga.mjs --workbook
```

This variant uses the GA password, opens Vehicles, uploads a generated Excel workbook, and checks that previewing the plate leaves the database unchanged. It confirms the import through the screen and verifies the seats, contact number, and the single saved vehicle after reload. The SQL API and requester environment variables are optional for this variant.

## Controlled pilot configuration

The December 9 run used PostgreSQL 18.4, Supabase Auth v2.196.0 and PostgREST v14.5. Auth supplied its own database schema and issued both browser sessions. A loopback path router forwarded Auth and REST requests to the official services. Windows hosted PostgreSQL and Next, and Ubuntu WSL hosted Auth and PostgREST. The gateway read used the synthetic SQL Server LocalDB pilot. No notification worker was started as part of this check.

For the separate transaction-level booking journey, run `scripts/test-ga-import-booking-journey.sql` on a disposable migrated database. It exercises import, approval of two requests, passenger pooling, employee notice confirmation, and an idempotent retry. It rolls back its fixtures and checks that no external delivery attempt occurred.

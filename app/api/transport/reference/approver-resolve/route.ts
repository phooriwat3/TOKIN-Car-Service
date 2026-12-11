import { sqlServerApiBaseUrl } from '@/lib/sqlserver-backend';

export const dynamic = 'force-dynamic';
export async function POST(request: Request) {
  const base = sqlServerApiBaseUrl();
  if (!base) return Response.json({ error: 'Approver lookup is unavailable.' }, { status: 503 });
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).length > 1024) return Response.json({ error: 'Request is too large.' }, { status: 413 });
    const body = JSON.parse(raw);
    if (typeof body.department !== 'string' || !/^[A-Z0-9_-]{1,30}$/.test(body.department) || typeof body.email !== 'string' || body.email.length > 254) return Response.json({ error: 'Invalid request.' }, { status: 400 });
    const response = await fetch(new URL(`/api/v1/reference/departments/${encodeURIComponent(body.department)}/approvers/resolve`, base), {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: body.email }),
      cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(10000),
    });
    return new Response(await response.text(), { status: response.status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  } catch { return Response.json({ error: 'Approver lookup is unavailable.' }, { status: 503, headers: { 'Cache-Control': 'no-store' } }); }
}

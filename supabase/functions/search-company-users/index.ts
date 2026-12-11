import { createClient } from 'npm:@supabase/supabase-js@2';
import { companyDomains } from '../_shared/company-email.ts';
import { searchWithOAuth } from '../_shared/user-search-oauth.ts';

const appBaseUrl = () => Deno.env.get('APP_BASE_URL')?.trim().replace(/\/+$/, '') || 'https://carservice.tokin.co.th';
const headers = (request: Request) => {
  const origin = request.headers.get('origin');
  const allowed = new Set([appBaseUrl(), 'https://carservice.tokin.co.th', 'https://tokin-car-service.vercel.app', 'http://localhost:3000']);
  return { 'Access-Control-Allow-Origin': origin && allowed.has(origin) ? origin : appBaseUrl(), 'Vary': 'Origin', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS', 'Cache-Control': 'no-store' };
};
const json = (request: Request, body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers(request), 'Content-Type': 'application/json' } });

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: headers(request) });
  if (request.method !== 'POST') return json(request, { error: 'Method not allowed.' }, 405);
  try {
    const body = await request.json();
    const query = typeof body.query === 'string' ? body.query.trim() : '';
    const page = body.page ?? 1;
    const searchBy = body.searchBy ?? 'email';
    if (!query || query.length > 100 || !Number.isInteger(page) || page < 1 || page > 20 || (searchBy !== 'email' && searchBy !== 'displayName')) return json(request, { error: 'Invalid search.' }, 400);
    const supabaseUrl = Deno.env.get('SUPABASE_URL');
    const key = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
    if (!supabaseUrl || !key) return json(request, { error: 'Company directory is unavailable.' }, 503);
    const db = createClient(supabaseUrl, key, { auth: { persistSession: false } });
    const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
    const agent = request.headers.get('user-agent')?.slice(0, 200) || 'unknown';
    const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`company-directory:${forwarded}:${agent}`));
    const fingerprint = Array.from(new Uint8Array(digest)).map(x => x.toString(16).padStart(2, '0')).join('');
    const { count, error } = await db.from('public_request_attempts').select('id', { count: 'exact', head: true }).eq('fingerprint', fingerprint).gte('created_at', new Date(Date.now() - 600_000).toISOString());
    if (error) throw error;
    if ((count ?? 0) >= 30) return json(request, { error: 'Too many searches. Please try again later.' }, 429);
    const inserted = await db.from('public_request_attempts').insert({ fingerprint });
    if (inserted.error) throw inserted.error;
    const result = await searchWithOAuth(Deno.env, query, fetch, page, 10, searchBy) as { users?: unknown; hasMore?: unknown };
    if (!result || !Array.isArray(result.users) || result.users.length > 10 || typeof result.hasMore !== 'boolean') throw new Error('Invalid directory response');
    const seen = new Set<string>();
    const users = result.users.flatMap((item: Record<string, unknown>) => {
      if (!item || typeof item !== 'object') return [];
      const displayName = typeof item.displayName === 'string' ? item.displayName.trim() : '';
      const mail = typeof item.mail === 'string' ? item.mail.trim().toLowerCase() : '';
      const domain = mail.slice(mail.lastIndexOf('@') + 1);
      const matches = (searchBy === 'email' ? mail : displayName.toLowerCase()).startsWith(query.toLowerCase());
      if (!displayName || mail.lastIndexOf('@') < 1 || !matches || !companyDomains().has(domain) || seen.has(mail)) return [];
      seen.add(mail);
      return [{ displayName, mail, department: typeof item.department === 'string' ? item.department.trim() : '', jobTitle: typeof item.jobTitle === 'string' ? item.jobTitle.trim() : '' }];
    });
    return json(request, { users, hasMore: result.hasMore && page < 20 });
  } catch {
    return json(request, { error: 'Company directory is unavailable.' }, 503);
  }
});

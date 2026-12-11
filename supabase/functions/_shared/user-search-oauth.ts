type Environment = { get(name: string): string | undefined };

// The configured endpoint is a server-side secret. Never include it in errors or logs.
export async function searchWithOAuth(environment: Environment, query: string, send: typeof fetch = fetch, page = 1, pageSize = 10, searchBy: 'email' | 'displayName' = 'email'): Promise<unknown> {
  const tenant = environment.get('AZURE_TENANT_ID')?.trim() ?? '';
  const client = environment.get('AZURE_CLIENT_ID')?.trim() ?? '';
  const secret = environment.get('AZURE_CLIENT_SECRET') ?? '';
  const scope = environment.get('POWER_AUTOMATE_USER_SEARCH_SCOPE')?.trim() || 'https://service.flow.microsoft.com//.default';
  const endpointName = environment.get('POWER_AUTOMATE_USER_SEARCH_ACTIVE_FLOW') === 'verified'
    ? 'POWER_AUTOMATE_USER_SEARCH_TEST_FLOW_URL' : 'POWER_AUTOMATE_USER_SEARCH_FLOW_URL';
  const endpoint = environment.get(endpointName)?.trim() ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(tenant) || !/^[0-9a-f-]{36}$/i.test(client) || !secret || !scope || !endpoint) throw new Error('Directory configuration unavailable');
  const url = new URL(endpoint);
  if (url.protocol !== 'https:' || url.username || url.password || url.hash || !/(^|\.)(logic\.azure\.com|api\.powerplatform\.com)$/i.test(url.hostname)) throw new Error('Directory configuration unavailable');
  const tokenResponse = await send(`https://login.microsoftonline.com/${tenant}/oauth2/v2.0/token`, {
    method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'client_credentials', client_id: client, client_secret: secret, scope }),
  });
  if (!tokenResponse.ok) throw new Error('Directory authentication unavailable');
  const token = await tokenResponse.json();
  if (typeof token.access_token !== 'string' || !token.access_token) throw new Error('Directory authentication unavailable');
  const response = await send(url, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token.access_token}` },
    body: JSON.stringify({ query, page, pageSize, searchBy }),
  });
  if (!response.ok) throw new Error('Directory service unavailable');
  return await response.json();
}

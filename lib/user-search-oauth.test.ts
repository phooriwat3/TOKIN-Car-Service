import { describe, expect, it, vi } from 'vitest';
import { searchWithOAuth } from '../supabase/functions/_shared/user-search-oauth';
import { employeeNumber } from '../supabase/functions/_shared/employee-number';

const values: Record<string, string> = {
  AZURE_TENANT_ID: '11111111-1111-1111-1111-111111111111',
  AZURE_CLIENT_ID: '22222222-2222-2222-2222-222222222222',
  AZURE_CLIENT_SECRET: 'test-secret',
  POWER_AUTOMATE_USER_SEARCH_SCOPE: 'https://service.flow.microsoft.com/.default',
  POWER_AUTOMATE_USER_SEARCH_FLOW_URL: 'https://example.logic.azure.com/trigger',
};
const env = { get: (name: string) => values[name] };

describe('directory OAuth', () => {
  it('extracts the confirmed last seven digits without inventing a number', () => {
    expect(employeeNumber('A12345678')).toBe('2345678');
    expect(employeeNumber('1234567')).toBe('1234567');
    expect(employeeNumber('A1234567X')).toBe('');
    expect(employeeNumber(null)).toBe('');
  });
  it('uses client credentials for a bearer authenticated search', async () => {
    const send = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'test-token' }))
      .mockResolvedValueOnce(Response.json({ users: [{ mail: 'test@example.test' }] }));
    expect(await searchWithOAuth(env, 'test', send)).toEqual({ users: [{ mail: 'test@example.test' }] });
    expect(send.mock.calls[0][1].body.get('grant_type')).toBe('client_credentials');
    expect(send.mock.calls[1][1].headers.Authorization).toBe('Bearer test-token');
    expect(send.mock.calls[1][1].body).toBe('{"query":"test","page":1,"pageSize":10,"searchBy":"email"}');
  });
  it('does not call an untrusted endpoint or follow redirects', async () => {
    const send = vi.fn();
    await expect(searchWithOAuth({ get: name => name === 'POWER_AUTOMATE_USER_SEARCH_FLOW_URL' ? 'https://evil.example/' : values[name] }, 'test', send)).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });
  it('passes the display-name mode and bounded page to the authenticated flow', async () => {
    const send = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'test-token' }))
      .mockResolvedValueOnce(Response.json({ users: [], hasMore: false }));
    await searchWithOAuth(env, 'test', send, 2, 10, 'displayName');
    expect(JSON.parse(send.mock.calls[1][1].body)).toEqual({ query: 'test', page: 2, pageSize: 10, searchBy: 'displayName' });
  });
  it('switches to the verified endpoint only when explicitly selected', async () => {
    const send = vi.fn().mockResolvedValueOnce(Response.json({ access_token: 'test-token' })).mockResolvedValueOnce(Response.json({ users: [] }));
    const configured = { ...values, POWER_AUTOMATE_USER_SEARCH_ACTIVE_FLOW: 'verified', POWER_AUTOMATE_USER_SEARCH_TEST_FLOW_URL: 'https://verified.logic.azure.com/trigger' };
    await searchWithOAuth({ get: name => configured[name as keyof typeof configured] }, 'test', send);
    expect(String(send.mock.calls[1][0])).toBe('https://verified.logic.azure.com/trigger');
  });
});

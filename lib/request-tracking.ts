export function extractManageToken(input: string): string | null {
  const value = input.trim();
  if (!value) return null;

  try {
    const url = new URL(value, "https://transport.local");
    const token = url.searchParams.get("token")?.trim();
    if (token) return token;
  } catch {
    // The direct-token fallback below handles non-URL input.
  }

  if (/^CSR-/i.test(value) || /\s/.test(value) || value.length < 20) return null;
  return value;
}

export function resolveRequestTrackingLink(input: string): string | null {
  try {
    const url = new URL(input.trim(), "https://transport.local");
    const recovered = url.searchParams.get("recovered");
    if (url.pathname === "/request/track" && recovered && /^[\w-]{1,512}\.[\w-]{43}$/.test(recovered))
      return `/request/track?recovered=${encodeURIComponent(recovered)}`;
  } catch {
    // Non-URL input can still contain a direct legacy token.
  }
  const token = extractManageToken(input);
  if (!token) return null;

  let pathname = "/request/manage";
  try {
    const url = new URL(input.trim(), "https://transport.local");
    if (["/request/assignment", "/request/track"].includes(url.pathname) && url.searchParams.has("token")) {
      pathname = url.pathname;
    }
  } catch {
    // Direct legacy tokens use the management route.
  }
  return `${pathname}?token=${encodeURIComponent(token)}`;
}

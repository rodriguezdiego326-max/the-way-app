// Local continuity only. The backend still authenticates every request.
// Keep snapshots in memory. Never persist tokens, log claims or use them to grant access.
type SessionIdentity = { access_token: string; user: { id: string } };

function loginId(token: string, user: string): string | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3 || !user) return null;
    const payload = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(payload.padEnd(Math.ceil(payload.length / 4) * 4, '=')));
    return claims?.sub === user && typeof claims.session_id === 'string' && claims.session_id.length > 0
      ? claims.session_id : null;
  } catch {
    return null;
  }
}

export function trackLogin(original: SessionIdentity) {
  const user = original.user?.id, token = original.access_token;
  return (candidate: SessionIdentity | null | undefined): boolean => {
    if (!user || !token || !candidate?.access_token || candidate.user?.id !== user) return false;
    if (candidate.access_token === token) return true;
    const id = loginId(token, user);
    return id !== null && id === loginId(candidate.access_token, user);
  };
}

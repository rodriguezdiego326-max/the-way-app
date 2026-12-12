// Only fixed reason labels, allowlisted gateway codes and numeric HTTP statuses
// may enter the receipt. Gateway codes add diagnostics, never expiry proof.
const gatewayCodes = new Set([
  'UNAUTHORIZED_NO_AUTH_HEADER',
  'UNAUTHORIZED_ASYMMETRIC_JWT',
  'UNAUTHORIZED_LEGACY_JWT',
  'UNAUTHORIZED_UNSUPPORTED_TOKEN_ALGORITHM',
  'UNAUTHORIZED_INVALID_JWT_FORMAT',
]);
export const fixedGatewayCode = value => gatewayCodes.has(value) ? value : undefined;
const authExpiry = /^(?:invalid JWT: unable to parse or verify signature, )?(?:token has invalid claims: )?token is expired$/i;
const failure = reason => ({ pass:false, reason });
const success = reason => ({ pass:true, reason });

export function classifyExpiry(layer, response) {
  const { status, body } = response ?? {};
  if (status >= 200 && status < 300) return failure('unexpected_success');
  if (status !== 401 && status !== 403) return failure('unexpected_http_status');
  if (!body || typeof body !== 'object' || Array.isArray(body)) return failure('malformed_response');

  // Legacy Auth carries a numeric HTTP code alongside a string error_code.
  const code = body.error_code ?? body.code;
  const message = body.message ?? body.msg;
  if (('message' in body && 'msg' in body && body.message !== body.msg) ||
      ('error_code' in body && 'code' in body && body.code !== status && body.code !== code) ||
      ('error_code' in body && typeof body.error_code !== 'string') ||
      (message !== undefined && typeof message !== 'string') ||
      'error' in body || 'error_description' in body || 'checkoutEnabled' in body ||
      'access_token' in body || 'user' in body || 'data' in body ||
      ('status' in body && body.status !== 'unauthorized' && body.status !== status)) {
    return failure('inconsistent_response');
  }
  if (code === 'user_banned') return failure('user_banned');
  if (code === 'session_not_found') return failure('session_missing');
  if (code === 'session_expired') return failure('session_expired');
  if (/signature is invalid|invalid signature|signature verification failed/i.test(message ?? '')) {
    return failure('invalid_signature');
  }
  if (layer === 'postgrest' && status === 401 &&
      ['PGRST301','PGRST303'].includes(code) && message === 'JWT expired') {
    return success('postgrest_jwt_expired');
  }
  if ((layer === 'auth' || (layer === 'edge' && status === 401)) &&
      code === 'bad_jwt' && authExpiry.test(message ?? '')) {
    return success('auth_jwt_expired');
  }
  // Explicit fixture only. A gateway "Invalid JWT" or handler 401 alone proves nothing.
  if (layer === 'edge' && status === 401 && code === 'JWT_EXPIRED' &&
      (message === undefined || message === 'JWT expired')) return success('edge_jwt_expired');
  return failure(code === 'bad_jwt' ? 'other_invalid_jwt' : 'unclassified_denial');
}

export async function collectExpiryChecks(checks, now, expMs, marginMs = 1) {
  const cases = [];
  for (const { name, layer, request } of checks) {
    const entry = { name, layer, httpStatus:null };
    const time = now();
    if (!Number.isSafeInteger(time) || !Number.isSafeInteger(expMs) ||
        !Number.isSafeInteger(marginMs) || marginMs < 1 || time < expMs + marginMs) {
      cases.push({ ...entry, ...failure('clock_not_expired') });
      continue;
    }
    try {
      const response = await request();
      const status = response?.status;
      if (!Number.isInteger(status) || status < 100 || status > 599) {
        cases.push({ ...entry, ...failure('malformed_response') });
        continue;
      }
      const result = classifyExpiry(layer,response);
      const gatewayErrorCode = layer === 'edge' && !result.pass
        ? fixedGatewayCode(response.gatewayErrorCode) : undefined;
      cases.push({ ...entry, httpStatus:status, ...result,
        ...(gatewayErrorCode ? { gatewayErrorCode } : {}) });
    } catch (error) {
      const malformed = ['response_not_json','response_unreadable','response_too_large'].includes(error?.fixedCode);
      cases.push({ ...entry, ...failure(malformed ? 'malformed_response' : 'request_failed') });
    }
  }
  return cases;
}

// Onboarding reminder dispatch core. Platform-neutral: every side effect
// (database RPCs, APNs transport, clock, logging) is injected, so the exact
// same logic runs in the Deno edge function and in mocked local tests.
//
// Deadlines: the pass runs on a fixed budget measured from before the claim
// request. Work for a delivery only STARTS when at least MIN_PER_DELIVERY_MS
// remains, and the remaining budget is handed to every adapter call so the
// real Deno adapters can cap each request with a cancelling AbortSignal
// (never a bare Promise.race). A cancelled request is handled exactly like
// any other non-definitive outcome: ambiguous, never "not sent".
//
// Privacy: never log or return device tokens, user IDs, payloads, or raw
// provider/database errors. Public results carry sanitized aggregate counts
// only. Error codes are mapped through an explicit allowlist; anything else
// maps to a fixed fallback. Arbitrary input is never preserved by stripping
// punctuation.

export const REMINDER_SECRET_ENV = "ONBOARDING_REMINDER_PUSH_SECRET";
export const REMINDER_SECRET_HEADER = "x-push-secret";

export const REQUIRED_SECRET_NAMES = [
  REMINDER_SECRET_ENV,
  "SUPABASE_URL",
  "SUPABASE_SERVICE_ROLE_KEY",
  "APNS_KEY_ID",
  "APNS_TEAM_ID",
  "APNS_PRIVATE_KEY",
  "APNS_TOPIC",
] as const;

// Bounded work: one claim per pass, well inside the lease window.
export const LEASE_SECONDS = 120;
export const MAX_BATCH = 50;
const LEASE_SAFETY_MARGIN_MS = 15_000;
// A delivery only starts (authorization + APNs transport + recording) when
// at least this much budget remains; otherwise the pass stops early.
const MIN_PER_DELIVERY_MS = 3_000;

export type EnvLike = Record<string, string | undefined>;

export type ClaimRow = {
  delivery_id: string;
  user_id: string;
  reminder_stage: number | null;
  attempt_token: string;
  // The claim row also carries device_token/environment/device_timezone/
  // app_language snapshots. They are deliberately NOT used for sending:
  // authorization is the only source for dispatch data.
  device_token?: unknown;
  environment?: unknown;
  device_timezone?: unknown;
  app_language?: unknown;
};

export type AuthorizedDispatch = {
  device_token: string;
  environment: string;
  device_timezone: string;
  app_language: string;
  registration_version: number;
};

export type ApnsOutcome =
  | { kind: "sent"; apnsId: string }
  | { kind: "invalid_token"; code: string }
  | { kind: "failed"; code: string; retryable: boolean };

export type RecordArgs = {
  p_delivery_id: string;
  p_attempt_token: string;
  p_status: "accepted" | "failed" | "unknown";
  p_apns_id: string | null;
  p_error_code: string | null;
  p_invalidate_device: boolean;
  p_retryable: boolean | null;
};

// Handed to every adapter call: milliseconds left in the lease budget at the
// moment the call is made. Adapters must cancel the underlying request when
// this (or their own per-phase cap) elapses.
export type DispatchPhase = "claim" | "authorize" | "record" | "apns";
export type DispatchOptions = { remainingMs: number };

export type ReminderDeps = {
  claim: (
    leaseSeconds: number,
    max: number,
    options: DispatchOptions,
  ) => Promise<ClaimRow[]>;
  authorize: (
    deliveryId: string,
    attemptToken: string,
    options: DispatchOptions,
  ) => Promise<AuthorizedDispatch>;
  record: (args: RecordArgs, options: DispatchOptions) => Promise<void>;
  sendApns: (
    environment: string,
    deviceToken: string,
    apnsId: string,
    payload: Record<string, unknown>,
    options: DispatchOptions,
  ) => Promise<ApnsOutcome>;
  now: () => number;
  log?: (level: "error" | "warn" | "info", message: string) => void;
};

export type PassResult = {
  status: "dispatched" | "stopped" | "claim_failed";
  claimed: number;
  authorized: number;
  accepted: number;
  failed: number;
  unknown: number;
  refusals: Record<string, number>;
  recording_failures: number;
  stopped_reason: string | null;
};

export class RefusalError extends Error {
  reason: string;
  constructor(reason: string) {
    super(`dispatch_refused_${reason}`);
    this.name = "RefusalError";
    this.reason = reason;
  }
}

export class RpcTransportError extends Error {
  code: string;
  constructor(code: string) {
    super(code);
    this.name = "RpcTransportError";
    this.code = code;
  }
}

export function refusalReasonFromMessage(message: unknown): string | null {
  if (typeof message !== "string") return null;
  const match = message.match(/^(?:ERROR: )?dispatch_refused_([a-z_]+)(?: \([0-9A-Z]{5}\))?$/);
  return match && REFUSAL_CODES.includes(match[1] as typeof REFUSAL_CODES[number])
    ? match[1] : null;
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID_PATTERN.test(value);
}

export function missingConfig(env: EnvLike): string[] {
  return REQUIRED_SECRET_NAMES.filter((name) => !(env[name] ?? "").trim());
}

// Auth gate: method check, caller secret, and configuration completeness all
// resolve WITHOUT touching the database or the APNs transport.
export function checkAccess(
  input: { method: string; secretHeader: string | null },
  env: EnvLike,
): { ok: true } | { ok: false; status: number; error: string } {
  if (input.method !== "POST") {
    return { ok: false, status: 405, error: "method_not_allowed" };
  }
  const expected = env[REMINDER_SECRET_ENV] ?? "";
  const provided = input.secretHeader ?? "";
  if (!expected || !constantTimeEqual(provided, expected)) {
    return { ok: false, status: 401, error: "unauthorized" };
  }
  if (missingConfig(env).length > 0) {
    return { ok: false, status: 503, error: "not_configured" };
  }
  return { ok: true };
}

export type RequestResult = {
  status: number;
  body: Record<string, unknown>;
};

export async function handlePushRequest(
  input: { method: string; secretHeader: string | null },
  env: EnvLike,
  createDeps: () => ReminderDeps | Promise<ReminderDeps>,
): Promise<RequestResult> {
  const access = checkAccess(input, env);
  if (!access.ok) {
    return { status: access.status, body: { ok: false, error: access.error } };
  }
  let deps: ReminderDeps;
  try {
    deps = await createDeps();
  } catch {
    return { status: 500, body: { ok: false, error: "dependency_setup_failed" } };
  }
  try {
    const result = await runReminderPass(deps);
    return { status: 200, body: { ok: true, ...result } };
  } catch {
    return { status: 500, body: { ok: false, error: "internal_error" } };
  }
}

const REMINDER_COPY = {
  en: {
    title: "Finish setting up SOLAPATH",
    body: "Continue your setup whenever you're ready.",
  },
  es: {
    title: "Termina de configurar SOLAPATH",
    body: "Continúa la configuración cuando quieras.",
  },
} as const;

export function buildReminderPayload(
  language: unknown,
): Record<string, unknown> {
  const copy = language === "es" ? REMINDER_COPY.es : REMINDER_COPY.en;
  return {
    aps: {
      alert: { title: copy.title, body: copy.body },
      sound: "default",
    },
    solapath_type: "onboarding_reminder",
    schema_version: 1,
  };
}

// ---- Error-code allowlist --------------------------------------------------
// Fixed allowlists for internal codes, database refusal reasons, and Apple
// APNs error reasons. sanitizeCode maps anything else to a fixed fallback —
// unknown strings are never preserved by stripping punctuation.

const INTERNAL_CODES = [
  "authorize_failed",
  "authorize_invalid_response",
  "claim_failed",
  "network_unknown",
  "unclassified",
] as const;

const REFUSAL_CODES = [
  "rollout_disabled",
  "stale_claim",
  "consent_lost",
  "not_allowlisted",
  "onboarding_completed",
  "not_due_yet",
  "device_unavailable",
  "token_rotated",
  "quiet_hours",
] as const;

// Apple APNs error reasons (documented set) plus the synthetic http_<status>
// codes the transport produces when no reason is parsed.
const APNS_CODES = [
  "BadCollapseId",
  "BadDeviceToken",
  "BadExpirationDate",
  "BadMessageId",
  "BadPriority",
  "BadTopic",
  "DeviceTokenNotForTopic",
  "DuplicateHeaders",
  "DuplicatePayload",
  "ExpiredProviderToken",
  "DryRun",
  "IdleTimeout",
  "InvalidCollapseId",
  "InvalidDate",
  "InternalServerError",
  "InvalidProviderToken",
  "InvalidProviderTokenEpoch",
  "InvalidPushType",
  "InvalidRegistrationIntegrity",
  "InvalidSigningKey",
  "InvalidTokenSupply",
  "InvalidVersion",
  "MissingContentTopic",
  "MissingDeviceToken",
  "MissingProviderToken",
  "PayloadEmpty",
  "PayloadTooLarge",
  "ProviderServerUnavailable",
  "ProviderTokenLocked",
  "ServiceUnavailable",
  "Shutdown",
  "TooManyProviderTokenUpdates",
  "TooManyRequests",
  "Unregistered",
  "Forbidden",
  "MethodNotAllowed",
  "PayloadUnverifiable",
  "ProviderAuthenticationFailed",
  "ProviderTokenExpired",
  "UnprocessableEntity",
] as const;

const ALLOWED_CODES = new Set<string>([
  ...INTERNAL_CODES,
  ...REFUSAL_CODES,
  ...APNS_CODES,
]);

function isHttpCode(code: string): boolean {
  return /^http_[1-5][0-9][0-9]$/.test(code);
}

export const SANITIZE_FALLBACK = "unclassified";

export function sanitizeCode(code: unknown): string {
  if (typeof code === "string" && (ALLOWED_CODES.has(code) || isHttpCode(code))) {
    return code;
  }
  return SANITIZE_FALLBACK;
}

// ---- Runtime validation of authorization responses -------------------------

export function isValidAuthorizedDispatch(
  value: unknown,
): value is AuthorizedDispatch {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.device_token === "string" &&
    /^[0-9a-f]{32,255}$/i.test(row.device_token) &&
    (row.environment === "production" || row.environment === "sandbox") &&
    typeof row.device_timezone === "string" &&
    row.device_timezone.length > 0 &&
    row.device_timezone.length <= 64 &&
    (row.app_language === "en" || row.app_language === "es") &&
    typeof row.registration_version === "number" &&
    Number.isSafeInteger(row.registration_version) &&
    row.registration_version >= 1
  );
}

export function isValidClaimBatch(value: unknown, max: number): value is ClaimRow[] {
  if (!Array.isArray(value) || value.length > max) return false;
  const ids = new Set<string>();
  return value.every((row: unknown) => {
    if (!row || typeof row !== "object" || Array.isArray(row)) return false;
    const r = row as Record<string, unknown>;
    if (!isUuid(r.delivery_id) || !isUuid(r.user_id) || !isUuid(r.attempt_token) ||
      (r.reminder_stage !== 1 && r.reminder_stage !== 2) || ids.has(r.delivery_id)) return false;
    ids.add(r.delivery_id);
    return true;
  });
}

async function recordSafely(
  deps: ReminderDeps,
  result: PassResult,
  args: RecordArgs,
  remainingMs: number,
): Promise<void> {
  try {
    await deps.record(args, { remainingMs });
  } catch {
    result.recording_failures++;
    deps.log?.("error", "record_onboarding_reminder_result failed");
  }
}

async function recordUnknown(
  deps: ReminderDeps,
  result: PassResult,
  row: ClaimRow,
  code: string,
  remainingMs: number,
): Promise<void> {
  result.unknown++;
  await recordSafely(deps, result, {
    p_delivery_id: row.delivery_id,
    p_attempt_token: row.attempt_token,
    p_status: "unknown",
    p_apns_id: null,
    p_error_code: sanitizeCode(code),
    p_invalidate_device: false,
    p_retryable: null,
  }, remainingMs);
}

export async function runReminderPass(deps: ReminderDeps): Promise<PassResult> {
  const result: PassResult = {
    status: "dispatched",
    claimed: 0,
    authorized: 0,
    accepted: 0,
    failed: 0,
    unknown: 0,
    refusals: {},
    recording_failures: 0,
    stopped_reason: null,
  };

  // Conservative deadline measured from BEFORE the claim request, so the
  // claim RPC itself is inside the budget. Adapters receive the remaining
  // budget so they can cancel requests before the lease expires.
  const startedAt = deps.now();
  const deadline = startedAt + LEASE_SECONDS * 1000 - LEASE_SAFETY_MARGIN_MS;

  let rows: ClaimRow[];
  try {
    const data = await deps.claim(LEASE_SECONDS, MAX_BATCH, {
      remainingMs: deadline - deps.now(),
    });
    if (!isValidClaimBatch(data, MAX_BATCH)) throw new RpcTransportError("claim_failed");
    rows = data;
  } catch {
    // A timed-out or failed claim may still have committed server-side;
    // nothing here retries or re-claims. The lease/backoff rules decide.
    result.status = "claim_failed";
    return result;
  }

  const valid = rows;
  result.claimed = valid.length;

  for (const row of valid) {
    if (result.stopped_reason !== null) break;
    // Budget recheck before STARTING any work for this delivery.
    if (deps.now() + MIN_PER_DELIVERY_MS > deadline) {
      result.stopped_reason = "lease_deadline";
      result.status = "stopped";
      break;
    }

    // Authorization runs IMMEDIATELY before each APNs request and is the
    // only source for dispatch data.
    let auth: AuthorizedDispatch | null = null;
    try {
      auth = await deps.authorize(row.delivery_id, row.attempt_token, {
        remainingMs: deadline - deps.now(),
      });
    } catch (error) {
      if (
        error instanceof RpcTransportError &&
        error.code === "authorize_invalid_response"
      ) {
        await recordUnknown(
          deps, result, row, "authorize_invalid_response", deadline - deps.now(),
        );
        continue;
      }
      const reason =
        error instanceof RefusalError
          ? refusalReasonFromMessage(error.message)
          : refusalReasonFromMessage(
              error instanceof Error ? error.message : undefined,
            );
      if (reason !== null) {
        result.refusals[reason] = (result.refusals[reason] ?? 0) + 1;
        deps.log?.("warn", `dispatch_refused_${reason}`);
        await recordUnknown(deps, result, row, reason, deadline - deps.now());
        // Fail-closed: a disablement mid-batch ends all further sends.
        if (reason === "rollout_disabled") {
          result.stopped_reason = "rollout_disabled";
          result.status = "stopped";
          break;
        }
        continue;
      }
      // RPC failure (including cancellation): never send, never resend; the
      // claim stays ambiguous and lease/backoff rules decide what happens.
      await recordUnknown(deps, result, row, "authorize_failed", deadline - deps.now());
      continue;
    }

    // Runtime validation: the authorization response must be exactly one
    // valid row (environment, token, language, registration version) before
    // anything is sent.
    if (!isValidAuthorizedDispatch(auth)) {
      await recordUnknown(
        deps, result, row, "authorize_invalid_response", deadline - deps.now(),
      );
      continue;
    }
    result.authorized++;

    // Budget recheck AFTER authorization and immediately before the APNs
    // request. Never start a send that cannot fit in the lease.
    if (deps.now() + MIN_PER_DELIVERY_MS > deadline) {
      result.stopped_reason = "lease_deadline";
      result.status = "stopped";
      break;
    }

    const apnsId = crypto.randomUUID();
    const payload = buildReminderPayload(auth.app_language);
    let outcome: ApnsOutcome;
    try {
      outcome = await deps.sendApns(
        auth.environment,
        auth.device_token,
        apnsId,
        payload,
        { remainingMs: deadline - deps.now() },
      );
    } catch {
      // No definitive response: ambiguous — the request may or may not have
      // reached Apple (including cancellation mid-request). Never "not sent";
      // duplicates remain possible by design.
      outcome = { kind: "failed", code: "network_error", retryable: true };
    }

    if (outcome.kind === "sent") {
      // APNs 200 means accepted by the provider, not delivered.
      result.accepted++;
      await recordSafely(deps, result, {
        p_delivery_id: row.delivery_id,
        p_attempt_token: row.attempt_token,
        p_status: "accepted",
        p_apns_id: apnsId,
        p_error_code: null,
        p_invalidate_device: false,
        p_retryable: null,
      }, deadline - deps.now());
      continue;
    }

    if (outcome.kind === "invalid_token") {
      // Token-specific permanent error: record failed without retry and let
      // the version-guarded RPC invalidate the bound device row.
      result.failed++;
      await recordSafely(deps, result, {
        p_delivery_id: row.delivery_id,
        p_attempt_token: row.attempt_token,
        p_status: "failed",
        p_apns_id: null,
        p_error_code: sanitizeCode(outcome.code),
        p_invalidate_device: true,
        p_retryable: false,
      }, deadline - deps.now());
      continue;
    }

    // Ambiguous outcome (no definitive provider response). Recorded unknown,
    // never "not sent".
    if (outcome.code === "network_error") {
      result.unknown++;
      await recordSafely(deps, result, {
        p_delivery_id: row.delivery_id,
        p_attempt_token: row.attempt_token,
        p_status: "unknown",
        p_apns_id: null,
        p_error_code: "network_unknown",
        p_invalidate_device: false,
        p_retryable: null,
      }, deadline - deps.now());
      continue;
    }

    // Definitive non-token-specific outcome. Permanent-but-not-token-specific
    // errors are never retried but NEVER invalidate a device on their own.
    result.failed++;
    await recordSafely(deps, result, {
      p_delivery_id: row.delivery_id,
      p_attempt_token: row.attempt_token,
      p_status: "failed",
      p_apns_id: null,
      p_error_code: sanitizeCode(outcome.code),
      p_invalidate_device: false,
      p_retryable: outcome.retryable === true,
    }, deadline - deps.now());
  }

  return result;
}

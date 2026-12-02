// Onboarding reminder dispatch core. Platform-neutral: every side effect
// (database RPCs, APNs transport, clock, logging) is injected, so the exact
// same logic runs in the Deno edge function and in mocked local tests.
//
// Privacy: never log or return device tokens, user IDs, payloads, or raw
// provider/database errors. Public results carry sanitized aggregate counts
// only.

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
const LEASE_SAFETY_MARGIN_MS = 10_000;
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

export type ReminderDeps = {
  claim: (leaseSeconds: number, max: number) => Promise<ClaimRow[]>;
  authorize: (
    deliveryId: string,
    attemptToken: string,
  ) => Promise<AuthorizedDispatch>;
  record: (args: RecordArgs) => Promise<void>;
  sendApns: (
    environment: string,
    deviceToken: string,
    apnsId: string,
    payload: Record<string, unknown>,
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
  const match = message.match(/dispatch_refused_([a-z_]+)/);
  return match ? match[1] : null;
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

function sanitizeCode(code: unknown): string {
  const text = typeof code === "string" ? code : "unclassified";
  const cleaned = text.replace(/[^A-Za-z0-9_]/g, "").slice(0, 64);
  return cleaned.length > 0 ? cleaned : "unclassified";
}

function isValidAuthorizedDispatch(
  value: unknown,
): value is AuthorizedDispatch {
  if (typeof value !== "object" || value === null) return false;
  const row = value as Record<string, unknown>;
  return (
    typeof row.device_token === "string" &&
    row.device_token.length > 0 &&
    (row.environment === "production" || row.environment === "sandbox") &&
    typeof row.device_timezone === "string" &&
    row.device_timezone.length > 0 &&
    typeof row.app_language === "string" &&
    row.app_language.length > 0 &&
    typeof row.registration_version === "number" &&
    Number.isFinite(row.registration_version)
  );
}

async function recordSafely(
  deps: ReminderDeps,
  result: PassResult,
  args: RecordArgs,
): Promise<void> {
  try {
    await deps.record(args);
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
  });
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

  const startedAt = deps.now();
  const deadline = startedAt + LEASE_SECONDS * 1000 - LEASE_SAFETY_MARGIN_MS;

  let rows: ClaimRow[];
  try {
    const data = await deps.claim(LEASE_SECONDS, MAX_BATCH);
    rows = Array.isArray(data) ? data : [];
  } catch {
    result.status = "claim_failed";
    return result;
  }

  const valid = rows.filter(
    (row) => isUuid(row?.delivery_id) && isUuid(row?.attempt_token),
  );
  result.claimed = valid.length;

  for (const row of valid) {
    if (result.stopped_reason !== null) break;
    if (deps.now() + MIN_PER_DELIVERY_MS > deadline) {
      result.stopped_reason = "lease_deadline";
      result.status = "stopped";
      break;
    }

    // Authorization runs IMMEDIATELY before each APNs request and is the
    // only source of dispatch data.
    let auth: AuthorizedDispatch | null = null;
    try {
      auth = await deps.authorize(row.delivery_id, row.attempt_token);
    } catch (error) {
      const reason =
        error instanceof RefusalError
          ? error.reason
          : refusalReasonFromMessage(
              error instanceof Error ? error.message : undefined,
            );
      if (reason !== null) {
        result.refusals[reason] = (result.refusals[reason] ?? 0) + 1;
        deps.log?.("warn", `dispatch_refused_${reason}`);
        await recordUnknown(deps, result, row, reason);
        // Fail-closed: a disablement mid-batch ends all further sends.
        if (reason === "rollout_disabled") {
          result.stopped_reason = "rollout_disabled";
          result.status = "stopped";
          break;
        }
        continue;
      }
      // RPC failure: never send, never resend; the claim is left ambiguous
      // and the lease/backoff rules decide what happens next.
      await recordUnknown(deps, result, row, "authorize_failed");
      continue;
    }

    if (!isValidAuthorizedDispatch(auth)) {
      await recordUnknown(deps, result, row, "authorize_invalid_response");
      continue;
    }
    result.authorized++;

    const apnsId = crypto.randomUUID();
    const payload = buildReminderPayload(auth.app_language);
    let outcome: ApnsOutcome;
    try {
      outcome = await deps.sendApns(
        auth.environment,
        auth.device_token,
        apnsId,
        payload,
      );
    } catch {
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
      });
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
      });
      continue;
    }

    // Ambiguous outcome: no definitive provider response. Recorded unknown,
    // never "not sent"; duplicates remain possible by design.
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
      });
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
    });
  }

  return result;
}

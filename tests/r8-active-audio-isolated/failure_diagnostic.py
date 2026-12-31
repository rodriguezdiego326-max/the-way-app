"""Failure-only output boundary: enums + observed milestone names, no raw input.

A failure summary is explicitly NOT an evidence bundle or a release pass.
No exception text, child payload, environment, PID, URL, timing, or token is
serialized. Unknown codes collapse to fixed categories.
"""
from evidence_gate import EvidenceRejected

WORKER_CODES = frozenset({
    "WORKER_SCOPE", "WORKER_PRE_HEALTH_REQUEST", "WORKER_PRE_HEALTH_RESPONSE",
    "WORKER_PRE_HEALTH_COUNTS", "WORKER_RUN_REQUEST", "WORKER_RUN_RESPONSE",
    "WORKER_FINAL_HEALTH_REQUEST", "WORKER_FINAL_HEALTH_RESPONSE",
    "WORKER_FINAL_HEALTH_NONZERO", "WORKER_BUDGET",
    "WORKER_VERIFIED_EVENT", "WORKER_HEALTHY_EVENT",
})
TRIAL_CODES = WORKER_CODES | frozenset({
    "MODE","NODE_PREFLIGHT","CHILD_LAUNCH","CHILD_MESSAGE","CHILD_SCHEMA","CHILD_FIELD","CHILD_ABORT",
    "MEDIA_DEADLINE","REPEAT_CHILD","CHILD_INPUT","EVENT_TIMEOUT",
    "MISSING_CONFIG","STALE_CHILD_EVENT","CLAIMANT_EXIT","WORKER_EXIT",
    "RECONNECT_EXIT","PEER_EXIT","LATE_AUDIO","AUDIO_COUNTER","DUPLICATE",
    "EARLY_DISCONNECT","CLAIM_RESULT","CLAIM_NOT_LIVE","SIGKILL_NOT_PROVEN",
    "UNEXPECTED_WORKER","DUPLICATE_RECOVERY","UNVERIFIED_HEALTH",
    "UNEXPECTED_RECONNECT","AUDIO_NOT_READY","AUDIO_GAP","CLAIM_TIMEOUT",
    "CLAIMANT_EXIT_UNOBSERVED",
})
EVIDENCE_CODES = frozenset({
    "MODE","EVENT_COUNT","UNKNOWN_EVENT","EVENT_SCHEMA","TIME_ORDER_OR_BUDGET",
    "FIELD_TYPE","ABORT_OR_LOCAL_STOP","FRAME_COUNTER","DUPLICATE_EVENT",
    "MISSING_EVENT","CLAIMANT_NOT_KILLED","NOT_INDEPENDENT","PEERS_NOT_READY",
    "TAKEOVER_ORDER","CUTOFF_NOT_DURING_RECOVERY","CUTOFF_NOT_CORRELATED",
    "WORKER_NOT_VERIFIED","DECODE_TIMESTAMPS","AUDIO_NOT_PROVEN_BEFORE_CLAIM",
    "AUDIO_NOT_PROVEN_THROUGH_LOSS","AUDIO_GAP","STALE_RECONNECT_UNPROVEN","STALE_TOKEN_RECONNECTED","EXPLICIT_REMOVAL_UNPROVEN",
})
STAGES = frozenset({"runner_authority","node_preflight","envelope","admission","dependency",
                    "supervisor_setup","waiting_audio","claiming","recovering",
                    "reconnect","evidence_gate"})
ROLES = frozenset({"publisher","listener","claimant","worker","reconnect"})
MILESTONES = ("publisher_connected","publisher_published","listener_connected",
              "decoded","claim_acquired","claimant_killed","worker_started",
              "worker_verified","publisher_disconnected","listener_disconnected",
              "worker_finished","stale_reconnect_rejected")

def allowed(value, choices, fallback):
    return value if type(value) is str and value in choices else fallback

def summary(exc, *, trial_type, stage, role=None, observed=()):
    if type(exc) is trial_type:
        family, codes = "supervisor", TRIAL_CODES
    elif type(exc) is EvidenceRejected:
        family, codes = "evidence_gate", EVIDENCE_CODES
    elif isinstance(exc, (ValueError, TypeError, KeyError, OSError)):
        family, codes = "admission_or_runtime", frozenset()
    else:
        family, codes = "unexpected", frozenset()
    params = exc.args
    code = allowed(params[0], codes, "UNCLASSIFIED") if len(params)==1 else "UNCLASSIFIED"
    # Only supervisor-recorded, schema-validated events enter observed.
    # Even here, emit fixed names and never copy arbitrary fields.
    names = {e["event"] for e in observed if type(e) is dict
             and type(e.get("event")) is str and e["event"] in MILESTONES}
    return {"verdict":"HOSTED_TRIAL_INCOMPLETE_NO_PASS",
            "stage":allowed(stage,STAGES,"unknown"),
            "role":allowed(role,ROLES,"none"),
            "failure_family":family,"failure_code":code,
            "observed_events":[name for name in MILESTONES if name in names]}

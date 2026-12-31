"""Release-proof gate for the next isolated R8 test (no network access here).

Consume *normalized* evidence only, never credentials, identities, room names,
URLs, raw media, or logs. The caller must independently reconcile DB/provider
readbacks through the authorized connectors. Synthetic test inputs prove the
gate, not the hosted service.
"""
MAX_MS = 180_000
FRESH_MS = 3_000
MIN_NONZERO = 50
EVENTS = {
    "publisher_connected": (),
    "listener_connected": (),
    "publisher_published": (),
    "decoded": ("frames", "nonzero"),
    "claim_acquired": ("attempt", "pid"),
    "claimant_killed": ("pid", "exit"),
    "worker_started": ("pid",),
    "worker_verified": ("pid",),
    "publisher_disconnected": ("explicit_removal",),
    "listener_disconnected": ("explicit_removal",),
    "worker_finished": ("pid", "verified", "exit"),
    "stale_reconnect_rejected": ("token_still_valid", "definitive_rejection", "connected"),
    "local_stop": (),
    "peer_failed": (),
    "unexpected_track": (),
    "media_deadline": (),
}
SINGLE = set(EVENTS) - {"decoded"}
INTS = {"frames", "nonzero", "attempt", "pid", "exit", "verified"}
BOOL = {"token_still_valid", "definitive_rejection", "connected", "explicit_removal"}
READBACK_SCHEMA = {
    "exact_room_match", "db_attempts", "db_finished", "old_lease_rejected",
    "new_listener_denied", "provider_target_absent", "provider_active_rooms",
    "worker_pending", "worker_expired", "worker_overdue", "worker_retries",
    "db_revocation_receipts_confirmed", "provider_publisher_revoked", "provider_listener_revoked", "provider_peer_removal_observed",
    "provider_room_deleted_after_revokes", "provider_no_rejoin",
    "receipt_cutoffs_cover_original_tokens", "completion_lease_attested",
}
CLEANUP_SCHEMA = {
    "sources", "jobs", "listeners", "active_windows", "provider_rooms",
    "provider_configs", "pairings", "stream_sources", "enabled_translation",
    "synthetic_users", "fixture_users_match", "credential_cleanup_confirmed",
    "audit_preserved", "revocation_scopes", "revocation_receipts",
}
class EvidenceRejected(ValueError): pass

def require(ok, reason):
    if not ok:
        raise EvidenceRejected(reason)

def check_events(events, *, evidence_mode):
    """Returns only a verdict marker. Explicit distinction for mocked data."""
    require(evidence_mode in ("offline", "hosted"), "MODE")
    require(type(events) is list and 1 <= len(events) <= 2000, "EVENT_COUNT")
    slots = {}
    samples = []
    decoded_times = []
    prev_ms = -1
    prev_frames = prev_nonzero = 0
    for e in events:
        require(type(e) is dict and type(e.get("event")) is str and e["event"] in EVENTS, "UNKNOWN_EVENT")
        name, ms = e["event"], e.get("ms")
        require(set(e) == {"event", "ms", *EVENTS[name]}, "EVENT_SCHEMA")
        require(type(ms) is int and prev_ms <= ms <= MAX_MS, "TIME_ORDER_OR_BUDGET")
        prev_ms = ms
        for k in EVENTS[name]:
            require(type(e[k]) is (int if k in INTS else bool), "FIELD_TYPE")
        require(name not in {"local_stop", "peer_failed", "unexpected_track", "media_deadline"}, "ABORT_OR_LOCAL_STOP")
        if name == "decoded":
            decoded_times.append(ms)
            f, n = e["frames"], e["nonzero"]
            require(f > prev_frames and prev_nonzero <= n <= f and n-prev_nonzero <= f-prev_frames, "FRAME_COUNTER")
            if n > prev_nonzero:
                samples.append((ms, n))
            prev_frames, prev_nonzero = f, n
        else:
            require(name not in slots, "DUPLICATE_EVENT")
            slots[name] = e
    require(SINGLE - {"local_stop", "peer_failed", "unexpected_track", "media_deadline"} <= set(slots), "MISSING_EVENT")
    t = lambda name: slots[name]["ms"]
    c, k, w, v = [slots[x] for x in ("claim_acquired", "claimant_killed", "worker_started", "worker_verified")]
    end = slots["worker_finished"]
    require(c["attempt"] == 1 and c["pid"] > 0 and k["pid"] == c["pid"] and k["exit"] == -9, "CLAIMANT_NOT_KILLED")
    require(w["pid"] > 0 and w["pid"] != c["pid"] and v["pid"] == w["pid"] == end["pid"], "NOT_INDEPENDENT")
    require(t("publisher_connected") <= t("publisher_published") < t("claim_acquired")
            and t("listener_connected") < t("claim_acquired"), "PEERS_NOT_READY")
    require(t("claim_acquired") <= t("claimant_killed") < t("worker_started") <= t("worker_verified") <= t("worker_finished"), "TAKEOVER_ORDER")
    require(slots["publisher_disconnected"]["explicit_removal"] is True and slots["listener_disconnected"]["explicit_removal"] is True,"EXPLICIT_REMOVAL_UNPROVEN")
    cutoff = t("listener_disconnected")
    pub_cutoff = t("publisher_disconnected")
    require(t("worker_started") < cutoff <= MAX_MS-5_000 and
            t("worker_started") < pub_cutoff <= MAX_MS-5_000, "CUTOFF_NOT_DURING_RECOVERY")
    require(abs(cutoff-t("worker_verified")) <= 5_000 and abs(pub_cutoff-cutoff) <= 5_000, "CUTOFF_NOT_CORRELATED")
    require(end["verified"] == 1 and end["exit"] == 0, "WORKER_NOT_VERIFIED")
    first_frame_ready = max(t("publisher_published"), t("listener_connected"))
    require(all(first_frame_ready <= ms <= cutoff for ms in decoded_times), "DECODE_TIMESTAMPS")
    before = [(ms,n) for ms,n in samples if first_frame_ready <= ms < t("claim_acquired")]
    require(len(before) >= 2 and before[-1][1] >= MIN_NONZERO
            and t("claim_acquired") - before[-1][0] <= FRESH_MS, "AUDIO_NOT_PROVEN_BEFORE_CLAIM")
    after = [(ms,n) for ms,n in samples if t("claimant_killed") < ms < cutoff]
    require(after and after[0][1] > before[-1][1] and cutoff-after[-1][0] <= FRESH_MS, "AUDIO_NOT_PROVEN_THROUGH_LOSS")
    # Every useful heartbeat in the fault interval must stay within the liveness gap.
    times = [before[-1][0]] + [ms for ms,n in samples if before[-1][0] < ms < cutoff] + [cutoff]
    require(max(b-a for a,b in zip(times,times[1:])) <= FRESH_MS, "AUDIO_GAP")
    stale = slots["stale_reconnect_rejected"]
    require(stale["connected"] is False,"STALE_TOKEN_RECONNECTED")
    require(max(cutoff,pub_cutoff,t("worker_verified")) < stale["ms"]
            and stale["token_still_valid"] is True and stale["definitive_rejection"] is True and stale["connected"] is False, "STALE_RECONNECT_UNPROVEN")
    return "OFFLINE_EVENT_GATE_PASS" if evidence_mode == "offline" else "HOSTED_EVENT_GATE_PASS_PENDING_INDEPENDENT_READBACK"

def check_readbacks(db, cleanup, *, evidence_mode):
    require(evidence_mode in ("offline", "hosted"), "MODE")
    require(type(db) is dict and set(db)==READBACK_SCHEMA, "READBACK_SCHEMA")
    require(type(cleanup) is dict and set(cleanup)==CLEANUP_SCHEMA, "CLEANUP_SCHEMA")
    for key in ("exact_room_match","db_finished","old_lease_rejected","new_listener_denied","provider_target_absent","db_revocation_receipts_confirmed","provider_publisher_revoked","provider_listener_revoked","provider_peer_removal_observed","provider_room_deleted_after_revokes","provider_no_rejoin","receipt_cutoffs_cover_original_tokens","completion_lease_attested"):
        require(db[key] is True, "READBACK_INCOMPLETE")
    expected = dict(db_attempts=2,provider_active_rooms=0,worker_pending=0,worker_expired=0,worker_overdue=0,worker_retries=0)
    require(all(type(db[k]) is int and db[k]==v for k,v in expected.items()), "READBACK_INCOMPLETE")
    for key in ("fixture_users_match","credential_cleanup_confirmed","audit_preserved"):
        require(cleanup[key] is True, "CLEANUP_INCOMPLETE")
    require(type(cleanup["synthetic_users"]) is int and cleanup["synthetic_users"] == 4, "CLEANUP_INCOMPLETE")
    require(all(type(cleanup[k]) is int and cleanup[k]==0 for k in
        ("sources","jobs","listeners","active_windows","provider_rooms","provider_configs","pairings",
         "stream_sources","enabled_translation","revocation_scopes","revocation_receipts")), "CLEANUP_INCOMPLETE")
    return "OFFLINE_READBACK_GATE_PASS" if evidence_mode=="offline" else "HOSTED_READBACK_GATE_PASS"

def verdict(events, db, cleanup, *, evidence_mode):
    check_events(events, evidence_mode=evidence_mode)
    check_readbacks(db, cleanup, evidence_mode=evidence_mode)
    # Hosted marker is a mechanical pass for supplied evidence, not an attestation
    # of source provenance. Only the operator is allowed to label real observations.
    return "OFFLINE_FIXTURE_PASS_NOT_HOSTED" if evidence_mode=="offline" else "HOSTED_EVIDENCE_REQUIREMENTS_MET"

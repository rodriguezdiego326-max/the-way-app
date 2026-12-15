"""Structural gate for later authenticated *physical* fixture receipts.

Does not authenticate a device or claim normal app/OS Share destination coverage.
Never accept the unsigned compile receipt as a physical result.
"""
import json
import re
import sys
import uuid
from pathlib import Path

TRUE_FIELDS = (
    "directoryCompleteAndExcluded", "copyCompleteAndExcluded",
    "originalAndCopyHashMatch", "protectedDataUnavailableObserved",
    "freshOpenDeniedWhileUnavailable", "readableAfterUnlock",
    "localShareActivityCompleted", "differentProcessObserved",
    "abandonedCopyRemoved", "originalAndUnrelatedPreserved",
    "repeatedCleanupSafe", "completed",
)
OTHER_FIELDS = (
    "sourceCommit", "cacheSHA256", "fixtureSHA256", "initialProcessNonce",
    "initialProcessID", "finalProcessNonce", "finalProcessID", "simulator",
    "realProviderCalls", "shareScope",
)

def validate(receipt, source, cache, fixture):
    if type(receipt) is not dict or set(receipt) != set(TRUE_FIELDS + OTHER_FIELDS):
        return False
    for expected, key, size in ((source, "sourceCommit", 40), (cache,"cacheSHA256",64), (fixture,"fixtureSHA256",64)):
        if not isinstance(expected,str) or not re.fullmatch(r"[0-9a-f]{" + str(size) + r"}",expected) or receipt[key] != expected:
            return False
    if receipt["simulator"] is not False or type(receipt["realProviderCalls"]) is not int or receipt["realProviderCalls"] != 0:
        return False
    if receipt["shareScope"] != "local-custom-activity" or not all(receipt[k] is True for k in TRUE_FIELDS):
        return False
    try:
        first, final = (uuid.UUID(receipt[k]) for k in ("initialProcessNonce", "finalProcessNonce"))
    except (ValueError, TypeError, AttributeError):
        return False
    if first == final:
        return False
    first_pid, final_pid = (receipt[k] for k in ("initialProcessID", "finalProcessID"))
    return type(first_pid) is int and type(final_pid) is int and first_pid > 0 and final_pid > 0 and first_pid != final_pid

if __name__ == "__main__":
    path, source, cache, fixture = sys.argv[1:]
    if not validate(json.loads(Path(path).read_text()), source, cache, fixture):
        raise SystemExit("Physical fixture receipt rejected; no release qualification")
    print("STRUCTURE PASS ONLY — device provenance and owner confirmation still required; not a release gate")

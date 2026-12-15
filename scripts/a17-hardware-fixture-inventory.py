"""Read-only exact-match discovery; never register, sign, modify or upload."""
import json, os, re, subprocess, sys
TARGET = "org.solapath.fixture.audioprotection"
def lookup(resource, field):
    result = subprocess.run(["app-store-connect", resource, "list", "--bundle-id-identifier",
                             TARGET, "--strict-match-identifier", "--json", "--no-color"],
                            capture_output=True, timeout=90)
    if result.returncode:
        raise ValueError(resource + "_lookup_failed")
    rows = json.loads(result.stdout)
    if isinstance(rows, dict):
        if rows.get("links", {}).get("next"): raise ValueError("incomplete_inventory")
        rows = rows["data"]
    if not isinstance(rows, list) or len(rows) > 1:
        raise ValueError("ambiguous_inventory")
    for row in rows:
        if row["attributes"][field] != TARGET or not isinstance(row["id"], str) or not row["id"]:
            raise ValueError("unexpected_inventory")
    return "MATCH" if rows else "NO_VISIBLE_RECORD"
if __name__ == "__main__":
    try:
        commit = os.environ["CM_COMMIT"]
        if not re.fullmatch("[0-9a-f]{40}", commit): raise ValueError("invalid_commit")
        bundle = lookup("bundle-ids", "identifier")
        app = lookup("apps", "bundleId")
        print(json.dumps({"status":"FIXTURE_REGISTRATION_READ_ONLY", "sourceCommit":commit,
                          "bundleId":TARGET,"bundleRecord":bundle,"appRecord":app,
                          "appleMutations":0,"appleUploads":0}, separators=(",",":")), flush=True)
    except Exception:
        sys.exit("FIXTURE_REGISTRATION_UNKNOWN")

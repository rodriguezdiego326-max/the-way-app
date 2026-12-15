"""Verify actual unsigned product identity and candidate-only scope."""
from pathlib import Path
from unittest.mock import patch
import json,sys
import prepare_creation_candidate_project as c
import verify_package as v
def verify(app,manifest):
    assert manifest["creationProtectedFileCandidate"] is True and manifest["directoryProtectionClaimed"] is False
    assert manifest["candidateOnly"] is True and manifest["shippingCacheByteIdenticalInCandidateBinary"] is False
    assert manifest["candidateCacheSha256"]==c.CANDIDATE_SHA and manifest["candidateHarnessSha256"]==c.HARNESS_SHA and manifest["priorShippingCacheSha256"]==c.ORIGINAL_SHA
    with patch.object(v,"CACHE_SHA",c.CANDIDATE_SHA):
        result=v.verify(app,dict(manifest,shippingCacheSha256=c.CANDIDATE_SHA))
    result.pop("shippingCacheSha256")
    raw=(app/"HardwareProtectionFixture").read_bytes()
    assert all(manifest[k].encode() in raw for k in ("sourceCommit","candidateCacheSha256","fixtureSha256"))
    return result
if __name__=="__main__":
    app,manifest,output=sys.argv[1:];result=verify(Path(app),json.loads(Path(manifest).read_text()))
    Path(output).write_text(json.dumps(result,indent=2)+"\n");print(json.dumps(result))

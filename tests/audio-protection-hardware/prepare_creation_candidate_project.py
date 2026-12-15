"""Compile-only candidate with exact byte-pinned cache and generated-only fixture."""
from pathlib import Path
from unittest.mock import patch
import json,sys
import prepare_project as p
CANDIDATE_SHA="333a7bae45eaa88fbddfa68d0e9d6f0f6bc2fa889f748d0b666aa51d314f04fd"
HARNESS_SHA="7097a543fd86cf6c90fefbd3697de2e7673cffe3c9d1344ceea62d2dce0036fe"
ORIGINAL_SHA=p.CACHE_SHA

def prepare(out,source,cache,harness,audio):
    assert p.sha(cache)==CANDIDATE_SHA and p.sha(harness)==HARNESS_SHA
    with patch.object(p,"CACHE_SHA",CANDIDATE_SHA),patch.object(p,"HARNESS_SHA",HARNESS_SHA):
        result=p.prepare(out,source,cache,harness,audio)
    assert p.sha(out/"OriginalAudioExportCache.swift")==CANDIDATE_SHA
    result["candidateCacheSha256"]=result.pop("shippingCacheSha256")
    return dict(result,candidateHarnessSha256=HARNESS_SHA,priorShippingCacheSha256=ORIGINAL_SHA,
                candidateOnly=True,shippingCacheByteIdenticalInCandidateBinary=False,creationProtectedFileCandidate=True,directoryProtectionClaimed=False)

if __name__=="__main__":
    out,source,cache,harness,audio,receipt=sys.argv[1:]
    result=prepare(Path(out),source,Path(cache),Path(harness),Path(audio))
    Path(receipt).write_text(json.dumps(result,indent=2)+"\n")

"""Compile-only candidate with exact byte-pinned cache and generated-only fixture."""
from pathlib import Path
from unittest.mock import patch
import json,sys
import prepare_project as p
CANDIDATE_SHA="f7096f3496cdad230acd994a0345801195e54f38378da0da41f75376104fe0f3"
HARNESS_SHA="ec5b4984d2b992f4f80b0e64de7f07da039a76f357b473b6240475bedaadb87c"
ORIGINAL_SHA=p.CACHE_SHA

def prepare(out,source,cache,harness,audio):
    assert p.sha(cache)==CANDIDATE_SHA and p.sha(harness)==HARNESS_SHA
    with patch.object(p,"CACHE_SHA",CANDIDATE_SHA),patch.object(p,"HARNESS_SHA",HARNESS_SHA):
        result=p.prepare(out,source,cache,harness,audio)
    assert p.sha(out/"OriginalAudioExportCache.swift")==CANDIDATE_SHA
    result["candidateCacheSha256"]=result.pop("shippingCacheSha256")
    return dict(result,candidateHarnessSha256=HARNESS_SHA,priorShippingCacheSha256=ORIGINAL_SHA,
                candidateOnly=True,shippingCacheByteIdenticalInCandidateBinary=False)

if __name__=="__main__":
    out,source,cache,harness,audio,receipt=sys.argv[1:]
    result=prepare(Path(out),source,Path(cache),Path(harness),Path(audio))
    Path(receipt).write_text(json.dumps(result,indent=2)+"\n")

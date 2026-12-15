"""Unsigned metadata matrix only. No signing, uploading, or shipping cache change."""
from pathlib import Path
from unittest.mock import patch
import json,sys
import prepare_project as p
ENGINE_SHA="cfe518683a3866b78f83fe397df1fc4eb721a79c48c2fb74cf0572c9e6106c6f"
HARNESS_SHA="b0d349649106ca3d00a77248bcdf4c79b6d98a03a6b27806992cdf1423c468b0"
PRIOR_CACHE=p.CACHE_SHA

def prepare(out,source,engine,harness,audio):
    assert p.sha(engine)==ENGINE_SHA and p.sha(harness)==HARNESS_SHA
    with patch.object(p,"CACHE_SHA",ENGINE_SHA),patch.object(p,"HARNESS_SHA",HARNESS_SHA):
        result=p.prepare(out,source,engine,harness,audio)
    assert p.sha(out/"OriginalAudioExportCache.swift")==ENGINE_SHA
    (out/"OriginalAudioExportCache.swift").rename(out/"ProtectionMatrixEngine.swift")
    project=out/"HardwareProtectionFixture.xcodeproj"/"project.pbxproj"
    text=project.read_text()
    assert text.count("OriginalAudioExportCache.swift")==1
    project.write_text(text.replace("OriginalAudioExportCache.swift","ProtectionMatrixEngine.swift"))
    result["matrixEngineSha256"]=result.pop("shippingCacheSha256")
    result["projectSha256"]=p.sha(project)
    return dict(result,matrixHarnessSha256=HARNESS_SHA,priorShippingCacheSha256=PRIOR_CACHE,diagnosticOnly=True,shippingCacheCompiled=False)

if __name__=="__main__":
    out,source,engine,harness,audio,receipt=sys.argv[1:]
    result=prepare(Path(out),source,Path(engine),Path(harness),Path(audio))
    Path(receipt).write_text(json.dumps(result,indent=2)+"\n")

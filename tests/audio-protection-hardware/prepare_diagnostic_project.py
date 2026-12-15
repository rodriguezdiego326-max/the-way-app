"""Compile-only diagnostic fixture. No signing, archive, upload or installation."""
from pathlib import Path
import hashlib,json,sys
from unittest.mock import patch
import prepare_project as original
import diagnostic_cache as trace

HARNESS_SHA = "160c3f9fdda4b6382a78e3d7b465043595dec24eab9eac64f29e20a354429820"
TRACE_SHA = "6621a1a739063ac2194f93f70079ae303cef77e3df5f79209d0249045c604505"

def prepare(out, source, cache, harness, audio):
    raw=cache.read_bytes()
    compiled=trace.transform(raw)
    assert trace.sha(compiled)==TRACE_SHA and original.sha(harness)==HARNESS_SHA
    # Reuse the existing isolated project generator but pin ONLY this reviewed harness.
    with patch.object(original,"HARNESS_SHA",HARNESS_SHA):
        result=original.prepare(out,source,cache,harness,audio)
    generated=out/"ProtectionFixture.swift"
    text=generated.read_text()
    assert text.count("TRACE_DIGEST_PLACEHOLDER")==1
    generated.write_text(text.replace("TRACE_DIGEST_PLACEHOLDER",TRACE_SHA))
    assert (out/"OriginalAudioExportCache.swift").read_bytes()==raw
    (out/"OriginalAudioExportCache.swift").write_bytes(compiled)
    assert cache.read_bytes()==raw and trace.reverse(compiled)==raw
    return dict(result,generatedHarnessSha256=original.sha(generated),
        diagnosticHarnessSha256=HARNESS_SHA,diagnosticCacheSha256=TRACE_SHA,
        diagnosticOnly=True,shippingCacheByteIdenticalInDiagnosticBinary=False)

if __name__=="__main__":
    out,source,cache,harness,audio,receipt=sys.argv[1:]
    result=prepare(Path(out),source,Path(cache),Path(harness),Path(audio))
    Path(receipt).write_text(json.dumps(result,indent=2)+"\n")

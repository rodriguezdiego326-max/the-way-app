"""Reject unbound or non-diagnostic unsigned packages; no physical result."""
from pathlib import Path
import json,sys
import prepare_diagnostic_project as d
from prepare_project import CACHE_SHA,sha
from verify_package import verify

def verify_diagnostic(app, manifest):
    assert manifest["diagnosticOnly"] is True
    assert manifest["shippingCacheByteIdenticalInDiagnosticBinary"] is False
    assert manifest["diagnosticCacheSha256"]==d.TRACE_SHA
    assert manifest["diagnosticHarnessSha256"]==d.HARNESS_SHA
    assert manifest["shippingCacheSha256"]==CACHE_SHA
    result=verify(app,manifest)
    raw=(app/"HardwareProtectionFixture").read_bytes()
    for key in ("sourceCommit","shippingCacheSha256","fixtureSha256","diagnosticCacheSha256"):
        assert manifest[key].encode() in raw, "compiled manifest binding missing"
    return result

if __name__=="__main__":
    app,manifest,receipt=sys.argv[1:]
    result=verify_diagnostic(Path(app),json.loads(Path(manifest).read_text()))
    assert not result["physicalQualification"] and not result["releaseReady"]
    Path(receipt).write_text(json.dumps(result,indent=2)+"\n")
    print(json.dumps(result))

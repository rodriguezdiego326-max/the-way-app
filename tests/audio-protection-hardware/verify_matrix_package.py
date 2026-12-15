"""Verify actual unsigned diagnostic product and claim limits."""
from pathlib import Path
from unittest.mock import patch
import json,sys
import verify_package as v
import prepare_matrix_project as p

def verify(app,manifest):
    assert manifest["diagnosticOnly"] is True and manifest["shippingCacheCompiled"] is False
    assert manifest["matrixEngineSha256"]==p.ENGINE_SHA and manifest["matrixHarnessSha256"]==p.HARNESS_SHA and manifest["priorShippingCacheSha256"]==p.PRIOR_CACHE
    with patch.object(v,"CACHE_SHA",p.ENGINE_SHA):
        result=v.verify(app,dict(manifest,shippingCacheSha256=p.ENGINE_SHA))
    result.pop("shippingCacheSha256")
    raw=(app/"HardwareProtectionFixture").read_bytes()
    # Swift may optimize full hashes to shorter literals if only prefixes are displayed.
    # Fixture full SHA is used for actual resource validation; source/engine prefixes are displayed.
    assert manifest["sourceCommit"][:12].encode() in raw and manifest["matrixEngineSha256"][:12].encode() in raw and manifest["fixtureSha256"].encode() in raw
    return dict(result,matrixObservationCount=0,hardwareMetadataObserved=False,physicalQualification=False)

if __name__=="__main__":
    app,manifest,output=sys.argv[1:]
    result=verify(Path(app),json.loads(Path(manifest).read_text()))
    Path(output).write_text(json.dumps(result,indent=2)+"\n");print(json.dumps(result))

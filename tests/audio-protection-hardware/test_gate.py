import tempfile
import unittest
import uuid
import wave
from pathlib import Path
from generate import generate
from verify_receipt import validate, TRUE_FIELDS

SOURCE="a"*40
CACHE="b"*64
FIXTURE="c"*64

def example():
    return dict({k: True for k in TRUE_FIELDS}, sourceCommit=SOURCE, cacheSHA256=CACHE, fixtureSHA256=FIXTURE,
                initialProcessNonce=str(uuid.uuid4()), finalProcessNonce=str(uuid.uuid4()),
                initialProcessID=101, finalProcessID=102, simulator=False, realProviderCalls=0,
                shareScope="local-custom-activity")

class GateTests(unittest.TestCase):
    def test_original_wave(self):
        with tempfile.TemporaryDirectory() as d:
            a,b=Path(d)/"a.wav",Path(d)/"b.wav"
            self.assertEqual(generate(a),48000)
            generate(b)
            self.assertEqual(a.read_bytes(),b.read_bytes())
            with wave.open(str(a),"rb") as f:
                self.assertEqual((f.getnchannels(),f.getframerate(),f.getsampwidth(),f.getnframes()),(1,16000,2,48000))
    def test_complete_structure(self):
        self.assertTrue(validate(example(),SOURCE,CACHE,FIXTURE))
    def test_every_required_true_flag(self):
        for name in TRUE_FIELDS:
            for value in (False,None,1,"true"):
                with self.subTest(name=name,value=value):
                    row=example(); row[name]=value
                    self.assertFalse(validate(row,SOURCE,CACHE,FIXTURE))
    def test_environment_and_binding(self):
        for k,v in (("simulator",True),("simulator",0),("realProviderCalls",1),("realProviderCalls",False),
                    ("sourceCommit","0"*40),("cacheSHA256","0"*64),("fixtureSHA256","0"*64),
                    ("shareScope","external-app"),("initialProcessID",0),("initialProcessID",True),("finalProcessNonce","invalid")):
            row=example();row[k]=v
            self.assertFalse(validate(row,SOURCE,CACHE,FIXTURE))
    def test_relaunch_and_missing_or_extra(self):
        for k,other in (("finalProcessNonce","initialProcessNonce"),("finalProcessID","initialProcessID")):
            row=example();row[k]=row[other]
            self.assertFalse(validate(row,SOURCE,CACHE,FIXTURE))
        row=example();del row["abandonedCopyRemoved"]
        self.assertFalse(validate(row,SOURCE,CACHE,FIXTURE))
        row=example();row["extra"]="unexpected"
        self.assertFalse(validate(row,SOURCE,CACHE,FIXTURE))
    def test_compile_is_not_physical_receipt(self):
        self.assertFalse(validate(dict(unsignedDeviceCompile=True,physicalQualification=False,releaseReady=False),SOURCE,CACHE,FIXTURE))
if __name__=="__main__": unittest.main()

import unittest
import copy
import control
import gateway as gw

CHURCH="11111111-1111-4111-8111-111111111111"
OTHER="22222222-2222-4222-8222-222222222222"
KEY="fixture-custom-dedicated-key-12345"
PEPPER=b"fixture-only-pepper-32-bytes-long!"
class ControlTests(unittest.TestCase):
    def setUp(self):
        self.old_host,self.old_public,self.old_port=gw.TARGET_HOST,control.PUBLIC_HOST,control.PUBLIC_PORT
        gw.TARGET_HOST="fixture.livekit.cloud"
        control.PUBLIC_HOST="media.gateway.example"
        control.PUBLIC_PORT="46286"
        self.registry={CHURCH:{"enabled":False,"target":"rtmps://fixture.livekit.cloud/x/private-test-key"}}
    def tearDown(self):
        gw.TARGET_HOST,control.PUBLIC_HOST,control.PUBLIC_PORT=self.old_host,self.old_public,self.old_port
    def call(self, action, **kwargs):
        token=kwargs.pop("token","leader")
        church=kwargs.pop("church",CHURCH)
        return control.handle({"action":action,"churchId":church,**kwargs},token,
            authorize=lambda token,church:token=="leader" and church in (CHURCH,OTHER),
            read=lambda:copy.deepcopy(self.registry),update=lambda change:change(self.registry),pepper=PEPPER)
    def test_unauthorized_no_write(self):
        before=copy.deepcopy(self.registry)
        self.assertEqual(self.call("register",key=KEY,dedicated=True,token="member")[0],403)
        self.assertEqual(self.registry,before)
    def test_unstaged_and_unapproved_inputs(self):
        self.assertEqual(self.call("register",key=KEY,dedicated=True,church=OTHER)[0],409)
        self.assertEqual(self.call("register",key=KEY,dedicated=False)[0],400)
        self.assertEqual(self.call("register",key="weak",dedicated=True)[0],400)
        self.assertEqual(self.call("register",key=KEY,dedicated=True,target="rtmps://evil.example/")[0],400)
    def test_enroll_key_idempotent_and_secret_never_returned(self):
        self.assertEqual(self.call("status"),(200,{"state":"staged"}))
        status,body=self.call("register",key=KEY,dedicated=True)
        self.assertEqual(status,200)
        self.assertEqual(body,{"state":"registered","serverUrl":"rtmps://media.gateway.example:46286/live/"+CHURCH})
        self.assertNotIn(KEY,str(self.registry))
        self.assertNotIn("private-test-key",str(body))
        self.assertEqual(self.call("register",key=KEY,dedicated=True),(status,body))
        self.assertEqual(self.call("register",key=KEY+"x",dedicated=True)[0],409)
        self.assertEqual(self.call("status",token="member")[0],403)
        self.assertEqual(gw.route_for("live/"+CHURCH+"/"+KEY,self.registry,PEPPER,gw.TARGET_HOST),"rtmps://fixture.livekit.cloud/x/private-test-key")

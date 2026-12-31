import base64,json,unittest
from peer_scope import validate
NOW=1_800_000_000
HOST="test-example-not-real.livekit.cloud"
ROOM="church-pair-11111111-1111-4111-8111-111111111111-22222222-2222-4222-8222-222222222222"
PUB="church-pair-feed-"+ROOM[-36:]
LISTENER="listener-33333333-3333-4333-8333-333333333333"
def fake_jwt(payload):
    return "test."+base64.urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")+".test"
def fixture(role,change=lambda c:None):
    ident=PUB if role=="publisher" else LISTENER
    video={"room":ROOM,"roomJoin":True,"canPublish":role=="publisher","canSubscribe":role=="listener","canPublishData":False}
    if role=="publisher":video["canPublishSources"]=["microphone"]
    claims={"iss":"synthetic-fixture","sub":ident,"nbf":NOW-5,"exp":NOW+475,"video":video}
    change(claims)
    return dict(host=HOST,room=ROOM,role=role,identity=ident,publisher=PUB,seconds=180,token=fake_jwt(claims))
class Tests(unittest.TestCase):
    def check(self,c):return validate(c,expected_host=HOST,expected_room=ROOM,now=NOW)
    def reject(self,c):
        with self.assertRaises(ValueError):self.check(c)
    def test_exact_publisher(self):self.assertEqual(self.check(fixture("publisher")),"PEER_SCOPE_PRECHECK_PASS")
    def test_exact_listener(self):self.assertEqual(self.check(fixture("listener")),"PEER_SCOPE_PRECHECK_PASS")
    def test_identity_alias(self):
        for role in ("publisher","listener"):
            self.assertEqual(self.check(fixture(role,lambda c:c.update(identity=c["sub"]))),"PEER_SCOPE_PRECHECK_PASS")
    def test_mismatched_identity_alias(self):
        for role in ("publisher","listener"):
            self.reject(fixture(role,lambda c:c.update(identity="wrong")))
            self.reject(fixture(role,lambda c:c.update(identity=None)))
    def test_wrong_host(self):
        c=fixture("publisher");c["host"]="another.livekit.cloud";self.reject(c)
    def test_wrong_room(self):
        self.reject(fixture("publisher",lambda c:c["video"].update(room="unrelated")))
    def test_list_permission(self):
        self.reject(fixture("publisher",lambda c:c["video"].update(roomList=True)))
    def test_record_permission(self):
        self.reject(fixture("publisher",lambda c:c["video"].update(roomRecord=True)))
    def test_video_permission(self):
        self.reject(fixture("publisher",lambda c:c["video"].update(canPublishSources=["camera","microphone"])))
    def test_data_permission(self):
        self.reject(fixture("publisher",lambda c:c["video"].update(canPublishData=True)))
    def test_missing_data_fence(self):
        self.reject(fixture("publisher",lambda c:c["video"].pop("canPublishData")))
    def test_subscriber_publish(self):
        self.reject(fixture("listener",lambda c:c["video"].update(canPublish=True)))
    def test_sender_subscribe(self):
        self.reject(fixture("publisher",lambda c:c["video"].update(canSubscribe=True)))
    def test_ttl_over(self):
        self.reject(fixture("publisher",lambda c:c.update(exp=NOW+476)))
    def test_missing_nbf(self):
        self.reject(fixture("listener",lambda c:c.pop("nbf")))
    def test_ttl_old_iat(self):
        self.reject(fixture("listener",lambda c:c.update(iat=NOW-20)))
    def test_near_expiry(self):
        self.reject(fixture("listener",lambda c:c.update(exp=NOW+200)))
    def test_token_other_grant(self):
        self.reject(fixture("listener",lambda c:c.update(sip={"admin":True})))
    def test_private_metadata(self):
        self.reject(fixture("listener",lambda c:c.update(metadata="test-private")))
    def test_duration_cap(self):
        c=fixture("publisher");c["seconds"]=181;self.reject(c)
if __name__=="__main__":unittest.main(verbosity=2)

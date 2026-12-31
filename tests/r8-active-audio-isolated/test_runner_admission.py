import json,base64,time,unittest
from live_supervisor import admit,runner_authority
from copy import deepcopy
A='11111111-1111-4111-8111-111111111111';B='22222222-2222-4222-8222-222222222222'
R='church-pair-'+A+'-'+B;H='synthetic-fixture.livekit.cloud';D='https://abcdefghijklmnopqrst.supabase.co'
def jwt(p):
    conv=lambda a:base64.urlsafe_b64encode(json.dumps(a).encode()).decode().rstrip('=')
    return conv({'alg':'HS256'})+'.'+conv(p)+'.unsigned_fixture'
def fixture():
    now=int(time.time())
    def peer(role,identity):
        pub=role=='publisher'
        v=dict(room=R,roomJoin=True,canPublish=pub,canSubscribe=not pub,canPublishData=False)
        if pub:v['canPublishSources']=['microphone']
        return dict(host=H,room=R,role=role,identity=identity,publisher='church-pair-feed-'+B,seconds=175,
        token=jwt(dict(iss='fixture',sub=identity,iat=now,nbf=now,exp=now+480,video=v)))
    return {'expected_host':H,'expected_room':R,'expected_db':D,
    'publisher':peer('publisher','church-pair-feed-'+B),
    'listener':peer('listener','listener-33333333-3333-4333-8333-333333333333'),
    'control':dict(db=D,room=R,window='44444444-4444-4444-8444-444444444444',secret='a'*64,
     anon=jwt(dict(role='anon',ref='abcdefghijklmnopqrst',exp=now+10000)),deadline=(now+850)*1000)}
class Tests(unittest.TestCase):
    def test_split_envelope(self):
        v=admit(fixture());self.assertEqual(set(v),{'publisher','listener','claimant','worker','reconnect'})
        self.assertNotIn('control',v['publisher']);self.assertNotIn('token',v['worker'])
        self.assertEqual(v['reconnect']['peer'],v['listener']['peer'])
    def test_service_role_not_admitted(self):
        f=fixture();f['control']['anon']=jwt(dict(role='service_role',ref='abcdefghijklmnopqrst',exp=int(time.time())+1000))
        with self.assertRaises(ValueError):admit(f)
    def test_wrong_db(self):
        f=fixture();f['control']['db']='https://xxxxxxxxxxxxxxxxxxxx.supabase.co'
        with self.assertRaises(ValueError):admit(f)
    def test_wrong_host(self):
        f=fixture();f['listener']['host']='other.livekit.cloud'
        with self.assertRaises(ValueError):admit(f)
    def test_near_deadline(self):
        f=fixture();f['control']['deadline']=int(time.time()*1000)+120000
        with self.assertRaises(ValueError):admit(f)
    def test_wrong_branch(self):
        with self.assertRaises(ValueError):runner_authority({})
    def test_debug_denied(self):
        f=dict(GITHUB_REPOSITORY='rodriguezdiego326-max/the-way-app',GITHUB_REF='refs/heads/codex/r8-active-audio-20261231',
        GITHUB_RUN_ATTEMPT='1',GITHUB_EVENT_NAME='push',RUNNER_OS='Linux',RUNNER_ARCH='X64')
        runner_authority(f)
        f['RUNNER_DEBUG']='1'
        with self.assertRaises(ValueError):runner_authority(f)
if __name__=='__main__':unittest.main()

"""Two independent postgres connections in a disposable, portless CI container.
No hosted database, account, Apple credential, or raw transaction evidence."""
from pathlib import Path
import hashlib, os, subprocess, time, select, json, re
assert os.environ.get('GITHUB_ACTIONS') == 'true'
assert os.environ.get('RUNNER_ENVIRONMENT') == 'github-hosted'
runid=os.environ['GITHUB_RUN_ID']; assert re.fullmatch(r'\d+',runid)
container='solapath_ordinary_'+runid
base=['docker','exec','-i',container,'psql','-X','-qAt','-v','ON_ERROR_STOP=1','-U','postgres','-d','postgres']
source=Path(__file__).resolve().parent.parent/'ordinary-reconcile'/'staging-temp-rehearsal.sql'
s=source.read_text(); assert hashlib.sha256(s.encode()).hexdigest()=='357590ce5667a89487921909861424d04412b96a6900e549245feb8f045fe583'
# Only source-derived synthetic fixtures; remove test statements, not functions.
start=s[:s.index("select pg_temp.reject('wrong session'")]
assert start.startswith('begin;\n') and start.count('create function pg_temp.proposal()')==1
start=start.replace('begin;\n','begin;\ncreate schema fixture_review;\nset local search_path=fixture_review,pg_catalog;\n',1).replace('pg_temp.','fixture_review.').replace('create temp table ','create table ')
# Roles are disposable NOLOGIN identities solely for testing the existing ACL.
setup='create role anon nologin;create role authenticated nologin;create role service_role nologin;\n'+start+"\ncreate table fixture_review.saved(p jsonb);insert into fixture_review.saved select fixture_review.proposal();grant usage on schema fixture_review to anon,authenticated,service_role;commit;\n"
def query(sql, expected_error=None):
    r=subprocess.run(base,input=sql+'\n',text=True,capture_output=True,timeout=6)
    if expected_error:
        assert r.returncode!=0 and expected_error in r.stderr, f'expected {expected_error}; got {r.stderr[:400]}'
    else:
        assert r.returncode==0, r.stderr[:500]
    return r.stdout.strip()
def count(): return query('select count(*) from fixture_review.customer_sandbox_receipts;')
call="select fixture_review.apply_ordinary_current_review(p,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb') from fixture_review.saved;"
class Holder:
    def __init__(self,sql):
        self.p=subprocess.Popen(base,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE,bufsize=0)
        assert self.p.stdin and self.p.stdout
        self.p.stdin.write(('begin;'+sql+"\nselect 'LOCK_READY';\n").encode());self.p.stdin.flush()
        end=time.monotonic()+6
        while time.monotonic()<end:
            if not select.select([self.p.stdout],[],[],max(0,end-time.monotonic()))[0]:break
            x=self.p.stdout.readline().decode().strip()
            if x=='LOCK_READY':return
            if self.p.poll() is not None:break
        self.p.kill();raise RuntimeError('fixture holder failed to acquire lock')
    def finish(self,commit=False):
        self.p.stdin.write((('commit;' if commit else 'rollback;')+'\n\\q\n').encode());self.p.stdin.flush()
        _,stderr=self.p.communicate(timeout=6);assert self.p.returncode==0,stderr[:300]
    def __enter__(self):return self
    def __exit__(self,t,v,tb):
        if self.p.poll() is None:self.finish()
assert query('select current_database()||\':\'||current_user;')=='postgres:postgres'
query(setup);assert count()=='2';out=[]
def ok(label): out.append(label);print('PASS '+label,flush=True)
for role in ('anon','authenticated','service_role'):
    assert query(f"select has_function_privilege('{role}','fixture_review.apply_ordinary_current_review(jsonb,uuid)','EXECUTE');")=='f'
    query(f"set role {role};select fixture_review.apply_ordinary_current_review(null,'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb');",'permission denied for function')
    ok(role+' cannot execute operator function')
with Holder('select pg_advisory_xact_lock(982145,73);'):
    query(call,'reconcile_busy');assert count()=='2';ok('concurrent receipt writer lock fails fast')
for table in ('notification_inbox','test_sessions','purchase_binding_config','customer_sandbox_receipts'):
    with Holder(f'lock table fixture_review.{table} in row exclusive mode;'):
        query(call,'could not obtain lock');assert count()=='2';ok(table+' writer lock refuses reconciliation')
# A notification arriving AFTER snapshot is authoritative; no stale write.
with Holder("insert into fixture_review.notification_inbox select 'Sandbox','00000000-0000-0000-0000-000000000105',repeat('c',64),clock_timestamp(),'REFUND','reconcile','100','103','queued';") as h:
    query(call,'could not obtain lock');assert count()=='2';ok('uncommitted adverse notice blocks')
    h.finish(commit=True)
query(call,'scope_or_snapshot_changed');assert count()=='2';ok('committed adverse notice invalidates old proposal')
query("delete from fixture_review.notification_inbox where notification_id='00000000-0000-0000-0000-000000000105';")
# A session revocation after the signed read is rechecked under lock.
with Holder("update fixture_review.test_sessions set not_after=clock_timestamp()-interval '1 second';") as h:
    query(call,'could not obtain lock');ok('uncommitted session expiration blocks')
    h.finish(commit=True)
query(call,'session_inactive');assert count()=='2';ok('committed session expiration is denied')
query('update fixture_review.test_sessions set not_after=null;')
# Successful current receipt is invisible to another connection until commit.
with Holder(call) as h:
    assert count()=='2';query(call,'reconcile_busy');ok('uncommitted reconciliation is isolated and duplicate refuses')
    h.finish(commit=True)
assert count()=='3';assert query("select count(*) from fixture_review.customer_sandbox_receipts where transaction_id='102';")=='0'
assert query("select count(*) from fixture_review.customer_sandbox_receipts where transaction_id='103';")=='1'
ok('one current receipt only; expired interval absent')
query(call,'scope_or_snapshot_changed');assert count()=='3';ok('committed duplicate stale replay denied')
status=json.loads(query("select fixture_review.customer_sandbox('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',null);"));assert status['plan']=='family' and status['checkoutEnabled'] is False
ok('current Family checkout remains paused')
print(f'PASS {len(out)} independent real PostgreSQL concurrency and privilege checks',flush=True)

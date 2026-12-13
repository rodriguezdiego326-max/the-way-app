"""Run only in a new pg_virtualenv cluster. No hosted connection or credentials."""
import os
import subprocess as sp
import time
from pathlib import Path

if os.getenv("PGHOST") not in ("localhost", "127.0.0.1", "::1") or not os.getenv("PGPORT"):
    raise RuntimeError("Local pg_virtualenv required")
psql = ["psql", "-XqAt", "-v", "ON_ERROR_STOP=1"]
def query(statement):
    return sp.check_output(psql + ["-c", statement], text=True).strip()

assert not query("select 1 from pg_namespace where nspname in ('auth','storage','private')")
owner = "10000000-0000-4000-8000-000000000001"
job = "20000000-0000-4000-8000-000000000001"
other = "20000000-0000-4000-8000-000000000002"
query(f"""
create role authenticated; create role anon; create role service_role bypassrls;
create schema auth; create schema storage; create schema private;
create table auth.users(id uuid primary key);
insert into auth.users values ('{owner}');
create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(bucket_id text,name text primary key,version int default 0);
alter table storage.objects enable row level security;
grant usage on schema auth,storage to authenticated,service_role;
grant select,insert,update,delete on storage.objects to authenticated;
""")
query(Path("supabase/migrations/20261108150149_build134_sermon_transcripts_and_temp_audio.sql").read_text())
query(Path(__file__).with_name("job-guard.sql").read_text())
user = f"set role authenticated; set test.uid='{owner}';"
audio = user + f"""insert into storage.objects(bucket_id,name)
values ('sermon-transcription-temp','{owner}/{job}/part-0.m4a')
on conflict(name) do update set version=storage.objects.version+1;"""
worker = f"""set role service_role; insert into sermon_transcript_parts
(user_id,recording_id,job_id,part_index,text) values ('{owner}','rec','{job}',0,'synthetic');"""
close = user + "delete from sermon_transcripts where recording_id='rec';"
replace = user + f"update sermon_transcripts set current_job_id='{other}' where recording_id='rec';"
fail = user + "update sermon_transcripts set status='failed' where recording_id='rec';"

def race(first, second, denied=None):
    with sp.Popen(psql, stdin=sp.PIPE, stdout=sp.PIPE, text=True) as leader:
        leader.stdin.write("begin; set local idle_in_transaction_session_timeout='20s';" + first + "select pg_backend_pid();\n")
        leader.stdin.flush()
        pid = int(leader.stdout.readline())
        with sp.Popen(psql + ["-v", "VERBOSITY=verbose", "-c",
                             "set application_name='a17_follower';set statement_timeout='12s';"+second],
                      stdout=sp.PIPE, stderr=sp.PIPE, text=True) as follower:
            try:
                for _ in range(60):
                    if query(f"select 1 from pg_stat_activity where application_name='a17_follower' and {pid}=any(pg_blocking_pids(pid))") == "1":
                        break
                    if follower.poll() is not None:
                        raise AssertionError("No conflicting lock: " + follower.stderr.read())
                    time.sleep(.04)
                else:
                    raise AssertionError("No observed lock wait")
            finally:
                leader.stdin.write("commit;\n\\q\n")
                leader.stdin.flush()
            _, err = follower.communicate(timeout=15)
            assert leader.wait(timeout=5) == 0
            if denied:
                assert follower.returncode != 0 and denied in err, err
            else:
                assert follower.returncode == 0, err

def seed():
    query("truncate storage.objects, sermon_transcripts, sermon_transcript_parts;")
    query(user + f"insert into sermon_transcripts(recording_id,status,current_job_id,part_count) values('rec','processing','{job}',1)")

for label, write, error in [('insert', audio, '42501'), ('overwrite', audio, '42501'), ('worker', worker, '23514')]:
    for action, change in [('close', close), ('replace', replace), ('fail', fail)]:
        seed()
        if label == 'overwrite':
            query(audio)
        race(change, write, error)
        assert query('select count(*) from sermon_transcript_parts') == '0'
        assert query('select count(*) from storage.objects') == ('1' if label == 'overwrite' else '0')
        assert query('select count(*) from storage.objects where version<>0') == '0'
        print('PASS', action, 'before', label)
    seed()
    if label == 'overwrite':
        query(audio)
    race(write, close)
    assert query("select count(*) from sermon_transcripts") == '0'
    assert query("select count(*) from sermon_transcript_parts") == '0'
    if label != 'worker':
        assert query('select version from storage.objects') == ('1' if label == 'overwrite' else '0')
    query(user + 'delete from storage.objects;')
    assert query("select count(*) from storage.objects") == '0'
    print('PASS', label, 'before close and sweep')

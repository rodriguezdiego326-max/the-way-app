import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

test('temporary audio and worker results follow the active job', async t => {
  const db = new PGlite();
  t.after(() => db.close());
  const sql = q => db.exec(q);
  const a='10000000-0000-4000-8000-000000000001';
  const b='10000000-0000-4000-8000-000000000002';
  const job='20000000-0000-4000-8000-000000000001';
  const next='20000000-0000-4000-8000-000000000002';
  await sql(`
    create role authenticated; create role anon; create role service_role bypassrls;
    create schema auth; create schema storage; create schema private;
    create table auth.users(id uuid primary key);
    insert into auth.users values ('${a}'), ('${b}');
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
    create function storage.foldername(text) returns text[] language sql as $$select string_to_array($1,'/')$$;
    create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
    create table storage.objects(bucket_id text,name text primary key, version int default 0);
    alter table storage.objects enable row level security;
    grant usage on schema auth,storage to authenticated, service_role;
    grant select, insert, update, delete on storage.objects to authenticated;
  `);
  await sql(readFileSync('supabase/migrations/20261108150149_build134_sermon_transcripts_and_temp_audio.sql','utf8'));
  await sql(readFileSync(new URL('job-guard.sql',import.meta.url),'utf8'));
  const path = `${a}/${job}/part-0.m4a`;
  const write = name => sql(`insert into storage.objects(bucket_id,name) values ('sermon-transcription-temp','${name}')
    on conflict(name) do update set version=storage.objects.version+1`);
  const part = id => sql(`insert into sermon_transcript_parts(user_id,recording_id,job_id,part_index,text)
    values ('${a}','rec','${id}',0,'synthetic')`);
  const denied = name => assert.rejects(write(name),{code:'42501'});
  await sql(`set role authenticated; set test.uid='${a}'`);
  await denied(path);
  await sql(`insert into sermon_transcripts(recording_id,status,current_job_id) values ('rec','processing','${job}')`);
  await denied(path);
  await sql('update sermon_transcripts set part_count=2');
  await write(path); await write(path);
  for(const name of ['part-2.m4a','part-00.m4a','part-0.wav','nested/part-0.m4a'])
    await denied(`${a}/${job}/${name}`);
  await sql(`set test.uid='${b}'`);
  await denied(path);
  await denied(`${b}/${job}/part-0.m4a`);
  await sql(`set test.uid='${a}'`);
  for(const status of ['failed','cancelled','completed']){
    await sql(`update sermon_transcripts set status='${status}'`);
    await denied(path);
    await denied(path.replace('part-0','part-1'));
    assert.equal((await db.query('update storage.objects set version=9 returning name')).rows.length,0);
  }
  await sql("update sermon_transcripts set status='processing'");
  await write(path);
  await sql(`update sermon_transcripts set current_job_id='${next}'`);
  await denied(path);
  await write(path.replace(job,next));
  await sql('set role service_role');
  await assert.rejects(part(job),{code:'23514'});
  await part(next);
  await sql(`set role authenticated; delete from sermon_transcripts`);
  await denied(path.replace(job,next));
  assert.equal((await db.query('delete from storage.objects returning name')).rows.length,2);
});

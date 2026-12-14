import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';

import {deviceSQL} from '../../../recorder-ios/cloud/window.mjs';
import {cancelId} from '../../../recorder-ios/cloud/fixtures.mjs';

import * as multi from '../../../recorder-ios/cloud/multipart-window.mjs';
import {sermons} from '../../../recorder-ios/cloud/multipart.mjs';

for(const mode of ['direct','device','multipart'])test(mode+' speech one-use limits, policies, expiry and rollback', async t => {
  const multipart=mode==='multipart',device=mode==='device';
  const db = new PGlite();
  t.after(() => db.close());
  const sql = q => db.exec(q);
  const a='86282b29-ff25-40d3-a971-19405976320d';
  const b='540f37c1-1da3-4dab-b282-4873a72d3c07';
  const job=multipart?sermons[0].id:'ea6d928b-e606-42af-970e-f6214ec4d8e1';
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
  for (const op of ['select','insert','update','delete']) await sql('drop policy '+op+'_own_transcription_temp_objects on storage.objects');
  await sql(`alter table auth.users add column email text;
    update auth.users set email='solapath-qualification-v2-a17-'||case when id='${a}' then 'a' else 'b' end||'@example.invalid';
    create table auth.sessions(id int);create table auth.refresh_tokens(id int);
    grant usage on schema private to authenticated;
    update storage.buckets set file_size_limit=1024,allowed_mime_types=array['audio/mp4'];`);
  const install=multipart?multi.deviceSQL():device?deviceSQL():readFileSync(new URL('direct-install.sql',import.meta.url),'utf8');
  const drop=multipart?multi.retireSQL():readFileSync(new URL('direct-retire.sql',import.meta.url),'utf8');
  const active=install.replace('__OPEN_UNTIL__','2099-12-14 06:32:00+00').replace('__CLOSE_AT__','2099-12-14 06:40:00+00');
  await sql(active);
  const put=()=>sql(`insert into storage.objects values('sermon-transcription-temp','${a}/${job}/part-0.m4a')`);
  const start=id=>sql(`insert into a17_probe_jobs(user_id,recording_id,status,current_job_id,part_count)
    values ('${a}','test-${id}','processing','${id}',2)`);
  await sql(`set role authenticated;set test.uid='${a}'`);
  await assert.rejects(start(next),{code:'42501'});
  await assert.rejects(put(),{code:'42501'});
  await start(job);await put();
  const claim = (id,index=0) => multipart?sql(`insert into a17_direct_slots(job,part_index) values ('${id}',${index})`):sql(`insert into a17_direct_slots(job) values ('${id}')`);
  if(device){
    await start(cancelId);
    await sql(`insert into storage.objects values('sermon-transcription-temp','${a}/${cancelId}/part-0.m4a')`);
    await assert.rejects(claim(cancelId),{code:'42501'});
    await sql(`delete from a17_probe_jobs where current_job_id='${cancelId}'`);
    assert.deepEqual((await db.query(`update storage.objects set version=1 where name='${a}/${cancelId}/part-0.m4a' returning version`)).rows,[]);
  }
  if(multipart){
    await sql(`insert into storage.objects values('sermon-transcription-temp','${a}/${job}/part-1.m4a')`);
    await assert.rejects(sql(`insert into storage.objects values('sermon-transcription-temp','${a}/${job}/part-2.m4a')`));
    await claim(job,1);
    await assert.rejects(claim(job,1),{code:'23505'});
    await assert.rejects(claim(job,2),{code:'23514'});
  }
  await claim(job);
  await assert.rejects(claim(job),{code:'23505'});
  await assert.rejects(claim(next),{code:'42501'});
  await assert.rejects(sql('delete from a17_direct_slots'),{code:'42501'});
  await assert.rejects(sql('update a17_direct_slots set job=job'),{code:'42501'});
  await sql(`set test.uid='${b}'`);
  assert.equal((await db.query('select * from a17_direct_slots')).rows.length,0);
  assert.equal((await db.query('select * from a17_probe_jobs')).rows.length,0);
  assert.equal((await db.query('select * from storage.objects')).rows.length,0);
  await sql(`set test.uid='${a}';delete from a17_probe_jobs;delete from storage.objects;`);
  await assert.rejects(put(),{code:'42501'});
  await sql('reset role');await sql(drop);
  await sql(active.replace('2099-12-14 06:40','2001-12-14 06:40'));
  await sql(`set role authenticated;set test.uid='${a}'`);
  await assert.rejects(start(job),{code:'42501'});
  await sql('reset role');await sql(drop);
});

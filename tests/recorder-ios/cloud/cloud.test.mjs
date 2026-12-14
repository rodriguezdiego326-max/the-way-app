import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {origin,allowed,clips,cancelId} from './fixtures.mjs';
import {render} from '../../subscriptions/transcription-cleanup/hosted/direct-edge.mjs';
test('Fixtures match the staged provider allowlist and cancellation cannot dispatch',()=>{
 const edge=render(new Date(Date.now()+600000).toISOString());
 for(const f of clips){
  const bytes=Buffer.from(readFileSync(new URL(f.lang+'.b64',import.meta.url),'utf8'),'base64');
  assert.equal(createHash('sha256').update(bytes).digest('hex'),f.hash);
  assert.ok(edge.includes(JSON.stringify(f.id)+':'+JSON.stringify(f.hash)));
 }
 assert.ok(!edge.includes(cancelId));
});
test('Network allowlist excludes other hosts, live tables and provider calls',()=>{
 for(const url of [origin+'.example.com/auth/v1/token',origin+'/rest/v1/sermon_transcripts',origin+'/functions/v1/transcribe-sermon-part','https://api.openai.com/v1/audio/transcriptions'])assert.ok(!allowed(url));
 assert.ok(allowed(origin+'/functions/v1/a17-direct-speech'));
});

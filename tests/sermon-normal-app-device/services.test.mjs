import assert from 'node:assert/strict';
import test from 'node:test';
import { changeFixtureSession, createClient, owner, peer, supabase } from './services.mjs';
import { secureStorageAdapter } from './credential-storage.mjs';

test('service reads follow the current synthetic owner and session loss', async () => {
  const state = new Map();
  Object.defineProperty(globalThis, 'localStorage', { value: {
    getItem: key => state.get(key) ?? null,
    setItem: (key, value) => state.set(key, value),
  }, configurable: true });
  assert.equal(createClient('https://offline.invalid', 'synthetic'), supabase);
  const events = [];
  const { data } = supabase.auth.onAuthStateChange((event, session) => events.push([event, session?.user.id]));
  assert.equal((await supabase.from('profiles').eq('id', owner).maybeSingle()).data.id, owner);
  assert.equal((await supabase.from('church_memberships').eq('profile_id', owner)).data.length, 1);
  changeFixtureSession(peer);
  assert.equal((await supabase.from('profiles').eq('id', owner).maybeSingle()).data, null);
  assert.equal((await supabase.auth.getUser()).data.user.id, peer);
  changeFixtureSession(null);
  assert.equal((await supabase.auth.getSession()).data.session, null);
  assert.equal((await supabase.from('church_profiles')).data.length, 0);
  changeFixtureSession(owner);
  data.subscription.unsubscribe();
  assert.deepEqual(events, [['SIGNED_IN', peer], ['SIGNED_OUT', undefined], ['SIGNED_IN', owner]]);
});

test('mutations, uploaded objects, user credentials and provider requests are refused', async () => {
  assert.ok((await supabase.from('profiles').delete().eq('id', owner)).error);
  assert.ok((await supabase.auth.signInWithPassword({})).error);
  assert.ok((await supabase.functions.invoke('transcribe-sermon-part')).error);
  assert.ok((await supabase.storage.from('sermon-transcription-temp').remove(['synthetic'])).error);
  assert.throws(() => changeFixtureSession('foreign'));
});

test('the isolated app refuses credential reads and writes without starting a native plugin loop', async () => {
  await Promise.all([
    assert.rejects(secureStorageAdapter.getItem('synthetic'), /Credential storage is unavailable/),
    assert.rejects(secureStorageAdapter.setItem('synthetic', 'synthetic'), /Credential storage is unavailable/),
    assert.rejects(secureStorageAdapter.removeItem('synthetic'), /Credential storage is unavailable/),
  ]);
  // The previous missing-native-plugin path starved timers with microtasks.
  await new Promise(resolve => setTimeout(resolve, 0));
});

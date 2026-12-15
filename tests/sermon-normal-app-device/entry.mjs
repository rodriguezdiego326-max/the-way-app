import { registerPlugin } from '@capacitor/core';
import { beginSermonCapture, finishSermonCapture, getSermonTranscript, listSermonCaptureIntents,
  listSermonRecordings, saveSermonTranscript, updateSermonRecordingDetails } from '@/lib/sermonRecordingStore';
import { changeFixtureSession, owner, peer } from './services.mjs';

const completedId = '50000000-0000-4000-8000-000000000004';
const interruptedId = '50000000-0000-4000-8000-000000000005';
const transcript = 'Local generated transcript for the SOLAPATH recovery check.';
const metadataKey = 'solapath-normal-app-first-process';
const bridge = registerPlugin('SermonRecorder');
let bootstrapStage = 'origin';

async function initialize() {
  if (location.protocol !== 'capacitor:' || location.hostname !== __RECOVERY_HOST__) {
    throw Error('Wrong app storage origin');
  }
  // These APIs are outside the test even if unrelated normal screens are opened.
  for (const name of ['RTCPeerConnection', 'webkitRTCPeerConnection']) {
    Object.defineProperty(window, name, { configurable: false, value: undefined });
  }
  if (navigator.mediaDevices) {
    for (const name of ['getUserMedia', 'getDisplayMedia']) {
      Object.defineProperty(navigator.mediaDevices, name,
        { configurable: false, value: () => Promise.reject(new DOMException('Offline recovery test', 'NotAllowedError')) });
    }
  }
  window.open = () => null;

  const first = JSON.parse(localStorage.getItem(metadataKey) ?? 'null');
  bootstrapStage = 'native_seed';
  const files = await bridge.probe({ command: first ? 'reopen' : 'seed' });
  bootstrapStage = 'local_records';
  const existing = await listSermonRecordings(owner);
  const pending = await listSermonCaptureIntents(owner);
  if (first) {
    if (!existing.some(row => row.id === completedId) || (await getSermonTranscript(completedId))?.text !== transcript) {
      throw Error('Saved transcript did not survive reopen');
    }
    if (![...existing, ...pending].some(row => row.id === interruptedId)) throw Error('Recovery record missing');
  } else {
    bootstrapStage = 'seed_metadata';
    if (!existing.some(row => row.id === completedId)) {
      const intent = pending.find(row => row.id === completedId) ?? await beginSermonCapture(owner, completedId);
      await finishSermonCapture(intent, 390000);
    }
    await updateSermonRecordingDetails(completedId, { title: 'Generated Sermon', preacher: null, serviceName: null });
    await saveSermonTranscript({ recordingId: completedId, text: transcript, createdAt: new Date().toISOString() });
    if (![...existing, ...pending].some(row => row.id === interruptedId)) await beginSermonCapture(owner, interruptedId);
    localStorage.setItem(metadataKey, JSON.stringify({ pid: files.pid, nonce: files.nonce }));
  }
  const relaunch = first && first.pid !== files.pid && first.nonce !== files.nonce;
  const badge = document.createElement('details');
  badge.style.cssText = 'position:fixed;z-index:1000;right:6px;bottom:78px;padding:6px 10px;background:#182525;color:white;border-radius:6px';
  const summary = document.createElement('summary');
  summary.textContent = 'Offline recovery test';
  badge.append(summary);
  const status = document.createElement('p');
  status.textContent = `Source ${__RECOVERY_SOURCE__.slice(0, 12)} · ${relaunch ? 'Transcript verified after process restart' : 'Generated test data ready'}`;
  badge.append(status);
  for (const [label, action] of [
    ['Simulate session loss', () => changeFixtureSession(null)],
    ['Use other test account', () => changeFixtureSession(peer)],
    ['Restore test owner', () => changeFixtureSession(owner)],
    ['Check local share result', async () => {
      const proof = await bridge.probe({ command: 'shareResult' });
      status.textContent = proof.verified ? 'Selected generated copy verified and removed' : 'Local share check pending';
    }],
  ]) {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.display = 'block';
    button.onclick = () => Promise.resolve().then(action).catch(() => { status.textContent = 'Test step stopped'; });
    badge.append(button);
  }
  document.body.append(badge);
  bootstrapStage = 'mount_normal_app';
  await import('../../src/main.tsx');
  bootstrapStage = 'normal_routes';
  if (files.simulator) await runSimulatorRehearsal(Boolean(relaunch));
}

async function waitFor(check, label) {
  for (let trial = 0; trial < 150; trial++) {
    const value = check();
    if (value) return value;
    await new Promise(resolve => setTimeout(resolve, 200));
  }
  throw Error(label);
}

const buttons = () => [...document.querySelectorAll('#root button')];
const pick = (label, prefix = false) => buttons().find(button => !button.disabled &&
  (prefix ? button.textContent.trim().startsWith(label) : button.textContent.trim() === label));
async function click(label, prefix = false) { (await waitFor(() => pick(label, prefix), label)).click(); }
async function openAssistant() {
  await click('Explore');
  await click('My Church', true);
  await click('Sermon Assistant', true);
}

async function runSimulatorRehearsal(relaunch) {
  try {
    await openAssistant();
    if (relaunch) {
      await click('Recover recording');
      if (!(await listSermonRecordings(owner)).some(row => row.id === interruptedId)) {
        await waitFor(() => pick('Close') || document.querySelector('#root button[aria-label="Close"]'), 'Recovered detail');
        if (!(await listSermonRecordings(owner)).some(row => row.id === interruptedId)) throw Error('Capture adoption');
      }
      await bridge.probe({ command: 'simulatorReport', stage: 'passed', detail: 'normal_routes_transcript_reopen_and_capture_adoption' });
    } else {
      await click('Generated Sermon', true);
      await click('Transcript ready', true);
      await waitFor(() => document.querySelector('#root').textContent.includes(transcript), 'Normal transcript screen');
      await bridge.probe({ command: 'simulatorReport', stage: 'ready', detail: 'normal_routes_and_saved_transcript' });
    }
  } catch (error) {
    await bridge.probe({ command: 'simulatorReport', stage: 'stopped', detail: error.message });
    throw error;
  }
}

initialize().catch(async () => {
  const message = document.createElement('p');
  message.setAttribute('role', 'alert');
  message.textContent = 'Offline recovery test stopped before opening SOLAPATH.';
  document.body.append(message);
  // Report a bounded stage, never an exception containing data or a success.
  // A missing bridge still leaves the visible failure for the host screenshot.
  if (bootstrapStage !== 'normal_routes') {
    await bridge.probe({ command: 'simulatorReport', stage: 'stopped', detail: 'bootstrap_' + bootstrapStage }).catch(() => undefined);
  }
});

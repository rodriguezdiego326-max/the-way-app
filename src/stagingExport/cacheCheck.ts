// Staging-only observer. It never invokes the cleanup function being measured.
export const CACHE_CHECK_KEY = 'solapath_staging_cache_check_v1';
export const CACHE_CHECK_BUNDLE = 'com.rfgforge.solapath.staging';
export type CheckKind = 'foreground' | 'relaunch';
export type CheckApp = { id: string; version: string; build: string };
type Arm = { kind: CheckKind; boot: string; armedAt: string; before: 2 };
export type Observation = { kind: CheckKind; armedAt: string; observedAt: string; before: 2; after: 0;
  sameWebView: boolean; backgroundObserved: boolean; cacheControlPreserved: true; documentControlPreserved: true };
export type Journal = { schemaVersion: 1; sourceCommit: string; app: CheckApp; runId: string; startedAt: string;
  pending: Arm | null; observations: Observation[] };
export type CheckState = { phase: 'loading' | 'unsupported' | 'ready' | 'armed_foreground' | 'foreground_pass' | 'armed_relaunch' | 'complete' | 'failed'; busy: boolean };
export interface CacheCheckPort {
  nativeIos(): boolean;
  appInfo(): Promise<CheckApp>;
  load(): string | null;
  store(value: string): void;
  clear(): void;
  plant(runId: string, date: string): Promise<void>;
  seedCount(runId: string, date: string): Promise<number>;
  observe(runId: string): Promise<{ exports: number; cacheControl: boolean; documentControl: boolean }>;
  discard(runId: string, date: string): Promise<void>;
  invalidate(runId: string): Promise<void>;
  saveReport(report: Record<string, unknown>, runId: string): Promise<void>;
  now(): string;
  randomId(): string;
  pause(): Promise<void>;
}
const exact = (v: unknown, keys: string[]): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v) && Object.keys(v).sort().join('|') === [...keys].sort().join('|');
const id = (v: unknown): v is string => typeof v === 'string' && /^[a-f0-9]{32}$/.test(v);
const stamp = (v: unknown): v is string => typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v;
const must = (v: unknown): void => { if (!v) throw Error('cache_check_unavailable'); };
export function parseJournal(raw: string, sourceCommit: string, app: CheckApp, now: string): Journal {
  must(raw.length < 16000);
  const j = JSON.parse(raw);
  must(exact(j, ['schemaVersion', 'sourceCommit', 'app', 'runId', 'startedAt', 'pending', 'observations']));
  must(j.schemaVersion === 1 && j.sourceCommit === sourceCommit && /^[a-f0-9]{40}$/.test(sourceCommit));
  must(exact(j.app, ['id', 'version', 'build']) && j.app.id === CACHE_CHECK_BUNDLE && j.app.id === app.id && j.app.version === app.version && j.app.build === app.build);
  must(id(j.runId) && stamp(j.startedAt) && Date.parse(j.startedAt) <= Date.parse(now) + 60000 && Date.parse(now) - Date.parse(j.startedAt) <= 86400000);
  must(Array.isArray(j.observations) && j.observations.length <= 2);
  let previous = Date.parse(j.startedAt);
  for (const [i, o] of j.observations.entries()) {
    must(exact(o, ['kind', 'armedAt', 'observedAt', 'before', 'after', 'sameWebView', 'backgroundObserved', 'cacheControlPreserved', 'documentControlPreserved']));
    must(o.kind === (i === 0 ? 'foreground' : 'relaunch') && o.before === 2 && o.after === 0 && o.cacheControlPreserved === true && o.documentControlPreserved === true);
    must(o.sameWebView === (i === 0) && o.backgroundObserved === (i === 0));
    must(stamp(o.armedAt) && stamp(o.observedAt) && Date.parse(o.armedAt) >= previous && Date.parse(o.observedAt) >= Date.parse(o.armedAt) && Date.parse(o.observedAt) <= Date.parse(now) + 60000);
    previous = Date.parse(o.observedAt);
  }
  if (j.pending !== null) {
    must(exact(j.pending, ['kind', 'boot', 'armedAt', 'before']) && id(j.pending.boot) && j.pending.before === 2 && stamp(j.pending.armedAt));
    must(j.observations.length < 2 && j.pending.kind === (j.observations.length === 0 ? 'foreground' : 'relaunch'));
    must(Date.parse(j.pending.armedAt) >= previous && Date.parse(j.pending.armedAt) <= Date.parse(now) + 60000);
  }
  return j as Journal;
}
export class CacheCheck {
  private state: CheckState = { phase: 'loading', busy: true };
  private journal: Journal | null = null;
  private app: CheckApp | null = null;
  private boot: string;
  private initialized: Promise<void> | null = null;
  private backgroundSeen = false;
  private lifecycleEpoch = 0;
  private invalidating = false;
  private listeners = new Set<() => void>();
  constructor(private port: CacheCheckPort, private sourceCommit: string) { this.boot = port.randomId(); }
  snapshot = () => this.state;
  subscribe = (fn: () => void) => { this.listeners.add(fn); return () => { this.listeners.delete(fn); }; };
  private set(phase: CheckState['phase'], busy = false) { this.state = { phase, busy }; this.listeners.forEach(fn => fn()); }
  private persist() { must(this.journal); this.port.store(JSON.stringify(this.journal)); }
  private async fail() {
    this.set('failed', true); this.invalidating = true;
    try {
      if (this.journal) {
        // Invalidate the control as well as the journal: an interrupted or failed
        // same-process restart must never become a pass on a later launch.
        await this.port.invalidate(this.journal.runId);
        this.journal.pending = null;
        this.persist();
      }
    } catch { try { this.port.clear(); } catch { /* Remain blocked. */ } }
    finally { this.invalidating = false; this.set('failed'); }
  }
  private readyPhase(): CheckState['phase'] { return this.journal?.observations.length === 2 ? 'complete' : this.journal?.observations.length === 1 ? 'foreground_pass' : 'ready'; }
  initialize(): Promise<void> {
    if (!this.initialized) this.initialized = this.init().catch(() => this.fail());
    return this.initialized;
  }
  unavailable(): Promise<void> { return this.fail(); }
  private async init() {
    if (!this.port.nativeIos()) { this.set('unsupported'); return; }
    must(id(this.boot) && /^[a-f0-9]{40}$/.test(this.sourceCommit));
    const info = await this.port.appInfo();
    must(info.id === CACHE_CHECK_BUNDLE && info.version === '0.3.1' && /^[1-9][0-9]*$/.test(info.build));
    this.app = { id: info.id, version: info.version, build: info.build };
    const raw = this.port.load();
    if (!raw) { this.set('ready'); return; }
    this.journal = parseJournal(raw, this.sourceCommit, this.app, this.port.now());
    if (this.journal.pending) {
      must(this.journal.pending.kind === 'relaunch' && this.journal.pending.boot !== this.boot);
      await this.finish('relaunch', false);
    } else {
      if (this.journal.observations.length) {
        const o = await this.port.observe(this.journal.runId);
        must(o.exports === 0 && o.cacheControl && o.documentControl);
      }
      this.set(this.readyPhase());
    }
  }
  async arm(kind: CheckKind): Promise<void> {
    await this.initialize();
    if (this.state.busy || this.state.phase !== (kind === 'foreground' ? 'ready' : 'foreground_pass')) return;
    this.set(this.state.phase, true);
    const preparingEpoch = this.lifecycleEpoch;
    try {
      must(this.app && this.port.nativeIos());
      if (!this.journal) this.journal = { schemaVersion: 1, sourceCommit: this.sourceCommit, app: this.app!, runId: this.port.randomId(), startedAt: this.port.now(), pending: null, observations: [] };
      must(id(this.journal.runId));
      // Persist identity before writes so partial setup can be safely discarded.
      this.persist();
      const date = this.journal.startedAt.slice(0, 10);
      await this.port.plant(this.journal.runId, date);
      must(await this.port.seedCount(this.journal.runId, date) === 2);
      must(preparingEpoch === this.lifecycleEpoch);
      this.journal.pending = { kind, boot: this.boot, armedAt: this.port.now(), before: 2 };
      this.backgroundSeen = false;
      this.persist();
      this.set(kind === 'foreground' ? 'armed_foreground' : 'armed_relaunch');
    } catch { await this.fail(); }
  }
  async appState(isActive: boolean): Promise<void> {
    this.lifecycleEpoch++;
    // Record the background transition synchronously, before iOS can suspend JS.
    if (!isActive && this.journal?.pending && !this.state.busy) { this.backgroundSeen = true; return; }
    if (!isActive || this.state.busy || !this.journal?.pending) return;
    if (this.journal.pending.kind === 'relaunch' || !this.backgroundSeen) { await this.fail(); return; }
    this.set('armed_foreground', true);
    try { await this.finish('foreground', true); } catch { await this.fail(); }
  }
  private async finish(kind: CheckKind, backgroundObserved: boolean) {
    const j = this.journal!, pending = j.pending!;
    must(pending && pending.kind === kind && (pending.boot === this.boot) === (kind === 'foreground'));
    must(backgroundObserved === (kind === 'foreground'));
    // Observe only. The unchanged main.tsx startup/resume hook performs cleanup.
    let observed = await this.port.observe(j.runId);
    for (let attempt = 0; observed.exports !== 0 && attempt < 20; attempt++) {
      await this.port.pause(); observed = await this.port.observe(j.runId);
    }
    must(observed.exports === 0 && observed.cacheControl && observed.documentControl);
    const o: Observation = { kind, armedAt: pending.armedAt, observedAt: this.port.now(), before: 2, after: 0,
      sameWebView: pending.boot === this.boot, backgroundObserved, cacheControlPreserved: true, documentControlPreserved: true };
    j.observations.push(o); j.pending = null;
    parseJournal(JSON.stringify(j), this.sourceCommit, this.app!, this.port.now());
    this.persist(); this.backgroundSeen = false; this.set(this.readyPhase());
  }
  async save(): Promise<void> {
    if (this.state.busy || this.state.phase !== 'complete' || !this.journal) return;
    this.set('complete', true);
    try {
      const j = parseJournal(JSON.stringify(this.journal), this.sourceCommit, this.app!, this.port.now());
      must(j.pending === null && j.observations.length === 2);
      const current = await this.port.observe(j.runId);
      must(current.exports === 0 && current.cacheControl && current.documentControl);
      await this.port.saveReport({ schemaVersion: 1, kind: 'solapath_native_cache_observation', sourceCommit: j.sourceCommit,
        app: j.app, runId: j.runId, startedAt: j.startedAt, savedAt: this.port.now(), nativePlatform: 'ios',
        observations: j.observations, syntheticFilesOnly: true, accountDataIncluded: false, diagnosticInvokedCleanup: false,
        cryptographicDeviceAttestation: false, fullA17Pass: false, releaseReady: false }, j.runId);
      this.set('complete');
    } catch { await this.fail(); }
  }
  async reset(): Promise<void> {
    if (this.state.busy || this.invalidating || this.state.phase === 'unsupported') return;
    this.set(this.state.phase, true);
    try {
      if (this.journal) await this.port.discard(this.journal.runId, this.journal.startedAt.slice(0, 10));
      this.port.clear(); this.journal = null; this.backgroundSeen = false;
      // A failed native initialization cannot become usable through reset.
      this.set(this.app ? 'ready' : 'failed');
    } catch { this.set('failed'); }
  }
}

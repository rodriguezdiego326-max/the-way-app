export type ReminderView = 'loading' | 'off' | 'on' | 'paused' | 'denied' | 'completed' | 'error';
export type ReminderSnapshot = { view: ReminderView; busy: boolean };
export type ReminderPermission = 'allowed' | 'off_in_settings' | 'not_requested';
export interface ReminderDependencies {
  assertSession(): Promise<void>;
  permission(): Promise<ReminderPermission>;
  requestPermission(): Promise<ReminderPermission>;
  register(signal: AbortSignal): Promise<string>;
  installation(): Promise<string>;
  build(): Promise<number>;
  timezone(): string | null;
  language(): 'en' | 'es';
  rpc(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<unknown>;
}

// Races only local waits; callers must also forward signal to cancellable I/O.
// Native prompts cannot be dismissed programmatically; their late results are ignored.
export async function awaitReminderWork<T>(work: PromiseLike<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const abort = () => reject(new Error('reminder_cancelled'));
    signal.addEventListener('abort', abort, { once: true });
    Promise.resolve(work).then(value => {
      signal.removeEventListener('abort', abort);
      if (signal.aborted) abort(); else resolve(value);
    }, error => { signal.removeEventListener('abort', abort); reject(error); });
    if (signal.aborted) abort();
  });
}

export function parseReminderStatus(data: unknown): 'off' | 'on' | 'completed' {
  if (!Array.isArray(data) || data.length > 1) throw new Error('invalid_reminder_status');
  if (data.length === 0) return 'off';
  const row = data[0];
  if (!row || typeof row !== 'object' || typeof row.consent_active !== 'boolean' ||
      !['none', 'enrolled', 'withdrawn', 'completed'].includes(row.state_status)) {
    throw new Error('invalid_reminder_status');
  }
  if (row.state_status === 'completed') return 'completed';
  if (row.state_status === 'enrolled' && row.consent_active) return 'on';
  return 'off';
}

export class OnboardingReminderController {
  private lifetime = new AbortController();
  private queue: Promise<void> = Promise.resolve();
  private registering = false;
  private listeners = new Set<(snapshot: ReminderSnapshot) => void>();
  private snapshot: ReminderSnapshot = { view: 'loading', busy: false };
  constructor(private deps: ReminderDependencies) {}
  subscribe(listener: (snapshot: ReminderSnapshot) => void): () => void {
    this.listeners.add(listener); listener(this.snapshot);
    return () => { this.listeners.delete(listener); };
  }
  dispose(): void { this.lifetime.abort(); this.listeners.clear(); }
  private publish(view: ReminderView, busy = false): void {
    if (this.lifetime.signal.aborted) return;
    this.snapshot = { view, busy };
    this.listeners.forEach(listener => listener(this.snapshot));
  }
  private async current(): Promise<void> {
    if (this.lifetime.signal.aborted) throw new Error('reminder_cancelled');
    await awaitReminderWork(this.deps.assertSession(), this.lifetime.signal);
  }
  private action(work: () => Promise<void>): Promise<void> {
    this.queue = this.queue.then(async () => {
      if (this.lifetime.signal.aborted) return;
      this.publish(this.snapshot.view, true);
      try { await this.current(); await work(); }
      catch { this.publish('error'); }
      finally { if (!this.lifetime.signal.aborted) this.publish(this.snapshot.view, false); }
    });
    return this.queue;
  }
  private async rpc(name: string, args: Record<string, unknown> = {}): Promise<unknown> {
    await this.current();
    const result = await this.deps.rpc(name, args, this.lifetime.signal);
    await this.current();
    return result;
  }
  private async status(): Promise<'off' | 'on' | 'completed'> {
    return parseReminderStatus(await this.rpc('get_onboarding_reminder_status'));
  }
  private async token(): Promise<string> {
    this.registering = true;
    try { return await awaitReminderWork(this.deps.register(this.lifetime.signal), this.lifetime.signal); }
    finally { this.registering = false; }
  }
  private async registrationArgs(token: string): Promise<Record<string, unknown>> {
    if (!/^[0-9a-f]{32,255}$/i.test(token)) throw new Error('invalid_reminder_token');
    const [installation, build] = await Promise.all([this.deps.installation(), this.deps.build()]);
    await this.current();
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(installation) ||
        !Number.isInteger(build) || build < 1 || build > 100000) throw new Error('invalid_device');
    return { p_installation_id: installation, p_token: token, p_environment: 'production',
      p_app_build: build, p_timezone: this.deps.timezone(), p_app_language: this.deps.language() };
  }
  private async refresh(token?: string): Promise<void> {
    const status = await this.status();
    if (status !== 'on') { this.publish(status); return; }
    if (await this.deps.permission() !== 'allowed') {
      await this.rpc('deregister_onboarding_reminder_device', { p_installation_id: await this.deps.installation() });
      this.publish('paused'); return;
    }
    await this.current();
    const args = await this.registrationArgs(token ?? await this.token());
    const result = await this.rpc('refresh_onboarding_reminder_device', args);
    if (result === 'refreshed') this.publish('on');
    else if (result === 'not_enrolled') this.publish('off');
    else if (result === 'completed') this.publish('completed');
    else if (result === 'device_inactive') this.publish('paused');
    else throw new Error('invalid_refresh_response');
  }
  reconcile(): Promise<void> { return this.action(() => this.refresh()); }
  tokenChanged(token: string): Promise<void> {
    // The explicit register operation already consumes this same native event.
    if (this.registering) return Promise.resolve();
    return this.action(() => this.refresh(token));
  }
  enable(): Promise<void> {
    return this.action(async () => {
      const status = await this.status();
      if (status === 'completed') { this.publish('completed'); return; }
      let permission = await this.deps.permission();
      await this.current();
      // Only this explicit opt-in action is allowed to open the system prompt.
      if (permission === 'not_requested') permission = await awaitReminderWork(this.deps.requestPermission(), this.lifetime.signal);
      await this.current();
      if (permission !== 'allowed') { this.publish('denied'); return; }
      const args = await this.registrationArgs(await this.token());
      const result = await this.rpc('enroll_onboarding_reminder', args);
      if (result === 'enrolled') this.publish('on');
      else if (result === 'completed') this.publish('completed');
      else throw new Error('invalid_enrollment_response');
    });
  }
  withdraw(): Promise<void> {
    return this.action(async () => {
      await this.rpc('withdraw_onboarding_reminder');
      this.publish('off');
    });
  }
}

import { useCallback, useEffect, useRef, useState } from 'react';
import { Gift, RefreshCw } from 'lucide-react';
import { EmptyState, ErrorState, LoadingState } from '@/components/States';
import {
  listComplimentaryAccess,
  onOwnerAuthInvalidated,
  verifyOwnerAccess,
  type ComplimentaryGrant,
  type ComplimentaryKind,
  type ComplimentaryStatus,
  type OwnerAccessResult,
} from '@/lib/ownerClient';
import { vibrate } from '@/lib/utils';

const PAGE_SIZE = 25;

type LoadState = 'idle' | 'loading' | 'ready' | 'error';
type DeniedReason = Extract<OwnerAccessResult, { ok: false }>['reason'];

const DENIED_MESSAGES: Record<DeniedReason, string> = {
  signed_out: 'You are signed out. Sign in with the app-owner account to view complimentary grants.',
  not_owner: 'This section is only available to the SOLAPATH app owner.',
  mfa_required: 'Two-factor authentication (aal2) is required. Sign in again with your second factor to continue.',
  error: 'Could not verify owner access. Check your connection and try again.',
};

function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function ComplimentaryAccessAdmin() {
  const [access, setAccess] = useState<OwnerAccessResult>({ ok: true });
  const [grants, setGrants] = useState<ComplimentaryGrant[]>([]);
  const [total, setTotal] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>('idle');
  const [errorMessage, setErrorMessage] = useState('');
  const [kind, setKind] = useState<ComplimentaryKind | null>(null);
  const [status, setStatus] = useState<ComplimentaryStatus>('all');
  const [searchInput, setSearchInput] = useState('');
  const [search, setSearch] = useState('');
  const [offset, setOffset] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [accessVersion, setAccessVersion] = useState(0);

  const requestIdRef = useRef(0);

  // Clear all grant data the moment the session ends or is revoked.
  useEffect(() => onOwnerAuthInvalidated(() => {
    setGrants([]);
    setTotal(0);
    setLoadState('idle');
    setAccess({ ok: false, reason: 'signed_out' });
    setAccessVersion((v) => v + 1);
  }), []);

  // Verify owner + MFA when the section opens.
  useEffect(() => {
    let cancelled = false;
    void verifyOwnerAccess().then((result) => {
      if (!cancelled) setAccess(result);
    });
    return () => { cancelled = true; };
  }, [accessVersion]);

  // Debounced label search.
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  // Reset pagination when search or filters change.
  useEffect(() => {
    setOffset(0);
  }, [search, kind, status]);

  const load = useCallback(async (currentOffset: number) => {
    if (!access.ok) return;
    const requestId = ++requestIdRef.current;
    if (currentOffset === 0) setLoadState('loading');
    else setRefreshing(true);
    setErrorMessage('');
    try {
      const page = await listComplimentaryAccess({
        kind,
        status,
        search,
        limit: PAGE_SIZE,
        offset: currentOffset,
      });
      if (requestIdRef.current !== requestId) return; // stale response
      setGrants(page.grants);
      setTotal(page.total);
      setLoadState('ready');
    } catch (err) {
      if (requestIdRef.current !== requestId) return;
      const code = err && typeof err === 'object' && 'code' in err ? String((err as { code: unknown }).code) : '';
      if (code === '42501') {
        // Server denied the call (owner or aal2 gate failed) — clear sensitive data.
        setGrants([]);
        setTotal(0);
        setAccess({ ok: false, reason: 'mfa_required' });
        setAccessVersion((v) => v + 1);
      } else {
        setErrorMessage('Could not load complimentary grants. Please try again.');
        setLoadState('error');
      }
    } finally {
      if (requestIdRef.current === requestId) {
        setRefreshing(false);
      }
    }
  }, [access, kind, status, search]);

  // Load only after successful owner + MFA verification, and reload when page changes.
  useEffect(() => {
    if (!access.ok) return;
    void load(offset);
  }, [access, offset, load]);

  function changeOffset(next: number) {
    vibrate(5);
    setOffset(next);
  }

  function refresh() {
    vibrate(6);
    void load(offset);
  }

  if (!access.ok) {
    return (
      <section className="premium-card p-5 space-y-4">
        <div className="flex items-start gap-3">
          <div className="w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
            <Gift size={18} className="text-gold-300" />
          </div>
          <div>
            <h2 className="font-serif text-xl text-ivory-100">Complimentary Access</h2>
            <p className="text-ivory-500 text-xs mt-1">Read-only record of free access granted to people and churches.</p>
          </div>
        </div>
        <ErrorState message={DENIED_MESSAGES[access.reason]} onRetry={() => setAccessVersion((v) => v + 1)} />
      </section>
    );
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1;
  const hasPrev = offset > 0;
  const hasNext = offset + PAGE_SIZE < total;

  return (
    <section className="premium-card p-5 space-y-4">
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
          <Gift size={18} className="text-gold-300" />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-serif text-xl text-ivory-100">Complimentary Access</h2>
          <p className="text-ivory-500 text-xs mt-1 leading-relaxed">
            Read-only record of complimentary (free) grants. These are not paid subscriptions and produce no revenue. Paid subscription status: Not connected.
          </p>
        </div>
        <button
          type="button"
          className="btn-ghost shrink-0"
          aria-label="Refresh complimentary grants"
          onClick={refresh}
          disabled={refreshing || loadState === 'loading'}
        >
          <RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} />
        </button>
      </div>

      <div className="grid grid-cols-2 gap-2">
        <label className="block">
          <span className="ui-label block mb-1">Kind</span>
          <select
            className="input-field text-sm"
            value={kind ?? 'all'}
            onChange={(e) => setKind(e.target.value === 'all' ? null : (e.target.value as ComplimentaryKind))}
          >
            <option value="all">All kinds</option>
            <option value="person">Person</option>
            <option value="church">Church</option>
          </select>
        </label>
        <label className="block">
          <span className="ui-label block mb-1">Status</span>
          <select
            className="input-field text-sm"
            value={status}
            onChange={(e) => setStatus(e.target.value as ComplimentaryStatus)}
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="inactive">Inactive</option>
          </select>
        </label>
      </div>

      <label className="block">
        <span className="ui-label block mb-1">Search label</span>
        <input
          type="search"
          className="input-field text-sm"
          placeholder="Search by person or church name"
          value={searchInput}
          onChange={(e) => setSearchInput(e.target.value)}
        />
      </label>

      {loadState === 'loading' ? (
        <LoadingState message="Loading complimentary grants..." />
      ) : loadState === 'error' ? (
        <ErrorState message={errorMessage} onRetry={refresh} />
      ) : grants.length === 0 ? (
        <EmptyState message={search || kind || status !== 'all'
          ? 'No complimentary grants match the current filters.'
          : 'No complimentary grants have been recorded.'} />
      ) : (
        <>
          <p className="text-ivory-600 text-[11px]">
            Showing {offset + 1}–{Math.min(offset + grants.length, total)} of {total}
          </p>
          <div className="flex flex-col gap-3">
            {grants.map((grant) => (
              <div key={grant.grant_id} className="rounded-xl border border-ink-700/50 bg-ink-800/40 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2 flex-wrap">
                      <p className="text-ivory-100 text-sm font-medium">{grant.label}</p>
                      <span className="text-[10px] uppercase tracking-wider px-2 py-0.5 rounded bg-gold-500/10 text-gold-300">
                        {grant.kind === 'church' ? 'Church' : 'Person'}
                      </span>
                      <span className={`text-[10px] uppercase tracking-wider px-2 py-0.5 rounded ${
                        grant.active ? 'bg-sage-500/10 text-sage-400' : 'bg-ink-700/60 text-ivory-500'
                      }`}>
                        {grant.active ? 'Active' : 'Inactive'}
                      </span>
                    </div>
                    <p className="text-ivory-400 text-xs mt-1">Scope: {grant.scope}</p>
                    {grant.note && <p className="text-ivory-500 text-xs mt-1 leading-relaxed">{grant.note}</p>}
                    <p className="text-ivory-600 text-[11px] mt-2">Updated {formatDate(grant.updated_at)}</p>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              className="btn-secondary text-sm"
              disabled={!hasPrev || refreshing}
              onClick={() => changeOffset(Math.max(0, offset - PAGE_SIZE))}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn-secondary text-sm"
              disabled={!hasNext || refreshing}
              onClick={() => changeOffset(offset + PAGE_SIZE)}
            >
              Next
            </button>
          </div>
          <p className="text-ivory-600 text-[11px] text-center">Page {currentPage} of {totalPages}</p>
        </>
      )}
    </section>
  );
}

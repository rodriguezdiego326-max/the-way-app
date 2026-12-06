import { useEffect, useRef, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { useLanguage } from '@/lib/i18n';

const channels = {
  control: ['Campaign controls', 'Controles de campaña'],
  in_app: ['In-app', 'En la aplicación'],
  email: ['Email', 'Correo electrónico'],
  push: ['Push notification', 'Notificación push'],
} as const;
const events = {
  campaign_paused: ['Campaigns paused', 'Campañas pausadas'],
  campaign_resumed: ['Campaign controls resumed', 'Controles de campaña reanudados'],
  draft_created: ['Draft created', 'Borrador creado'],
  draft_revised: ['Draft revised', 'Borrador revisado'],
  draft_archived: ['Draft archived', 'Borrador archivado'],
  plan_prepared: ['Plan prepared', 'Plan preparado'],
  plan_cancelled: ['Plan cancelled', 'Plan cancelado'],
  plan_reviewed: ['Audience reviewed', 'Audiencia revisada'],
  publication_reviewed: ['Publication reviewed', 'Publicación revisada'],
  publication_armed: ['Publication authorized', 'Publicación autorizada'],
  publication_published: ['In-app publication created', 'Publicación en la aplicación creada'],
  publication_withdrawn: ['Publication withdrawn', 'Publicación retirada'],
  push_reviewed: ['Push audience reviewed', 'Audiencia push revisada'],
  push_rehearsed: ['Push rehearsal', 'Simulación de push'],
  owner_external_test_status: ['Owner-only external test', 'Prueba externa solo del propietario'],
  owner_branded_email_status: ['Owner-only branded email test', 'Prueba de correo de marca solo del propietario'],
} as const;
const outcomes = {
  recorded: ['Recorded', 'Registrado'],
  no_send: ['Nothing sent', 'No se envió nada'],
  published: ['Published in app', 'Publicado en la aplicación'],
  withdrawn: ['Withdrawn', 'Retirado'],
  reserved: ['Reserved', 'Reservado'],
  attempting: ['Attempt in progress', 'Intento en curso'],
  accepted: ['Provider accepted; receipt unconfirmed', 'Aceptado por el proveedor; recepción no confirmada'],
  failed: ['Failed', 'Fallido'],
  unknown: ['Outcome unknown; do not retry blindly', 'Resultado desconocido; no reintentes sin verificar'],
  blocked: ['Blocked', 'Bloqueado'],
} as const;

type Channel = keyof typeof channels;
type EventName = keyof typeof events;
type Outcome = keyof typeof outcomes;
type AuditRow = {
  id: string;
  recorded_at: string;
  actor_id: string | null;
  actor_display_name?: string | null;
  campaign_owner_display_name?: string | null;
  actor_kind: 'authenticated_context' | 'backend_context';
  campaign_owner_id: string | null;
  draft_id: string | null;
  revision: number | null;
  channel: Channel;
  event_type: EventName;
  outcome: Outcome;
  source_id: string;
};
type Filters = { channel: string; event: string; actor: string; from: string; through: string };
const emptyFilters: Filters = { channel: '', event: '', actor: '', from: '', through: '' };
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const idPattern = /^[1-9][0-9]{0,18}$/;
const validUuid = (v: unknown): v is string => typeof v === 'string' && uuid.test(v);
const validDisplayName = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && Array.from(v).length <= 100 && v.trim().length > 0 && !Array.from(v).some(ch => {
  const n = ch.codePointAt(0) ?? 0;
  return ch === '@' || n < 32 || (n >= 127 && n <= 159) || (n >= 0x202a && n <= 0x202e) || (n >= 0x2066 && n <= 0x2069);
}));
const validId = (v: unknown): v is string => typeof v === 'string' && idPattern.test(v);
const owns = (obj: object, key: unknown) => typeof key === 'string' && Object.prototype.hasOwnProperty.call(obj, key);
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

function isRow(v: unknown): v is AuditRow {
  if (!record(v)) return false;
  return validId(v.id) && typeof v.recorded_at === 'string' && Number.isFinite(Date.parse(v.recorded_at))
    && ((v.actor_kind === 'authenticated_context' && validUuid(v.actor_id)) || (v.actor_kind === 'backend_context' && v.actor_id === null))
    && (v.campaign_owner_id === null || validUuid(v.campaign_owner_id))
    && validDisplayName(v.actor_display_name) && validDisplayName(v.campaign_owner_display_name)
    && (v.actor_id !== null || v.actor_display_name == null)
    && (v.campaign_owner_id !== null || v.campaign_owner_display_name == null)
    && validUuid(v.source_id)
    && (v.channel === 'control'
      ? v.draft_id === null && v.revision === null && (v.event_type === 'campaign_paused' || v.event_type === 'campaign_resumed')
      : validUuid(v.draft_id) && typeof v.revision === 'number' && Number.isSafeInteger(v.revision) && v.revision > 0 && v.event_type !== 'campaign_paused' && v.event_type !== 'campaign_resumed')
    && owns(channels, v.channel) && owns(events, v.event_type) && owns(outcomes, v.outcome);
}

function dayStart(day: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) throw new Error('invalid date');
  const date = new Date(day + 'T00:00:00.000Z');
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== day) throw new Error('invalid date');
  return date.toISOString();
}

function argsFor(f: Filters, before: string | null) {
  const from = f.from ? dayStart(f.from) : null;
  const through = f.through ? dayStart(f.through) : null;
  if (from && through && from > through) throw new Error('invalid range');
  if (f.actor.trim() && !validUuid(f.actor.trim())) throw new Error('invalid actor');
  if (f.channel && !owns(channels, f.channel)) throw new Error('invalid channel');
  if (f.event && !owns(events, f.event)) throw new Error('invalid event');
  const until = through ? new Date(Date.parse(through) + 86400000).toISOString() : null;
  return {
    p_channel: f.channel || null, p_event: f.event || null, p_actor: f.actor.trim() || null,
    p_from: from, p_until: until, p_before_id: before, p_limit: 50,
  };
}

function parsePage(data: unknown, before: string | null): { rows: AuditRow[]; next: string | null } {
  if (!record(data) || data.scope !== 'app_owner' || data.production_delivery_enabled !== false
    || !Array.isArray(data.events) || data.events.length > 50 || !data.events.every(isRow)) throw new Error('invalid page');
  const rows: AuditRow[] = data.events;
  const next = data.next_before_id;
  const less = (a: string, b: string) => a.length < b.length || (a.length === b.length && a < b);
  if (rows.some((r, i) => (i === 0 && before !== null && !less(r.id, before)) || (i > 0 && !less(r.id, rows[i - 1].id)))) throw new Error('invalid ordering');
  if (next !== null && (!validId(next) || rows.length !== 50 || next !== rows[rows.length - 1].id)) throw new Error('invalid cursor');
  return { rows, next };
}

export default function AdminCommunicationAuditPanel() {
  const { language } = useLanguage();
  const tr = (en: string, es: string) => language === 'es' ? es : en;
  const local = (labels: readonly [string, string]) => labels[language === 'es' ? 1 : 0];
  const [open, setOpen] = useState(false);
  const [filters, setFilters] = useState<Filters>(emptyFilters);
  const [applied, setApplied] = useState<Filters>(emptyFilters);
  const [rows, setRows] = useState<AuditRow[]>([]);
  const [next, setNext] = useState<string | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable' | 'invalid'>('idle');
  const request = useRef(0);
  const locked = useRef(false);

  useEffect(() => {
    return () => { request.current += 1; locked.current = false; };
  }, []);

  const changed = (Object.keys(filters) as (keyof Filters)[]).some(key => filters[key] !== applied[key]);
  const fieldClass = 'w-full mt-1 rounded-xl border border-ink-700 bg-ink-900 p-2 text-ivory-100';
  const busy = status === 'loading';
  function reset() {
    request.current += 1;
    locked.current = false;
    setRows([]);
    setNext(null);
    setStatus('idle');
  }

  async function load(f: Filters, cursor: string | null) {
    if (locked.current) return;
    let args: ReturnType<typeof argsFor>;
    try { args = argsFor(f, cursor); }
    catch { setRows([]); setNext(null); setStatus('invalid'); return; }
    locked.current = true;
    const ticket = ++request.current;
    setStatus('loading');
    if (cursor === null) { setRows([]); setNext(null); setApplied({ ...f }); }
    try {
      const { data, error } = await supabase.rpc('communication_audit_history', args);
      if (ticket !== request.current) return;
      if (error) throw error;
      const page = parsePage(data, cursor);
      // Replace rather than accumulate pages; each response stays bounded.
      setRows(page.rows);
      setNext(page.next);
      setStatus('ready');
    } catch {
      if (ticket !== request.current) return;
      setRows([]);
      setNext(null);
      setStatus('unavailable');
    } finally {
      if (ticket === request.current) locked.current = false;
    }
  }

  function toggle() {
    if (open) { reset(); setFilters(emptyFilters); setApplied(emptyFilters); setOpen(false); }
    else { setOpen(true); void load(emptyFilters, null); }
  }

  return <section className="premium-card p-4 space-y-3">
    <h3 className="font-serif text-lg text-ivory-100">{tr('Administrative audit history', 'Historial de auditoría administrativa')}</h3>
    <p className="text-ivory-400 text-sm">{tr('Read-only activity recorded by the server. Requires a live App Owner MFA session. This is not a sending tool.', 'Actividad de solo lectura registrada por el servidor. Requiere una sesión MFA activa del propietario de la aplicación. No es una herramienta de envío.')}</p>
    <button type="button" aria-expanded={open} className="btn-secondary w-full" onClick={toggle}>{open ? tr('Hide audit history', 'Ocultar historial de auditoría') : tr('Open audit history', 'Abrir historial de auditoría')}</button>
    {open && <>
      <p className="text-ivory-500 text-xs">{tr('Only events recorded after audit activation are included. Rejected or rolled-back actions and some legacy test flows are not captured. Provider acceptance does not confirm delivery.', 'Solo se incluyen eventos registrados después de activar la auditoría. No se registran acciones rechazadas o revertidas ni algunos flujos de prueba anteriores. La aceptación del proveedor no confirma la entrega.')}</p>
      <p className="text-ivory-500 text-xs">{tr('Names are current App Owner profile labels, not historical identity records. Original IDs remain in event details.', 'Los nombres son etiquetas actuales del perfil del propietario de la aplicación, no registros históricos de identidad. Los ID originales siguen en los detalles del evento.')}</p>
      <div className="space-y-2">
        <p className="ui-label">{tr('Quick views', 'Vistas rápidas')}</p>
        <div className="grid grid-cols-2 gap-2">
          {([
            ['', '', tr('All activity', 'Toda la actividad')],
            ['control', '', tr('Pause / resume', 'Pausa / reanudación')],
            ['push', 'push_rehearsed', tr('Push rehearsals', 'Simulaciones push')],
            ['in_app', 'publication_published', tr('Published in-app', 'Publicados en la aplicación')],
          ] as const).map(([channel,event,label]) => <button type="button" key={label} disabled={busy} className="btn-secondary w-full text-xs" onClick={() => { const f = {...emptyFilters,channel,event}; setFilters(f); void load(f,null); }}>{label}</button>)}
        </div>
        <p className="text-ivory-500 text-xs">{tr('Quick views replace current filters.', 'Las vistas rápidas reemplazan los filtros actuales.')}</p>
      </div>
      <label className="block text-ivory-300 text-sm">{tr('Channel', 'Canal')}
        <select className={fieldClass} disabled={busy} value={filters.channel} onChange={e => setFilters(f => ({ ...f, channel: e.target.value }))}>
          <option value="">{tr('All channels', 'Todos los canales')}</option>
          {Object.entries(channels).map(([key, label]) => <option key={key} value={key}>{local(label)}</option>)}
        </select>
      </label>
      <label className="block text-ivory-300 text-sm">{tr('Event', 'Evento')}
        <select className={fieldClass} disabled={busy} value={filters.event} onChange={e => setFilters(f => ({ ...f, event: e.target.value }))}>
          <option value="">{tr('All events', 'Todos los eventos')}</option>
          {Object.entries(events).map(([key, label]) => <option key={key} value={key}>{local(label)}</option>)}
        </select>
      </label>
      <label className="block text-ivory-300 text-sm">{tr('Administrator ID (optional)', 'ID del administrador (opcional)')}
        <input className={fieldClass} disabled={busy} value={filters.actor} maxLength={36} autoCapitalize="none" autoComplete="off" spellCheck={false} onChange={e => setFilters(f => ({ ...f, actor: e.target.value }))}/>
      </label>
      <p className="text-ivory-500 text-xs">{tr('Use the authenticated actor UUID shown in an event. Backend-context events do not have an authenticated actor.', 'Usa el UUID del actor autenticado que aparece en un evento. Los eventos del servidor no tienen actor autenticado.')}</p>
      <label className="block text-ivory-300 text-sm">{tr('From date (UTC)', 'Desde (UTC)')}
        <input type="date" className={fieldClass} disabled={busy} value={filters.from} onChange={e => setFilters(f => ({ ...f, from: e.target.value }))}/>
      </label>
      <label className="block text-ivory-300 text-sm">{tr('Through date (UTC)', 'Hasta (UTC)')}
        <input type="date" className={fieldClass} disabled={busy} value={filters.through} onChange={e => setFilters(f => ({ ...f, through: e.target.value }))}/>
      </label>
      <button type="button" className="btn-primary w-full disabled:opacity-50" disabled={busy} onClick={() => void load(filters, null)}>{busy ? tr('Loading…', 'Cargando…') : tr('Apply filters / refresh', 'Aplicar filtros / actualizar')}</button>
      <button type="button" className="btn-secondary w-full" disabled={busy} onClick={() => { setFilters(emptyFilters); void load(emptyFilters, null); }}>{tr('Clear filters', 'Borrar filtros')}</button>
      {status === 'invalid' && <p role="alert" className="text-red-400 text-sm">{tr('Check the administrator UUID and date range. The start date must not be after the end date.', 'Verifica el UUID del administrador y las fechas. La fecha inicial no puede ser posterior a la final.')}</p>}
      {status === 'unavailable' && <p role="alert" className="text-red-400 text-sm">{tr('Audit history unavailable. The backend may not be active, or your owner session may require verification. Refresh or reopen the center. This does not mean there are no events.', 'Historial de auditoría no disponible. Es posible que el servidor no esté activo o que tu sesión de propietario requiera verificación. Actualiza o vuelve a abrir el centro. Esto no significa que no haya eventos.')}</p>}
      {busy && <p role="status" className="text-ivory-400 text-sm">{tr('Loading audit history…', 'Cargando historial de auditoría…')}</p>}
      {changed && status === 'ready' && <p role="status" className="text-ivory-400 text-xs">{tr('Filters changed. Apply them to load matching events.', 'Los filtros cambiaron. Aplícalos para cargar los eventos correspondientes.')}</p>}
      {status === 'ready' && !changed && <>
        {!rows.length && <p role="status" className="text-ivory-400 text-sm">{tr('No recorded events match these filters.', 'Ningún evento registrado coincide con estos filtros.')}</p>}
        {rows.length > 0 && <div className="rounded-xl bg-ink-900 p-3 space-y-2">
          <p className="text-ivory-200 text-sm font-medium">{tr('Activity on this page', 'Actividad en esta página')}: {rows.length}</p>
          <div className="grid grid-cols-2 gap-2 text-xs text-ivory-400">
            <p>{tr('Control changes', 'Cambios de control')}: {rows.filter(r => r.channel === 'control').length}</p>
            <p>{tr('No-send events', 'Eventos sin envío')}: {rows.filter(r => r.outcome === 'no_send').length}</p>
            <p>{tr('Published in-app', 'Publicados en la aplicación')}: {rows.filter(r => r.outcome === 'published').length}</p>
            <p>{tr('Unknown outcomes', 'Resultados desconocidos')}: {rows.filter(r => r.outcome === 'unknown').length}</p>
          </div>
          <p className="text-ivory-500 text-xs">{tr('Counts describe these displayed audit events only, not total campaigns, recipients or current delivery status.', 'Los recuentos describen solo estos eventos visibles, no el total de campañas, destinatarios ni el estado actual de entrega.')}</p>
        </div>}
        {rows.map(row => <article key={row.id} className="rounded-xl bg-ink-900 p-3 space-y-1 break-words">
          <p className="text-ivory-100 text-sm font-medium">{local(events[row.event_type])}</p>
          <p className="text-ivory-300 text-xs">{local(channels[row.channel])} · {local(outcomes[row.outcome])}</p>
          <p className="text-ivory-400 text-xs">{new Date(row.recorded_at).toISOString().replace('T', ' ').replace('Z', ' UTC')}</p>
          <p className="text-ivory-400 text-xs">{row.actor_id ? tr('Authenticated actor', 'Actor autenticado') : tr('Backend context', 'Contexto del servidor')}{row.actor_display_name ? ': ' + row.actor_display_name : ''}</p>
          {row.campaign_owner_display_name && row.campaign_owner_id !== row.actor_id && <p className="text-ivory-500 text-xs">{tr('Campaign owner', 'Propietario de la campaña')}: {row.campaign_owner_display_name}</p>}
          <details className="text-ivory-400 text-xs space-y-2">
            <summary className="cursor-pointer text-ivory-200">{tr('Event details and identifiers', 'Detalles e identificadores del evento')}</summary>
            {row.channel !== 'control' && <p>{tr('Draft ID', 'ID del borrador')}: {row.draft_id} · {tr('Revision', 'Revisión')} {row.revision}</p>}
            <p>{tr('Authenticated actor', 'Actor autenticado')}: {row.actor_id ?? tr('None — backend context', 'Ninguno — contexto del servidor')}</p>
            <p>{tr('Campaign owner ID', 'ID del propietario de la campaña')}: {row.campaign_owner_id ?? tr('Unavailable', 'No disponible')}</p>
            <p>{tr('Event ID', 'ID del evento')}: {row.id}</p>
          </details>
          {row.actor_id && <button type="button" className="btn-secondary w-full text-xs" onClick={() => {const f = {...applied,actor:row.actor_id ?? ''};setFilters(f);void load(f,null);}}>{tr('Filter by this administrator', 'Filtrar por este administrador')}</button>}
        </article>)}
        {next && <button type="button" className="btn-secondary w-full" onClick={() => void load(applied, next)}>{tr('Older events', 'Eventos anteriores')}</button>}
      </>}
    </>}
  </section>;
}

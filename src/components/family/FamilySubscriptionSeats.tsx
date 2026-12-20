import { useCallback, useEffect, useRef, useState } from 'react';
import { useLanguage } from '@/lib/i18n';
import type { FamilyAdultSummary } from '@/lib/familyAccountEngine';
import { loadFamilySharing, manageCustomerFamilySeat, updateFamilyReview } from '@/lib/customerAppleSubscriptions';

type Props = { familyId: string; accountId: string; adults: FamilyAdultSummary[]; isOwner: boolean };
type Sharing = Awaited<ReturnType<typeof loadFamilySharing>>;
type Notice = 'success' | 'denied' | 'wait' | 'unavailable' | null;

export default function FamilySubscriptionSeats(props: Props) {
  return <SharingPanel key={props.familyId + ':' + props.accountId} {...props} />;
}

function SharingPanel({ familyId, accountId, adults, isOwner }: Props) {
  const es = useLanguage().language === 'es';
  const [sharing, setSharing] = useState<Sharing>(null);
  const [notice, setNotice] = useState<Notice>(null);
  const [busy, setBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const inFlight = useRef(false);
  const generation = useRef(0);
  const writing = useRef(false);
  const [, updateClock] = useState(0);

  const refresh = useCallback(async (write?: () => Promise<boolean>, denied: Notice = 'denied') => {
    if (inFlight.current) return;
    inFlight.current = true;
    const current = ++generation.current;
    setBusy(true);
    setConfirming(false);
    if (write) setNotice(null);
    try {
      writing.current = !!write;
      const result = write ? (await write() ? 'success' : denied) : null;
      if (generation.current !== current) return;
      writing.current = false;
      if (write && document.visibilityState === 'hidden') return;
      const data = await loadFamilySharing(accountId);
      if (generation.current !== current) return;
      setSharing(data);
      setNotice(data ? result : null);
    } catch {
      // A timed-out write may already have committed. Offer only a fresh read.
      if (generation.current === current) {
        setSharing(null);
        setNotice('unavailable');
      }
    } finally {
      if (generation.current === current) {
        writing.current = false;
        inFlight.current = false;
        setBusy(false);
      }
    }
  }, [accountId]);

  useEffect(() => {
    void refresh();
    const resume = () => {
      if (document.visibilityState === 'hidden') {
        setConfirming(false);
        setSharing(null);
        setNotice(null);
        // A write may already be committed. Let it finish once and read back.
        if (!writing.current) {
          generation.current++;
          inFlight.current = false;
          setBusy(false);
        }
      } else if (document.visibilityState === 'visible') {
        void refresh();
      }
    };
    document.addEventListener('visibilitychange', resume);
    return () => {
      document.removeEventListener('visibilitychange', resume);
      generation.current++;
      inFlight.current = false;
    };
  }, [refresh]);

  const now = Date.now();
  const pendingDeadlines = sharing?.seats.filter(r => r.family_id === familyId && r.state === 'pending')
    .map(r => Date.parse(r.expires_at)).filter(t => t > now).sort((a, b) => a - b) ?? [];
  // Invitation dates apply to pending offers only. Do not retire a seat
  // that the other adult already accepted. The service decides eligibility.
  useEffect(() => {
    const next = pendingDeadlines[0];
    if (!next) return;
    const timer = window.setTimeout(() => updateClock(n => n + 1), Math.min(2147483647, Math.max(0, next - Date.now())));
    return () => window.clearTimeout(timer);
  });

  if (!sharing && !notice) return null;
  const review = sharing?.review;
  const listed = sharing?.seats.filter(r => r.family_id === familyId) ?? [];
  const rows = listed.filter(r => r.state !== 'pending' || Date.parse(r.expires_at) > now);
  const canInvite = isOwner && sharing?.plan === 'family' && review?.state === 'approved'
    && !listed.some(r => r.purchaser_id === accountId);
  const name = (id: string) => adults.find(a => a.profile_id === id)?.display_name
    || (es ? 'Miembro de SOLAPATH' : 'SOLAPATH member');
  const seat = (value: Parameters<typeof manageCustomerFamilySeat>[0], expiresAt?: number) =>
    void refresh(() => manageCustomerFamilySeat(value, accountId, expiresAt));
  const labels = {
    not_requested: es ? 'Sin solicitar' : 'Not requested',
    pending: es ? 'En revisión' : 'Pending review',
    approved: es ? 'Aprobada' : 'Approved',
    declined: es ? 'Rechazada' : 'Declined',
    withdrawn: es ? 'Retirada' : 'Withdrawn',
    expired: es ? 'Vencida' : 'Expired',
  };
  const messages = {
    success: es ? 'Cambio confirmado.' : 'Change confirmed.',
    denied: es ? 'No se pudo confirmar la elegibilidad o la plaza.' : 'Seat availability or eligibility could not be confirmed.',
    wait: es ? 'No se pudo solicitar la revisión. Espera al menos 24 horas desde tu última solicitud.' : 'Review could not be requested. Allow at least 24 hours from your last request.',
    unavailable: es ? 'No pudimos confirmar el estado. Actualiza antes de volver a intentarlo.' : 'We couldn’t confirm the current status. Refresh before trying again.',
  };

  return <section className="premium-card p-4 space-y-3" aria-busy={busy}>
    <p className="ui-label">{es ? 'Acceso de suscripción familiar' : 'Family subscription access'}</p>
    {review && <>
      <p className="text-xs text-ivory-400">{es
        ? 'Ambos adultos deben solicitar y recibir aprobación por separado para compartir una plaza. Esto no cambia los permisos familiares ni la facturación de Apple.'
        : 'Both adults must request and receive approval separately to share a seat. This leaves family permissions and Apple billing unchanged.'}</p>
      <p className="text-sm text-ivory-200">{es ? 'Tu revisión de elegibilidad' : 'Your eligibility review'} · {labels[review.state]}</p>
      {!confirming && review.state === 'expired' && <div className="space-y-2">
        <p className="text-sm text-ivory-300">{es
          ? 'Tu revisión venció. Si ambos vuelven a tener la aprobación, una plaza aceptada puede reactivarse. Si retiras tu aprobación, necesitarás otra invitación para volver a compartir el plan.'
          : 'Your review expired. An accepted seat can resume when both adults are approved again. If you withdraw, sharing will require a new invitation.'}</p>
        <button type="button" className="btn-ghost" disabled={busy} onClick={() => setConfirming(true)}>{es ? 'Retirar aprobación vencida' : 'Withdraw expired approval'}</button>
      </div>}
      {confirming ? <div className="space-y-2">
        <p role="alert">{es
          ? 'Retirar tu solicitud o aprobación cancela las invitaciones y el acceso compartido vinculados. Tu familia y tu suscripción de Apple se mantienen. Para volver a compartir el plan, se necesita otra invitación.'
          : 'Withdrawing your request or approval ends linked invitations and shared access. You keep your household membership and Apple subscription. Sharing again requires a new invitation.'}</p>
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => void refresh(() => updateFamilyReview(accountId, review.membership_id, 'withdraw'))}>{es ? 'Confirmar retiro' : 'Confirm withdrawal'}</button>
        <button type="button" className="btn-ghost" onClick={() => setConfirming(false)}>{es ? 'Volver' : 'Go back'}</button>
      </div> : review.state === 'pending' || review.state === 'approved'
        ? <button type="button" className="btn-ghost" disabled={busy} onClick={() => setConfirming(true)}>{review.state === 'pending' ? (es ? 'Retirar solicitud' : 'Withdraw request') : (es ? 'Retirar aprobación' : 'Withdraw approval')}</button>
        : <button type="button" className="btn-secondary" disabled={busy} onClick={() => void refresh(() => updateFamilyReview(accountId, review.membership_id, 'request'), 'wait')}>{es ? 'Solicitar revisión' : 'Request review'}</button>}
    </>}
    {!confirming && rows.length !== listed.length && <p role="status" className="text-sm text-ivory-300">{es
      ? 'La invitación venció. Toca Actualizar plazas para ver si hay una nueva.'
      : 'The invitation expired. Tap Refresh seats to check for a new one.'}</p>}
    {!confirming && rows.map(r => <div key={r.invitation_id} className="border-b border-ink-700 py-2 space-y-2">
      <p className="text-sm text-ivory-200">{name(r.recipient_id === accountId ? r.purchaser_id : r.recipient_id)} — {r.state === 'pending' ? (es ? 'Invitación pendiente' : 'Invitation pending') : (es ? 'Plaza aceptada' : 'Seat accepted')}</p>
      {r.state === 'pending' && r.recipient_id === accountId && review?.state === 'approved' &&
        <button type="button" className="btn-secondary" disabled={busy} onClick={() => {
          if (Date.parse(r.expires_at) > Date.now()) seat({ action: 'family_accept', invitationId: r.invitation_id }, Date.parse(r.expires_at));
          else updateClock(n => n + 1);
        }}>{es ? 'Aceptar plaza' : 'Accept seat'}</button>}
      <button type="button" className="btn-ghost" disabled={busy} onClick={() => seat({ action: 'family_revoke', invitationId: r.invitation_id })}>{r.state === 'accepted' ? (es ? 'Finalizar acceso compartido' : 'End shared access') : r.recipient_id === accountId ? (es ? 'Rechazar invitación' : 'Decline invitation') : (es ? 'Cancelar invitación' : 'Cancel invitation')}</button>
    </div>)}
    {!confirming && canInvite && adults.filter(a => a.family_role === 'ADULT' && a.profile_id !== accountId).map(a =>
      <button key={a.profile_id} type="button" className="btn-secondary" disabled={busy} onClick={() => seat({ action: 'family_invite', familyId, recipientId: a.profile_id })}>{es ? 'Invitar a' : 'Invite'} {name(a.profile_id)}</button>)}
    {notice && <p role="status" className="text-sm text-ivory-300">{messages[notice]}</p>}
    {!confirming && <button type="button" className="btn-ghost text-xs" disabled={busy} onClick={() => void refresh()}>{es ? 'Actualizar plazas' : 'Refresh seats'}</button>}
  </section>;
}

import type { ReminderCardModel } from '@/hooks/useOnboardingReminders';
import type { AppLanguage } from '@/lib/i18n';

export default function OnboardingReminderCard({ model, language }: { model: ReminderCardModel; language: AppLanguage }) {
  if (!model.supported || model.view === 'completed') return null;
  const es = language === 'es';
  const text = (en: string, spanish: string) => es ? spanish : en;
  const on = model.view === 'on';
  const uncertain = model.view === 'error';
  return (
    <section className="rounded-2xl border border-gold-500/20 bg-ink-800/40 p-4" aria-labelledby="setup-reminder-title">
      <h3 id="setup-reminder-title" className="font-medium text-ivory-100">
        {text('Remind me to finish setup', 'Recuérdame terminar la configuración')}
      </h3>
      <p className="text-sm text-ivory-400 mt-2">
        {text('Optional. Receive a reminder if you leave setup unfinished, and one follow-up. You can turn this off here. Reminders stop when setup is complete.',
          'Opcional. Recibe un recordatorio si dejas la configuración sin terminar y un segundo recordatorio después. Puedes desactivarlos aquí. Se detienen al completar la configuración.')}
      </p>
      <p className="text-sm text-ivory-300 mt-3" role="status" aria-live="polite">
        {model.busy ? text('Updating reminder settings…', 'Actualizando los recordatorios…') :
          model.view === 'loading' ? text('Checking reminder settings…', 'Consultando los recordatorios…') :
          on ? text('Reminders are on.', 'Los recordatorios están activados.') :
          model.view === 'denied' ? text('Notifications are off. You can enable them later in iPhone Settings and try again.', 'Las notificaciones están desactivadas. Puedes activarlas después en Ajustes del iPhone e intentarlo de nuevo.') :
          model.view === 'paused' ? text('Reminders are paused on this iPhone. Allow notifications in Settings, then tap below to enable reminders again.', 'Los recordatorios están pausados en este iPhone. Permite las notificaciones en Ajustes y toca abajo para activarlos de nuevo.') :
          uncertain ? text('We could not confirm your reminder settings. Check your connection and retry, or turn reminders off.', 'No pudimos confirmar tus recordatorios. Revisa tu conexión e inténtalo de nuevo o desactívalos.') :
          text('Reminders are off. You can continue without enabling them.', 'Los recordatorios están desactivados. Puedes continuar sin activarlos.')}
      </p>
      <div className="flex flex-wrap gap-3 mt-3">
        {uncertain && <button type="button" className="btn-secondary text-sm" disabled={model.busy} onClick={model.retry}>{text('Retry', 'Reintentar')}</button>}
        {(on || uncertain || model.view === 'paused') && <button type="button" className="btn-secondary text-sm" disabled={model.busy} onClick={model.withdraw}>{text('Turn reminders off', 'Desactivar recordatorios')}</button>}
        {!on && !uncertain && model.view !== 'loading' && <button type="button" className="btn-secondary text-sm" disabled={model.busy} onClick={model.enable}>{text('Enable reminders', 'Activar recordatorios')}</button>}
      </div>
    </section>
  );
}

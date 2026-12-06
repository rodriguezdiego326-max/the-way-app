// No account identifiers, credentials, telemetry or storage.
export type EntryMode = 'signin' | 'signup';
export type EntryOutcome = 'authenticated' | 'confirmation' | 'unavailable';
export function entryOutcome(mode: EntryMode, hasSession: boolean): EntryOutcome {
  if (hasSession) return 'authenticated';
  return mode === 'signup' ? 'confirmation' : 'unavailable';
}
export function entryError(code: string | undefined, language: 'en' | 'es'): string {
  const es = language === 'es';
  if (code === 'email_not_confirmed') return es ? 'Confirma tu correo electrónico y vuelve a iniciar sesión.' : 'Confirm your email and then sign in again.';
  if (code === 'invalid_credentials') return es ? 'No se pudo iniciar sesión. Verifica tu correo y contraseña.' : 'Could not sign in. Check your email and password.';
  if (code === 'weak_password') return es ? 'Elige una contraseña más segura e inténtalo de nuevo.' : 'Choose a stronger password and try again.';
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') return es ? 'Demasiados intentos. Espera antes de volver a intentarlo.' : 'Too many attempts. Wait before trying again.';
  return es ? 'No se pudo completar la solicitud. Verifica tu conexión e inténtalo de nuevo.' : 'Could not complete the request. Check your connection and try again.';
}

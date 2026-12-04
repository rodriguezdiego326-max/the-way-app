// An explicit welcome-screen choice survives the keyed language remount,
// but is never stored on disk or reused for a different sign-in attempt.
import type { AppLanguage } from '@/lib/i18n';

type Attempt = { id: number; email: string; language: AppLanguage };
let selected: AppLanguage | null = null;
let pending: Attempt | null = null;
let sequence = 0;
const normalize = (email: string) => email.trim().toLowerCase();

export function selectWelcomeLanguage(language: AppLanguage) {
  selected = language;
}

export function beginSignInLanguage(email: string): number {
  const id = ++sequence;
  pending = selected ? { id, email: normalize(email), language: selected } : null;
  return id;
}

export function cancelSignInLanguage(id: number) {
  if (pending?.id === id) pending = null;
}

export function requestedSignInLanguage(email: string | undefined): AppLanguage | null {
  return pending && email && pending.email === normalize(email) ? pending.language : null;
}

export function clearSignInLanguage() {
  selected = null;
  pending = null;
}

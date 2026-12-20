// Local continuity for Today. RLS and server-side constraints remain authoritative.
// A timed-out mutation may have committed. Never automatically retry a write
// merely because its result, session confirmation or transport became uncertain.
import { confirmAskLogin } from './ownedAskHistory';
import type { trackLogin } from './sameLogin';

type Login = ReturnType<typeof trackLogin>;
export interface TodayRequest {
  scope: object;
  login?: Login;
}
export interface TodayOwnership {
  owner: string;
  confirm: () => Promise<void>;
  run<T>(dispatch: (signal: AbortSignal) => PromiseLike<T>): Promise<T>;
}

export function todayOwnership(owner: string, request: TodayRequest, current: () => boolean): TodayOwnership {
  const confirm = async () => {
    if (!owner || !current()) throw new Error('account_changed');
    request.login = await confirmAskLogin(owner, request.login);
    if (!current()) throw new Error('account_changed');
  };
  const run = async <T>(dispatch: (signal: AbortSignal) => PromiseLike<T>): Promise<T> => {
    await confirm();
    const controller = new AbortController();
    const end = Date.now() + 12_000;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          controller.abort();
          reject(new Error('today_unconfirmed'));
        }, 12_000);
      });
      if (!current()) throw new Error('account_changed');
      const result = await Promise.race([dispatch(controller.signal), timeout]);
      if (Date.now() >= end || !current()) throw new Error('today_unconfirmed');
      await confirm();
      if (Date.now() >= end) throw new Error('today_unconfirmed');
      return result;
    } finally {
      clearTimeout(timer);
      controller.abort();
    }
  };
  return { owner, confirm, run };
}

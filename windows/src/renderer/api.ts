import { useEffect, useState } from 'react';
import type { Actions, AppState } from '../shared/types';
import type { BooAPI } from '../main/preload';

declare global {
  interface Window { boo: BooAPI }
}

/** Typed proxy: `act.addTask('x')` sends the action to the main process. */
export const act = new Proxy({} as { [K in keyof Actions]: (...a: Parameters<Actions[K]>) => Promise<Awaited<ReturnType<Actions[K]>>> }, {
  get: (_t, name: string) => (...args: unknown[]) => window.boo.act(name as keyof Actions, ...args),
});

export function useAppState(): AppState | null {
  const [state, setState] = useState<AppState | null>(null);
  useEffect(() => {
    let alive = true;
    window.boo.getState().then((s) => { if (alive) setState(s); });
    const off = window.boo.onState((s) => setState(s));
    return () => { alive = false; off(); };
  }, []);
  return state;
}

/** Re-renders every `ms` so relative times ("in 3m") stay current. */
export function useNow(ms = 10_000): number {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), ms);
    return () => clearInterval(t);
  }, [ms]);
  return now;
}

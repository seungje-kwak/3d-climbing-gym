// 백엔드(목 또는 Supabase)와 로그인 상태를 화면 전체에 나눠 줌
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { loadApi } from '../api/index.ts';
import type { Api, Session } from '../api/types.ts';

interface Ctx {
  api: Api;
  session: Session | null;
  /** 첫 세션 확인이 끝났는지 */
  sessionReady: boolean;
  refreshSession: () => Promise<void>;
}

const ApiCtx = createContext<Ctx | null>(null);

export function ApiProvider({ children, fallback }: { children: ReactNode; fallback: ReactNode }) {
  const [api, setApi] = useState<Api | null>(null);
  const [session, setSession] = useState<Session | null>(null);
  const [sessionReady, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let off: (() => void) | undefined;
    loadApi()
      .then(async (a) => {
        setApi(a);
        setSession(await a.getSession());
        setReady(true);
        off = a.onSessionChange((s) => setSession(s));
      })
      .catch((e: Error) => setError(e.message));
    return () => off?.();
  }, []);

  if (error) return <div className="boot-error">서버에 연결하지 못했어요. 잠시 뒤 다시 열어 주세요. ({error})</div>;
  if (!api) return <>{fallback}</>;
  const refreshSession = async () => setSession(await api.getSession());
  return <ApiCtx.Provider value={{ api, session, sessionReady, refreshSession }}>{children}</ApiCtx.Provider>;
}

export function useApi(): Ctx {
  const c = useContext(ApiCtx);
  if (!c) throw new Error('ApiProvider 밖에서 useApi를 불렀어요');
  return c;
}

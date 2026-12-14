// 백엔드 고르기: VITE_SUPABASE_URL이 있으면 Supabase, 없으면 브라우저 안의 목 백엔드
// 둘 다 동적 import라 쓰지 않는 쪽 코드는 받지 않음
import type { Api } from './types.ts';

// 아티팩트용 시연판(--mode artifact)은 언제나 목
export const backendMode: Api['mode'] = import.meta.env.VITE_SUPABASE_URL && import.meta.env.MODE !== 'artifact' ? 'supabase' : 'mock';

let apiPromise: Promise<Api> | null = null;
export function loadApi(): Promise<Api> {
  apiPromise ??=
    backendMode === 'supabase'
      ? import('./supabase.ts').then((m) => m.createSupabaseApi())
      : import('./mock.ts').then((m) => m.createMockApi());
  return apiPromise;
}

// 서버 함수 공통: CORS, JSON 응답, 관리 클라이언트, 시도 제한
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { RATE_LIMIT } from './account.ts';

export const cors = {
  'Access-Control-Allow-Origin': Deno.env.get('APP_ORIGIN') ?? '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

export const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

export const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!;
export const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY')!;

/** service role 클라이언트 (RLS 무시). 이 키는 서버 함수에만 있음 (FR-24) */
export const admin = (): SupabaseClient =>
  createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } });

/** 세션 발급용 anon 클라이언트 */
export const anon = (): SupabaseClient => createClient(SUPABASE_URL, ANON_KEY, { auth: { persistSession: false } });

async function sha256(text: string): Promise<string> {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** IP는 원문을 저장하지 않고 소금을 친 해시로만 */
export async function ipHash(req: Request): Promise<string> {
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0].trim() ?? 'unknown';
  return sha256(`${Deno.env.get('IP_HASH_SALT') ?? 'fixboulder'}:${ip}`);
}

/** 같은 IP에서 1분에 10번 넘게 시도하면 false (login·check_id·signup을 합쳐서 셈) */
export async function takeAttempt(db: SupabaseClient, req: Request, kind: 'login' | 'check_id' | 'signup'): Promise<boolean> {
  const ip = await ipHash(req);
  const since = new Date(Date.now() - RATE_LIMIT.windowMs).toISOString();
  const { count } = await db.from('login_attempts').select('id', { count: 'exact', head: true }).eq('ip_hash', ip).gte('at', since);
  if ((count ?? 0) >= RATE_LIMIT.max) return false;
  await db.from('login_attempts').insert({ ip_hash: ip, kind });
  return true;
}

export async function gymBySlug(db: SupabaseClient, slug = 'ara') {
  const { data } = await db.from('gyms').select('id, config, gym_secrets(join_code)').eq('slug', slug).single();
  if (!data) return null;
  const row = data as unknown as { id: string; config: { join_code_enabled?: boolean }; gym_secrets: { join_code: string | null } | null };
  return { id: row.id, joinCodeEnabled: !!row.config.join_code_enabled, joinCode: row.gym_secrets?.join_code ?? null };
}

export async function bannedWords(db: SupabaseClient, gymId: string): Promise<string[]> {
  const { data } = await db.from('banned_words').select('word').eq('gym_id', gymId);
  return (data ?? []).map((r: { word: string }) => r.word);
}

/** 요청한 사용자 (Authorization 헤더의 JWT) */
export async function requestUser(req: Request) {
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!token) return null;
  const { data } = await admin().auth.getUser(token);
  return data.user ? { user: data.user, token } : null;
}

/** 비밀번호로 로그인한 세션인지 (JWT amr). 관리 작업은 이 세션에서만 (7.5절). 토큰은 requestUser가 이미 확인한 것 */
export function isPasswordToken(token: string): boolean {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const claims = JSON.parse(atob(part.padEnd(Math.ceil(part.length / 4) * 4, '='))) as { amr?: { method?: string }[] };
    return (claims.amr ?? []).some((a) => a.method === 'password');
  } catch {
    return false;
  }
}

/** 그 암장에서 이 사용자의 역할 중 roles에 든 것이 있는지 (비밀번호 세션일 때만 true) */
export async function hasGymRole(db: SupabaseClient, gymId: string, who: { user: { id: string }; token: string }, roles: string[]) {
  if (!isPasswordToken(who.token)) return false;
  const { data } = await db.from('gym_roles').select('role').eq('gym_id', gymId).eq('user_id', who.user.id).in('role', roles);
  return (data ?? []).length > 0;
}

/** 로그인 성공: 기기 기록, 새 기기면 원래 기기들에 알림 (US-005) */
export async function recordDevice(db: SupabaseClient, userId: string, deviceId: string) {
  const { data: devices } = await db.from('account_devices').select('device_id').eq('user_id', userId);
  const known = (devices ?? []).map((d: { device_id: string }) => d.device_id);
  const now = new Date().toISOString();
  if (!known.includes(deviceId) && known.length) {
    await db.from('login_notices').insert(
      known.map((d: string) => ({
        user_id: userId,
        for_device: d,
        message: "새 기기에서 로그인했어요. 내가 아니면 '다른 기기 모두 로그아웃'을 누르고 비밀번호를 걸어 주세요",
      })),
    );
  }
  await db.from('account_devices').upsert({ user_id: userId, device_id: deviceId, last_at: now }, { onConflict: 'user_id,device_id' });
  await db.from('accounts').update({ last_device_at: now }).eq('user_id', userId);
}

// Supabase 백엔드 (VITE_SUPABASE_URL이 있을 때). 로그인은 서버 함수(supabase/functions)를 거침
import { storage } from './storage.ts';
import { createClient, type Session as SbSession, type SupabaseClient } from '@supabase/supabase-js';
import type { GymRole } from '../domain/account.ts';
import type { GradeId } from '../domain/grades.ts';
import type { AngleClass } from '../domain/geometry.ts';
import type { HoldRole, HoldType } from '../domain/holds.ts';
import type { FootRule, SetSource, StyleTag } from '../domain/snapshot.ts';
import type { Api, AuthFailure, AuthResult, GymData, HoldRow, ProblemRow, Session, SetRow } from './types.ts';

const DEVICE_KEY = 'fb-device-id';
const deviceId = () => {
  let id = storage.get(DEVICE_KEY);
  if (!id) storage.set(DEVICE_KEY, (id = crypto.randomUUID()));
  return id;
};
const filesBase = (import.meta.env.VITE_FILES_BASE_URL ?? '').replace(/\/$/, '');

// JWT의 amr(로그인 방식): 비밀번호 세션인지
function methodOf(s: SbSession): 'id' | 'password' {
  try {
    const payload = JSON.parse(atob(s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))) as {
      amr?: { method: string }[];
    };
    return payload.amr?.some((a) => a.method === 'password') ? 'password' : 'id';
  } catch {
    return 'id';
  }
}

interface DbSet {
  id: string;
  set_no: number;
  source: SetSource;
  status: SetRow['status'];
  set_at: string;
  removed_at: string | null;
  planned_removal_at: string | null;
  position_error_cm: number;
  sections: { key: string };
  set_photos: { file_key: string; width: number; height: number }[];
}
interface DbHold {
  id: string;
  set_id: string;
  key: string;
  kind: 'hold' | 'volume';
  facet: string;
  pos_x: number;
  pos_y: number;
  pos_z: number;
  rot_deg: number;
  size_w_cm: number;
  size_h_cm: number;
  type: HoldType;
  color_hex: string;
  color_name: string;
  on_volume_key: string | null;
  photo_polygon: [number, number][] | null;
}
interface DbProblem {
  id: string;
  slug: string;
  kind: 'official' | 'user';
  set_id: string;
  name: string;
  grade_id: GradeId | null;
  proposed_grade_id: GradeId | null;
  setter_name: string | null;
  foot_rule: FootRule;
  description: string;
  angle_class: AngleClass;
  main_hold_type: HoldType;
  style_tags: StyleTag[];
  status: ProblemRow['status'];
  created_at: string;
  sections: { key: string };
  creator: { nickname: string } | null;
  problem_holds: { hold_id: string; role: HoldRole }[];
  videos: { count: number }[];
}

export function createSupabaseApi(): Api {
  const sb: SupabaseClient = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
  let gymId: string | null = null;

  async function toSession(s: SbSession | null): Promise<Session | null> {
    if (!s) return null;
    const uid = s.user.id;
    const [{ data: profile }, { data: roles }] = await Promise.all([
      sb.from('profiles').select('nickname, deleted_at, created_at').eq('id', uid).maybeSingle(),
      sb.from('gym_roles').select('role').eq('user_id', uid),
    ]);
    if (!profile || profile.deleted_at) return null;
    const method = methodOf(s);
    return {
      userId: uid,
      nickname: profile.nickname,
      roles: (roles ?? []).map((r: { role: GymRole }) => r.role),
      method,
      // 비밀번호 세션이면 당연히 비밀번호가 있음. 아이디 세션이면 비밀번호를 건 계정은 아이디로 못 들어오므로 없음
      hasPassword: method === 'password',
      createdAt: profile.created_at,
    };
  }

  async function call<T>(fn: string, body: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.functions.invoke(fn, { body });
    if (error && 'context' in error && error.context instanceof Response) return (await error.context.json()) as T;
    if (error) throw error;
    return data as T;
  }

  type TokenResult = { ok: true; access_token: string; refresh_token: string } | { ok: false; reason: AuthFailure; message?: string };
  async function finish(r: TokenResult): Promise<AuthResult> {
    if (!r.ok) return r;
    const { data, error } = await sb.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
    if (error) return { ok: false, reason: 'invalid', message: error.message };
    const session = await toSession(data.session);
    return session ? { ok: true, session } : { ok: false, reason: 'not_found' };
  }

  return {
    mode: 'supabase',

    async getGymData(gymSlug) {
      const { data: gym, error } = await sb.from('gyms').select('id, slug, name').eq('slug', gymSlug).single();
      if (error) throw error;
      gymId = gym.id;
      const [sets, holds, problems] = await Promise.all([
        sb
          .from('sets')
          .select('id, set_no, source, status, set_at, removed_at, planned_removal_at, position_error_cm, sections(key), set_photos(file_key, width, height)')
          .eq('gym_id', gym.id)
          .in('status', ['active', 'archived']),
        sb
          .from('holds')
          .select('id, set_id, key, kind, facet, pos_x, pos_y, pos_z, rot_deg, size_w_cm, size_h_cm, type, color_hex, color_name, on_volume_key, photo_polygon')
          .eq('gym_id', gym.id),
        sb
          .from('problems')
          .select(
            'id, slug, kind, set_id, name, grade_id, proposed_grade_id, setter_name, foot_rule, description, angle_class, main_hold_type, style_tags, status, created_at, sections(key), creator:profiles(nickname), problem_holds(hold_id, role), videos(count)',
          )
          .eq('gym_id', gym.id)
          .in('status', ['active', 'archived']),
      ]);
      for (const r of [sets, holds, problems]) if (r.error) throw r.error;
      const setRows: SetRow[] = (sets.data as unknown as DbSet[]).map((s) => ({
        id: s.id,
        sectionId: s.sections.key,
        setNo: s.set_no,
        source: s.source,
        status: s.status,
        setAt: s.set_at,
        removedAt: s.removed_at,
        plannedRemovalAt: s.planned_removal_at,
        positionErrorCm: s.position_error_cm,
        photo: s.set_photos[0]
          ? { url: `${filesBase}/${s.set_photos[0].file_key}`, width: s.set_photos[0].width, height: s.set_photos[0].height }
          : null,
      }));
      const sectionOfSet = new Map(setRows.map((s) => [s.id, s.sectionId]));
      const holdRows: HoldRow[] = (holds.data as DbHold[])
        .filter((h) => sectionOfSet.has(h.set_id))
        .map((h) => ({
          id: h.id,
          setId: h.set_id,
          sectionId: sectionOfSet.get(h.set_id)!,
          key: h.key,
          kind: h.kind,
          facet: h.facet,
          pos: [h.pos_x, h.pos_y, h.pos_z],
          rotDeg: h.rot_deg,
          sizeWcm: h.size_w_cm,
          sizeHcm: h.size_h_cm,
          type: h.type,
          colorHex: h.color_hex,
          colorName: h.color_name,
          onVolumeKey: h.on_volume_key ?? undefined,
          photoPolygon: h.photo_polygon ?? undefined,
        }));
      const problemRows: ProblemRow[] = (problems.data as unknown as DbProblem[]).map((p) => ({
        id: p.id,
        slug: p.slug,
        kind: p.kind,
        sectionId: p.sections.key,
        setId: p.set_id,
        name: p.name,
        gradeId: (p.grade_id ?? p.proposed_grade_id)!,
        setterName: p.setter_name,
        creatorNickname: p.creator?.nickname ?? null,
        footRule: p.foot_rule,
        description: p.description,
        angleClass: p.angle_class,
        mainHoldType: p.main_hold_type,
        styleTags: p.style_tags,
        status: p.status,
        holds: p.problem_holds.map((h) => ({ holdId: h.hold_id, role: h.role })),
        videoCount: p.videos[0]?.count ?? 0,
        createdAt: p.created_at,
      }));
      const data: GymData = { gym: { slug: gym.slug, name: gym.name }, sets: setRows, holds: holdRows, problems: problemRows };
      return data;
    },

    async getSession() {
      const { data } = await sb.auth.getSession();
      return toSession(data.session);
    },

    onSessionChange(cb) {
      const { data } = sb.auth.onAuthStateChange((_e, s) => {
        // 콜백 안에서 바로 DB를 부르면 교착될 수 있어 다음 틱으로 미룸 (supabase-js 안내)
        setTimeout(() => void toSession(s).then(cb), 0);
      });
      return () => data.subscription.unsubscribe();
    },

    async checkLoginId(loginId) {
      const r = await call<{ status: 'available' | 'taken' | 'rate_limited' | 'invalid' }>('check-id', { loginId });
      return r.status === 'invalid' ? 'taken' : r.status;
    },

    async signup(input) {
      return finish(await call<TokenResult>('signup-by-id', { ...input, deviceId: deviceId() }));
    },

    async login(loginId, password) {
      return finish(await call<TokenResult>('login-by-id', { loginId, password: password || undefined, deviceId: deviceId() }));
    },

    async logout() {
      await sb.auth.signOut({ scope: 'local' });
    },

    async logoutOtherDevices() {
      await sb.auth.signOut({ scope: 'others' });
    },

    async setPassword(password) {
      const r = await call<{ ok: boolean; message?: string; access_token?: string; refresh_token?: string }>('account', {
        action: 'set-password',
        password,
      });
      if (!r.ok) throw new Error(r.message ?? '비밀번호를 걸지 못했어요');
      if (r.access_token && r.refresh_token) await sb.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
    },

    async updateNickname(nickname) {
      const { data } = await sb.auth.getUser();
      if (!data.user) throw new Error('로그인이 필요해요');
      const { error } = await sb.from('profiles').update({ nickname }).eq('id', data.user.id);
      if (error) throw new Error(error.code === '23505' ? '이미 있는 닉네임이에요' : error.message);
    },

    async deleteAccount() {
      await call('account', { action: 'delete' });
      await sb.auth.signOut({ scope: 'local' });
    },

    async getLoginNotices() {
      const { data } = await sb.from('login_notices').select('id, created_at, message').eq('for_device', deviceId());
      return (data ?? []).map((n: { id: string; created_at: string; message: string }) => ({ id: n.id, at: n.created_at, message: n.message }));
    },

    async dismissLoginNotice(id) {
      await sb.from('login_notices').delete().eq('id', id);
    },

    async joinCodeRequired() {
      // 가입 코드 값은 서버에서만 확인. 켜져 있는지만 config에 공개로 둠
      const { data } = await sb.from('gyms').select('config').eq('id', gymId ?? '').maybeSingle();
      return !!(data?.config as { join_code_enabled?: boolean } | undefined)?.join_code_enabled;
    },
  };
}

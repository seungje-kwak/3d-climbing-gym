// Supabase 백엔드 (VITE_SUPABASE_URL이 있을 때). 로그인은 서버 함수(supabase/functions)를 거침
import { storage } from './storage.ts';
import { createClient, type Session as SbSession, type SupabaseClient } from '@supabase/supabase-js';
import type { GymRole } from '../domain/account.ts';
import type { GradeId } from '../domain/grades.ts';
import type { AngleClass } from '../domain/geometry.ts';
import type { HoldRole, HoldType } from '../domain/holds.ts';
import type { FootRule, SetSource, StyleTag } from '../domain/snapshot.ts';
import type { InstagramKind } from '../domain/instagram.ts';
import { instagramUrl } from '../domain/instagram.ts';
import { uploadsLeftToday } from '../domain/video.ts';
import { HttpError } from './uploader.ts';
import type { ReportTarget } from '../domain/report.ts';
import type { ProblemChanges } from '../domain/officialProblem.ts';
import type {
  AdminResultOf,
  PhotoSetResultOf,
  Api,
  AuthFailure,
  AuthResult,
  GymData,
  HoldRow,
  Member,
  ProblemResultOf,
  ProblemRow,
  ReportItem,
  ReportResultOf,
  SavedProblem,
  Session,
  SetRow,
  UploadTicket,
  VideoResultOf,
  VideoRow,
} from './types.ts';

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
  set_photos: { id: string; file_key: string; width: number; height: number; sort: number }[];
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
  photo_id: string | null;
  photo_outlines: { photo: number; polygon: [number, number][] }[] | null;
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
  creator_id: string | null;
  foot_rule: FootRule;
  description: string;
  angle_class: AngleClass;
  main_hold_type: HoldType;
  style_tags: StyleTag[];
  status: ProblemRow['status'];
  set_on: string | null;
  planned_removal_at: string | null;
  hidden_reason: string | null;
  created_at: string;
  sections: { key: string };
  problem_holds: { hold_id: string; role: HoldRole }[];
  videos: { count: number }[];
}

const PROBLEM_COLUMNS =
  'id, slug, kind, set_id, name, grade_id, proposed_grade_id, setter_name, creator_id, foot_rule, description, angle_class, main_hold_type, style_tags, status, set_on, planned_removal_at, hidden_reason, created_at, sections(key), problem_holds(hold_id, role), videos(count)';

/** 문제 행 → 화면용 (영상 수는 게시된 공개 영상만 센 videos(count), 만든 사람 이름은 profile_names에서) */
const toProblem = (p: DbProblem, names: Map<string, string>): ProblemRow => ({
  id: p.id,
  slug: p.slug,
  kind: p.kind,
  sectionId: p.sections.key,
  setId: p.set_id,
  name: p.name,
  gradeId: (p.grade_id ?? p.proposed_grade_id)!,
  setterName: p.setter_name,
  creatorId: p.creator_id,
  creatorNickname: p.creator_id ? (names.get(p.creator_id) ?? null) : null,
  footRule: p.foot_rule,
  description: p.description,
  angleClass: p.angle_class,
  mainHoldType: p.main_hold_type,
  styleTags: p.style_tags,
  status: p.status,
  setOn: p.set_on,
  plannedRemovalAt: p.planned_removal_at,
  hiddenReason: p.hidden_reason,
  holds: p.problem_holds.map((h) => ({ holdId: h.hold_id, role: h.role })),
  videoCount: p.videos[0]?.count ?? 0,
  createdAt: p.created_at,
});

interface DbVideo {
  id: string;
  problem_id: string;
  uploader_id: string;
  provider: VideoRow['provider'];
  file_key: string | null;
  thumb_key: string | null;
  bytes: number | null;
  duration_ms: number | null;
  instagram_code: string | null;
  instagram_kind: InstagramKind | null;
  instagram_author: string | null;
  instagram_thumb_url: string | null;
  instagram_gone: boolean;
  result: VideoRow['result'];
  shot_on: string | null;
  description: string;
  visibility: VideoRow['visibility'];
  status: VideoRow['status'];
  hidden_reason: string | null;
  created_at: string;
}
const VIDEO_COLUMNS =
  'id, problem_id, uploader_id, provider, file_key, thumb_key, bytes, duration_ms, instagram_code, instagram_kind, instagram_author, instagram_thumb_url, instagram_gone, result, shot_on, description, visibility, status, hidden_reason, created_at';

/** 서명 주소로 PUT (진행률이 필요해 fetch 대신 XHR). 저장소가 돌려준 ETag를 받음 */
function xhrPut(url: string, body: Blob, onProgress: (sent: number) => void, signal: AbortSignal): Promise<string> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(new DOMException('멈춤', 'AbortError'));
    const xhr = new XMLHttpRequest();
    const onAbort = () => xhr.abort();
    signal.addEventListener('abort', onAbort, { once: true });
    xhr.open('PUT', url);
    xhr.upload.onprogress = (e) => onProgress(e.loaded);
    xhr.onload = () => {
      signal.removeEventListener('abort', onAbort);
      if (xhr.status >= 200 && xhr.status < 300) resolve(xhr.getResponseHeader('ETag') ?? '');
      else reject(new HttpError(xhr.status));
    };
    xhr.onerror = () => {
      signal.removeEventListener('abort', onAbort);
      reject(new TypeError('연결이 끊겼어요'));
    };
    xhr.onabort = () => reject(new DOMException('멈춤', 'AbortError'));
    xhr.send(body);
  });
}

export function createSupabaseApi(): Api {
  const sb: SupabaseClient = createClient(import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_ANON_KEY);
  let gymId: string | null = null;

  async function toSession(s: SbSession | null): Promise<Session | null> {
    if (!s) return null;
    const uid = s.user.id;
    const [{ data: profile }, { data: roles }] = await Promise.all([
      sb.from('profiles').select('nickname, deleted_at, hidden_at, hidden_reason, created_at').eq('id', uid).maybeSingle(),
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
      profileHiddenReason: profile.hidden_at ? (profile.hidden_reason ?? '신고') : null,
    };
  }

  async function call<T>(fn: string, body: Record<string, unknown>): Promise<T> {
    const { data, error } = await sb.functions.invoke(fn, { body });
    if (error && 'context' in error && error.context instanceof Response) return (await error.context.json()) as T;
    if (error) throw error;
    return data as T;
  }

  /** photo-sets 서버 함수: 실패도 같은 모양 (errors가 비면 message 하나) */
  async function photoSetCall<T>(body: Record<string, unknown>): Promise<PhotoSetResultOf<T>> {
    try {
      const r = await call<PhotoSetResultOf<T>>('photo-sets', body);
      return r.ok ? r : { ...r, errors: r.errors?.length ? r.errors : [r.message] };
    } catch (e) {
      const message = e instanceof Error ? e.message : '잠시 뒤 다시 해 주세요';
      return { ok: false, reason: 'server', message, errors: [message] };
    }
  }

  type TokenResult = { ok: true; access_token: string; refresh_token: string } | { ok: false; reason: AuthFailure; message?: string };
  async function finish(r: TokenResult): Promise<AuthResult> {
    if (!r.ok) return r;
    const { data, error } = await sb.auth.setSession({ access_token: r.access_token, refresh_token: r.refresh_token });
    if (error) return { ok: false, reason: 'invalid', message: error.message };
    const session = await toSession(data.session);
    return session ? { ok: true, session } : { ok: false, reason: 'not_found' };
  }

  type Fn<T> = VideoResultOf<T>;
  const videoCall = <T>(body: Record<string, unknown>) =>
    call<Fn<T>>('videos', body).catch(
      (e: unknown): Fn<T> => ({ ok: false, reason: 'server', message: e instanceof Error ? e.message : '잠시 뒤 다시 해 주세요' }),
    );

  const problemCall = <T>(body: Record<string, unknown>) =>
    call<ProblemResultOf<T>>('user-problems', body)
      .then((r): ProblemResultOf<T> => (r.ok ? r : { ...r, errors: r.errors?.length ? r.errors : [r.message] }))
      .catch((e: unknown): ProblemResultOf<T> => {
        const message = e instanceof Error ? e.message : '잠시 뒤 다시 해 주세요';
        return { ok: false, reason: 'server', message, errors: [message] };
      });

  async function myId(): Promise<string | null> {
    const { data } = await sb.auth.getSession();
    return data.session?.user.id ?? null;
  }

  /** 화면에 쓰는 이름 (탈퇴 → "탈퇴한 사용자", 숨김 → "숨김된 사용자", 본인은 원래 닉네임) */
  async function namesOf(ids: (string | null)[]): Promise<Map<string, string>> {
    const uniq = [...new Set(ids.filter(Boolean))] as string[];
    if (!uniq.length) return new Map();
    const { data } = await sb.from('profile_names').select('id, nickname').in('id', uniq);
    return new Map((data ?? []).map((p: { id: string; nickname: string }) => [p.id, p.nickname]));
  }
  async function toProblems(rows: DbProblem[]): Promise<ProblemRow[]> {
    const names = await namesOf(rows.map((p) => p.creator_id));
    return rows.map((p) => toProblem(p, names));
  }

  const reportCall = <T>(body: Record<string, unknown>) =>
    call<ReportResultOf<T>>('reports', body).catch(
      (e: unknown): ReportResultOf<T> => ({
        ok: false,
        reason: 'server',
        message: e instanceof Error ? e.message : '잠시 뒤 다시 해 주세요',
      }),
    );

  async function currentGymId(): Promise<string> {
    if (gymId) return gymId;
    const { data, error } = await sb.from('gyms').select('id').eq('slug', 'ara').single();
    if (error) throw error;
    return (gymId = data.id as string);
  }

  /** DB 행 → 화면용. 닉네임·좋아요·나만 보기 주소를 한 번에 붙임 */
  async function toVideos(rows: DbVideo[]): Promise<VideoRow[]> {
    if (!rows.length) return [];
    const me = await myId();
    const ids = rows.map((v) => v.id);
    const uploaders = [...new Set(rows.map((v) => v.uploader_id))];
    const privateIds = rows
      .filter((v) => v.provider === 'upload' && (v.visibility === 'private' || v.status !== 'published') && v.uploader_id === me)
      .map((v) => v.id);
    const [names, counts, mine, signed] = await Promise.all([
      namesOf(uploaders),
      sb.from('video_like_counts').select('video_id, likes').in('video_id', ids),
      me ? sb.from('video_likes').select('video_id').eq('user_id', me).in('video_id', ids) : Promise.resolve({ data: [] }),
      privateIds.length
        ? videoCall<Record<string, { videoUrl: string | null; thumbUrl: string | null }>>({ action: 'urls', videoIds: privateIds })
        : Promise.resolve({ ok: true as const, value: {} }),
    ]);
    const nick = names;
    const likes = new Map((counts.data ?? []).map((c: { video_id: string; likes: number }) => [c.video_id, c.likes]));
    const liked = new Set((mine.data ?? []).map((l: { video_id: string }) => l.video_id));
    const urls: Record<string, { videoUrl: string | null; thumbUrl: string | null }> = signed.ok ? signed.value : {};
    return rows.map((v) => {
      const pub = (key: string | null) => (key ? `${filesBase}/${key}` : null);
      const own = urls[v.id];
      return {
        id: v.id,
        problemId: v.problem_id,
        uploaderId: v.uploader_id,
        uploaderNickname: nick.get(v.uploader_id) ?? '탈퇴한 사용자',
        provider: v.provider,
        result: v.result,
        shotOn: v.shot_on,
        description: v.description,
        visibility: v.visibility,
        status: v.status,
        hiddenReason: v.hidden_reason,
        durationMs: v.duration_ms,
        bytes: v.bytes,
        videoUrl: v.provider === 'upload' ? (own ? own.videoUrl : v.status === 'published' ? pub(v.file_key) : null) : null,
        thumbUrl: v.provider === 'upload' ? (own ? own.thumbUrl : pub(v.thumb_key)) : v.instagram_thumb_url,
        instagram:
          v.provider === 'instagram' && v.instagram_code
            ? {
                kind: v.instagram_kind ?? 'p',
                code: v.instagram_code,
                url: instagramUrl(v.instagram_kind ?? 'p', v.instagram_code),
                author: v.instagram_author,
                gone: v.instagram_gone,
              }
            : null,
        likeCount: likes.get(v.id) ?? 0,
        likedByMe: liked.has(v.id),
        createdAt: v.created_at,
      };
    });
  }

  async function getVideo(id: string): Promise<VideoRow | null> {
    const { data } = await sb.from('videos').select(VIDEO_COLUMNS).eq('id', id).maybeSingle();
    return data ? (await toVideos([data as DbVideo]))[0] : null;
  }

  /** 서버 함수가 영상 id를 돌려주면 다시 읽어 화면용으로 */
  async function thenRead(r: Fn<{ id: string }>): Promise<Fn<VideoRow>> {
    if (!r.ok) return r;
    const v = await getVideo(r.value.id);
    return v ? { ok: true, value: v } : { ok: false, reason: 'not_found', message: '영상을 찾을 수 없어요' };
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
          .select(
            'id, set_no, source, status, set_at, removed_at, planned_removal_at, position_error_cm, sections(key), set_photos(id, file_key, width, height, sort)',
          )
          .eq('gym_id', gym.id)
          .in('status', ['active', 'archived']),
        sb
          .from('holds')
          .select(
            'id, set_id, key, kind, facet, pos_x, pos_y, pos_z, rot_deg, size_w_cm, size_h_cm, type, color_hex, color_name, on_volume_key, photo_polygon, photo_id, photo_outlines',
          )
          .eq('gym_id', gym.id),
        sb
          .from('problems')
          .select(PROBLEM_COLUMNS)
          .eq('gym_id', gym.id)
          .in('status', ['active', 'archived'])
          .eq('videos.status', 'published')
          .eq('videos.visibility', 'public'),
      ]);
      for (const r of [sets, holds, problems]) if (r.error) throw r.error;
      // 사진 순서 (photo_id → 세트 안 번호): 홀드 윤곽이 어느 사진 위인지
      const photoIndex = new Map<string, number>();
      const setRows: SetRow[] = (sets.data as unknown as DbSet[]).map((s) => {
        const ordered = [...s.set_photos].sort((a, b) => a.sort - b.sort);
        ordered.forEach((ph, i) => photoIndex.set(ph.id, i));
        const photos = ordered.map((ph) => ({ url: `${filesBase}/${ph.file_key}`, width: ph.width, height: ph.height }));
        return {
          id: s.id,
          sectionId: s.sections.key,
          setNo: s.set_no,
          source: s.source,
          status: s.status,
          setAt: s.set_at,
          removedAt: s.removed_at,
          plannedRemovalAt: s.planned_removal_at,
          positionErrorCm: s.position_error_cm,
          photo: photos[0] ?? null,
          photos,
        };
      });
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
          photoIndex: h.photo_id ? (photoIndex.get(h.photo_id) ?? 0) : undefined,
          // photo는 세트 안 사진 순서(sort)
          ...(h.photo_outlines?.length
            ? { otherOutlines: h.photo_outlines.map((o) => ({ photoIndex: o.photo, polygon: o.polygon })) }
            : {}),
        }));
      const problemRows = await toProblems(problems.data as unknown as DbProblem[]);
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
      return (data ?? []).map((n: { id: string; created_at: string; message: string }) => ({
        id: n.id,
        at: n.created_at,
        message: n.message,
      }));
    },

    async dismissLoginNotice(id) {
      await sb.from('login_notices').delete().eq('id', id);
    },

    async joinCodeRequired() {
      // 가입 코드 값은 서버에서만 확인. 켜져 있는지만 config에 공개로 둠
      const { data } = await sb
        .from('gyms')
        .select('config')
        .eq('id', gymId ?? '')
        .maybeSingle();
      return !!(data?.config as { join_code_enabled?: boolean } | undefined)?.join_code_enabled;
    },

    // 영상: 쓰기는 모두 서버 함수(videos)가 저장소 파일과 함께 처리. 읽기는 RLS로 공개 영상 + 내 영상
    async uploadsLeftToday() {
      const me = await myId();
      if (!me) return 0;
      const since = new Date(Date.now() - 86_400_000).toISOString();
      const { data } = await sb.from('videos').select('created_at').eq('uploader_id', me).eq('provider', 'upload').gte('created_at', since);
      return uploadsLeftToday((data ?? []).map((v: { created_at: string }) => v.created_at));
    },

    createVideoUpload: (input) => videoCall<UploadTicket>({ action: 'create', ...input }),
    resumeVideoUpload: (videoId) => videoCall<UploadTicket>({ action: 'resume', videoId }),
    putUploadPart: (target, body, onProgress, signal) => xhrPut(target.url, body, onProgress, signal),
    completeVideoUpload: async (videoId, parts) => thenRead(await videoCall<{ id: string }>({ action: 'complete', videoId, parts })),
    async cancelVideoUpload(videoId) {
      await videoCall({ action: 'cancel', videoId });
    },
    addInstagramVideo: async (link, meta) => thenRead(await videoCall<{ id: string }>({ action: 'instagram', link, ...meta })),

    async listProblemVideos(problemId) {
      const { data, error } = await sb.from('videos').select(VIDEO_COLUMNS).eq('problem_id', problemId).neq('status', 'uploading');
      if (error) throw error;
      return toVideos(data as DbVideo[]);
    },

    async listMyVideos() {
      const me = await myId();
      if (!me) return [];
      const { data, error } = await sb.from('videos').select(VIDEO_COLUMNS).eq('uploader_id', me).order('created_at', { ascending: false });
      if (error) throw error;
      return toVideos(data as DbVideo[]);
    },

    getVideo,
    updateVideo: async (id, meta) => thenRead(await videoCall<{ id: string }>({ action: 'update', videoId: id, ...meta })),
    async deleteVideo(id) {
      const r = await videoCall({ action: 'delete', videoId: id });
      if (!r.ok) throw new Error(r.message);
    },

    async setVideoLike(id, liked) {
      const me = await myId();
      if (!me) throw new Error('로그인이 필요해요');
      const { error } = liked
        ? await sb.from('video_likes').upsert({ video_id: id, user_id: me }, { onConflict: 'video_id,user_id', ignoreDuplicates: true })
        : await sb.from('video_likes').delete().eq('video_id', id).eq('user_id', me);
      if (error) throw new Error(error.message);
      const { data } = await sb.from('video_like_counts').select('likes').eq('video_id', id).maybeSingle();
      return { likeCount: (data as { likes: number } | null)?.likes ?? 0, likedByMe: liked };
    },

    // 유저 문제: 쓰기는 서버 함수(user-problems)만. 읽기는 RLS로 공개 문제 + 내 임시 저장
    async saveUserProblem(input) {
      return problemCall<SavedProblem>({ action: 'save', ...input });
    },
    async deleteUserProblem(id) {
      return problemCall<'deleted' | 'archived'>({ action: 'delete', id });
    },
    async listMyProblems() {
      const me = await myId();
      if (!me) return [];
      const [rows, locks] = await Promise.all([
        sb
          .from('problems')
          .select(PROBLEM_COLUMNS)
          .eq('kind', 'user')
          .eq('creator_id', me)
          .eq('videos.status', 'published')
          .eq('videos.visibility', 'public')
          .order('updated_at', { ascending: false }),
        sb.rpc('my_problem_video_counts'),
      ]);
      if (rows.error) throw rows.error;
      const lock = new Map(((locks.data ?? []) as { problem_id: string; videos: number }[]).map((l) => [l.problem_id, l.videos]));
      return (await toProblems(rows.data as unknown as DbProblem[])).map((p) => ({ ...p, lockVideos: lock.get(p.id) ?? 0 }));
    },

    // 신고: 넣기·처리는 서버 함수(reports)만 (자동 임시 숨김, 영상 파일 버킷 옮기기)
    reportContent: (input) => reportCall<{ hidden: boolean }>({ action: 'report', ...input }),
    async listReports() {
      const r = await reportCall<(Omit<ReportItem, 'preview'> & { preview: Record<string, unknown> })[]>({ action: 'list' });
      if (!r.ok) return r;
      return {
        ok: true,
        value: r.value.map((it) => ({ ...it, preview: { kind: it.targetType, ...it.preview } as ReportItem['preview'] })),
      };
    },
    resolveReport: (targetType: ReportTarget, targetId, decision) =>
      reportCall<'hidden' | 'dismissed'>({ action: 'resolve', targetType, targetId, decision }),

    async getProfile(nickname) {
      // RLS: 숨김·탈퇴한 프로필은 본인과 관리자만 읽힘
      const me = await myId();
      const { data } = await sb
        .from('profiles')
        .select('id, nickname, created_at, deleted_at, hidden_at, hidden_reason')
        .eq('nickname', nickname)
        .is('deleted_at', null)
        .maybeSingle();
      if (!data) return null;
      const mine = data.id === me;
      if (data.hidden_at && !mine) return null;
      return {
        userId: data.id,
        nickname: data.nickname,
        createdAt: data.created_at,
        hidden: !!data.hidden_at,
        hiddenReason: mine ? data.hidden_reason : null,
      };
    },

    // 회원·역할: RLS(gym_roles_admin)로 관리자 + 비밀번호 세션만 읽고 씀. 마지막 관리자는 DB가 막음
    async listMembers() {
      const gid = await currentGymId();
      const [profiles, roles] = await Promise.all([
        sb.from('profiles').select('id, nickname, created_at, hidden_at').is('deleted_at', null).order('nickname'),
        sb.from('gym_roles').select('user_id, role').eq('gym_id', gid),
      ]);
      if (profiles.error) throw profiles.error;
      const byUser = new Map<string, GymRole[]>();
      for (const r of (roles.data ?? []) as { user_id: string; role: GymRole }[])
        byUser.set(r.user_id, [...(byUser.get(r.user_id) ?? []), r.role]);
      return (profiles.data as { id: string; nickname: string; created_at: string; hidden_at: string | null }[]).map(
        (p): Member => ({
          userId: p.id,
          nickname: p.nickname,
          roles: byUser.get(p.id) ?? [],
          createdAt: p.created_at,
          hidden: !!p.hidden_at,
        }),
      );
    },
    async setMemberRole(userId, role, on) {
      const gid = await currentGymId();
      const { error } = on
        ? await sb
            .from('gym_roles')
            .upsert({ gym_id: gid, user_id: userId, role }, { onConflict: 'gym_id,user_id,role', ignoreDuplicates: true })
        : await sb.from('gym_roles').delete().eq('gym_id', gid).eq('user_id', userId).eq('role', role);
      if (error) throw new Error(error.message.includes('마지막 관리자') ? '마지막 관리자 역할은 뺄 수 없어요' : '권한이 없어요');
    },

    // 공식 문제 관리: 읽기는 RLS(세터·관리자는 숨김도 봄), 고치기는 서버 함수(official-problems)가 검사·이력
    async listOfficialProblems() {
      const gid = await currentGymId();
      const { data, error } = await sb
        .from('problems')
        .select(PROBLEM_COLUMNS)
        .eq('gym_id', gid)
        .eq('kind', 'official')
        .eq('videos.status', 'published')
        .eq('videos.visibility', 'public');
      if (error) throw error;
      return toProblems(data as unknown as DbProblem[]);
    },
    async saveOfficialProblem(input) {
      return call<AdminResultOf<{ changed: string[] }>>('official-problems', { action: 'save', ...input })
        .then((r): AdminResultOf<{ changed: string[] }> => (r.ok ? r : { ...r, errors: r.errors?.length ? r.errors : [r.message] }))
        .catch((e: unknown): AdminResultOf<{ changed: string[] }> => {
          const message = e instanceof Error ? e.message : '잠시 뒤 다시 해 주세요';
          return { ok: false, reason: 'server', message, errors: [message] };
        });
    },
    async listProblemChanges(problemId) {
      const { data } = await sb
        .from('problem_changes')
        .select('id, problem_id, changed_by, changes, created_at')
        .eq('problem_id', problemId)
        .order('id', { ascending: false });
      const rows = (data ?? []) as {
        id: number;
        problem_id: string;
        changed_by: string | null;
        changes: ProblemChanges;
        created_at: string;
      }[];
      const names = await namesOf(rows.map((r) => r.changed_by));
      return rows.map((r) => ({
        id: String(r.id),
        problemId: r.problem_id,
        changedBy: r.changed_by ? (names.get(r.changed_by) ?? null) : null,
        at: r.created_at,
        changes: r.changes,
      }));
    },
    async problemVideoTotal(problemId) {
      const { data } = await sb.rpc('staff_problem_video_count', { p_problem: problemId });
      return (data as number | null) ?? 0;
    },

    async uploadSetPhoto(blob, size, onProgress) {
      const r = await photoSetCall<{ fileKey: string; putUrl: string; contentType: string }>({
        action: 'upload',
        bytes: blob.size,
        width: size.width,
        height: size.height,
      });
      if (!r.ok) return r;
      try {
        await xhrPut(r.value.putUrl, blob, (sent) => onProgress?.(sent / blob.size), new AbortController().signal);
      } catch {
        return {
          ok: false,
          reason: 'server',
          message: '사진을 올리지 못했어요. 연결을 확인하고 다시 해 주세요',
          errors: ['사진을 올리지 못했어요'],
        };
      }
      return { ok: true, value: { fileKey: r.value.fileKey } };
    },
    photoSetSummary: (sectionKey) => photoSetCall({ action: 'summary', sectionKey }),
    publishPhotoSet: (payload) => photoSetCall({ action: 'publish', payload }),
    undoPhotoSet: (publishId) => photoSetCall({ action: 'undo', publishId }),
    listSetPublishes: () => photoSetCall({ action: 'history' }),

    async getAdminAlerts() {
      // RLS: 관리자 + 비밀번호 세션만 읽힘. 그 밖에는 빈 목록
      const { data } = await sb
        .from('admin_alerts')
        .select('id, kind, message, created_at')
        .is('resolved_at', null)
        .order('created_at', { ascending: false });
      return (data ?? []).map((a: { id: string; kind: 'storage' | 'instagram'; message: string; created_at: string }) => ({
        id: a.id,
        kind: a.kind,
        message: a.message,
        createdAt: a.created_at,
      }));
    },
  };
}

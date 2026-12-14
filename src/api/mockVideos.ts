// 목 백엔드의 영상 부분 (US-009~012). 서버 함수 supabase/functions/videos와 같은 규칙을 흉내 냄.
// 영상 행은 목 DB(localStorage), 파일은 IndexedDB(blobStore). 저장소 올리기는 속도를 흉내 내어 진행률이 보이게
import { blobStore } from './blobStore.ts';
import { storage } from './storage.ts';
import { VIDEO_RULES, descriptionError, durationError, shotDateError, sizeError, uploadParts, uploadsLeftToday } from '../domain/video.ts';
import { INSTAGRAM_MESSAGES, parseInstagramUrl, type InstagramKind } from '../domain/instagram.ts';
import { todayYmd } from '../domain/format.ts';
import type { Api, UploadTicket, VideoFailure, VideoMetaInput, VideoResultOf, VideoRow } from './types.ts';

export interface MockVideo {
  id: string;
  problemId: string;
  uploaderId: string;
  provider: 'upload' | 'instagram';
  result: VideoRow['result'];
  shotOn: string | null;
  description: string;
  visibility: VideoRow['visibility'];
  status: VideoRow['status'];
  hiddenReason: string | null;
  durationMs: number | null;
  bytes: number | null;
  fileKey: string | null;
  thumbKey: string | null;
  instagram: { kind: InstagramKind; code: string; author: string | null; gone: boolean } | null;
  likes: string[];
  createdAt: string;
}

interface Ctx {
  videos(): MockVideo[];
  save(videos: MockVideo[]): void;
  me(): { userId: string } | null;
  nicknameOf(userId: string): string;
  problemExists(problemId: string): Promise<boolean>;
}

/** 개발·시험용: 다음 조각 올리기를 끊기게 (값 = 끊을 횟수. 끊김·이어 올리기 확인) */
export const MOCK_FAIL_NEXT_PART = 'fb-mock-fail-next-part';
/** 흉내 내는 올리기 속도 (바이트/초) */
const BANDWIDTH = 6 * 1024 * 1024;

const fail = <T>(reason: VideoFailure, message: string): VideoResultOf<T> => ({ ok: false, reason, message });

// 올라오는 중인 조각 (서명 주소 → 받은 내용). 탭을 닫으면 사라짐 (실제 저장소의 미완성 조각처럼)
const pending = new Map<string, Map<number, Blob>>();

function metaError(meta: Omit<VideoMetaInput, 'consent'> & { consent?: boolean }, requireConsent: boolean): string | null {
  if (!meta.problemId) return '문제를 골라 주세요';
  if (meta.result !== 'send' && meta.result !== 'attempt') return '결과를 골라 주세요';
  if (meta.visibility !== 'public' && meta.visibility !== 'private') return '공개 범위를 골라 주세요';
  if (requireConsent && !meta.consent) return '영상에 나오는 사람의 동의를 확인해 주세요';
  return shotDateError(meta.shotOn, todayYmd()) ?? descriptionError(meta.description);
}

export function createMockVideoApi(
  ctx: Ctx,
): Pick<
  Api,
  | 'uploadsLeftToday'
  | 'createVideoUpload'
  | 'resumeVideoUpload'
  | 'putUploadPart'
  | 'completeVideoUpload'
  | 'cancelVideoUpload'
  | 'addInstagramVideo'
  | 'listProblemVideos'
  | 'listMyVideos'
  | 'getVideo'
  | 'updateVideo'
  | 'deleteVideo'
  | 'setVideoLike'
> {
  const usedToday = (userId: string) =>
    ctx
      .videos()
      .filter((v) => v.uploaderId === userId && v.provider === 'upload')
      .map((v) => v.createdAt);

  function ticketFor(v: MockVideo): UploadTicket {
    const plan = uploadParts(v.bytes ?? 0);
    if (!pending.has(v.id)) pending.set(v.id, new Map());
    return {
      videoId: v.id,
      multipart: plan.multipart,
      partBytes: VIDEO_RULES.partBytes,
      parts: plan.parts.map((p) => ({ url: `mock-upload:${v.id}/${p.partNumber}`, partNumber: p.partNumber })),
      thumb: { url: `mock-upload:${v.id}/thumb`, partNumber: 0 },
    };
  }

  async function toRow(v: MockVideo, me: string | null): Promise<VideoRow> {
    const ig = v.instagram;
    return {
      id: v.id,
      problemId: v.problemId,
      uploaderId: v.uploaderId,
      uploaderNickname: ctx.nicknameOf(v.uploaderId),
      provider: v.provider,
      result: v.result,
      shotOn: v.shotOn,
      description: v.description,
      visibility: v.visibility,
      status: v.status,
      hiddenReason: v.uploaderId === me ? v.hiddenReason : null,
      durationMs: v.durationMs,
      bytes: v.bytes,
      videoUrl: v.status === 'published' ? await blobStore.url(v.fileKey) : null,
      thumbUrl: await blobStore.url(v.thumbKey),
      instagram: ig ? { ...ig, url: `https://www.instagram.com/${ig.kind}/${ig.code}/` } : null,
      likeCount: v.likes.length,
      likedByMe: !!me && v.likes.includes(me),
      createdAt: v.createdAt,
    };
  }

  const visible = (v: MockVideo, me: string | null) => (v.status === 'published' && v.visibility === 'public') || v.uploaderId === me;

  function update(id: string, fn: (v: MockVideo) => void) {
    const all = ctx.videos();
    const v = all.find((x) => x.id === id);
    if (!v) return null;
    fn(v);
    ctx.save(all);
    return v;
  }

  async function removeFiles(v: MockVideo) {
    pending.delete(v.id);
    await Promise.all([v.fileKey && blobStore.delete(v.fileKey), v.thumbKey && blobStore.delete(v.thumbKey)]);
  }

  return {
    async uploadsLeftToday() {
      const me = ctx.me();
      return me ? uploadsLeftToday(usedToday(me.userId)) : 0;
    },

    async createVideoUpload(input) {
      const me = ctx.me();
      if (!me) return fail('login', '로그인이 필요해요');
      if (uploadsLeftToday(usedToday(me.userId)) <= 0) {
        return fail('daily_limit', `영상은 하루 ${VIDEO_RULES.dailyLimit}개까지 올릴 수 있어요. 내일 다시 올려 주세요`);
      }
      const bad = metaError(input, true) ?? sizeError(input.bytes) ?? durationError(input.durationMs / 1000);
      if (bad) return fail(input.bytes > VIDEO_RULES.maxBytes ? 'too_big' : 'invalid', bad);
      if (input.thumbBytes > VIDEO_RULES.thumbMaxBytes) return fail('invalid', '썸네일이 너무 커요');
      if (!(await ctx.problemExists(input.problemId))) return fail('not_found', '문제를 찾을 수 없어요');
      const id = crypto.randomUUID();
      const v: MockVideo = {
        id,
        problemId: input.problemId,
        uploaderId: me.userId,
        provider: 'upload',
        result: input.result,
        shotOn: input.shotOn,
        description: input.description.trim(),
        visibility: input.visibility,
        status: 'uploading',
        hiddenReason: null,
        durationMs: Math.round(input.durationMs),
        bytes: input.bytes,
        fileKey: `v/${crypto.randomUUID()}.mp4`,
        thumbKey: `t/${crypto.randomUUID()}.webp`,
        instagram: null,
        likes: [],
        createdAt: new Date().toISOString(),
      };
      ctx.save([...ctx.videos(), v]);
      return { ok: true, value: ticketFor(v) };
    },

    async resumeVideoUpload(videoId) {
      const me = ctx.me();
      const v = ctx.videos().find((x) => x.id === videoId);
      if (!me || !v || v.uploaderId !== me.userId) return fail('not_found', '올리던 영상을 찾을 수 없어요');
      if (v.status !== 'uploading') return fail('invalid', '이미 끝난 올리기예요');
      return { ok: true, value: ticketFor(v) };
    },

    putUploadPart(target, body, onProgress, signal) {
      return new Promise((resolve, reject) => {
        const m = /^mock-upload:([^/]+)\/(thumb|\d+)$/.exec(target.url);
        const parts = m && pending.get(m[1]);
        if (!m || !parts) return reject(new TypeError('올리기 주소가 맞지 않아요'));
        // 남은 실패 횟수 (값이 n이면 다음 n번의 영상 조각 올리기가 중간에 끊김)
        const left = Number(storage.get(MOCK_FAIL_NEXT_PART) ?? 0);
        const failOnce = left > 0 && m[2] !== 'thumb';
        if (failOnce) {
          if (left > 1) storage.set(MOCK_FAIL_NEXT_PART, String(left - 1));
          else storage.remove(MOCK_FAIL_NEXT_PART);
        }
        const total = body.size;
        const start = performance.now();
        const minMs = 250;
        const timer = setInterval(() => {
          const sent = Math.min(total, ((performance.now() - start) / 1000) * BANDWIDTH);
          const done = sent >= total && performance.now() - start >= minMs;
          if (failOnce && sent >= total / 2) {
            clearInterval(timer);
            return reject(new TypeError('Failed to fetch'));
          }
          onProgress(Math.floor(done ? total : Math.min(sent, total - 1)));
          if (done) {
            clearInterval(timer);
            parts.set(m[2] === 'thumb' ? 0 : Number(m[2]), body);
            resolve(`"mock-${m[2]}-${total}"`);
          }
        }, 50);
        signal.addEventListener('abort', () => {
          clearInterval(timer);
          reject(new DOMException('멈춤', 'AbortError'));
        });
      });
    },

    async completeVideoUpload(videoId, done) {
      const me = ctx.me();
      const v = ctx.videos().find((x) => x.id === videoId);
      if (!me || !v || v.uploaderId !== me.userId) return fail('not_found', '올리던 영상을 찾을 수 없어요');
      const parts = pending.get(videoId);
      const plan = uploadParts(v.bytes ?? 0);
      if (!parts || !parts.has(0) || plan.parts.some((p) => !parts.has(p.partNumber))) return fail('invalid', '아직 다 올라가지 않았어요');
      if (done.length !== plan.parts.length) return fail('invalid', '조각 수가 맞지 않아요');
      // 실제 크기 확인 (complete-upload와 같음)
      const video = new Blob(
        plan.parts.map((p) => parts.get(p.partNumber)!),
        { type: 'video/mp4' },
      );
      if (video.size !== v.bytes) return fail('invalid', '올라간 크기가 처음 알린 크기와 달라요');
      await blobStore.put(v.fileKey!, video);
      await blobStore.put(v.thumbKey!, parts.get(0)!);
      pending.delete(videoId);
      const saved = update(videoId, (x) => (x.status = 'published'))!;
      return { ok: true, value: await toRow(saved, me.userId) };
    },

    async cancelVideoUpload(videoId) {
      const me = ctx.me();
      const all = ctx.videos();
      const v = all.find((x) => x.id === videoId);
      if (!me || !v || v.uploaderId !== me.userId || v.status !== 'uploading') return;
      await removeFiles(v);
      ctx.save(all.filter((x) => x.id !== videoId));
    },

    async addInstagramVideo(link, meta) {
      const me = ctx.me();
      if (!me) return fail('login', '로그인이 필요해요');
      const parsed = parseInstagramUrl(link);
      if (!parsed) return fail('unsupported_link', INSTAGRAM_MESSAGES.unsupported);
      const bad = metaError(meta, true);
      if (bad) return fail('invalid', bad);
      if (!(await ctx.problemExists(meta.problemId))) return fail('not_found', '문제를 찾을 수 없어요');
      // 시연 모드는 Meta에 묻지 못함: 코드가 'private'로 시작하면 비공개 게시물로 흉내
      if (/^private/i.test(parsed.code)) return fail('not_public', INSTAGRAM_MESSAGES.notPublic);
      const v: MockVideo = {
        id: crypto.randomUUID(),
        problemId: meta.problemId,
        uploaderId: me.userId,
        provider: 'instagram',
        result: meta.result,
        shotOn: meta.shotOn,
        description: meta.description.trim(),
        visibility: meta.visibility,
        status: 'published',
        hiddenReason: null,
        durationMs: null,
        bytes: null,
        fileKey: null,
        thumbKey: null,
        instagram: { kind: parsed.kind, code: parsed.code, author: null, gone: false },
        likes: [],
        createdAt: new Date().toISOString(),
      };
      ctx.save([...ctx.videos(), v]);
      return { ok: true, value: await toRow(v, me.userId) };
    },

    async listProblemVideos(problemId) {
      const me = ctx.me()?.userId ?? null;
      const list = ctx.videos().filter((v) => v.problemId === problemId && v.status !== 'uploading' && visible(v, me));
      return Promise.all(list.map((v) => toRow(v, me)));
    },

    async listMyVideos() {
      const me = ctx.me()?.userId;
      if (!me) return [];
      const list = ctx
        .videos()
        .filter((v) => v.uploaderId === me)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return Promise.all(list.map((v) => toRow(v, me)));
    },

    async getVideo(id) {
      const me = ctx.me()?.userId ?? null;
      const v = ctx.videos().find((x) => x.id === id);
      return v && visible(v, me) ? toRow(v, me) : null;
    },

    async updateVideo(id, meta) {
      const me = ctx.me();
      const v = ctx.videos().find((x) => x.id === id);
      if (!me || !v || v.uploaderId !== me.userId) return fail('not_found', '내 영상만 고칠 수 있어요');
      if (v.status === 'hidden') return fail('invalid', '숨김된 영상은 고칠 수 없어요');
      const bad = metaError(meta, false);
      if (bad) return fail('invalid', bad);
      if (!(await ctx.problemExists(meta.problemId))) return fail('not_found', '문제를 찾을 수 없어요');
      const saved = update(id, (x) => {
        x.problemId = meta.problemId;
        x.result = meta.result;
        x.shotOn = meta.shotOn;
        x.description = meta.description.trim();
        x.visibility = meta.visibility;
      })!;
      return { ok: true, value: await toRow(saved, me.userId) };
    },

    async deleteVideo(id) {
      const me = ctx.me();
      const all = ctx.videos();
      const v = all.find((x) => x.id === id);
      if (!me || !v || v.uploaderId !== me.userId) throw new Error('내 영상만 지울 수 있어요');
      await removeFiles(v);
      ctx.save(all.filter((x) => x.id !== id));
    },

    async setVideoLike(id, liked) {
      const me = ctx.me();
      if (!me) throw new Error('로그인이 필요해요');
      const saved = update(id, (v) => {
        v.likes = v.likes.filter((u) => u !== me.userId);
        if (liked) v.likes.push(me.userId);
      });
      if (!saved) throw new Error('영상을 찾을 수 없어요');
      return { likeCount: saved.likes.length, likedByMe: liked };
    },
  };
}

/** 문제별 게시된 공개 영상 수 (문제 목록의 영상 수) */
export function mockVideoCounts(videos: MockVideo[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const v of videos) {
    if (v.status === 'published' && v.visibility === 'public') out.set(v.problemId, (out.get(v.problemId) ?? 0) + 1);
  }
  return out;
}

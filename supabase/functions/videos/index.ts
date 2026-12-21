// 영상 서버 함수 (PRD US-009~012, 7.4절). 영상 행과 저장소(R2) 파일은 여기서만 만들고 고치고 지움
//  create    로그인·하루 한도·크기 확인 → files·videos 행 → 서명 주소 (10분, 10MB 넘으면 조각별)
//  resume    올리던 영상의 서명 주소를 새로 (만료·끊김 뒤 이어 올리기)
//  complete  조각 묶기 → 실제 크기 확인 → "게시됨"
//  cancel    올리다 그만둠: 조각·파일·행 지움
//  update    올린 사람: 문제·결과·촬영일·설명·공개 범위 (공개 범위가 바뀌면 파일을 버킷끼리 옮김)
//  delete    올린 사람: 저장소 파일과 행 지움
//  urls      나만 보기 영상의 짧게 유효한 GET 주소 (올린 사람만)
//  instagram 인스타그램 링크: Meta oEmbed로 공개 게시물인지 확인 뒤 저장
import { admin, cors, json, requestUser } from '../_shared/http.ts';
import { storage, type Bucket } from '../_shared/r2.ts';
import { VIDEO_RULES, descriptionError, durationError, kstDay, shotDateError, sizeError, uploadParts } from '../_shared/video.ts';
import { INSTAGRAM_MESSAGES, parseInstagramUrl } from '../_shared/instagram.ts';
import { checkInstagram } from '../_shared/oembed.ts';

type Meta = {
  problemId?: string;
  result?: string;
  shotOn?: string | null;
  description?: string;
  visibility?: string;
  consent?: boolean;
};

type Body = Meta & {
  action?: string;
  videoId?: string;
  videoIds?: string[];
  bytes?: number;
  thumbBytes?: number;
  durationMs?: number;
  width?: number;
  height?: number;
  contentType?: string;
  thumbType?: string;
  parts?: { partNumber: number; etag: string }[];
  link?: string;
};

const fail = (reason: string, message: string, status = 400) => json({ ok: false, reason, message }, status);
const bucketOf = (visibility: string): Bucket => (visibility === 'public' ? 'public' : 'private');
/** 지금 파일이 있는 버킷: 신고로 숨긴 영상은 공개 범위와 상관없이 비공개 버킷 (reports 함수가 옮김) */
const fileBucket = (v: { visibility: string; status: string }): Bucket => (v.status === 'hidden' ? 'private' : bucketOf(v.visibility));
const todayKst = () => kstDay(Date.now());
/** 한국 시간 오늘 0시 (UTC ISO) */
const kstMidnight = () => new Date(Date.parse(`${todayKst()}T00:00:00+09:00`)).toISOString();

function metaError(m: Meta, requireConsent: boolean): string | null {
  if (!m.problemId) return '문제를 골라 주세요';
  if (m.result !== 'send' && m.result !== 'attempt') return '결과를 골라 주세요';
  if (m.visibility !== 'public' && m.visibility !== 'private') return '공개 범위를 골라 주세요';
  if (requireConsent && m.consent !== true) return '영상에 나오는 사람의 동의를 확인해 주세요';
  return shotDateError(m.shotOn ?? null, todayKst()) ?? descriptionError(m.description ?? '');
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const who = await requestUser(req);
  if (!who) return fail('login', '로그인이 필요해요', 401);
  const body = (await req.json().catch(() => ({}))) as Body;
  const db = admin();
  const userId = who.user.id;

  const { data: profile } = await db.from('profiles').select('deleted_at').eq('id', userId).maybeSingle();
  if (!profile || profile.deleted_at) return fail('login', '로그인이 필요해요', 401);

  /** 활성 문제 (gym_id 함께) */
  async function activeProblem(id: string) {
    const { data } = await db.from('problems').select('id, gym_id, status').eq('id', id).maybeSingle();
    return data && data.status === 'active' ? (data as { id: string; gym_id: string }) : null;
  }

  /** 내 영상 */
  async function myVideo(id: string | undefined) {
    if (!id) return null;
    const { data } = await db.from('videos').select('*').eq('id', id).maybeSingle();
    return data && data.uploader_id === userId ? data : null;
  }

  async function ticketFor(v: {
    id: string;
    file_key: string;
    thumb_key: string;
    visibility: string;
    bytes: number;
    upload_id: string | null;
  }) {
    const b = bucketOf(v.visibility);
    const exp = VIDEO_RULES.signedUrlSec;
    const plan = uploadParts(v.bytes);
    const parts = v.upload_id
      ? await Promise.all(
          plan.parts.map(async (p) => ({
            partNumber: p.partNumber,
            url: await storage.partUrl(b, v.file_key, v.upload_id!, p.partNumber, exp),
          })),
        )
      : [{ partNumber: 1, url: await storage.putUrl(b, v.file_key, exp) }];
    return {
      videoId: v.id,
      multipart: !!v.upload_id,
      partBytes: VIDEO_RULES.partBytes,
      parts,
      thumb: { partNumber: 0, url: await storage.putUrl(b, v.thumb_key, exp) },
    };
  }

  async function removeVideo(v: {
    id: string;
    file_key: string | null;
    thumb_key: string | null;
    visibility: string;
    upload_id: string | null;
  }) {
    const b = bucketOf(v.visibility);
    if (v.upload_id && v.file_key) await storage.abortMultipart(b, v.file_key, v.upload_id).catch(() => {});
    for (const key of [v.file_key, v.thumb_key]) {
      // 숨김으로 비공개 버킷에 옮겨졌을 수도 있으니 두 버킷 모두
      if (key) await Promise.all([storage.remove('public', key), storage.remove('private', key)]);
    }
    await db.from('videos').delete().eq('id', v.id);
    const keys = [v.file_key, v.thumb_key].filter(Boolean) as string[];
    if (keys.length) await db.from('files').delete().in('key', keys);
  }

  switch (body.action) {
    case 'create': {
      const bytes = Number(body.bytes);
      const thumbBytes = Number(body.thumbBytes);
      const bad = metaError(body, true) ?? sizeError(bytes) ?? durationError(Number(body.durationMs) / 1000);
      if (bad) return fail(bytes > VIDEO_RULES.maxBytes ? 'too_big' : 'invalid', bad);
      if (!(bytes > 0) || !(thumbBytes > 0) || thumbBytes > VIDEO_RULES.thumbMaxBytes) return fail('invalid', '파일 크기가 맞지 않아요');
      const problem = await activeProblem(body.problemId!);
      if (!problem) return fail('not_found', '문제를 찾을 수 없어요', 404);
      const { count } = await db
        .from('videos')
        .select('id', { count: 'exact', head: true })
        .eq('uploader_id', userId)
        .eq('provider', 'upload')
        .gte('created_at', kstMidnight());
      if ((count ?? 0) >= VIDEO_RULES.dailyLimit) {
        return fail('daily_limit', `영상은 하루 ${VIDEO_RULES.dailyLimit}개까지 올릴 수 있어요. 내일 다시 올려 주세요`, 429);
      }
      const bucket = bucketOf(body.visibility!);
      const fileKey = `v/${crypto.randomUUID()}.mp4`;
      const thumbKey = `t/${crypto.randomUUID()}.${body.thumbType === 'image/jpeg' ? 'jpg' : 'webp'}`;
      const multipart = uploadParts(bytes).multipart;
      const uploadId = multipart ? await storage.createMultipart(bucket, fileKey, 'video/mp4') : null;
      const { error: fe } = await db.from('files').insert([
        { key: fileKey, gym_id: problem.gym_id, bucket, bytes, kind: 'video', owner_id: userId },
        { key: thumbKey, gym_id: problem.gym_id, bucket, bytes: thumbBytes, kind: 'thumb', owner_id: userId },
      ]);
      if (fe) return fail('server', fe.message, 500);
      const { data: v, error } = await db
        .from('videos')
        .insert({
          gym_id: problem.gym_id,
          problem_id: problem.id,
          uploader_id: userId,
          provider: 'upload',
          file_key: fileKey,
          thumb_key: thumbKey,
          bytes,
          duration_ms: Math.round(Number(body.durationMs)),
          width: Math.round(Number(body.width)) || null,
          height: Math.round(Number(body.height)) || null,
          result: body.result,
          shot_on: body.shotOn || null,
          description: (body.description ?? '').trim(),
          visibility: body.visibility,
          status: 'uploading',
          upload_id: uploadId,
        })
        .select('id, file_key, thumb_key, visibility, bytes, upload_id')
        .single();
      if (error) return fail('server', error.message, 500);
      return json({ ok: true, value: await ticketFor(v) });
    }

    case 'resume': {
      const v = await myVideo(body.videoId);
      if (!v) return fail('not_found', '올리던 영상을 찾을 수 없어요', 404);
      if (v.status !== 'uploading') return fail('invalid', '이미 끝난 올리기예요');
      return json({ ok: true, value: await ticketFor(v) });
    }

    case 'complete': {
      const v = await myVideo(body.videoId);
      if (!v) return fail('not_found', '올리던 영상을 찾을 수 없어요', 404);
      if (v.status !== 'uploading') return fail('invalid', '이미 끝난 올리기예요');
      const b = bucketOf(v.visibility);
      const plan = uploadParts(v.bytes);
      if (v.upload_id) {
        const parts = (body.parts ?? []).filter((p) => Number.isInteger(p.partNumber) && typeof p.etag === 'string');
        if (parts.length !== plan.parts.length) return fail('invalid', '조각 수가 맞지 않아요');
        await storage.completeMultipart(
          b,
          v.file_key,
          v.upload_id,
          parts.sort((x, y) => x.partNumber - y.partNumber),
        );
      }
      // 실제 크기 확인: 알린 크기와 다르거나 30MB를 넘으면 지움
      const [size, thumbSize] = await Promise.all([storage.size(b, v.file_key), storage.size(b, v.thumb_key)]);
      if (size == null || thumbSize == null) return fail('invalid', '아직 다 올라가지 않았어요');
      if (size !== v.bytes || size > VIDEO_RULES.maxBytes || thumbSize > VIDEO_RULES.thumbMaxBytes) {
        await removeVideo(v);
        return fail('invalid', '올라간 파일 크기가 맞지 않아 지웠어요. 다시 올려 주세요');
      }
      await db.from('files').update({ bytes: thumbSize }).eq('key', v.thumb_key);
      const { error } = await db.from('videos').update({ status: 'published', upload_id: null }).eq('id', v.id);
      if (error) return fail('server', error.message, 500);
      return json({ ok: true, value: { id: v.id } });
    }

    case 'cancel': {
      const v = await myVideo(body.videoId);
      if (v && v.status === 'uploading') await removeVideo(v);
      return json({ ok: true });
    }

    case 'update': {
      const v = await myVideo(body.videoId);
      if (!v) return fail('not_found', '내 영상만 고칠 수 있어요', 404);
      if (v.status === 'hidden') return fail('invalid', '숨김된 영상은 고칠 수 없어요');
      if (v.status !== 'published') return fail('invalid', '다 올라간 뒤에 고칠 수 있어요');
      const bad = metaError(body, false);
      if (bad) return fail('invalid', bad);
      const problem = await activeProblem(body.problemId!);
      if (!problem) return fail('not_found', '문제를 찾을 수 없어요', 404);
      if (v.provider === 'upload' && v.visibility !== body.visibility) {
        const from = bucketOf(v.visibility);
        const to = bucketOf(body.visibility!);
        for (const key of [v.file_key, v.thumb_key]) if (key) await storage.move(from, to, key);
        await db.from('files').update({ bucket: to }).in('key', [v.file_key, v.thumb_key].filter(Boolean));
      }
      const { error } = await db
        .from('videos')
        .update({
          problem_id: problem.id,
          result: body.result,
          shot_on: body.shotOn || null,
          description: (body.description ?? '').trim(),
          visibility: body.visibility,
        })
        .eq('id', v.id);
      if (error) return fail('server', error.message, 500);
      return json({ ok: true, value: { id: v.id } });
    }

    case 'delete': {
      const v = await myVideo(body.videoId);
      if (!v) return fail('not_found', '내 영상만 지울 수 있어요', 404);
      await removeVideo(v);
      return json({ ok: true });
    }

    case 'urls': {
      const ids = (body.videoIds ?? []).slice(0, 50);
      if (!ids.length) return json({ ok: true, value: {} });
      const { data } = await db.from('videos').select('id, uploader_id, visibility, file_key, thumb_key, status').in('id', ids);
      const out: Record<string, { videoUrl: string | null; thumbUrl: string | null }> = {};
      for (const v of data ?? []) {
        if (v.uploader_id !== userId) continue;
        const b = fileBucket(v);
        // 영상 길이(최대 2분)보다 넉넉하게 1시간
        out[v.id] = {
          videoUrl: v.file_key && v.status === 'published' ? await storage.getUrl(b, v.file_key, 3600) : null,
          thumbUrl: v.thumb_key ? await storage.getUrl(b, v.thumb_key, 3600) : null,
        };
      }
      return json({ ok: true, value: out });
    }

    case 'instagram': {
      const link = parseInstagramUrl(body.link ?? '');
      if (!link) return fail('unsupported_link', INSTAGRAM_MESSAGES.unsupported);
      const bad = metaError(body, true);
      if (bad) return fail('invalid', bad);
      const problem = await activeProblem(body.problemId!);
      if (!problem) return fail('not_found', '문제를 찾을 수 없어요', 404);
      const check = await checkInstagram(link.url);
      if (check.status === 'error') return fail('server', '인스타그램에 확인하지 못했어요. 잠시 뒤 다시 해 주세요', 502);
      if (check.status === 'gone') return fail('not_public', INSTAGRAM_MESSAGES.notPublic);
      const { data: v, error } = await db
        .from('videos')
        .insert({
          gym_id: problem.gym_id,
          problem_id: problem.id,
          uploader_id: userId,
          provider: 'instagram',
          instagram_code: link.code,
          instagram_kind: link.kind,
          instagram_author: check.author,
          instagram_thumb_url: check.thumbnailUrl,
          instagram_checked_at: new Date().toISOString(),
          result: body.result,
          shot_on: body.shotOn || null,
          description: (body.description ?? '').trim(),
          visibility: body.visibility,
          status: 'published',
        })
        .select('id')
        .single();
      if (error) return fail('server', error.message, 500);
      return json({ ok: true, value: { id: v.id } });
    }
  }
  return fail('invalid', '모르는 작업이에요');
});

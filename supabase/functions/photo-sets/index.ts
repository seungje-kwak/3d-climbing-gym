// 사진 세팅 등록 서버 함수 (PRD US-019~023, 7.3절). 세터·관리자 + 비밀번호 세션만 (7.5절)
//  upload   줄인 사진 한 장을 비공개 버킷에 올릴 서명 주소 (10분). 공개하지 않고 7일 지난 사진은 이때 몇 장씩 지움
//  summary  공개 요약에 쓸 지금 세트의 문제 수 (보관될 공식·유저 문제)와 다음 세트 번호
//  publish  섹션·면 위치·문제 규칙을 다시 검사 → 사진을 공개 버킷으로 → 한 트랜잭션(publish_photo_set)
//  undo     공개 뒤 24시간 안, 새 세트에 영상·유저 문제가 없으면 되돌림 (undo_photo_set) → 사진 파일 지움
//  history  최근 공개 기록과 되돌릴 수 있는지
import { admin, cors, gymBySlug, hasGymRole, json, requestUser } from '../_shared/http.ts';
import { storage } from '../_shared/r2.ts';
import {
  PHOTO_SET_RULES,
  photoSetSlug,
  problemMainType,
  problemNames,
  publishSummary,
  sortProblems,
  undoBlockReason,
  validatePublish,
  type PublishPayload,
  type SectionInfo,
} from '../_shared/photoSet.ts';
import wallFacets from '../_shared/wallFacets.json' with { type: 'json' };

type Body = {
  action?: string;
  bytes?: number;
  width?: number;
  height?: number;
  sectionKey?: string;
  payload?: PublishPayload;
  publishId?: string;
};

const SECTIONS = wallFacets as unknown as Record<string, SectionInfo>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PHOTO_KEY = /^sp\/[0-9a-f-]{36}\.webp$/;

const fail = (reason: string, message: string, status = 400, errors?: string[]) =>
  json({ ok: false, reason, message, errors: errors ?? [message] }, status);

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const who = await requestUser(req);
  if (!who) return fail('login', '로그인이 필요해요', 401);
  const body = (await req.json().catch(() => ({}))) as Body;
  const db = admin();
  const gym = await gymBySlug(db);
  if (!gym) return fail('server', '암장 정보를 찾지 못했어요', 500);
  if (!(await hasGymRole(db, gym.id, who, ['setter', 'admin']))) return fail('forbidden', '권한이 없어요', 403);
  const userId = who.user.id;

  const sectionRow = async (key: unknown) => {
    if (typeof key !== 'string' || !SECTIONS[key]) return null;
    const { data } = await db.from('sections').select('id, key, name').eq('gym_id', gym.id).eq('key', key).maybeSingle();
    return data as { id: string; key: string; name: string } | null;
  };

  const nextSetNo = async (sectionId: string) => {
    const { data } = await db.from('sets').select('set_no').eq('section_id', sectionId).order('set_no', { ascending: false }).limit(1);
    return ((data ?? [])[0]?.set_no ?? 0) + 1;
  };

  switch (body.action) {
    case 'upload': {
      const bytes = Math.round(Number(body.bytes));
      const long = Math.max(Number(body.width) || 0, Number(body.height) || 0);
      if (!(bytes > 0) || bytes > PHOTO_SET_RULES.maxPhotoBytes) return fail('too_big', '사진 파일이 너무 커요. 다시 골라 주세요');
      if (!(long > 0) || long > PHOTO_SET_RULES.photoLongSide)
        return fail('invalid', `사진은 긴 변 ${PHOTO_SET_RULES.photoLongSide}px까지예요`);

      // 공개하지 않고 둔 사진 정리 (몇 장씩)
      const { data: stale } = await db.rpc('stale_set_photo_files');
      for (const row of ((stale ?? []) as { key: string }[]).slice(0, 10)) {
        await storage.remove('private', row.key).catch(() => {});
        await db.from('files').delete().eq('key', row.key);
      }

      const fileKey = `sp/${crypto.randomUUID()}.webp`;
      const { error } = await db
        .from('files')
        .insert({ key: fileKey, gym_id: gym.id, bucket: 'private', bytes, kind: 'set_photo', owner_id: userId });
      if (error) return fail('server', '사진 자리를 만들지 못했어요', 500);
      const putUrl = await storage.putUrl('private', fileKey, 600);
      return json({ ok: true, value: { fileKey, putUrl, contentType: 'image/webp' } });
    }

    case 'summary': {
      const sec = await sectionRow(body.sectionKey);
      if (!sec) return fail('not_found', '섹션을 찾지 못했어요', 404);
      const { data: active } = await db.from('sets').select('id').eq('section_id', sec.id).eq('status', 'active').maybeSingle();
      const { data: probs } = active
        ? await db.from('problems').select('kind, status').eq('set_id', active.id)
        : { data: [] as { kind: string; status: string }[] };
      const rows = (probs ?? []) as { kind: string; status: string }[];
      const s = publishSummary(
        { problems: [], holds: [] },
        { official: rows.filter((r) => r.kind === 'official'), user: rows.filter((r) => r.kind === 'user') },
      );
      return json({
        ok: true,
        value: { setNo: await nextSetNo(sec.id), archivedOfficial: s.archivedOfficial, archivedUser: s.archivedUser },
      });
    }

    case 'publish': {
      const payload = body.payload;
      if (!payload || typeof payload !== 'object') return fail('invalid', '공개할 내용이 없어요');
      const sec = await sectionRow(payload.sectionKey);
      const info = sec ? SECTIONS[sec.key] : null;
      const errors = validatePublish(payload, info);
      if (errors.length) return fail('invalid', errors[0], 400, errors);

      // 사진: 이 암장에서 올린, 아직 어느 세트에도 안 붙은 비공개 사진이어야 함
      const keys = payload.photos.map((p) => p.fileKey);
      if (keys.some((k) => !PHOTO_KEY.test(k))) return fail('invalid', '사진 파일이 올바르지 않아요');
      const { data: files } = await db.from('files').select('key, bucket, kind, gym_id').in('key', keys);
      const okFiles = (files ?? []).filter(
        (f: { bucket: string; kind: string; gym_id: string }) => f.bucket === 'private' && f.kind === 'set_photo' && f.gym_id === gym.id,
      );
      if (okFiles.length !== new Set(keys).size) return fail('invalid', '올리지 않았거나 이미 쓴 사진이 섞여 있어요');
      for (const k of keys) {
        const size = await storage.size('private', k);
        if (size == null) return fail('invalid', '사진이 다 올라가지 않았어요. 다시 올려 주세요');
        if (size > PHOTO_SET_RULES.maxPhotoBytes) return fail('too_big', '사진 파일이 너무 커요');
        await db.from('files').update({ bytes: size }).eq('key', k);
      }

      const setNo = await nextSetNo(sec!.id);
      const sorted = sortProblems(payload.problems);
      const names = problemNames(sorted, info!.label);
      const problems = sorted.map((p, i) => ({
        slug: photoSetSlug(sec!.key, setNo, i + 1),
        name: names[i],
        gradeId: p.gradeId,
        setterName: p.setterName.trim(),
        styleTags: p.styleTags,
        footRule: p.footRule,
        plannedRemovalAt: p.plannedRemovalAt ?? payload.plannedRemovalAt,
        mainHoldType: problemMainType(p, payload.holds),
        holds: p.holds,
      }));

      // 사진을 먼저 공개 버킷으로 (실패하면 되돌려 놓음): 세트가 공개됐는데 사진이 안 보이는 일이 없게
      const moved: string[] = [];
      try {
        for (const k of keys) {
          await storage.move('private', 'public', k);
          moved.push(k);
        }
      } catch {
        for (const k of moved) await storage.move('public', 'private', k).catch(() => {});
        return fail('server', '사진을 옮기지 못했어요. 잠시 뒤 다시 해 주세요', 500);
      }

      const { data, error } = await db.rpc('publish_photo_set', {
        p_section: sec!.id,
        p_user: userId,
        p: {
          setNo,
          setAt: payload.setAt,
          plannedRemovalAt: payload.plannedRemovalAt,
          positionErrorCm: payload.positionErrorCm,
          photos: payload.photos,
          holds: payload.holds,
          problems,
          detections: payload.detections,
          summary: { newProblems: problems.length, newHolds: payload.holds.length, photos: payload.photos.length },
        },
      });
      if (error) {
        for (const k of moved) await storage.move('public', 'private', k).catch(() => {});
        if (error.hint === 'stale') return fail('stale', error.message, 409);
        return fail('server', '공개하지 못했어요. 잠시 뒤 다시 해 주세요', 500);
      }
      await db.from('files').update({ bucket: 'public' }).in('key', keys);
      return json({ ok: true, value: data });
    }

    case 'undo': {
      if (!body.publishId || !UUID.test(body.publishId)) return fail('not_found', '되돌릴 공개를 찾지 못했어요', 404);
      const { data: pub } = await db.from('set_publishes').select('id, gym_id').eq('id', body.publishId).maybeSingle();
      if (!pub || pub.gym_id !== gym.id) return fail('not_found', '되돌릴 공개를 찾지 못했어요', 404);
      const { data, error } = await db.rpc('undo_photo_set', { p_publish: pub.id, p_user: userId });
      if (error) {
        const known = ['not_found', 'too_late', 'superseded', 'has_videos', 'has_user_problems'];
        return known.includes(error.hint ?? '') ? fail(error.hint!, error.message, 409) : fail('server', '되돌리지 못했어요', 500);
      }
      const fileKeys = ((data as { fileKeys?: string[] }).fileKeys ?? []).filter((k) => PHOTO_KEY.test(k));
      for (const k of fileKeys) await storage.remove('public', k).catch(() => {});
      if (fileKeys.length) await db.from('files').delete().in('key', fileKeys);
      return json({ ok: true, value: { undone: true } });
    }

    case 'history': {
      const { data: rows } = await db
        .from('set_publishes')
        .select('id, section_id, new_set_id, new_set_no, summary, published_at, undone_at, sections(key, name)')
        .eq('gym_id', gym.id)
        .order('published_at', { ascending: false })
        .limit(20);
      const list = (rows ?? []) as unknown as {
        id: string;
        new_set_id: string | null;
        new_set_no: number;
        summary: Record<string, number>;
        published_at: string;
        undone_at: string | null;
        sections: { key: string; name: string };
      }[];
      const now = Date.now();
      const out = [];
      for (const r of list) {
        let undoBlocked: string | null = r.undone_at ? '이미 되돌렸어요' : null;
        if (!undoBlocked && r.new_set_id) {
          const { data: active } = await db.from('sets').select('status').eq('id', r.new_set_id).maybeSingle();
          if (active?.status !== 'active') undoBlocked = '그 뒤에 이 섹션을 다시 공개해서 되돌릴 수 없어요';
          else {
            const { data: use } = await db.rpc('photo_set_usage', { p_set: r.new_set_id });
            const u = ((use ?? []) as { videos: number; user_problems: number }[])[0] ?? { videos: 0, user_problems: 0 };
            undoBlocked = undoBlockReason(r.published_at, now, u.videos, u.user_problems);
          }
        }
        out.push({
          id: r.id,
          sectionKey: r.sections.key,
          sectionName: r.sections.name,
          setNo: r.new_set_no,
          summary: r.summary,
          publishedAt: r.published_at,
          undoneAt: r.undone_at,
          undoBlocked,
        });
      }
      return json({ ok: true, value: out });
    }
  }
  return fail('invalid', '알 수 없는 요청이에요');
});

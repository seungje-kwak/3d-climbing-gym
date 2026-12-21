// 신고 서버 함수 (PRD US-016, FR-61, 7.4절). 신고 행과 숨김은 여기서만 씀
//  report   로그인 사용자: 영상·유저 문제·프로필 신고. 같은 대상은 한 번만, 내 것은 신고할 수 없음.
//           처리 안 한 신고가 사유별 임계치(초상권·사생활 1건, 그 밖 3건)에 닿으면 바로 임시 숨김
//  list     관리자(비밀번호 세션): 처리 안 한 신고를 대상별로 묶어 미리보기와 함께
//  resolve  관리자: hide = 숨김 확정 / dismiss = 문제없음 (임시 숨김을 풀고 신고를 닫음)
// 영상을 숨기면 파일을 공개 버킷에서 비공개 버킷으로 옮기고, 풀면 되돌림
import type { SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { admin, cors, gymBySlug, hasGymRole, json, requestUser } from '../_shared/http.ts';
import { publicFileUrl, storage, type Bucket } from '../_shared/r2.ts';
import {
  hiddenReasonText,
  reasonCounts,
  reportInputError,
  shouldAutoHide,
  type ReportReason,
  type ReportTarget,
} from '../_shared/report.ts';

type Body = {
  action?: string;
  targetType?: string;
  targetId?: string;
  reason?: string;
  detail?: string;
  decision?: string;
};

type Target = {
  type: ReportTarget;
  id: string;
  gymId: string;
  ownerId: string;
  hidden: boolean;
  /** 남이 볼 수 있는 상태인지 (볼 수 없는 것은 신고할 수 없음) */
  visible: boolean;
};

const fail = (reason: string, message: string, status = 400) => json({ ok: false, reason, message }, status);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function loadTarget(db: SupabaseClient, type: ReportTarget, id: string, gymId: string): Promise<Target | null> {
  if (!UUID.test(id)) return null;
  if (type === 'video') {
    const { data: v } = await db.from('videos').select('id, gym_id, uploader_id, status, visibility').eq('id', id).maybeSingle();
    if (!v) return null;
    const visible = v.status === 'published' && v.visibility === 'public';
    return { type, id, gymId: v.gym_id, ownerId: v.uploader_id, hidden: v.status === 'hidden', visible };
  }
  if (type === 'problem') {
    const { data: p } = await db.from('problems').select('id, gym_id, kind, creator_id, status').eq('id', id).maybeSingle();
    if (!p || p.kind !== 'user' || !p.creator_id) return null;
    const { data: owner } = await db.from('profiles').select('deleted_at').eq('id', p.creator_id).maybeSingle();
    const visible = (p.status === 'active' || p.status === 'archived') && !owner?.deleted_at;
    return { type, id, gymId: p.gym_id, ownerId: p.creator_id, hidden: p.status === 'hidden', visible };
  }
  const { data: pr } = await db.from('profiles').select('id, deleted_at, hidden_at').eq('id', id).maybeSingle();
  if (!pr) return null;
  return { type, id, gymId, ownerId: pr.id, hidden: !!pr.hidden_at, visible: !pr.deleted_at && !pr.hidden_at };
}

/** 영상 파일을 버킷끼리 옮기고 files 표도 맞춤 (공개 범위가 공개인 직접 올린 영상만 해당) */
async function moveVideoFiles(db: SupabaseClient, videoId: string, to: Bucket) {
  const { data: v } = await db.from('videos').select('provider, visibility, file_key, thumb_key').eq('id', videoId).maybeSingle();
  if (!v || v.provider !== 'upload' || v.visibility !== 'public') return;
  const from: Bucket = to === 'private' ? 'public' : 'private';
  const keys = [v.file_key, v.thumb_key].filter(Boolean) as string[];
  for (const key of keys) await storage.move(from, to, key);
  if (keys.length) await db.from('files').update({ bucket: to }).in('key', keys);
}

async function hide(db: SupabaseClient, t: Target, reasons: ReportReason[], confirmed: boolean) {
  const reason = hiddenReasonText(reasons, confirmed);
  if (t.type === 'video') {
    await db.from('videos').update({ status: 'hidden', hidden_reason: reason }).eq('id', t.id);
    if (!t.hidden) await moveVideoFiles(db, t.id, 'private');
  } else if (t.type === 'problem') {
    if (t.hidden) {
      await db.from('problems').update({ hidden_reason: reason }).eq('id', t.id);
    } else {
      const { data: p } = await db.from('problems').select('status').eq('id', t.id).single();
      await db
        .from('problems')
        .update({ status: 'hidden', status_before_hidden: p!.status, hidden_reason: reason, updated_at: new Date().toISOString() })
        .eq('id', t.id);
    }
  } else {
    await db
      .from('profiles')
      .update(t.hidden ? { hidden_reason: reason } : { hidden_at: new Date().toISOString(), hidden_reason: reason })
      .eq('id', t.id);
  }
}

async function unhide(db: SupabaseClient, t: Target) {
  if (!t.hidden) return;
  if (t.type === 'video') {
    await moveVideoFiles(db, t.id, 'public');
    await db.from('videos').update({ status: 'published', hidden_reason: null }).eq('id', t.id);
  } else if (t.type === 'problem') {
    const { data: p } = await db.from('problems').select('status_before_hidden').eq('id', t.id).single();
    await db
      .from('problems')
      .update({
        status: p?.status_before_hidden ?? 'active',
        status_before_hidden: null,
        hidden_reason: null,
        updated_at: new Date().toISOString(),
      })
      .eq('id', t.id);
  } else {
    await db.from('profiles').update({ hidden_at: null, hidden_reason: null }).eq('id', t.id);
  }
}

/** 관리 화면 미리보기 (숨긴 영상은 비공개 버킷이라 짧게 유효한 주소) */
async function preview(db: SupabaseClient, t: Target): Promise<Record<string, unknown>> {
  const nick = async (id: string | null) => {
    if (!id) return null;
    const { data } = await db.from('profiles').select('nickname, deleted_at').eq('id', id).maybeSingle();
    return data ? (data.deleted_at ? '탈퇴한 사용자' : data.nickname) : null;
  };
  if (t.type === 'video') {
    const { data: v } = await db
      .from('videos')
      .select(
        'provider, visibility, status, file_key, thumb_key, instagram_code, instagram_kind, instagram_thumb_url, description, problem_id, problems(name, slug)',
      )
      .eq('id', t.id)
      .single();
    const bucket: Bucket = v!.status === 'hidden' || v!.visibility !== 'public' ? 'private' : 'public';
    const url = async (key: string | null) =>
      !key ? null : bucket === 'public' ? publicFileUrl(key) : await storage.getUrl('private', key, 3600);
    const problem = v!.problems as unknown as { name: string; slug: string } | null;
    return {
      uploader: await nick(t.ownerId),
      description: v!.description,
      problemName: problem?.name ?? null,
      problemSlug: problem?.slug ?? null,
      provider: v!.provider,
      videoUrl: v!.provider === 'upload' ? await url(v!.file_key) : null,
      thumbUrl: v!.provider === 'upload' ? await url(v!.thumb_key) : v!.instagram_thumb_url,
      instagramUrl: v!.instagram_code ? `https://www.instagram.com/${v!.instagram_kind ?? 'p'}/${v!.instagram_code}/` : null,
    };
  }
  if (t.type === 'problem') {
    const { data: p } = await db
      .from('problems')
      .select('name, slug, proposed_grade_id, description, sections(key, name)')
      .eq('id', t.id)
      .single();
    const section = p!.sections as unknown as { key: string; name: string } | null;
    return {
      creator: await nick(t.ownerId),
      name: p!.name,
      slug: p!.slug,
      gradeId: p!.proposed_grade_id,
      description: p!.description,
      sectionName: section?.name ?? null,
    };
  }
  const { data: pr } = await db.from('profiles').select('nickname, created_at').eq('id', t.id).single();
  return { nickname: pr!.nickname, joinedAt: pr!.created_at };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const who = await requestUser(req);
  if (!who) return fail('login', '로그인이 필요해요', 401);
  const body = (await req.json().catch(() => ({}))) as Body;
  const db = admin();
  const userId = who.user.id;
  const gym = await gymBySlug(db);
  if (!gym) return fail('server', '암장 정보를 찾을 수 없어요', 500);

  const { data: me } = await db.from('profiles').select('deleted_at').eq('id', userId).maybeSingle();
  if (!me || me.deleted_at) return fail('login', '로그인이 필요해요', 401);

  switch (body.action) {
    case 'report': {
      const input = {
        targetType: body.targetType ?? '',
        targetId: body.targetId ?? '',
        reason: body.reason ?? '',
        detail: body.detail ?? '',
      };
      const bad = reportInputError(input);
      if (bad) return fail('invalid', bad);
      const t = await loadTarget(db, input.targetType as ReportTarget, input.targetId, gym.id);
      if (!t || !t.visible) return fail('not_found', '신고할 대상을 찾을 수 없어요', 404);
      if (t.ownerId === userId) return fail('own', '내 것은 신고할 수 없어요');
      const { error } = await db.from('reports').insert({
        gym_id: t.gymId,
        target_type: t.type,
        target_id: t.id,
        reporter_id: userId,
        reason: input.reason,
        detail: input.detail.trim() || null,
      });
      if (error) {
        if (error.code === '23505') return fail('duplicate', '이미 신고했어요. 관리자가 확인할게요');
        return fail('server', '신고를 저장하지 못했어요', 500);
      }
      const { data: open } = await db.from('reports').select('reason').eq('target_type', t.type).eq('target_id', t.id).eq('status', 'open');
      const reasons = (open ?? []).map((r: { reason: ReportReason }) => r.reason);
      const hidden = shouldAutoHide(reasons);
      if (hidden) await hide(db, t, reasons, false);
      return json({ ok: true, value: { hidden } });
    }

    case 'list': {
      if (!(await hasGymRole(db, gym.id, who, ['admin']))) return fail('forbidden', '권한이 없어요', 403);
      const { data: rows } = await db
        .from('reports')
        .select('target_type, target_id, reason, detail, created_at')
        .eq('gym_id', gym.id)
        .eq('status', 'open')
        .order('created_at')
        .limit(500);
      const groups = new Map<
        string,
        { type: ReportTarget; id: string; rows: { reason: ReportReason; detail: string | null; created_at: string }[] }
      >();
      for (const r of rows ?? []) {
        const k = `${r.target_type}:${r.target_id}`;
        if (!groups.has(k)) groups.set(k, { type: r.target_type, id: r.target_id, rows: [] });
        groups.get(k)!.rows.push(r);
      }
      const items = [];
      for (const g of groups.values()) {
        const t = await loadTarget(db, g.type, g.id, gym.id);
        if (!t) continue; // 그새 지워진 대상
        const reasons = g.rows.map((r) => r.reason);
        items.push({
          targetType: g.type,
          targetId: g.id,
          count: g.rows.length,
          reasons: reasonCounts(reasons),
          details: g.rows.filter((r) => r.detail).map((r) => ({ reason: r.reason, detail: r.detail, at: r.created_at })),
          firstAt: g.rows[0].created_at,
          lastAt: g.rows[g.rows.length - 1].created_at,
          hidden: t.hidden,
          preview: await preview(db, t),
        });
      }
      return json({ ok: true, value: items });
    }

    case 'resolve': {
      if (!(await hasGymRole(db, gym.id, who, ['admin']))) return fail('forbidden', '권한이 없어요', 403);
      if (body.decision !== 'hide' && body.decision !== 'dismiss') return fail('invalid', '처리 방법을 골라 주세요');
      const type = body.targetType as ReportTarget;
      const t = await loadTarget(db, type, body.targetId ?? '', gym.id);
      if (!t) return fail('not_found', '대상을 찾을 수 없어요', 404);
      const { data: open } = await db
        .from('reports')
        .select('id, reason')
        .eq('target_type', t.type)
        .eq('target_id', t.id)
        .eq('status', 'open');
      if (!open?.length) return fail('not_found', '이미 처리한 신고예요', 404);
      if (body.decision === 'hide')
        await hide(
          db,
          t,
          open.map((r: { reason: ReportReason }) => r.reason),
          true,
        );
      else await unhide(db, t);
      await db
        .from('reports')
        .update({ status: body.decision === 'hide' ? 'hidden' : 'dismissed', resolved_by: userId, resolved_at: new Date().toISOString() })
        .in(
          'id',
          open.map((r: { id: string }) => r.id),
        );
      return json({ ok: true, value: body.decision === 'hide' ? 'hidden' : 'dismissed' });
    }
  }
  return fail('invalid', '알 수 없는 요청이에요');
});

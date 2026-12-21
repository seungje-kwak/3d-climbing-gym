// 유저 문제 서버 함수 (PRD US-013~015). 유저 문제와 그 홀드는 여기서만 만들고 고치고 지움
//  save    로그인 → 섹션의 활성 세트 → 홀드를 DB에서 읽어 규칙 검사(같은 섹션·활성 세트) + 이름 금칙어 → 만들기/고치기.
//          영상이 하나라도 있거나 세트가 바뀌었으면 이름·설명만 고침 (홀드 잠금)
//  delete  영상이 없으면 지우고, 있으면 "보관"(archived): 영상은 문제와 함께 남음
import { admin, bannedWords, cors, gymBySlug, json, requestUser } from '../_shared/http.ts';
import { cleanProblemName, mainHoldType, validateProblemInfo, validateUserProblem, type CandidateHold } from '../_shared/userProblem.ts';

type Body = {
  action?: string;
  id?: string;
  sectionId?: string;
  name?: string;
  proposedGradeId?: string;
  footRule?: string;
  description?: string;
  styleTags?: string[];
  status?: string;
  holds?: { holdId?: string; role?: string }[];
};

type Role = CandidateHold['role'];
type HoldKind = Parameters<typeof mainHoldType>[0][number]['type'];

const ROLES: readonly string[] = ['start', 'hand', 'foot', 'top'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SLUG_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789'; // 헷갈리는 글자(l·o·0·1) 뺌

const fail = (reason: string, message: string, status = 400, errors?: string[]) =>
  json({ ok: false, reason, message, errors: errors ?? [message] }, status);

function newSlug(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return 'u-' + [...bytes].map((b) => SLUG_CHARS[b % SLUG_CHARS.length]).join('');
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
  const gym = await gymBySlug(db);
  if (!gym) return fail('server', '암장 정보를 찾지 못했어요', 500);

  /** 내 유저 문제 */
  async function myProblem(id: string | undefined) {
    if (!id || !UUID.test(id)) return null;
    const { data } = await db.from('problems').select('id, slug, kind, creator_id, status, set_id, section_id').eq('id', id).maybeSingle();
    return data && data.kind === 'user' && data.creator_id === userId
      ? (data as { id: string; slug: string; status: string; set_id: string; section_id: string })
      : null;
  }

  /** 문제에 달린 영상 수 (상태·공개 범위와 상관없이. 기록이 생기면(US-024) 함께 셈) */
  async function videoCount(problemId: string): Promise<number> {
    const { count } = await db.from('videos').select('id', { count: 'exact', head: true }).eq('problem_id', problemId);
    return count ?? 0;
  }

  if (body.action === 'delete') {
    const p = await myProblem(body.id);
    if (!p) return fail('not_found', '문제를 찾지 못했어요', 404);
    if ((await videoCount(p.id)) > 0) {
      // 보관하면 다시 보이게 되므로, 신고로 숨겨진 문제는 관리자가 확인할 때까지 그대로 둠
      if (p.status === 'hidden') return fail('locked', '신고로 숨겨진 문제는 관리자가 확인할 때까지 보관할 수 없어요', 409);
      const { error } = await db.from('problems').update({ status: 'archived', updated_at: new Date().toISOString() }).eq('id', p.id);
      if (error) return fail('server', '보관하지 못했어요', 500);
      return json({ ok: true, value: 'archived' });
    }
    const { error } = await db.from('problems').delete().eq('id', p.id);
    if (error) return fail('server', '지우지 못했어요', 500);
    return json({ ok: true, value: 'deleted' });
  }

  if (body.action !== 'save') return fail('invalid', '알 수 없는 요청이에요');

  const banned = await bannedWords(db, gym.id);
  const info = {
    name: String(body.name ?? ''),
    proposedGradeId: String(body.proposedGradeId ?? ''),
    footRule: String(body.footRule ?? ''),
    description: String(body.description ?? ''),
    styleTags: Array.isArray(body.styleTags) ? body.styleTags.map(String) : [],
  };
  const status = body.status === 'draft' ? 'draft' : body.status === 'active' ? 'active' : null;
  if (!status) return fail('invalid', '임시 저장인지 공개인지 알려 주세요');

  const existing = body.id ? await myProblem(body.id) : null;
  if (body.id && !existing) return fail('not_found', '문제를 찾지 못했어요', 404);
  if (existing?.status === 'hidden') return fail('locked', '신고로 숨겨진 문제는 고칠 수 없어요', 409);

  const { data: section } = await db
    .from('sections')
    .select('id, wall_id, angle_class')
    .eq('gym_id', gym.id)
    .eq('key', String(body.sectionId ?? ''))
    .maybeSingle();
  if (!section) return fail('invalid', '섹션을 골라 주세요');
  const { data: activeSet } = await db.from('sets').select('id').eq('section_id', section.id).eq('status', 'active').maybeSingle();

  // 홀드 잠금: 영상이 있거나, 문제를 만든 세트가 지금 세트가 아니거나, 보관된 문제
  if (existing) {
    const locked =
      existing.status === 'archived' ||
      existing.set_id !== activeSet?.id ||
      existing.section_id !== section.id ||
      (await videoCount(existing.id)) > 0;
    if (locked) {
      const { data: cur } = await db.from('problems').select('proposed_grade_id, foot_rule, style_tags').eq('id', existing.id).single();
      const errors = validateProblemInfo(
        { ...info, proposedGradeId: cur!.proposed_grade_id, footRule: cur!.foot_rule, styleTags: cur!.style_tags },
        banned,
      );
      if (errors.length) return fail('invalid', errors[0], 400, errors);
      const { error } = await db
        .from('problems')
        .update({ name: cleanProblemName(info.name), description: info.description, updated_at: new Date().toISOString() })
        .eq('id', existing.id);
      if (error) return fail('server', '저장하지 못했어요', 500);
      return json({ ok: true, value: { id: existing.id, slug: existing.slug, holdsLocked: true } });
    }
  }

  if (!activeSet) return fail('invalid', '이 섹션에는 홀드 정보가 있는 활성 세트가 없어요');

  // 홀드: DB에서 읽어 섹션·세트·종류를 확인
  const picked = Array.isArray(body.holds) ? body.holds : [];
  if (picked.some((h) => !h || !UUID.test(String(h.holdId)) || !ROLES.includes(String(h.role)))) {
    return fail('invalid', '홀드 정보가 올바르지 않아요');
  }
  const ids = [...new Set(picked.map((h) => String(h.holdId)))];
  const rows: { id: string; set_id: string; section_id: string; type: string }[] = [];
  if (ids.length) {
    const { data, error } = await db.from('holds').select('id, set_id, section_id, type').in('id', ids);
    if (error) return fail('server', '홀드를 읽지 못했어요', 500);
    rows.push(...(data ?? []));
  }
  const byId = new Map(rows.map((r) => [r.id, r]));
  if (ids.some((id) => !byId.has(id))) return fail('invalid', '지금 벽에 없는 홀드가 있어요. 새로 고친 뒤 다시 골라 주세요');
  const candidates: CandidateHold[] = picked.map((h) => {
    const r = byId.get(String(h.holdId))!;
    return { key: r.id, role: h.role as Role, sectionId: r.section_id, setId: r.set_id };
  });
  if (candidates.some((c) => c.sectionId !== section.id)) return fail('invalid', '한 섹션 안의 홀드만 고를 수 있어요');

  const errors = validateUserProblem({ ...info, holds: candidates, status }, { activeSetId: activeSet.id, banned });
  if (errors.length) return fail('invalid', errors[0], 400, errors);

  const row = {
    gym_id: gym.id,
    wall_id: section.wall_id,
    section_id: section.id,
    set_id: activeSet.id,
    kind: 'user',
    name: cleanProblemName(info.name),
    proposed_grade_id: info.proposedGradeId,
    creator_id: userId,
    foot_rule: info.footRule,
    description: info.description,
    angle_class: section.angle_class,
    main_hold_type: mainHoldType(candidates.map((c) => ({ role: c.role, type: byId.get(c.key)!.type as HoldKind }))),
    style_tags: info.styleTags,
    status,
    updated_at: new Date().toISOString(),
  };

  let id: string;
  let slug: string;
  if (existing) {
    const { error } = await db.from('problems').update(row).eq('id', existing.id);
    if (error) return fail('server', '저장하지 못했어요', 500);
    id = existing.id;
    slug = existing.slug;
  } else {
    // slug가 겹치면 다시 뽑음 (32^6 ≈ 10억 가지라 거의 없음)
    let made: { id: string; slug: string } | null = null;
    for (let i = 0; i < 5 && !made; i++) {
      const { data, error } = await db
        .from('problems')
        .insert({ ...row, slug: newSlug() })
        .select('id, slug')
        .single();
      if (data) made = data;
      else if (error?.code !== '23505') return fail('server', '저장하지 못했어요', 500);
    }
    if (!made) return fail('server', '저장하지 못했어요. 다시 해 주세요', 500);
    ({ id, slug } = made);
  }

  const { error: holdErr } = await db.rpc('replace_problem_holds', {
    p_problem: id,
    p_holds: picked.map((h) => ({ holdId: h.holdId, role: h.role })),
  });
  if (holdErr) {
    if (!existing) await db.from('problems').delete().eq('id', id);
    return fail('server', '홀드를 저장하지 못했어요', 500);
  }
  return json({ ok: true, value: { id, slug, holdsLocked: false } });
});

// 공식 문제 관리 서버 함수 (PRD US-017). 세터·관리자 + 비밀번호 세션만 (7.5절)
//  save  이름·테이프 색·세터 이름·세팅일·철거 예정일·상태(활성/숨김)·스타일 태그·홀드 묶음을 검사하고 고침.
//        영상이 달린 문제의 홀드를 바꾸려면 confirmHolds가 있어야 함 (화면이 경고를 보여 준 뒤).
//        바뀐 것을 변경 이력(problem_changes)에 누가·언제·무엇을로 남김
import { admin, cors, gymBySlug, hasGymRole, json, requestUser } from '../_shared/http.ts';
import {
  cleanOfficialInfo,
  diffOfficial,
  followSetDates,
  validateOfficialInfo,
  type OfficialProblemInfo,
} from '../_shared/officialProblem.ts';
import { mainHoldType, validateProblemHolds, type CandidateHold } from '../_shared/userProblem.ts';

type Body = {
  action?: string;
  problemId?: string;
  info?: Partial<OfficialProblemInfo>;
  holds?: { holdId?: string; role?: string }[] | null;
  confirmHolds?: boolean;
};

type Role = CandidateHold['role'];
type HoldKind = Parameters<typeof mainHoldType>[0][number]['type'];

const ROLES: readonly string[] = ['start', 'hand', 'foot', 'top'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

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
  if (body.action !== 'save') return fail('invalid', '알 수 없는 요청이에요');

  if (!body.problemId || !UUID.test(body.problemId)) return fail('not_found', '문제를 찾지 못했어요', 404);
  const { data: p } = await db
    .from('problems')
    .select(
      'id, gym_id, kind, set_id, name, grade_id, setter_name, set_on, planned_removal_at, status, style_tags, problem_holds(hold_id, role), sets(set_at, planned_removal_at)',
    )
    .eq('id', body.problemId)
    .maybeSingle();
  if (!p || p.kind !== 'official' || p.gym_id !== gym.id) return fail('not_found', '문제를 찾지 못했어요', 404);
  const set = p.sets as unknown as { set_at: string; planned_removal_at: string | null };

  // 지난 세트 문제(archived)는 상태를 바꾸지 않음
  const archived = p.status === 'archived';
  const raw: OfficialProblemInfo = {
    name: String(body.info?.name ?? ''),
    gradeId: String(body.info?.gradeId ?? ''),
    setterName: body.info?.setterName ?? null,
    setOn: body.info?.setOn ?? null,
    plannedRemovalAt: body.info?.plannedRemovalAt ?? null,
    status: archived ? 'active' : String(body.info?.status ?? ''),
    styleTags: Array.isArray(body.info?.styleTags) ? body.info!.styleTags!.map(String) : [],
  };
  const errors = validateOfficialInfo(raw);

  // 홀드: 화면이 보낸 id로 DB에서 다시 읽어 검사 (같은 섹션·이 문제의 세트)
  let holds: { holdId: string; role: Role; type: HoldKind }[] | null = null;
  if (Array.isArray(body.holds)) {
    const picked = body.holds;
    if (picked.some((h) => !h.holdId || !UUID.test(h.holdId) || !ROLES.includes(h.role ?? '')))
      return fail('invalid', '홀드 정보가 올바르지 않아요');
    const ids = picked.map((h) => h.holdId!);
    const { data: rows } = ids.length ? await db.from('holds').select('id, set_id, section_id, type').in('id', ids) : { data: [] };
    const byId = new Map((rows ?? []).map((r: { id: string; set_id: string; section_id: string; type: HoldKind }) => [r.id, r]));
    if (byId.size !== new Set(ids).size) return fail('invalid', '없는 홀드가 섞여 있어요');
    const candidates: CandidateHold[] = picked.map((h) => ({
      key: h.holdId!,
      role: h.role as Role,
      sectionId: byId.get(h.holdId!)!.section_id,
      setId: byId.get(h.holdId!)!.set_id,
    }));
    errors.push(...validateProblemHolds(candidates, p.set_id).map((e) => e.replace('지금 세트', '이 문제의 세트')));
    holds = picked.map((h) => ({ holdId: h.holdId!, role: h.role as Role, type: byId.get(h.holdId!)!.type }));
  }
  if (errors.length) return fail('invalid', errors[0], 400, errors);

  const before = {
    name: p.name,
    gradeId: p.grade_id,
    setterName: p.setter_name,
    setOn: p.set_on,
    plannedRemovalAt: p.planned_removal_at,
    status: p.status,
    styleTags: p.style_tags ?? [],
    holds: (p.problem_holds as { hold_id: string; role: string }[]).map((h) => ({ holdId: h.hold_id, role: h.role })),
  };
  const info = followSetDates(cleanOfficialInfo({ ...raw, status: archived ? 'archived' : raw.status }), {
    setAt: set.set_at,
    plannedRemovalAt: set.planned_removal_at,
  });
  const changes = diffOfficial(before, { ...info, holds });
  if (!Object.keys(changes).length) return json({ ok: true, value: { changed: [] } });

  if (changes.holds && !body.confirmHolds) {
    const { count } = await db
      .from('videos')
      .select('id', { count: 'exact', head: true })
      .eq('problem_id', p.id)
      .neq('status', 'uploading');
    if ((count ?? 0) > 0) {
      return fail('confirm', `영상 ${count}개가 달린 문제예요. 홀드를 바꾸면 영상 속 문제와 달라질 수 있어요`, 409);
    }
  }

  const { error } = await db
    .from('problems')
    .update({
      name: info.name,
      grade_id: info.gradeId,
      setter_name: info.setterName,
      set_on: info.setOn,
      planned_removal_at: info.plannedRemovalAt,
      status: info.status,
      style_tags: info.styleTags,
      ...(holds ? { main_hold_type: mainHoldType(holds) } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq('id', p.id);
  if (error) return fail('server', '저장하지 못했어요', 500);
  if (holds && changes.holds) {
    const { error: holdErr } = await db.rpc('replace_problem_holds', {
      p_problem: p.id,
      p_holds: holds.map((h) => ({ holdId: h.holdId, role: h.role })),
    });
    if (holdErr) return fail('server', '홀드를 저장하지 못했어요', 500);
  }
  await db.from('problem_changes').insert({ problem_id: p.id, changed_by: who.user.id, changes });
  return json({ ok: true, value: { changed: Object.keys(changes) } });
});

// ⚠ src/domain/officialProblem.ts 복사본. 고칠 때는 원본을 고치고 여기에 그대로 옮길 것 (supabase/tests/shared-rules.test.ts가 확인)
// 공식 문제 관리 규칙 (PRD US-017). 서버 함수(supabase/functions/_shared/officialProblem.ts)도 같은 규칙을 씀
// ./userProblem.ts 말고는 불러오지 않음: 서버 함수 쪽 복사본과 글자 그대로 같아야 함 (supabase/tests/shared-rules.test.ts)
import { PROPOSABLE_GRADE_IDS, STYLE_TAGS, charCount, cleanProblemName } from './userProblem.ts';

export const OFFICIAL_RULES = {
  nameMax: 60,
  setterMax: 20,
} as const;

/** 관리 화면에서 고치는 공식 문제 정보 (홀드는 따로) */
export interface OfficialProblemInfo {
  name: string;
  /** 테이프 색 = 난이도 */
  gradeId: string;
  setterName: string | null;
  /** 세팅일 YYYY-MM-DD (비우면 세트의 세팅일) */
  setOn: string | null;
  /** 철거 예정일 YYYY-MM-DD (비우면 세트의 철거 예정일) */
  plannedRemovalAt: string | null;
  status: string;
  styleTags: readonly string[];
}

export interface OfficialHold {
  holdId: string;
  role: string;
}

/** 진짜 있는 날짜인지 (YYYY-MM-DD) */
export function isYmd(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const d = new Date(`${text}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === text;
}

/** 입력 다듬기: 이름 공백 정리, 빈 세터 이름·날짜는 null, 태그는 목록 순서로 */
export function cleanOfficialInfo(info: OfficialProblemInfo): OfficialProblemInfo {
  const setter = (info.setterName ?? '').trim();
  return {
    name: cleanProblemName(info.name),
    gradeId: info.gradeId,
    setterName: setter || null,
    setOn: info.setOn || null,
    plannedRemovalAt: info.plannedRemovalAt || null,
    status: info.status,
    styleTags: STYLE_TAGS.filter((t) => info.styleTags.includes(t)),
  };
}

/**
 * 세트 날짜와 같은 날짜는 비워 둠 (세트 날짜를 따라가게). 화면은 비어 있으면 세트 날짜를 채워 보여 주므로,
 * 건드리지 않고 저장해도 "바뀜"으로 남지 않음. 검사는 이 전에 (실제로 보이는 날짜로) 함
 */
export function followSetDates(info: OfficialProblemInfo, set: { setAt: string; plannedRemovalAt: string | null }): OfficialProblemInfo {
  return {
    ...info,
    setOn: info.setOn === set.setAt ? null : info.setOn,
    plannedRemovalAt: info.plannedRemovalAt === set.plannedRemovalAt ? null : info.plannedRemovalAt,
  };
}

/** 공식 문제 정보 검사 (US-017). 어긴 규칙을 문장으로 (빈 배열 = 통과) */
export function validateOfficialInfo(info: OfficialProblemInfo): string[] {
  const R = OFFICIAL_RULES;
  const errors: string[] = [];
  const name = cleanProblemName(info.name);
  if (!name) errors.push('문제 이름을 적어 주세요');
  else if (charCount(name) > R.nameMax) errors.push(`이름은 ${R.nameMax}자까지 쓸 수 있어요 (지금 ${charCount(name)}자)`);
  if (!(PROPOSABLE_GRADE_IDS as readonly string[]).includes(info.gradeId)) errors.push('테이프 색을 골라 주세요');
  const setter = (info.setterName ?? '').trim();
  if (charCount(setter) > R.setterMax) errors.push(`세터 이름은 ${R.setterMax}자까지 쓸 수 있어요`);
  if (info.setOn && !isYmd(info.setOn)) errors.push('세팅일이 올바른 날짜가 아니에요');
  if (info.plannedRemovalAt && !isYmd(info.plannedRemovalAt)) errors.push('철거 예정일이 올바른 날짜가 아니에요');
  if (info.setOn && info.plannedRemovalAt && isYmd(info.setOn) && isYmd(info.plannedRemovalAt) && info.plannedRemovalAt < info.setOn) {
    errors.push('철거 예정일은 세팅일보다 뒤여야 해요');
  }
  if (info.status !== 'active' && info.status !== 'hidden') errors.push('상태를 골라 주세요');
  if (info.styleTags.some((t) => !(STYLE_TAGS as readonly string[]).includes(t))) errors.push('목록에 없는 스타일 태그가 있어요');
  if (new Set(info.styleTags).size !== info.styleTags.length) errors.push('같은 스타일 태그를 두 번 고를 수 없어요');
  return errors;
}

/** 변경 이력 한 건의 내용: 바뀐 항목마다 전과 후 (problem_changes.changes) */
export type ProblemChanges = Record<string, { from: unknown; to: unknown }>;

export const CHANGE_LABEL: Record<string, string> = {
  name: '이름',
  gradeId: '테이프 색',
  setterName: '세터',
  setOn: '세팅일',
  plannedRemovalAt: '철거 예정일',
  status: '상태',
  styleTags: '스타일 태그',
  holds: '홀드',
};

const holdKeys = (holds: readonly OfficialHold[]) => holds.map((h) => `${h.holdId}:${h.role}`).sort();
const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** 바뀐 것만 (이력에 남길 내용). 홀드는 "홀드id:역할" 목록으로 */
export function diffOfficial(
  before: OfficialProblemInfo & { holds: readonly OfficialHold[] },
  after: OfficialProblemInfo & { holds: readonly OfficialHold[] | null },
): ProblemChanges {
  const out: ProblemChanges = {};
  const fields = ['name', 'gradeId', 'setterName', 'setOn', 'plannedRemovalAt', 'status', 'styleTags'] as const;
  for (const f of fields) {
    const a = f === 'styleTags' ? [...before.styleTags] : before[f];
    const b = f === 'styleTags' ? [...after.styleTags] : after[f];
    if (!same(a, b)) out[f] = { from: a, to: b };
  }
  if (after.holds) {
    const a = holdKeys(before.holds);
    const b = holdKeys(after.holds);
    if (!same(a, b)) out.holds = { from: a, to: b };
  }
  return out;
}

/** 홀드 바뀜 요약: 더한 것, 뺀 것, 역할만 바꾼 것 */
export function holdChangeSummary(from: readonly string[], to: readonly string[]): { added: number; removed: number; roleChanged: number } {
  const roleOf = (list: readonly string[]) => new Map(list.map((k) => [k.slice(0, k.lastIndexOf(':')), k.slice(k.lastIndexOf(':') + 1)]));
  const a = roleOf(from);
  const b = roleOf(to);
  let added = 0;
  let removed = 0;
  let roleChanged = 0;
  for (const [id, role] of b) {
    if (!a.has(id)) added++;
    else if (a.get(id) !== role) roleChanged++;
  }
  for (const id of a.keys()) if (!b.has(id)) removed++;
  return { added, removed, roleChanged };
}

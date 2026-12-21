// ⚠ src/domain/userProblem.ts 복사본. 고칠 때는 원본을 고치고 여기에 그대로 옮길 것 (supabase/tests/shared-rules.test.ts가 확인)
// 유저 문제 규칙 (PRD US-013·014, 사진 세팅 등록 US-022와 홀드 규칙이 같음). 서버 함수(supabase/functions/_shared/userProblem.ts)도 같은 규칙을 씀
// ./words.ts 말고는 불러오지 않음: 서버 함수 쪽 복사본과 글자 그대로 같아야 함 (supabase/tests/shared-rules.test.ts)
import { findBannedWord } from './words.ts';

type Role = 'start' | 'hand' | 'foot' | 'top';
type HoldKind = 'jug' | 'crimp' | 'sloper' | 'pinch' | 'pocket' | 'rail' | 'macro' | 'foot' | 'volume';

export const USER_PROBLEM_RULES = {
  nameMax: 30,
  descriptionMax: 300,
  maxHolds: 40,
  minStart: 1,
  maxStart: 2,
  /** 시작+손+완등 최소 개수 */
  minClimbing: 3,
} as const;

/** 스타일 태그 (US-014 유저 문제, US-017 공식 문제가 같은 목록) */
export const STYLE_TAGS = ['크림피', '슬로피', '핀치', '파워', '다이나믹', '코디네이션', '밸런스·테크니컬', '발 기술', '지구력'] as const;
export type StyleTag = (typeof STYLE_TAGS)[number];

/** 제안 난이도로 고를 수 있는 테이프 색 (grades.ts GRADES와 같은 순서, 테스트가 확인) */
export const PROPOSABLE_GRADE_IDS = [
  'white',
  'yellow',
  'green',
  'blue',
  'pink',
  'red',
  'purple-a',
  'purple-b',
  'gray-a',
  'gray-b',
] as const;

/** 주요 홀드 종류가 같은 수일 때의 우선순위 (holds.ts HOLD_TYPE_ORDER와 같음, 테스트가 확인) */
export const MAIN_TYPE_ORDER: readonly HoldKind[] = ['jug', 'crimp', 'sloper', 'pinch', 'pocket', 'rail', 'macro', 'foot', 'volume'];

/**
 * 주요 홀드 종류: 역할이 시작·손·완등인 홀드 중 가장 많은 종류. 같으면 MAIN_TYPE_ORDER가 앞선 것.
 * 볼륨은 세지 않음
 */
export function mainHoldType<T extends HoldKind>(holds: { role: Role; type: T }[]): T {
  const counts = new Map<HoldKind, number>();
  for (const h of holds) {
    if (h.role === 'foot' || h.type === 'volume') continue;
    counts.set(h.type, (counts.get(h.type) ?? 0) + 1);
  }
  let best: HoldKind = 'jug';
  let bestN = 0;
  for (const t of MAIN_TYPE_ORDER) {
    const n = counts.get(t) ?? 0;
    if (n > bestN) {
      best = t;
      bestN = n;
    }
  }
  return best as T;
}

export interface CandidateHold {
  key: string;
  role: Role;
  sectionId: string;
  setId: string;
}

/**
 * 홀드 검사 (US-014, 사진 세팅 등록 US-022와 같은 규칙):
 * 시작 1~2개, 완등 정확히 1개, 시작+손+완등 3개 이상, 전체 40개 이하, 같은 섹션·같은 활성 세트.
 * 어긴 규칙을 문장으로 돌려줌 (빈 배열 = 통과)
 */
export function validateProblemHolds(holds: CandidateHold[], activeSetId?: string): string[] {
  const R = USER_PROBLEM_RULES;
  const errors: string[] = [];
  const count = (r: Role) => holds.filter((h) => h.role === r).length;
  const start = count('start');
  const top = count('top');
  const hand = count('hand');
  if (start < R.minStart || start > R.maxStart) errors.push(`시작 홀드는 ${R.minStart}~${R.maxStart}개여야 해요 (지금 ${start}개)`);
  if (top !== 1) errors.push(`완등 홀드는 정확히 1개여야 해요 (지금 ${top}개)`);
  if (start + hand + top < R.minClimbing) errors.push(`시작·손·완등 홀드를 합쳐 ${R.minClimbing}개 이상 골라 주세요`);
  if (holds.length > R.maxHolds) errors.push(`홀드는 ${R.maxHolds}개까지 고를 수 있어요 (지금 ${holds.length}개)`);
  if (new Set(holds.map((h) => h.sectionId)).size > 1) errors.push('한 섹션 안의 홀드만 고를 수 있어요');
  const sets = new Set(holds.map((h) => h.setId));
  if (sets.size > 1 || (activeSetId && holds.some((h) => h.setId !== activeSetId))) {
    errors.push('지금 세트의 홀드만 고를 수 있어요');
  }
  if (new Set(holds.map((h) => h.key)).size !== holds.length) errors.push('같은 홀드를 두 번 고를 수 없어요');
  return errors;
}

export interface UserProblemInfo {
  name: string;
  proposedGradeId: string;
  footRule: string;
  description: string;
  styleTags: readonly string[];
}

/** 이름 앞뒤 공백을 지우고 연속 공백을 하나로 */
export const cleanProblemName = (name: string) => name.trim().replace(/\s+/g, ' ');

/** 글자 수 (이모지·조합 문자도 한 글자로) */
export const charCount = (text: string) => [...text].length;

/** 이름·제안 난이도·발 규칙·설명·스타일 태그 검사 (US-014). 어긴 규칙을 문장으로 */
export function validateProblemInfo(info: UserProblemInfo, banned: readonly string[] = []): string[] {
  const R = USER_PROBLEM_RULES;
  const errors: string[] = [];
  const name = cleanProblemName(info.name);
  if (!name) errors.push('문제 이름을 적어 주세요');
  else if (charCount(name) > R.nameMax) errors.push(`이름은 ${R.nameMax}자까지 쓸 수 있어요 (지금 ${charCount(name)}자)`);
  else {
    const bad = findBannedWord(name, banned);
    if (bad) errors.push(`이름에 쓸 수 없는 말이 있어요: ${bad}`);
  }
  if (!(PROPOSABLE_GRADE_IDS as readonly string[]).includes(info.proposedGradeId)) errors.push('제안 난이도를 골라 주세요');
  if (info.footRule !== 'selected' && info.footRule !== 'free') errors.push('발 규칙을 골라 주세요');
  if (charCount(info.description) > R.descriptionMax) {
    errors.push(`설명은 ${R.descriptionMax}자까지 쓸 수 있어요 (지금 ${charCount(info.description)}자)`);
  }
  if (info.styleTags.some((t) => !(STYLE_TAGS as readonly string[]).includes(t))) errors.push('목록에 없는 스타일 태그가 있어요');
  if (new Set(info.styleTags).size !== info.styleTags.length) errors.push('같은 스타일 태그를 두 번 고를 수 없어요');
  return errors;
}

/** 임시 저장에도 따지는 홀드 규칙 (개수 규칙은 공개할 때만) */
const DRAFT_HOLD_RULES = ['홀드는', '한 섹션', '지금 세트', '같은 홀드'];

/**
 * 유저 문제 전체 검사 (US-014): 홀드 규칙 + 입력값.
 * 임시 저장(draft)은 시작·완등 개수를 따지지 않음 (만드는 중에도 저장할 수 있게). 입력값은 공개와 같게 따짐
 */
export function validateUserProblem(
  input: UserProblemInfo & { holds: CandidateHold[]; status: 'draft' | 'active' },
  opts: { activeSetId?: string; banned?: readonly string[] } = {},
): string[] {
  const holds = validateProblemHolds(input.holds, opts.activeSetId);
  const info = validateProblemInfo(input, opts.banned);
  if (input.status === 'draft') return [...holds.filter((e) => DRAFT_HOLD_RULES.some((p) => e.startsWith(p))), ...info];
  return [...holds, ...info];
}

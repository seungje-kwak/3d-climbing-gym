// 문제 값 계산과 규칙 (PRD 7.3절 6, US-003, US-014)
import { HOLD_TYPE_ORDER, type HoldRole, type HoldType } from './holds.ts';
import { angleClassOf, type AngleClass, type WallSection } from './geometry.ts';

/** 공식 문제 slug: 첫 세트 {wallKey}-{secNo}-{n}, 다음 세트부터 {wallKey}-{secNo}-s{setNo}-{n} */
export function officialSlug(wallKey: string, secNo: number, setNo: number, n: number): string {
  return setNo <= 1 ? `${wallKey}-${secNo}-${n}` : `${wallKey}-${secNo}-s${setNo}-${n}`;
}

/** 이름 기본값 "{섹션 이름} {테이프 색} {n}" */
export const defaultProblemName = (sectionLabel: string, gradeLabel: string, n: number) => `${sectionLabel} ${gradeLabel} ${n}`;

/**
 * 주요 홀드 종류: 역할이 시작·손·완등인 홀드 중 가장 많은 종류. 같으면 HOLD_TYPES 순서가 앞선 것.
 * 볼륨은 세지 않음
 */
export function mainHoldType(holds: { role: HoldRole; type: HoldType }[]): HoldType {
  const counts = new Map<HoldType, number>();
  for (const h of holds) {
    if (h.role === 'foot' || h.type === 'volume') continue;
    counts.set(h.type, (counts.get(h.type) ?? 0) + 1);
  }
  let best: HoldType = 'jug';
  let bestN = 0;
  for (const t of HOLD_TYPE_ORDER) {
    const n = counts.get(t) ?? 0;
    if (n > bestN) {
      best = t;
      bestN = n;
    }
  }
  return best;
}

/** 문제의 각도 구간 = 섹션 최대 각도 기준 */
export const problemAngleClass = (section: Pick<WallSection, 'maxAngleDeg'>): AngleClass => angleClassOf(section.maxAngleDeg);

export interface CandidateHold {
  key: string;
  role: HoldRole;
  sectionId: string;
  setId: string;
}

/**
 * 유저 문제 검사 (US-014, 사진 세팅 등록 US-022와 같은 규칙):
 * 시작 1~2개, 완등 정확히 1개, 시작+손+완등 3개 이상, 전체 40개 이하, 같은 섹션·같은 활성 세트.
 * 어긴 규칙을 문장으로 돌려줌 (빈 배열 = 통과)
 */
export function validateProblemHolds(holds: CandidateHold[], activeSetId?: string): string[] {
  const errors: string[] = [];
  const count = (r: HoldRole) => holds.filter((h) => h.role === r).length;
  const start = count('start');
  const top = count('top');
  const hand = count('hand');
  if (start < 1 || start > 2) errors.push(`시작 홀드는 1~2개여야 해요 (지금 ${start}개)`);
  if (top !== 1) errors.push(`완등 홀드는 정확히 1개여야 해요 (지금 ${top}개)`);
  if (start + hand + top < 3) errors.push('시작·손·완등 홀드를 합쳐 3개 이상 골라 주세요');
  if (holds.length > 40) errors.push(`홀드는 40개까지 고를 수 있어요 (지금 ${holds.length}개)`);
  if (new Set(holds.map((h) => h.sectionId)).size > 1) errors.push('한 섹션 안의 홀드만 고를 수 있어요');
  const sets = new Set(holds.map((h) => h.setId));
  if (sets.size > 1 || (activeSetId && holds.some((h) => h.setId !== activeSetId))) {
    errors.push('지금 세트의 홀드만 고를 수 있어요');
  }
  if (new Set(holds.map((h) => h.key)).size !== holds.length) errors.push('같은 홀드를 두 번 고를 수 없어요');
  return errors;
}

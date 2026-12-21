// 문제 값 계산과 규칙 (PRD 7.3절 6, US-003, US-014)
import { angleClassOf, type AngleClass, type WallSection } from './geometry.ts';

// 홀드 규칙·주요 홀드 종류는 서버 함수와 함께 쓰는 userProblem.ts에 있음
export { mainHoldType, validateProblemHolds, type CandidateHold } from './userProblem.ts';

/** 공식 문제 slug: 첫 세트 {wallKey}-{secNo}-{n}, 다음 세트부터 {wallKey}-{secNo}-s{setNo}-{n} */
export function officialSlug(wallKey: string, secNo: number, setNo: number, n: number): string {
  return setNo <= 1 ? `${wallKey}-${secNo}-${n}` : `${wallKey}-${secNo}-s${setNo}-${n}`;
}

/** 이름 기본값 "{섹션 이름} {테이프 색} {n}" */
export const defaultProblemName = (sectionLabel: string, gradeLabel: string, n: number) => `${sectionLabel} ${gradeLabel} ${n}`;

/** 문제의 각도 구간 = 섹션 최대 각도 기준 */
export const problemAngleClass = (section: Pick<WallSection, 'maxAngleDeg'>): AngleClass => angleClassOf(section.maxAngleDeg);

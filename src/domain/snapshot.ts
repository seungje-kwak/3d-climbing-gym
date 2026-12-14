// 세트 스냅샷 형식 (PRD US-003): 섹션별 세트·홀드·공식 문제.
// npm run import:procedural(개발용) / import:planner(세팅 도구 파일, 나중에)가 만들고, npm run seed와 목 백엔드가 읽음
import type { Vec3 } from './vec.ts';
import type { HoldRole, HoldType } from './holds.ts';
import type { GradeId } from './grades.ts';
import type { AngleClass } from './geometry.ts';

export type SetSource = 'photo' | 'planner' | 'procedural';
export type FootRule = 'selected' | 'free';

export const STYLE_TAGS = [
  '크림피',
  '슬로피',
  '핀치',
  '파워',
  '다이나믹',
  '코디네이션',
  '밸런스·테크니컬',
  '발 기술',
  '지구력',
] as const;
export type StyleTag = (typeof STYLE_TAGS)[number];

export interface HoldSnap {
  /** 섹션 안에서 유일 ('H12') */
  key: string;
  kind: 'hold' | 'volume';
  /** 붙어 있는 면 id (walls.js) */
  facet: string;
  /** 벽 위 위치 (m, walls.js 좌표계) */
  pos: Vec3;
  /** 벽면 법선 축 회전 (도, 벽의 위쪽 기준) */
  rotDeg: number;
  sizeWcm: number;
  sizeHcm: number;
  type: HoldType;
  colorHex: string;
  colorName: string;
  onVolumeKey?: string;
}

export interface ProblemHoldRef {
  key: string;
  role: HoldRole;
}

export interface ProblemSnap {
  slug: string;
  name: string;
  gradeId: GradeId;
  setterName: string;
  styleTags: StyleTag[];
  footRule: FootRule;
  holds: ProblemHoldRef[];
  mainHoldType: HoldType;
  angleClass: AngleClass;
}

export interface SetSnap {
  sectionId: string;
  setNo: number;
  source: SetSource;
  /** YYYY-MM-DD */
  setAt: string;
  plannedRemovalAt: string | null;
  /** 사진 등록이면 추정 위치 오차 (cm), 그 밖은 0 */
  positionErrorCm: number;
  holds: HoldSnap[];
  problems: ProblemSnap[];
}

export interface Snapshot {
  version: 1;
  gym: string;
  source: SetSource;
  sets: SetSnap[];
}

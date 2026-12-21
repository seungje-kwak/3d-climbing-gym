// 홀드 종류 (옛 3D 코드의 HOLD_TYPES와 같은 목록 + 볼륨). 2D 정면도 모양과 3D 기본 모양이 함께 씀
export type HoldType = 'jug' | 'crimp' | 'sloper' | 'pinch' | 'pocket' | 'rail' | 'macro' | 'foot' | 'volume';
export type HoldRole = 'start' | 'hand' | 'foot' | 'top';

export interface HoldTypeDef {
  label: string;
  /** 2D 정면도 모양 */
  shape: 'circle' | 'ellipse' | 'bar' | 'blob' | 'ring' | 'poly';
  /** 3D 기본 모양 배율 (가로, 세로, 두께) — 잰 크기에 맞게 늘리고 줄임 */
  s: [number, number, number];
  /** 사진에서 잰 크기가 없을 때 쓰는 기본 크기 (가로·세로 cm) */
  defaultCm: [number, number];
}

// 순서가 곧 우선순위 (주요 홀드 종류가 같은 수일 때 앞선 것, PRD 7.3절 6)
export const HOLD_TYPES: Record<HoldType, HoldTypeDef> = {
  jug: { label: '저그', shape: 'ellipse', s: [1.0, 0.72, 0.72], defaultCm: [16, 11] },
  crimp: { label: '크림프', shape: 'bar', s: [1.0, 0.34, 0.38], defaultCm: [10, 4] },
  sloper: { label: '슬로퍼', shape: 'circle', s: [1.0, 0.85, 0.42], defaultCm: [20, 17] },
  pinch: { label: '핀치', shape: 'ellipse', s: [0.42, 1.0, 0.55], defaultCm: [7, 16] },
  pocket: { label: '포켓', shape: 'ring', s: [0.8, 0.8, 0.6], defaultCm: [10, 10] },
  rail: { label: '레일', shape: 'bar', s: [1.7, 0.3, 0.34], defaultCm: [28, 5] },
  macro: { label: '매크로', shape: 'blob', s: [1.3, 1.0, 0.5], defaultCm: [38, 28] },
  foot: { label: '풋', shape: 'circle', s: [0.6, 0.48, 0.4], defaultCm: [6, 5] },
  volume: { label: '볼륨', shape: 'poly', s: [1, 1, 0.4], defaultCm: [60, 50] },
};

export const HOLD_TYPE_ORDER = Object.keys(HOLD_TYPES) as HoldType[];

export const ROLE_LETTER: Record<HoldRole, string> = { start: 'S', hand: 'H', foot: 'F', top: 'T' };
export const ROLE_LABEL: Record<HoldRole, string> = { start: '시작', hand: '손', foot: '발', top: '완등' };
/** 역할 글자 배지 색 (2D 정면도·만들기 팔레트) */
export const ROLE_COLOR: Record<HoldRole, string> = { start: '#1f7a3d', hand: '#2b2b2e', foot: '#6b6b70', top: '#b3261e' };

// 홀드 색 이름표 (사진에서 잰 색을 가장 가까운 이름으로, PRD 7.3절 3)
export const HOLD_COLOR_NAMES: Record<string, string> = {
  red: '빨강',
  orange: '주황',
  yellow: '노랑',
  green: '초록',
  blue: '파랑',
  purple: '보라',
  pink: '분홍',
  white: '흰색',
  black: '검정',
  gray: '회색',
  brown: '갈색',
};

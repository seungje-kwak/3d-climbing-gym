// 유저 문제 만들기의 홀드 고르기 상태 (PRD US-013): 역할 지정·해제, 되돌리기·다시 하기, 전체 지우기, 역할별 개수.
// 2D 만들기 화면과 3D pick 모드가 함께 씀
import type { HoldRole } from './holds.ts';
import { USER_PROBLEM_RULES } from './userProblem.ts';

export interface PickedHold {
  holdId: string;
  role: HoldRole;
}

export interface PickState {
  sectionId: string | null;
  /** 고른 순서대로 */
  holds: PickedHold[];
}

export interface PickHistory {
  past: PickState[];
  present: PickState;
  future: PickState[];
}

export type PickAction =
  | { type: 'toggle'; holdId: string; role: HoldRole }
  | { type: 'section'; sectionId: string }
  | { type: 'clear' }
  | { type: 'undo' }
  | { type: 'redo' }
  /** 저장해 둔 상태 불러오기 (되돌리기 기록은 비움) */
  | { type: 'load'; state: PickState };

const HISTORY_MAX = 100;

export const emptyPick = (sectionId: string | null = null): PickState => ({ sectionId, holds: [] });
export const startHistory = (state: PickState): PickHistory => ({ past: [], present: state, future: [] });

/**
 * 홀드 하나 누르기: 안 고른 홀드면 그 역할로 지정, 같은 역할이면 해제, 다른 역할이면 역할만 바꿈.
 * 40개가 차면 새 홀드는 더하지 않음 (같은 상태를 그대로 돌려줌)
 */
export function toggleHold(state: PickState, holdId: string, role: HoldRole): PickState {
  const at = state.holds.findIndex((h) => h.holdId === holdId);
  if (at < 0) {
    if (state.holds.length >= USER_PROBLEM_RULES.maxHolds) return state;
    return { ...state, holds: [...state.holds, { holdId, role }] };
  }
  if (state.holds[at].role === role) return { ...state, holds: state.holds.filter((_, i) => i !== at) };
  return { ...state, holds: state.holds.map((h, i) => (i === at ? { holdId, role } : h)) };
}

/** 섹션 바꾸기: 다른 섹션으로 가면 고른 홀드를 비움 (한 섹션 안의 홀드만) */
export function changeSection(state: PickState, sectionId: string): PickState {
  if (state.sectionId === sectionId) return state;
  return { sectionId, holds: [] };
}

function next(state: PickState, action: Exclude<PickAction, { type: 'undo' | 'redo' | 'load' }>): PickState {
  switch (action.type) {
    case 'toggle':
      return toggleHold(state, action.holdId, action.role);
    case 'section':
      return changeSection(state, action.sectionId);
    case 'clear':
      return state.holds.length ? { ...state, holds: [] } : state;
  }
}

/** 되돌리기 기록이 붙은 상태 변경. 아무것도 바뀌지 않으면 같은 객체를 돌려줌 */
export function pickReducer(h: PickHistory, action: PickAction): PickHistory {
  switch (action.type) {
    case 'undo': {
      const prev = h.past.at(-1);
      return prev ? { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] } : h;
    }
    case 'redo': {
      const [first, ...rest] = h.future;
      return first ? { past: [...h.past, h.present], present: first, future: rest } : h;
    }
    case 'load':
      return startHistory(action.state);
    default: {
      const state = next(h.present, action);
      if (state === h.present) return h;
      return { past: [...h.past, h.present].slice(-HISTORY_MAX), present: state, future: [] };
    }
  }
}

/** 역할별 개수 */
export function roleCounts(holds: readonly PickedHold[]): Record<HoldRole, number> {
  const c: Record<HoldRole, number> = { start: 0, hand: 0, foot: 0, top: 0 };
  for (const h of holds) c[h.role]++;
  return c;
}

/** 고른 홀드 → 역할 지도 (화면 강조용) */
export const pickEmphasis = (holds: readonly PickedHold[]) => new Map(holds.map((h) => [h.holdId, h.role] as const));

export const isFull = (state: PickState) => state.holds.length >= USER_PROBLEM_RULES.maxHolds;

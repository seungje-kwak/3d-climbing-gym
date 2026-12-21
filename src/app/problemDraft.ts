// 유저 문제 만들기의 로컬 임시 저장 (US-013 "로컬 임시 저장 복원"). 2D 만들기 화면과 3D pick 모드가 같은 값을 읽고 씀.
// 서버에 저장하면 지움. 이 브라우저에만 남음
import { storage } from '../api/storage.ts';
import type { FootRule, StyleTag } from '../domain/snapshot.ts';
import type { GradeId } from '../domain/grades.ts';
import type { PickState } from '../domain/pick.ts';

export interface ProblemInfoDraft {
  name: string;
  proposedGradeId: GradeId | null;
  footRule: FootRule;
  description: string;
  styleTags: StyleTag[];
}

export interface ProblemDraft {
  v: 1;
  /** 고치는 문제 id (새 문제면 null) */
  problemId: string | null;
  pick: PickState;
  info: ProblemInfoDraft;
  savedAt: number;
}

export const emptyInfo = (): ProblemInfoDraft => ({ name: '', proposedGradeId: null, footRule: 'selected', description: '', styleTags: [] });

/** 3D로 고르러 갔다가 돌아왔는지 (돌아오면 "이어서 해요" 안내를 띄우지 않음) */
export const PICK_3D_FLAG = 'fb-pick-3d';

const key = (problemId: string | null) => `fb-problem-draft:${problemId ?? 'new'}`;

const ROLES = ['start', 'hand', 'foot', 'top'];

function isDraft(d: unknown): d is ProblemDraft {
  const x = d as ProblemDraft;
  return (
    !!x &&
    x.v === 1 &&
    typeof x.info?.name === 'string' &&
    typeof x.info.description === 'string' &&
    Array.isArray(x.info.styleTags) &&
    Array.isArray(x.pick?.holds) &&
    x.pick.holds.every((h) => typeof h?.holdId === 'string' && ROLES.includes(h.role))
  );
}

export function loadDraft(problemId: string | null): ProblemDraft | null {
  try {
    const raw = storage.get(key(problemId));
    const d: unknown = raw ? JSON.parse(raw) : null;
    return isDraft(d) && d.problemId === problemId ? d : null;
  } catch {
    return null;
  }
}

export function saveDraft(d: Omit<ProblemDraft, 'v' | 'savedAt'>) {
  storage.set(key(d.problemId), JSON.stringify({ ...d, v: 1, savedAt: Date.now() } satisfies ProblemDraft));
}

export const clearDraft = (problemId: string | null) => storage.remove(key(problemId));

/** 3D pick 모드 주소의 값 ↔ 문제 id ('new' = 새 문제) */
export const pickParam = (problemId: string | null) => problemId ?? 'new';
export const problemIdOfPickParam = (v: string) => (v === 'new' ? null : v);

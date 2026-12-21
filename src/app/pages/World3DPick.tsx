// 3D 월드의 홀드 고르기 (pick 모드, PRD US-013): 유저 문제 만들기 화면에서 "3D로 고르기"로 들어옴.
// 2D와 같은 방식: 역할 팔레트를 고르고 홀드를 누르면 지정, 같은 역할로 다시 누르면 해제. 만드는 문제의 섹션 홀드만.
// 고른 결과는 이 브라우저의 임시 저장(problemDraft.ts)에 바로 남고, "다 골랐어요"로 만들기 화면에 돌아가면 이어서 보임
import { useEffect, useReducer, useRef, useState, type RefObject } from 'react';
import type { WorldApi } from '../../world/createWorld.ts';
import type { GymView } from '../gymView.ts';
import { RolePalette } from '../components/RolePalette.tsx';
import { IconClose } from '../components/Icons.tsx';
import { emptyPick, isFull, pickEmphasis, pickReducer, roleCounts, startHistory, type PickAction } from '../../domain/pick.ts';
import { USER_PROBLEM_RULES, validateProblemHolds } from '../../domain/userProblem.ts';
import type { HoldRole } from '../../domain/holds.ts';
import { emptyInfo, loadDraft, problemIdOfPickParam, saveDraft, type ProblemDraft } from '../problemDraft.ts';

type DraftBody = Omit<ProblemDraft, 'v' | 'savedAt'>;

export function World3DPick({
  world,
  view,
  pickArg,
  section,
  topRef,
  bottomRef,
  onDone,
}: {
  world: WorldApi;
  view: GymView;
  /** 주소의 pick 값 ('new' 또는 고치는 문제 id) */
  pickArg: string;
  /** 주소의 section (임시 저장이 없을 때 시작 섹션) */
  section: string | null;
  topRef: RefObject<HTMLDivElement | null>;
  bottomRef: RefObject<HTMLDivElement | null>;
  onDone: () => void;
}) {
  const problemId = problemIdOfPickParam(pickArg);
  const [draft] = useState<DraftBody>(() => {
    const saved = loadDraft(problemId);
    if (saved) return saved;
    // 임시 저장이 없으면 (주소로 바로 들어옴) 공개된 내 문제 또는 빈 문제에서 시작
    const p = problemId ? view.problemById.get(problemId) : undefined;
    return {
      problemId,
      pick: p
        ? { sectionId: p.sectionId, holds: p.holds.map((h) => ({ ...h })) }
        : emptyPick(view.activeSet.has(section ?? '') ? section : null),
      info: p
        ? { name: p.name, proposedGradeId: p.gradeId, footRule: p.footRule, description: p.description, styleTags: [...p.styleTags] }
        : emptyInfo(),
    };
  });
  const [hist, dispatch] = useReducer(pickReducer, draft.pick, startHistory);
  const [role, setRole] = useState<HoldRole>('start');
  const [note, setNote] = useState('');
  const pick = hist.present;
  const set = pick.sectionId ? view.activeSet.get(pick.sectionId) : undefined;
  const sectionLabel = pick.sectionId ? (view.sectionById.get(pick.sectionId)?.label ?? pick.sectionId) : '';

  const act = (a: PickAction) => {
    setNote('');
    dispatch(a);
  };

  // 고르는 중 표시 + 바뀔 때마다 임시 저장 (만들기 화면이 그대로 이어받음)
  useEffect(() => {
    world.setMode('pick');
    return () => world.setMode('browse');
  }, [world]);
  useEffect(() => {
    world.showRoles(pickEmphasis(pick.holds), 'pick');
  }, [world, pick]);
  useEffect(() => {
    saveDraft({ ...draft, pick });
  }, [draft, pick]);

  // 홀드 누르기 (최신 역할·상태는 ref로)
  const latest = useRef({ role, pick, set, sectionLabel });
  latest.current = { role, pick, set, sectionLabel };
  useEffect(
    () =>
      world.on('holdClick', (id) => {
        const { role: r, pick: cur, set: s, sectionLabel: label } = latest.current;
        const h = view.holdById.get(id);
        if (!h || !s || h.setId !== s.id) {
          setNote(s ? `지금 만드는 문제는 ${label} 홀드만 고를 수 있어요` : '만들기 화면에서 섹션을 먼저 골라 주세요');
          return;
        }
        if (isFull(cur) && !cur.holds.some((x) => x.holdId === id)) {
          setNote(`홀드는 ${USER_PROBLEM_RULES.maxHolds}개까지 고를 수 있어요`);
          return;
        }
        setNote('');
        dispatch({ type: 'toggle', holdId: id, role: r });
      }),
    [world, view],
  );

  const errors = validateProblemHolds(
    pick.holds.map((h) => {
      const row = view.holdById.get(h.holdId);
      return { key: h.holdId, role: h.role, sectionId: row?.sectionId ?? '?', setId: row?.setId ?? '?' };
    }),
    set?.id,
  );
  const summary = !pick.holds.length ? '역할을 고르고 홀드를 눌러 보세요' : errors.length ? errors[0] : '✓ 규칙에 맞아요';

  return (
    <>
      <div className="world-top" ref={topRef}>
        <button type="button" className="btn world-close" onClick={onDone} data-testid="pick-done">
          <IconClose size={18} /> 다 골랐어요
        </button>
        <div className="world-card pick-card" aria-live="polite">
          <strong>홀드 고르기{sectionLabel ? ` · ${sectionLabel}` : ''}</strong>
          <span className={`small${pick.holds.length && !errors.length ? ' pick-ok' : ''}`} data-testid="pick-summary">
            {summary}
          </span>
        </div>
        {note && (
          <p className="world-notice" role="status">
            {note}
          </p>
        )}
      </div>
      <div className="world-bottom pick-bottom" ref={bottomRef}>
        <div className="pick-panel">
          <RolePalette role={role} onRole={setRole} counts={roleCounts(pick.holds)} />
          <div className="editor-tools">
            <button type="button" className="btn btn-small btn-ghost" onClick={() => act({ type: 'undo' })} disabled={!hist.past.length}>
              되돌리기
            </button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => act({ type: 'redo' })} disabled={!hist.future.length}>
              다시 하기
            </button>
            <button type="button" className="btn btn-small btn-ghost" onClick={() => act({ type: 'clear' })} disabled={!pick.holds.length}>
              전체 지우기
            </button>
            <span className="small hold-total">
              모두 {pick.holds.length}/{USER_PROBLEM_RULES.maxHolds}
            </span>
          </div>
        </div>
      </div>
    </>
  );
}

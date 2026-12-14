// 영상에 문제 연결 (US-010): 섹션 → 문제 목록, 또는 정면도에서 홀드를 눌러 그 홀드를 쓰는 문제만.
// 문제 상세에서 시작했으면 미리 골라져 있음
import { useMemo, useState } from 'react';
import type { ProblemRow } from '../../api/types.ts';
import type { HoldRole } from '../../domain/holds.ts';
import { isActive, type GymView } from '../gymView.ts';
import { GradeChip } from './GradeChip.tsx';
import { WallElevation } from './WallElevation.tsx';
import { Empty } from './States.tsx';

/** 영상을 붙일 수 있는 문제: 지금 벽에 있는 활성 문제 */
export const pickable = (p: ProblemRow, view: GymView) => p.status === 'active' && isActive(p, view);

export function ProblemSummary({ p, view }: { p: ProblemRow; view: GymView }) {
  return (
    <span className="problem-summary">
      <GradeChip gradeId={p.gradeId} proposed={p.kind === 'user'} />
      <span className="problem-row-main">
        <span className="problem-name">{p.name}</span>
        <span className="problem-meta">
          <span>{view.sectionById.get(p.sectionId)?.label}</span>
          {p.kind === 'user' && <span className="badge">유저 문제</span>}
        </span>
      </span>
    </span>
  );
}

export function ProblemPicker({ view, value, onChange }: { view: GymView; value: string | null; onChange: (problemId: string) => void }) {
  const chosen = value ? view.problemById.get(value) : undefined;
  const [open, setOpen] = useState(!chosen);
  const sections = view.sections.filter((s) => view.activeSet.has(s.id));
  const [sectionId, setSectionId] = useState(chosen?.sectionId ?? sections[0]?.id ?? '');
  const [hold, setHold] = useState<string | null>(null);
  const set = view.activeSet.get(sectionId);
  const problems = useMemo(() => {
    if (!set) return [];
    const all = view.data.problems.filter((p) => p.setId === set.id && pickable(p, view));
    return hold ? all.filter((p) => p.holds.some((h) => h.holdId === hold)) : all;
  }, [view, set, hold]);
  const emphasis = useMemo(
    () => (chosen && chosen.setId === set?.id ? new Map<string, HoldRole>(chosen.holds.map((h) => [h.holdId, h.role])) : null),
    [chosen, set],
  );

  if (!open && chosen) {
    return (
      <div className="picked">
        <ProblemSummary p={chosen} view={view} />
        <button type="button" className="btn btn-small btn-outline" onClick={() => setOpen(true)}>
          다른 문제 고르기
        </button>
      </div>
    );
  }

  return (
    <div className="picker">
      <div className="chips" role="group" aria-label="섹션">
        {sections.map((s) => (
          <button
            key={s.id}
            type="button"
            className="chip"
            aria-pressed={s.id === sectionId}
            onClick={() => {
              setSectionId(s.id);
              setHold(null);
            }}
          >
            {s.label}
          </button>
        ))}
      </div>
      {set && (
        <div className="picker-wall">
          <WallElevation
            elevation={view.elevation(sectionId)}
            holds={view.holdsBySet.get(set.id) ?? []}
            emphasis={emphasis}
            selected={hold}
            onHoldClick={(id) => setHold((h) => (h === id ? null : id))}
            label={`${view.sectionById.get(sectionId)?.label} 정면도: 홀드를 누르면 그 홀드를 쓰는 문제만 보여요`}
          />
        </div>
      )}
      <div className="picker-head">
        <span className="muted small">
          {hold ? `고른 홀드를 쓰는 문제 ${problems.length}개` : '홀드를 누르면 그 홀드를 쓰는 문제만 보여요'}
        </span>
        {hold && (
          <button type="button" className="link-btn" onClick={() => setHold(null)}>
            홀드 고르기 풀기
          </button>
        )}
      </div>
      {problems.length === 0 ? (
        <Empty>{hold ? '이 홀드를 쓰는 문제가 없어요' : '이 섹션에는 지금 문제가 없어요'}</Empty>
      ) : (
        <ul className="problem-list pick-list" role="radiogroup" aria-label="문제">
          {problems.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                role="radio"
                aria-checked={p.id === value}
                className="problem-row pick-row"
                onClick={() => {
                  onChange(p.id);
                  setOpen(false);
                }}
              >
                <ProblemSummary p={p} view={view} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

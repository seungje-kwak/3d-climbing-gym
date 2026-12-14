// 문제 목록 + 공식/유저 탭, 난이도 필터, 정렬 (US-006). 상태는 주소 검색어에 둬서 뒤로 가기에도 남음
import { useSearchParams } from 'react-router';
import type { ProblemRow as P } from '../../api/types.ts';
import { GRADES, gradeById, gradeBadgeText } from '../../domain/grades.ts';
import type { GymView } from '../gymView.ts';
import { ProblemRow } from './ProblemRow.tsx';
import { Empty } from './States.tsx';

type Sort = 'grade' | 'videos' | 'new';
const SORTS: [Sort, string][] = [
  ['grade', '난이도순'],
  ['videos', '영상 많은 순'],
  ['new', '최신순'],
];

export function ProblemList({ problems, view, showSection }: { problems: P[]; view: GymView; showSection?: boolean }) {
  const [params, setParams] = useSearchParams();
  const kind = params.get('kind') === 'user' ? 'user' : 'official';
  const sort = (SORTS.find(([s]) => s === params.get('sort'))?.[0] ?? 'grade') as Sort;
  const grades = new Set((params.get('grade') ?? '').split(',').filter(Boolean));
  const set = (k: string, v: string | null) => {
    const next = new URLSearchParams(params);
    if (v) next.set(k, v);
    else next.delete(k);
    setParams(next, { replace: true });
  };
  const toggleGrade = (id: string) => {
    const next = new Set(grades);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    set('grade', [...next].join(',') || null);
  };

  const counts = { official: problems.filter((p) => p.kind === 'official').length, user: problems.filter((p) => p.kind === 'user').length };
  const list = problems
    .filter((p) => p.kind === kind && (!grades.size || grades.has(p.gradeId)))
    .sort((a, b) => {
      if (sort === 'videos') return b.videoCount - a.videoCount || gradeById(a.gradeId).level - gradeById(b.gradeId).level;
      if (sort === 'new') return b.createdAt.localeCompare(a.createdAt);
      return gradeById(a.gradeId).level - gradeById(b.gradeId).level || a.name.localeCompare(b.name, 'ko');
    });

  return (
    <div className="problem-list-wrap">
      <div className="tabs-inline" role="tablist" aria-label="문제 종류">
        {(['official', 'user'] as const).map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} onClick={() => set('kind', k === 'official' ? null : k)}>
            {k === 'official' ? '공식 문제' : '유저 문제'} <span className="count">{counts[k]}</span>
          </button>
        ))}
      </div>
      <div className="filters">
        <div className="grade-filter" role="group" aria-label="난이도 필터">
          <button type="button" className="chip" aria-pressed={!grades.size} onClick={() => set('grade', null)}>
            전체
          </button>
          {GRADES.map((g) => (
            <button
              key={g.id}
              type="button"
              className="chip"
              aria-pressed={grades.has(g.id)}
              onClick={() => toggleGrade(g.id)}
              aria-label={g.label}
            >
              <span className="grade-swatch" style={{ background: g.hex, color: g.ink }} aria-hidden>
                {gradeBadgeText(g)}
              </span>
              <span className="chip-text">{g.label}</span>
            </button>
          ))}
        </div>
        <label className="sort">
          <span className="sr-only">정렬</span>
          <select value={sort} onChange={(e) => set('sort', e.target.value === 'grade' ? null : e.target.value)}>
            {SORTS.map(([s, label]) => (
              <option key={s} value={s}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      {list.length === 0 ? (
        <Empty>{grades.size ? '이 난이도의 문제가 없어요' : '아직 문제가 없어요'}</Empty>
      ) : (
        <ul className="problem-list">
          {list.map((p) => (
            <ProblemRow key={p.id} p={p} view={view} showSection={showSection} />
          ))}
        </ul>
      )}
    </div>
  );
}

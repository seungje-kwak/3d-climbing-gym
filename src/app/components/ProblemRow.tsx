// 문제 한 줄 (US-006): 테이프 색 칩 + 난이도 이름, 문제 이름, 영상 수, 철거 D-n
import { Link } from 'react-router';
import type { ProblemRow as P } from '../../api/types.ts';
import { removalBadge, todayYmd } from '../../domain/format.ts';
import { GradeChip } from './GradeChip.tsx';
import { IconVideo } from './Icons.tsx';
import { problemDates, type GymView } from '../gymView.ts';

export function ProblemRow({ p, view, showSection }: { p: P; view: GymView; showSection?: boolean }) {
  const set = view.setById.get(p.setId);
  const badge = set?.status === 'active' ? removalBadge(problemDates(p, set).plannedRemovalAt, todayYmd()) : null;
  return (
    <li>
      <Link to={`/gym/ara/problems/${p.slug}`} className="problem-row" data-testid="problem-row">
        <GradeChip gradeId={p.gradeId} proposed={p.kind === 'user'} />
        <span className="problem-row-main">
          <span className="problem-name">{p.name}</span>
          <span className="problem-meta">
            {showSection && <span>{view.sectionById.get(p.sectionId)?.label}</span>}
            {p.kind === 'user' && <span className="badge">유저 문제 · {p.creatorNickname}</span>}
            {set?.status === 'archived' && <span className="badge">지난 문제</span>}
            {badge && <span className="badge warn">{badge}</span>}
          </span>
        </span>
        <span className="video-count" aria-label={`영상 ${p.videoCount}개`}>
          <IconVideo size={16} />
          {p.videoCount}
        </span>
      </Link>
    </li>
  );
}

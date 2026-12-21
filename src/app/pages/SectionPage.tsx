// 섹션 화면 (US-006, US-008): 위에 세팅 사진(없으면 정면도), 아래 문제 목록. 홀드를 누르면 그 홀드를 쓰는 문제
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useGym } from '../gymView.ts';
import { ErrorState, Skeleton, Empty } from '../components/States.tsx';
import { WallView } from '../components/WallView.tsx';
import { ProblemList } from '../components/ProblemList.tsx';
import { HoldSheet } from '../components/HoldSheet.tsx';
import { IconBack } from '../components/Icons.tsx';
import { formatDate } from '../../domain/format.ts';
import { NotFoundPage } from './NotFoundPage.tsx';

export function SectionPage() {
  const { sectionId = '' } = useParams();
  const { view, isLoading, isError, refetch } = useGym();
  const [hold, setHold] = useState<string | null>(null);
  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading || !view) return <Skeleton height={320} />;
  const sec = view.sectionById.get(sectionId);
  if (!sec) return <NotFoundPage what="섹션" />;
  const set = view.activeSet.get(sec.id);
  const problems = set ? view.data.problems.filter((p) => p.setId === set.id && p.status === 'active') : [];
  return (
    <div className="page">
      <header className="page-head">
        <Link to="/gym/ara" className="back">
          <IconBack /> 문제
        </Link>
        <h1>{sec.label}</h1>
        {set && <p className="muted">{formatDate(set.setAt)} 세팅 · 홀드를 누르면 그 홀드를 쓰는 문제를 보여 줘요</p>}
      </header>
      {set ? (
        <WallView view={view} set={set} onHoldClick={setHold} selected={hold} />
      ) : (
        <Empty>이 섹션은 아직 세팅 정보가 없어요</Empty>
      )}
      {set && (view.holdsBySet.get(set.id)?.length ?? 0) > 0 && (
        <div className="row section-make">
          <Link to={`/gym/ara/problems/new?section=${sec.id}`} className="btn btn-small btn-ghost">
            이 섹션에 유저 문제 만들기
          </Link>
        </div>
      )}
      <ProblemList problems={problems} view={view} />
      {hold && <HoldSheet view={view} holdId={hold} onClose={() => setHold(null)} />}
    </div>
  );
}

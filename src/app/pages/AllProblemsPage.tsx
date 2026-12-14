// 전체 문제 (US-006): 섹션 구분 없이 모든 활성 문제 (난이도 필터와 함께 쓰기 좋게)
import { Link } from 'react-router';
import { isActive, useGym } from '../gymView.ts';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { ProblemList } from '../components/ProblemList.tsx';
import { IconBack } from '../components/Icons.tsx';

export function AllProblemsPage() {
  const { view, isLoading, isError, refetch } = useGym();
  return (
    <div className="page">
      <header className="page-head">
        <Link to="/gym/ara" className="back">
          <IconBack /> 문제
        </Link>
        <h1>전체 문제</h1>
      </header>
      {isError && <ErrorState onRetry={() => refetch()} />}
      {isLoading && <Skeleton height={300} />}
      {view && <ProblemList problems={view.data.problems.filter((p) => isActive(p, view))} view={view} showSection />}
    </div>
  );
}

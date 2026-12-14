// 문제 탭 (US-006): 층 → 벽 → 섹션 목록. 섹션 카드에 이름, 작은 정면도, 활성 문제 수, 세팅일
import { Link } from 'react-router';
import { isActive, useGym } from '../gymView.ts';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { WallElevation } from '../components/WallElevation.tsx';
import { View3DButton } from '../components/View3DButton.tsx';
import { formatDate } from '../../domain/format.ts';
import { ANGLE_CLASS_LABEL } from '../../domain/geometry.ts';

export function GymPage() {
  const { view, isLoading, isError, refetch } = useGym();
  return (
    <div className="page">
      <header className="page-head">
        <h1>문제</h1>
        <div className="row">
          <Link to="/gym/ara/problems" className="btn btn-small">
            전체 문제 보기
          </Link>
          <View3DButton small label="암장 3D로 보기" />
        </div>
      </header>
      {isError && <ErrorState onRetry={() => refetch()} />}
      {isLoading && <Skeleton height={300} />}
      {view && (
        <section aria-labelledby="floor-1f">
          <h2 id="floor-1f" className="floor-title">
            1층 · 컴피 벽
          </h2>
          <ul className="section-grid">
            {view.sections.map((sec) => {
              const set = view.activeSet.get(sec.id);
              const count = set ? view.data.problems.filter((p) => p.setId === set.id && isActive(p, view)).length : 0;
              return (
                <li key={sec.id}>
                  <Link to={`/gym/ara/sections/${sec.id}`} className="card section-card" data-testid="section-card">
                    <WallElevation
                      elevation={view.elevation(sec.id)}
                      holds={set ? (view.holdsBySet.get(set.id) ?? []) : []}
                      compact
                      label={`${sec.label} 정면도`}
                    />
                    <div className="section-card-info">
                      <strong>{sec.label}</strong>
                      <span className="muted">
                        {ANGLE_CLASS_LABEL[sec.angleClass]} · 활성 문제 {count}개
                      </span>
                      <span className="muted small">{set ? `${formatDate(set.setAt)} 세팅` : '세팅 정보 없음'}</span>
                    </div>
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}

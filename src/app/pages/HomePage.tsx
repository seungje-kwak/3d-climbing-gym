// 홈 (피드). 팔로우·영상이 생기기 전(3단계 전)에는 최근 뉴셋, 철거 예정, 섹션 바로가기를 보여 줌
import { Link } from 'react-router';
import { useApi } from '../ApiContext.tsx';
import { isActive, useGym } from '../gymView.ts';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { WallElevation } from '../components/WallElevation.tsx';
import { formatDate, removalBadge, todayYmd } from '../../domain/format.ts';
import { GradeChip } from '../components/GradeChip.tsx';
import { gradeById } from '../../domain/grades.ts';

export function HomePage() {
  const { session } = useApi();
  const { view, isLoading, isError, refetch } = useGym();
  const today = todayYmd();
  return (
    <div className="page">
      <header className="page-head">
        <h1>픽스볼더 아라점</h1>
        <p className="muted">문제·영상·기록을 한곳에서 · 비공식 커뮤니티</p>
      </header>
      {!session && (
        <div className="card hero">
          <p>아이디 하나로 바로 시작해요. 비밀번호도 인증도 없어요.</p>
          <div className="row">
            <Link to="/signup" className="btn">
              시작하기
            </Link>
            <Link to="/login" className="btn btn-ghost">
              로그인
            </Link>
          </div>
        </div>
      )}
      {isError && <ErrorState onRetry={() => refetch()} />}
      {isLoading && <Skeleton height={220} />}
      {view && (
        <>
          <section>
            <h2 className="section-title">최근 뉴셋</h2>
            <ul className="newset-list">
              {[...view.activeSet.values()]
                .sort((a, b) => b.setAt.localeCompare(a.setAt))
                .map((set) => {
                  const sec = view.sectionById.get(set.sectionId)!;
                  const probs = view.data.problems.filter((p) => p.setId === set.id && p.kind === 'official' && isActive(p, view));
                  const badge = removalBadge(set.plannedRemovalAt, today);
                  const levels = [...new Set(probs.map((p) => p.gradeId))].sort((a, b) => gradeById(a).level - gradeById(b).level);
                  return (
                    <li key={set.id}>
                      <Link to={`/gym/ara/sections/${sec.id}`} className="card newset">
                        <WallElevation
                          elevation={view.elevation(sec.id)}
                          holds={view.holdsBySet.get(set.id) ?? []}
                          compact
                          label={`${sec.label} 정면도`}
                        />
                        <div className="newset-info">
                          <strong>{sec.label}</strong>
                          <span className="muted">
                            {formatDate(set.setAt)} 세팅 · 공식 문제 {probs.length}개
                          </span>
                          <span className="grade-row">
                            {levels.map((g) => (
                              <GradeChip key={g} gradeId={g} showLabel={false} />
                            ))}
                          </span>
                          {badge && <span className="badge warn">{badge}</span>}
                        </div>
                      </Link>
                    </li>
                  );
                })}
            </ul>
          </section>
          <section className="card subtle">
            <h2 className="section-title">이번 주 인기 영상</h2>
            <p className="muted">영상 올리기가 열리면 여기에 모여요.</p>
          </section>
        </>
      )}
    </div>
  );
}

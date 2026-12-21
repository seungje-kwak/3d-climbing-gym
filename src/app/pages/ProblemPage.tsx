// 문제 상세 (US-007): 세팅 사진·정면도(문제 홀드 강조) + "3D로 보기" → 핵심 정보 → (2단계: 기록 버튼, 체형별 완등률) → 영상(US-011) → (2단계: 대화)
// 이 페이지는 3D 묶음을 내려받지 않음
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { problemDates, useGym } from '../gymView.ts';
import { useApi } from '../ApiContext.tsx';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { ProblemVideos } from '../components/Videos.tsx';
import { WallView } from '../components/WallView.tsx';
import { GradeChip } from '../components/GradeChip.tsx';
import { HoldSheet } from '../components/HoldSheet.tsx';
import { IconBack, IconShare } from '../components/Icons.tsx';
import { ReportButton } from '../components/ReportButton.tsx';
import { gradeById } from '../../domain/grades.ts';
import { ANGLE_CLASS_LABEL } from '../../domain/geometry.ts';
import { HOLD_TYPES, type HoldRole } from '../../domain/holds.ts';
import { formatDate, isMaskedName, removalBadge, todayYmd } from '../../domain/format.ts';
import { NotFoundPage } from './NotFoundPage.tsx';
import { IN_FRAME_DEMO } from '../buildMode.ts';

async function share(title: string): Promise<string> {
  if (IN_FRAME_DEMO) return '시연 페이지에서는 문제 링크를 따로 만들 수 없어요';
  const url = location.href;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try {
      await navigator.share({ title, url });
      return '';
    } catch (e) {
      // 사용자가 닫았으면 끝. 공유 창을 못 띄우는 곳이면 링크 복사로
      if ((e as Error).name === 'AbortError') return '';
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    return '링크를 복사했어요';
  } catch {
    return url;
  }
}

export function ProblemPage() {
  const { slug = '' } = useParams();
  const { view, isLoading, isError, refetch } = useGym();
  const { session } = useApi();
  const navigate = useNavigate();
  const [hold, setHold] = useState<string | null>(null);
  const [toast, setToast] = useState('');
  const p = view?.problemBySlug.get(slug);
  const emphasis = useMemo(() => (p ? new Map<string, HoldRole>(p.holds.map((h) => [h.holdId, h.role])) : null), [p]);

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading || !view) {
    return (
      <div className="page">
        <Skeleton height={260} />
      </div>
    );
  }
  if (!p || p.status === 'hidden') return <NotFoundPage what="문제" />;
  const set = view.setById.get(p.setId)!;
  const sec = view.sectionById.get(p.sectionId)!;
  const g = gradeById(p.gradeId);
  const past = set.status === 'archived';
  const kept = p.kind === 'user' && p.status === 'archived' && !past;
  const dates = problemDates(p, set);
  const badge = past || kept ? null : removalBadge(dates.plannedRemovalAt, todayYmd());
  const user = p.kind === 'user';
  const mine = user && !!session && session.userId === p.creatorId;
  const open = p.status === 'active' && !past;

  return (
    <div className="page problem-page">
      <header className="page-head">
        <Link to={`/gym/ara/sections/${sec.id}`} className="back">
          <IconBack /> {sec.label}
        </Link>
        <div className="title-row">
          <h1>{p.name}</h1>
          <button
            type="button"
            className="icon-btn"
            aria-label="공유"
            onClick={async () => {
              const msg = await share(p.name);
              if (msg) {
                setToast(msg);
                setTimeout(() => setToast(''), 2500);
              }
            }}
          >
            <IconShare />
          </button>
        </div>
        <div className="row wrap">
          <GradeChip gradeId={p.gradeId} proposed={p.kind === 'user'} />
          <span className="muted">단계 {g.level}</span>
          {user && <span className="badge user-badge">유저 문제</span>}
          {past && <span className="badge">지난 문제</span>}
          {kept && <span className="badge">보관된 문제</span>}
          {badge && <span className="badge warn">{badge}</span>}
          {mine && (
            <Link to={`/gym/ara/problems/${p.slug}/edit`} className="btn btn-small btn-ghost edit-link">
              고치기
            </Link>
          )}
          {user && !mine && (
            <ReportButton
              targetType="problem"
              targetId={p.id}
              ownerId={p.creatorId}
              className="btn btn-small btn-ghost edit-link"
              onHidden={() => navigate(`/gym/ara/sections/${sec.id}`, { replace: true })}
            />
          )}
        </div>
      </header>

      <div className="problem-layout">
        <div className="problem-wall">
          <WallView
            view={view}
            set={set}
            emphasis={emphasis}
            onHoldClick={setHold}
            selected={hold}
            problemSlug={p.slug}
            fitTo="emphasis"
            dim={user ? 'user' : 'official'}
          />
        </div>
        <div className="problem-info">
          <dl className="info-grid">
            <dt>벽·섹션</dt>
            <dd>1층 컴피 벽 · {sec.label}</dd>
            <dt>각도</dt>
            <dd>{ANGLE_CLASS_LABEL[p.angleClass]}</dd>
            <dt>주요 홀드</dt>
            <dd>{HOLD_TYPES[p.mainHoldType].label}</dd>
            <dt>발 규칙</dt>
            <dd>{p.footRule === 'selected' ? '고른 발만' : '발 자유'}</dd>
            {p.styleTags.length > 0 && (
              <>
                <dt>스타일</dt>
                <dd className="tags">
                  {p.styleTags.map((t) => (
                    <span key={t} className="tag-chip">
                      {t}
                    </span>
                  ))}
                </dd>
              </>
            )}
            <dt>{user ? '만든 사람' : '세터'}</dt>
            <dd>
              {user ? (
                !isMaskedName(p.creatorNickname) ? (
                  <Link to={`/u/${encodeURIComponent(p.creatorNickname!)}`}>{p.creatorNickname}</Link>
                ) : (
                  <span className="muted">{p.creatorNickname ?? '탈퇴한 사용자'}</span>
                )
              ) : (
                (p.setterName ?? '세터')
              )}
            </dd>
            <dt>{user ? '만든 날' : '세팅일'}</dt>
            <dd>{formatDate(user ? p.createdAt.slice(0, 10) : dates.setOn)}</dd>
          </dl>
          {p.description && <p className="description">{p.description}</p>}

          {/* 2단계 자리: 기록 버튼(플래시·완등·시도), 체감 난이도, 리치 의존 배지, 체형별 완등 인원 (US-024 ~ US-030) */}

          <ProblemVideos problemId={p.id} fallbackCount={p.videoCount} uploadHref={open ? `/record/video?problem=${p.slug}` : undefined} />

          {/* 2단계 자리: 대화 탭 (US-032) */}
        </div>
      </div>
      {hold && <HoldSheet view={view} holdId={hold} onClose={() => setHold(null)} />}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

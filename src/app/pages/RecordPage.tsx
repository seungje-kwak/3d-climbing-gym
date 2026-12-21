// 기록 탭 (+): 영상 올리기 · 인스타그램 링크 공유 (US-009, US-012) · 유저 문제 만들기 (US-013)
// + 내 영상 (상태·고치기), 내 문제 (임시 저장·공개·보관). 완등 기록은 2단계에서
import { useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { LoginPrompt } from '../RequireLogin.tsx';
import { useGym } from '../gymView.ts';
import { Empty, ErrorState, Skeleton } from '../components/States.tsx';
import { VideoThumb } from '../components/Videos.tsx';
import { IconVideo, IconWall } from '../components/Icons.tsx';
import { GradeChip } from '../components/GradeChip.tsx';
import { RESULT_LABEL, VISIBILITY_LABEL, formatDuration } from '../../domain/video.ts';
import { formatDate } from '../../domain/format.ts';
import type { MyProblem, VideoRow } from '../../api/types.ts';

const STATUS: Record<VideoRow['status'], [string, string]> = {
  uploading: ['올리다 멈춤', 'warn'],
  published: ['게시됨', 'ok'],
  failed: ['실패', 'warn'],
  hidden: ['숨김됨', 'warn'],
};

function MyVideos() {
  const { api, session } = useApi();
  const { view } = useGym();
  const queryClient = useQueryClient();
  const q = useQuery({ queryKey: ['my-videos', session?.userId], queryFn: () => api.listMyVideos(), enabled: !!session });
  const drop = useMutation({
    mutationFn: (id: string) => api.cancelVideoUpload(id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['my-videos'] }),
  });
  if (q.isError) return <ErrorState onRetry={() => q.refetch()} />;
  if (q.isLoading || !q.data) return <Skeleton height={120} />;
  if (q.data.length === 0) return <Empty>아직 올린 영상이 없어요</Empty>;
  return (
    <ul className="my-videos">
      {q.data.map((v) => {
        const p = view?.problemById.get(v.problemId);
        const [label, tone] = STATUS[v.status];
        return (
          <li key={v.id} className="my-video" data-testid="my-video">
            <span className="video-thumb small">
              <VideoThumb v={v} />
            </span>
            <span className="my-video-main">
              {p ? (
                <Link to={`/gym/ara/problems/${p.slug}${v.status === 'published' ? `?video=${v.id}` : ''}`} className="problem-name">
                  {p.name}
                </Link>
              ) : (
                <span className="problem-name">지난 문제</span>
              )}
              <span className="video-meta">
                <span>{RESULT_LABEL[v.result]}</span>
                {v.durationMs != null && <span>{formatDuration(v.durationMs)}</span>}
                <span>{v.provider === 'instagram' ? '인스타그램' : '직접 올림'}</span>
                <span>{formatDate(v.createdAt)}</span>
              </span>
              <span className="row wrap">
                <span className={`badge ${tone}`}>{label}</span>
                <span className="badge">{VISIBILITY_LABEL[v.visibility]}</span>
                {v.instagram?.gone && <span className="badge warn">볼 수 없는 영상</span>}
              </span>
              {v.status === 'hidden' && v.hiddenReason && <span className="muted small">숨김됨: {v.hiddenReason}</span>}
            </span>
            {v.status === 'uploading' ? (
              <button type="button" className="btn btn-small btn-ghost" onClick={() => drop.mutate(v.id)} disabled={drop.isPending}>
                지우기
              </button>
            ) : v.status !== 'hidden' ? (
              <Link to={`/videos/${v.id}/edit`} className="btn btn-small btn-ghost">
                고치기
              </Link>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

const PROBLEM_STATUS: Record<MyProblem['status'], [string, string]> = {
  draft: ['임시 저장', 'warn'],
  active: ['공개', 'ok'],
  archived: ['보관', ''],
  hidden: ['숨김됨', 'warn'],
};

function MyProblems() {
  const { api, session } = useApi();
  const { view } = useGym();
  const q = useQuery({ queryKey: ['my-problems', session?.userId], queryFn: () => api.listMyProblems(), enabled: !!session });
  if (q.isError) return <ErrorState onRetry={() => q.refetch()} />;
  if (q.isLoading || !q.data) return <Skeleton height={100} />;
  if (q.data.length === 0) return <Empty>아직 만든 문제가 없어요</Empty>;
  return (
    <ul className="my-problems">
      {q.data.map((p) => {
        const [label, tone] = PROBLEM_STATUS[p.status];
        const sec = view?.sectionById.get(p.sectionId);
        const old = view && view.setById.get(p.setId)?.status !== 'active';
        const canView = p.status === 'active' || p.status === 'archived';
        return (
          <li key={p.id} className="my-problem" data-testid="my-problem">
            <GradeChip gradeId={p.gradeId} showLabel={false} />
            <span className="my-problem-main">
              {canView ? (
                <Link to={`/gym/ara/problems/${p.slug}`} className="problem-name">
                  {p.name}
                </Link>
              ) : (
                <span className="problem-name">{p.name}</span>
              )}
              <span className="video-meta">
                <span>{sec?.label ?? p.sectionId}</span>
                <span>홀드 {p.holds.length}개</span>
                {p.lockVideos > 0 && <span>영상 {p.lockVideos}</span>}
              </span>
              <span className="row wrap">
                <span className={`badge ${tone}`}>{label}</span>
                {old && <span className="badge">지난 세트</span>}
              </span>
              {p.status === 'hidden' && <span className="muted small">숨김됨: {p.hiddenReason ?? '신고'}</span>}
            </span>
            {p.status !== 'hidden' && (
              <Link to={`/gym/ara/problems/${p.slug}/edit`} className="btn btn-small btn-ghost">
                {p.status === 'draft' ? '이어서 만들기' : '고치기'}
              </Link>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function RecordPage() {
  const { session } = useApi();
  const location = useLocation();
  const [notice] = useState(() => (location.state as { notice?: string } | null)?.notice ?? '');
  const [params] = useSearchParams();
  const { view } = useGym();
  const p = view?.problemBySlug.get(params.get('problem') ?? '');
  const q = p ? `&problem=${p.slug}` : '';
  return (
    <div className="page narrow">
      <h1>기록</h1>
      {!session && <LoginPrompt action="영상을 올리거나 문제를 만들려면" />}
      {notice && (
        <p className="callout ok-callout" role="status">
          {notice}
        </p>
      )}
      {p && (
        <p className="muted">
          고른 문제: <Link to={`/gym/ara/problems/${p.slug}`}>{p.name}</Link>
        </p>
      )}
      <div className="record-actions">
        <Link to={`/record/video?mode=file${q}`} className="action-card">
          <IconVideo size={28} />
          <strong>영상 올리기</strong>
          <span className="muted small">폰으로 찍은 영상을 브라우저에서 줄여 올려요 (2분까지)</span>
        </Link>
        <Link to={`/record/video?mode=link${q}`} className="action-card">
          <span className="ig-mark" aria-hidden>
            IG
          </span>
          <strong>인스타그램 링크로 공유</strong>
          <span className="muted small">이미 인스타그램에 올렸다면 다시 올리지 않고 링크로</span>
        </Link>
        <Link to="/gym/ara/problems/new" className="action-card">
          <IconWall size={28} />
          <strong>유저 문제 만들기</strong>
          <span className="muted small">벽의 홀드를 골라 나만의 문제를 내요 (2D·3D)</span>
        </Link>
      </div>

      {session && (
        <section className="record-section" aria-labelledby="my-videos-title">
          <h2 id="my-videos-title" className="section-title">
            내 영상
          </h2>
          <MyVideos />
        </section>
      )}

      {session && (
        <section className="record-section" aria-labelledby="my-problems-title">
          <h2 id="my-problems-title" className="section-title">
            내 문제
          </h2>
          <MyProblems />
        </section>
      )}

      <ul className="coming">
        <li>
          <strong>완등·시도 기록</strong>
          <span>플래시 / 완등 / 시도를 한 번에 눌러 남겨요. 2단계에서 열려요.</span>
        </li>
      </ul>
    </div>
  );
}

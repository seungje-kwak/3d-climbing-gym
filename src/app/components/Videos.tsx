// 영상 보기 (US-011, US-012): 문제 상세의 영상 카드 목록 + 재생 창
//  - 카드: 썸네일, 길이, 업로더, 결과 배지, 촬영일, 좋아요 수, 출처(직접 올림 / 인스타그램)
//  - 정렬: 완등 먼저, 그 안에서 좋아요 순
//  - 직접 올린 영상: 1×·0.5×·0.25×, 전체 화면. 인스타그램: 카드를 누른 뒤에만 embed.js를 받음
import { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import type { VideoRow } from '../../api/types.ts';
import { RESULT_LABEL, formatDuration, sortVideos } from '../../domain/video.ts';
import { formatDate, isMaskedName } from '../../domain/format.ts';
import { IN_FRAME_DEMO } from '../buildMode.ts';
import { Sheet } from './Sheet.tsx';
import { ReportButton } from './ReportButton.tsx';
import { Empty, ErrorState, Skeleton } from './States.tsx';

const STATUS_LABEL: Record<VideoRow['status'], string> = { uploading: '올리는 중', published: '게시됨', failed: '실패', hidden: '숨김됨' };

export function useProblemVideos(problemId: string) {
  const { api, session } = useApi();
  return useQuery({ queryKey: ['videos', problemId, session?.userId ?? null], queryFn: () => api.listProblemVideos(problemId) });
}

/** uploadHref가 없으면 (지난 문제·보관한 문제) 영상 올리기 버튼을 감춤 */
export function ProblemVideos({ problemId, fallbackCount, uploadHref }: { problemId: string; fallbackCount: number; uploadHref?: string }) {
  const q = useProblemVideos(problemId);
  const [params, setParams] = useSearchParams();
  const openId = params.get('video');
  const videos = q.data ? sortVideos(q.data) : null;
  const open = videos?.find((v) => v.id === openId) ?? null;
  const setOpen = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set('video', id);
    else next.delete('video');
    setParams(next, { replace: true, preventScrollReset: true });
  };
  return (
    <section className="videos" aria-labelledby="videos-title">
      <div className="section-head">
        <h2 id="videos-title" className="section-title">
          영상 <span className="count">{videos?.length ?? fallbackCount}</span>
        </h2>
        {uploadHref && (
          <Link to={uploadHref} className="btn btn-small">
            영상 올리기
          </Link>
        )}
      </div>
      {q.isError && <ErrorState onRetry={() => q.refetch()} />}
      {q.isLoading && <Skeleton height={140} />}
      {videos && videos.length === 0 && <Empty>{uploadHref ? '아직 영상이 없어요. 첫 베타를 올려 주세요!' : '영상이 없어요'}</Empty>}
      {videos && videos.length > 0 && (
        <ul className="video-grid">
          {videos.map((v) => (
            <li key={v.id}>
              <VideoCard v={v} onOpen={() => setOpen(v.id)} />
            </li>
          ))}
        </ul>
      )}
      {open && <VideoSheet v={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

export function VideoThumb({ v }: { v: VideoRow }) {
  const [broken, setBroken] = useState(false);
  if (v.thumbUrl && !broken) return <img src={v.thumbUrl} alt="" loading="lazy" decoding="async" onError={() => setBroken(true)} />;
  return (
    <span className={v.provider === 'instagram' ? 'thumb-fallback ig' : 'thumb-fallback'}>
      {v.provider === 'instagram' ? 'Instagram' : '영상'}
    </span>
  );
}

export function VideoCard({ v, onOpen }: { v: VideoRow; onOpen: () => void }) {
  const label = `${v.uploaderNickname}의 ${RESULT_LABEL[v.result]} 영상${v.durationMs ? `, ${formatDuration(v.durationMs)}` : ''}`;
  return (
    <button type="button" className="video-card" onClick={onOpen} aria-label={label} data-testid="video-card">
      <span className="video-thumb">
        <VideoThumb v={v} />
        {v.durationMs != null && <span className="video-duration">{formatDuration(v.durationMs)}</span>}
        <span className={`result-badge ${v.result}`}>{RESULT_LABEL[v.result]}</span>
      </span>
      <span className="video-card-info">
        <span className="video-uploader">{v.uploaderNickname}</span>
        <span className="video-meta">
          {v.shotOn && <span>{formatDate(v.shotOn)}</span>}
          <span aria-label={`좋아요 ${v.likeCount}`}>♥ {v.likeCount}</span>
          <span>{v.provider === 'instagram' ? '인스타그램' : '직접 올림'}</span>
        </span>
        {(v.visibility === 'private' || v.status !== 'published' || v.instagram?.gone) && (
          <span className="row wrap">
            {v.visibility === 'private' && <span className="badge">나만 보기</span>}
            {v.status !== 'published' && <span className="badge warn">{STATUS_LABEL[v.status]}</span>}
            {v.instagram?.gone && <span className="badge warn">볼 수 없는 영상</span>}
          </span>
        )}
      </span>
    </button>
  );
}

const SPEEDS = [1, 0.5, 0.25] as const;

function UploadedPlayer({ v }: { v: VideoRow }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [speed, setSpeed] = useState<number>(1);
  useEffect(() => {
    if (ref.current) ref.current.playbackRate = speed;
  }, [speed]);
  if (!v.videoUrl) return <Empty>{v.status === 'hidden' ? '숨김된 영상이에요' : '아직 볼 수 없는 영상이에요'}</Empty>;
  const fullscreen = () => {
    const el = ref.current as (HTMLVideoElement & { webkitEnterFullscreen?: () => void }) | null;
    if (!el) return;
    if (el.requestFullscreen) void el.requestFullscreen().catch(() => el.webkitEnterFullscreen?.());
    else el.webkitEnterFullscreen?.();
  };
  return (
    <div className="player">
      <video
        ref={ref}
        src={v.videoUrl}
        poster={v.thumbUrl ?? undefined}
        controls
        playsInline
        preload="metadata"
        onLoadedMetadata={(e) => (e.currentTarget.playbackRate = speed)}
        data-testid="player"
      />
      <div className="player-bar">
        <div className="segmented" role="group" aria-label="재생 속도">
          {SPEEDS.map((s) => (
            <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)}>
              {s}×
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-small btn-outline" onClick={fullscreen}>
          전체 화면
        </button>
      </div>
    </div>
  );
}

declare global {
  interface Window {
    instgrm?: { Embeds: { process: () => void } };
  }
}

let embedJs: Promise<void> | null = null;
/** 인스타그램 embed.js: 카드를 눌렀을 때 처음 한 번만 받음 */
function loadEmbedJs(): Promise<void> {
  embedJs ??= new Promise<void>((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'https://www.instagram.com/embed.js';
    s.async = true;
    s.onload = () => resolve();
    s.onerror = () => {
      embedJs = null;
      s.remove();
      reject(new Error('embed.js'));
    };
    document.body.appendChild(s);
  });
  return embedJs;
}

function InstagramPlayer({ v }: { v: VideoRow }) {
  const box = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(IN_FRAME_DEMO);
  const ig = v.instagram!;
  useEffect(() => {
    const el = box.current;
    if (!el || ig.gone || IN_FRAME_DEMO) return;
    // React가 관리하지 않는 상자에 직접 넣음 (embed.js가 blockquote를 iframe으로 바꾸므로)
    const q = document.createElement('blockquote');
    q.className = 'instagram-media';
    q.setAttribute('data-instgrm-permalink', ig.url);
    q.setAttribute('data-instgrm-version', '14');
    q.textContent = '인스타그램 게시물 불러오는 중…';
    el.replaceChildren(q);
    let alive = true;
    loadEmbedJs()
      .then(() => alive && window.instgrm?.Embeds.process())
      .catch(() => {
        if (!alive) return;
        el.replaceChildren();
        setFailed(true);
      });
    return () => {
      alive = false;
      el.replaceChildren();
    };
  }, [ig.url, ig.gone]);
  if (ig.gone) return <Empty>볼 수 없는 영상이에요. 원본이 지워졌거나 비공개로 바뀌었어요</Empty>;
  return (
    <div className="ig-player">
      <div ref={box} className="ig-embed" data-testid="ig-embed" />
      {failed && <p className="muted small">이곳에서는 인스타그램 영상을 바로 재생할 수 없어요.</p>}
      <a href={ig.url} target="_blank" rel="noopener noreferrer" className="btn btn-small btn-outline">
        인스타그램에서 보기{ig.author ? ` (@${ig.author})` : ''}
      </a>
    </div>
  );
}

function LikeButton({ v }: { v: VideoRow }) {
  const { api, session } = useApi();
  const queryClient = useQueryClient();
  const [state, setState] = useState({ likeCount: v.likeCount, likedByMe: v.likedByMe });
  const like = useMutation({
    mutationFn: (liked: boolean) => api.setVideoLike(v.id, liked),
    onMutate: (liked) => setState((s) => ({ likeCount: s.likeCount + (liked ? 1 : -1), likedByMe: liked })),
    onSuccess: (r) => setState(r),
    onError: () => setState({ likeCount: v.likeCount, likedByMe: v.likedByMe }),
    onSettled: () => queryClient.invalidateQueries({ queryKey: ['videos', v.problemId] }),
  });
  if (!session) {
    return (
      <Link to="/login" state={{ from: location.pathname + location.search }} className="btn btn-small btn-outline">
        ♥ {state.likeCount} · 로그인하고 좋아요
      </Link>
    );
  }
  return (
    <button
      type="button"
      className={state.likedByMe ? 'btn btn-small like on' : 'btn btn-small btn-outline like'}
      aria-pressed={state.likedByMe}
      disabled={like.isPending || v.status !== 'published'}
      onClick={() => like.mutate(!state.likedByMe)}
    >
      ♥ 좋아요 {state.likeCount}
    </button>
  );
}

export function VideoSheet({ v, onClose }: { v: VideoRow; onClose: () => void }) {
  const { session } = useApi();
  const mine = session?.userId === v.uploaderId;
  return (
    <Sheet title={`${v.uploaderNickname} · ${RESULT_LABEL[v.result]}`} onClose={onClose}>
      {v.provider === 'upload' ? <UploadedPlayer v={v} /> : <InstagramPlayer v={v} />}
      <div className="video-detail">
        <div className="row wrap">
          <span className={`result-badge static ${v.result}`}>{RESULT_LABEL[v.result]}</span>
          {v.shotOn && <span className="muted small">{formatDate(v.shotOn)} 촬영</span>}
          <span className="muted small">{v.provider === 'instagram' ? '인스타그램' : '직접 올림'}</span>
          {v.visibility === 'private' && <span className="badge">나만 보기</span>}
          {!isMaskedName(v.uploaderNickname) && (
            <Link to={`/u/${encodeURIComponent(v.uploaderNickname)}`} className="small">
              {v.uploaderNickname} 프로필
            </Link>
          )}
        </div>
        {v.description && <p className="description">{v.description}</p>}
        {mine && v.status === 'hidden' && v.hiddenReason && <p className="callout warn">숨김됨: {v.hiddenReason}</p>}
        <div className="row wrap">
          <LikeButton key={`${v.id}:${v.likeCount}:${v.likedByMe}`} v={v} />
          {mine && v.status !== 'uploading' && (
            <Link to={`/videos/${v.id}/edit`} className="btn btn-small btn-ghost">
              고치기·지우기
            </Link>
          )}
          {!mine && v.status === 'published' && (
            <ReportButton targetType="video" targetId={v.id} ownerId={v.uploaderId} onHidden={onClose} />
          )}
        </div>
      </div>
    </Sheet>
  );
}

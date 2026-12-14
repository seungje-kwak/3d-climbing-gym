// 영상 올리기 (US-009, US-010, US-012): 영상 파일 또는 인스타그램 링크 → 문제 연결 → 정보 → 올리기
// 상태: 줄이는 중 → 올리는 중 → 게시됨 / 실패(사유, 다시 시도). 영상 줄이기 라이브러리는 파일을 고를 때 받음
import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { useGym } from '../gymView.ts';
import { LoginPrompt } from '../RequireLogin.tsx';
import { Loading, Skeleton, ErrorState } from '../components/States.tsx';
import { ProblemPicker, pickable } from '../components/ProblemPicker.tsx';
import { VideoMetaFields, emptyMeta, type VideoMeta } from '../components/VideoMetaFields.tsx';
import { IconBack } from '../components/Icons.tsx';
import {
  VIDEO_ACCEPT,
  VIDEO_RULES,
  compressionPlan,
  defaultThumbSec,
  descriptionError,
  durationError,
  fallbackDecision,
  formatBytes,
  formatDuration,
  shotDateError,
  sizeError,
  videoFileError,
} from '../../domain/video.ts';
import { INSTAGRAM_MESSAGES, parseInstagramUrl } from '../../domain/instagram.ts';
import { todayYmd } from '../../domain/format.ts';
import { UploadError, VideoUploader } from '../../api/uploader.ts';
import type { CreateUploadInput, VideoMetaInput, VideoRow } from '../../api/types.ts';
import type { VideoProbe } from '../../media/video.ts';

type Mode = 'file' | 'link';
const loadMedia = () => import('../../media/video.ts');

/** 고른 영상 파일과 확인 결과 */
interface Picked {
  file: File;
  url: string;
  probe: VideoProbe;
  /** compress: 브라우저에서 줄임 / upload-original: 줄일 수 없어 원본 그대로 / blocked: 줄일 수 없고 30MB 넘음 */
  plan: 'compress' | 'upload-original' | 'blocked';
  error: string | null;
}

type Phase =
  | { kind: 'idle' }
  | { kind: 'compressing'; progress: number }
  | { kind: 'uploading'; sent: number; total: number }
  | { kind: 'done'; video: VideoRow }
  | { kind: 'failed'; message: string; retryable: boolean };

const percent = (n: number) => `${Math.floor(n * 100)}%`;

function waitFor(el: HTMLVideoElement, event: string, ms = 4000): Promise<boolean> {
  return new Promise((resolve) => {
    const t = setTimeout(() => resolve(false), ms);
    el.addEventListener(
      event,
      () => {
        clearTimeout(t);
        resolve(true);
      },
      { once: true },
    );
  });
}

export default function VideoUploadPage() {
  const { api, session, sessionReady } = useApi();
  const { view, isLoading, isError, refetch } = useGym();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const mode: Mode = params.get('mode') === 'link' ? 'link' : 'file';
  const slug = params.get('problem') ?? '';

  const preset = view?.problemBySlug.get(slug);
  const [problemId, setProblemId] = useState<string | null>(null);
  const chosenId = problemId ?? (preset && view && pickable(preset, view) ? preset.id : null);
  const [meta, setMeta] = useState<VideoMeta>(emptyMeta);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState('');

  // 영상 파일
  const [picked, setPicked] = useState<Picked | null>(null);
  const [checking, setChecking] = useState(false);
  const [thumbSec, setThumbSec] = useState(0);
  const [previewBroken, setPreviewBroken] = useState(false);
  const videoEl = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>({ kind: 'idle' });
  const abort = useRef<AbortController | null>(null);
  const uploader = useRef<VideoUploader | null>(null);
  const [notice, setNotice] = useState('');

  // 인스타그램 링크
  const [link, setLink] = useState('');
  const parsed = useMemo(() => (link.trim() ? parseInstagramUrl(link) : null), [link]);
  const [sharing, setSharing] = useState(false);

  const left = useQuery({
    queryKey: ['uploads-left', session?.userId],
    queryFn: () => api.uploadsLeftToday(),
    enabled: !!session && mode === 'file',
  });

  const busy = phase.kind === 'compressing' || phase.kind === 'uploading' || sharing;
  /** 올리기를 시작한 뒤에는 입력을 바꿀 수 없음 (서버의 영상 행과 맞게) */
  const locked = busy || phase.kind === 'failed';

  // 줄이기 라이브러리를 미리 받아 둠 (파일을 고르면 바로 쓰게)
  useEffect(() => {
    if (mode === 'file') void loadMedia().catch(() => {});
  }, [mode]);

  // 올리는 중에 페이지를 떠나려 하면 묻기
  useEffect(() => {
    if (!busy) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [busy]);

  // 줄이기·올리기를 시작하거나 실패하면 상태 상자가 보이게 (모바일에서는 화면 아래에 있음)
  const statusBox = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (phase.kind !== 'idle' && phase.kind !== 'done') statusBox.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [phase.kind]);

  // 미리보기 주소 정리
  useEffect(() => () => (picked ? URL.revokeObjectURL(picked.url) : undefined), [picked]);
  useEffect(() => () => abort.current?.abort(), []);

  if (!sessionReady) return <Loading />;
  if (!session) {
    return (
      <div className="page narrow">
        <h1>영상 올리기</h1>
        <LoginPrompt action="영상을 올리려면" />
      </div>
    );
  }
  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (isLoading || !view) {
    return (
      <div className="page narrow">
        <Skeleton height={320} />
      </div>
    );
  }

  const chosen = chosenId ? view.problemById.get(chosenId) : undefined;
  const switchMode = (m: Mode) => {
    const next = new URLSearchParams(params);
    next.set('mode', m);
    setParams(next, { replace: true });
    setError('');
  };

  async function pickFile(file: File | undefined) {
    setError('');
    setNotice('');
    setPhase({ kind: 'idle' });
    uploader.current = null;
    setPreviewBroken(false);
    if (!file) return setPicked(null);
    const bad = videoFileError(file);
    const url = URL.createObjectURL(file);
    if (bad) {
      setPicked({
        file,
        url,
        probe: { durationSec: 0, width: 0, height: 0, decodable: false, hasAudio: false },
        plan: 'blocked',
        error: bad,
      });
      return;
    }
    setChecking(true);
    try {
      const media = await loadMedia();
      const probe = await media.probeVideo(file);
      const tooLong = durationError(probe.durationSec);
      const plan = (await media.canCompress(probe)) ? 'compress' : fallbackDecision(file.size);
      setPicked({
        file,
        url,
        probe,
        plan,
        error:
          tooLong ??
          (plan === 'blocked'
            ? `이 브라우저에서는 영상을 줄일 수 없어요. 원본이 ${formatBytes(file.size)}라 30MB가 넘어요. 이미 인스타그램에 올렸다면 링크로 공유해 주세요`
            : null),
      });
      setThumbSec(defaultThumbSec(probe.durationSec));
    } catch (e) {
      setPicked({
        file,
        url,
        probe: { durationSec: 0, width: 0, height: 0, decodable: false, hasAudio: false },
        plan: 'blocked',
        error: (e as Error).message,
      });
    } finally {
      setChecking(false);
    }
  }

  function metaInput(): VideoMetaInput | string {
    if (!chosenId) return '영상에 나온 문제를 골라 주세요';
    if (!meta.result) return '결과(완등 / 시도·부분 베타)를 골라 주세요';
    const bad = shotDateError(meta.shotOn || null, todayYmd()) ?? descriptionError(meta.description);
    if (bad) return bad;
    if (!consent) return '영상에 나오는 사람의 동의를 확인해 주세요';
    return {
      problemId: chosenId,
      result: meta.result,
      shotOn: meta.shotOn || null,
      description: meta.description.trim(),
      visibility: meta.visibility,
      consent,
    };
  }

  const refreshLists = (problem: string) => {
    void queryClient.invalidateQueries({ queryKey: ['gym'] });
    void queryClient.invalidateQueries({ queryKey: ['videos', problem] });
    void queryClient.invalidateQueries({ queryKey: ['my-videos'] });
    void queryClient.invalidateQueries({ queryKey: ['uploads-left'] });
  };

  /** 썸네일: 고른 시점의 화면 (그릴 수 없는 영상이면 기본 그림) */
  async function makeThumb(): Promise<Blob> {
    const media = await loadMedia();
    const el = videoEl.current;
    if (!el || previewBroken || !el.videoWidth) return media.placeholderThumb();
    if (Math.abs(el.currentTime - thumbSec) > 0.05) {
      el.currentTime = thumbSec;
      await waitFor(el, 'seeked');
    }
    try {
      return await media.thumbFromElement(el);
    } catch {
      return media.placeholderThumb();
    }
  }

  /** 올리기 (처음 또는 다시 시도: 남은 조각부터) */
  async function runUpload(up: VideoUploader, problem: string) {
    const ctrl = new AbortController();
    abort.current = ctrl;
    setPhase({ kind: 'uploading', sent: 0, total: up.total });
    try {
      const video = await up.run(ctrl.signal);
      refreshLists(problem);
      uploader.current = null;
      setPhase({ kind: 'done', video });
    } catch (e) {
      if (e instanceof UploadError && e.reason === 'canceled') {
        await up.cancel().catch(() => {});
        uploader.current = null;
        setPhase({ kind: 'idle' });
        setNotice('올리기를 그만뒀어요');
        return;
      }
      const err = e instanceof UploadError ? e : new UploadError('잠시 뒤 다시 해 주세요', 'server', true);
      setPhase({ kind: 'failed', message: err.message, retryable: err.retryable });
    }
  }

  async function submitFile() {
    if (!picked || picked.error) return setError(picked?.error ?? '올릴 영상을 골라 주세요');
    const m = metaInput();
    if (typeof m === 'string') return setError(m);
    if ((left.data ?? (await api.uploadsLeftToday())) <= 0)
      return setError(`영상은 하루 ${VIDEO_RULES.dailyLimit}개까지 올릴 수 있어요. 내일 다시 올려 주세요`);

    const thumb = await makeThumb();
    let blob: Blob = picked.file;
    let size = { width: picked.probe.width, height: picked.probe.height };
    if (picked.plan === 'compress') {
      const ctrl = new AbortController();
      abort.current = ctrl;
      setPhase({ kind: 'compressing', progress: 0 });
      try {
        const media = await loadMedia();
        const out = await media.compressVideo(picked.file, picked.probe, {
          signal: ctrl.signal,
          onProgress: (p) => setPhase({ kind: 'compressing', progress: p }),
        });
        blob = out.blob;
        size = { width: out.plan.width, height: out.plan.height };
        if (out.audioDropped) setNotice('이 브라우저에서는 소리를 담을 수 없어 소리 없이 올려요');
      } catch (e) {
        if ((e as { kind?: string }).kind === 'canceled') {
          setPhase({ kind: 'idle' });
          return setNotice('줄이기를 그만뒀어요');
        }
        // 줄이다 실패: 원본이 30MB 이하면 그대로
        if (fallbackDecision(picked.file.size) === 'blocked') {
          return setPhase({
            kind: 'failed',
            message: `영상을 줄이지 못했어요. 원본이 30MB가 넘어 올릴 수 없어요 (${(e as Error).message})`,
            retryable: false,
          });
        }
        setNotice('영상을 줄이지 못해 원본을 그대로 올려요');
      }
    }
    const tooBig = sizeError(blob.size);
    if (tooBig) return setPhase({ kind: 'failed', message: tooBig, retryable: false });

    const input: CreateUploadInput = {
      ...m,
      bytes: blob.size,
      thumbBytes: thumb.size,
      durationMs: Math.round(picked.probe.durationSec * 1000),
      width: size.width,
      height: size.height,
      contentType: blob.type || 'video/mp4',
      thumbType: thumb.type,
    };
    const up = new VideoUploader(api, input, blob, thumb, { onProgress: (sent, total) => setPhase({ kind: 'uploading', sent, total }) });
    uploader.current = up;
    await runUpload(up, m.problemId);
  }

  async function submitLink() {
    if (!parsed) return setError(INSTAGRAM_MESSAGES.unsupported);
    const m = metaInput();
    if (typeof m === 'string') return setError(m);
    setSharing(true);
    const r = await api.addInstagramVideo(link, m);
    setSharing(false);
    if (!r.ok) return setError(r.message);
    refreshLists(m.problemId);
    setPhase({ kind: 'done', video: r.value });
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    setNotice('');
    void (mode === 'file' ? submitFile() : submitLink());
  }

  const back = chosen ? `/gym/ara/problems/${chosen.slug}` : '/record';

  if (phase.kind === 'done') {
    const p = view.problemById.get(phase.video.problemId);
    return (
      <div className="page narrow">
        <div className="card upload-done" role="status">
          <h1>게시됐어요</h1>
          <p className="muted">
            {p?.name} · {phase.video.visibility === 'private' ? '나만 볼 수 있어요' : '모두가 볼 수 있어요'}
          </p>
          {notice && <p className="muted small">{notice}</p>}
          <div className="row wrap">
            {p && (
              <Link to={`/gym/ara/problems/${p.slug}?video=${phase.video.id}`} className="btn">
                영상 보기
              </Link>
            )}
            <button
              type="button"
              className="btn btn-ghost"
              onClick={() => {
                setPhase({ kind: 'idle' });
                setPicked(null);
                setLink('');
                setMeta(emptyMeta());
                setConsent(false);
                setNotice('');
              }}
            >
              하나 더 올리기
            </button>
          </div>
        </div>
      </div>
    );
  }

  const working = phase.kind === 'compressing' || phase.kind === 'uploading';
  return (
    <div className="page narrow upload-page">
      <header className="page-head">
        <button type="button" className="back link-btn" onClick={() => (history.length > 1 ? navigate(-1) : navigate(back))}>
          <IconBack /> 뒤로
        </button>
        <h1>{mode === 'file' ? '영상 올리기' : '인스타그램 링크로 공유'}</h1>
      </header>

      <div className="segmented mode-switch" role="group" aria-label="올리는 방법">
        <button type="button" aria-pressed={mode === 'file'} onClick={() => switchMode('file')} disabled={busy}>
          영상 파일
        </button>
        <button type="button" aria-pressed={mode === 'link'} onClick={() => switchMode('link')} disabled={busy}>
          인스타그램 링크
        </button>
      </div>

      <form onSubmit={submit} className="form upload-form" noValidate>
        {mode === 'file' ? (
          <section className="step" aria-labelledby="step-file">
            <h2 id="step-file">1. 영상 고르기</h2>
            <p className="muted small">
              mp4·mov·webm, 2분까지. 올리기 전에 브라우저에서 720p로 줄여요 (30MB 이하).{' '}
              {left.data != null && <strong>오늘 {left.data}개 더 올릴 수 있어요.</strong>}
            </p>
            <label className="file-pick">
              <input
                type="file"
                accept={VIDEO_ACCEPT}
                disabled={locked}
                onChange={(e) => void pickFile(e.target.files?.[0])}
                data-testid="video-file"
              />
              <span className="btn btn-outline">{picked ? '다른 영상 고르기' : '영상 파일 고르기'}</span>
            </label>
            <p className="muted small">
              이미 인스타그램에 올렸다면{' '}
              <button type="button" className="link-btn" onClick={() => switchMode('link')} disabled={busy}>
                링크로 공유하기
              </button>
            </p>
            {checking && <Loading label="영상 확인 중…" />}
            {picked && !checking && (
              <div className="picked-file">
                <p className="file-facts">
                  <strong>{picked.file.name}</strong>
                  <span className="muted small">
                    {picked.probe.durationSec > 0 && `${formatDuration(picked.probe.durationSec * 1000)} · `}
                    {picked.probe.width > 0 && `${picked.probe.width}×${picked.probe.height} · `}
                    {formatBytes(picked.file.size)}
                  </span>
                </p>
                {picked.error ? (
                  <p className="error" role="alert">
                    {picked.error}
                  </p>
                ) : (
                  <p className="muted small" data-testid="plan">
                    {picked.plan === 'compress'
                      ? `약 ${formatBytes(Math.min(compressionPlan(picked.probe).estimatedBytes, picked.file.size))}로 줄여서 올려요`
                      : `이 브라우저에서는 영상을 줄일 수 없어 원본(${formatBytes(picked.file.size)})을 그대로 올려요`}
                  </p>
                )}
                {!picked.error && (
                  <div className="thumb-pick">
                    <h3 className="list-title">썸네일</h3>
                    {previewBroken ? (
                      <p className="muted small">이 브라우저에서 미리 볼 수 없는 영상이라 기본 썸네일을 써요</p>
                    ) : (
                      <>
                        <video
                          ref={videoEl}
                          src={picked.url}
                          muted
                          playsInline
                          preload="auto"
                          className="thumb-preview"
                          onLoadedMetadata={(e) => (e.currentTarget.currentTime = thumbSec)}
                          onError={() => setPreviewBroken(true)}
                          aria-label="썸네일 미리보기"
                        />
                        <label className="range">
                          <span className="sr-only">썸네일 시점</span>
                          <input
                            type="range"
                            min={0}
                            max={Math.max(0, picked.probe.durationSec - 0.05)}
                            step={0.1}
                            value={thumbSec}
                            disabled={locked}
                            onChange={(e) => {
                              const t = Number(e.target.value);
                              setThumbSec(t);
                              if (videoEl.current) videoEl.current.currentTime = t;
                            }}
                          />
                          <span className="muted small">{formatDuration(thumbSec * 1000)} 장면</span>
                        </label>
                      </>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        ) : (
          <section className="step" aria-labelledby="step-link">
            <h2 id="step-link">1. 인스타그램 링크</h2>
            <label>
              <span>릴스·게시물 링크</span>
              <input
                type="url"
                inputMode="url"
                placeholder="https://www.instagram.com/reel/…"
                value={link}
                onChange={(e) => setLink(e.target.value)}
                aria-invalid={!!link.trim() && !parsed}
                autoCapitalize="none"
                spellCheck={false}
                disabled={busy}
              />
            </label>
            {link.trim() && (
              <p className={parsed ? 'muted small' : 'error'} role={parsed ? undefined : 'alert'}>
                {parsed ? `${parsed.kind === 'reel' ? '릴스' : '게시물'} · ${parsed.code}` : INSTAGRAM_MESSAGES.unsupported}
              </p>
            )}
            <div className="callout">
              <p>{INSTAGRAM_MESSAGES.limits}</p>
              <p className="muted small">{INSTAGRAM_MESSAGES.notPublic}. 저장할 때 인스타그램에 공개 게시물인지 확인해요.</p>
            </div>
          </section>
        )}

        <section className="step" aria-labelledby="step-problem">
          <h2 id="step-problem">
            2. 문제 연결 <em className="req">필수</em>
          </h2>
          <fieldset disabled={locked} className="plain">
            <ProblemPicker view={view} value={chosenId} onChange={setProblemId} />
          </fieldset>
        </section>

        <section className="step" aria-labelledby="step-info">
          <h2 id="step-info">3. 정보</h2>
          <VideoMetaFields meta={meta} onChange={setMeta} disabled={locked} />
          <label className="check">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} disabled={locked} />
            <span>
              영상에 다른 사람이 알아볼 수 있게 나오면 동의를 받았어요 <em className="req">필수</em>
            </span>
          </label>
        </section>

        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        {notice && !error && <p className="muted small">{notice}</p>}

        <div ref={statusBox}>
          {mode === 'file' && phase.kind !== 'idle' && (
            <UploadStatus
              phase={phase}
              onCancel={() => abort.current?.abort()}
              onRetry={() => {
                const up = uploader.current;
                if (phase.kind === 'failed' && phase.retryable && up && chosenId) return void runUpload(up, chosenId);
                // 이어 올릴 수 없으면 서버의 "올리는 중" 행을 지우고 처음으로
                void up?.cancel().catch(() => {});
                uploader.current = null;
                setPhase({ kind: 'idle' });
              }}
            />
          )}
        </div>

        {!working && phase.kind !== 'failed' && (
          <button type="submit" className="btn btn-block" disabled={busy || checking || (mode === 'file' && (!picked || !!picked.error))}>
            {mode === 'file' ? '올리기' : sharing ? '확인하는 중…' : '링크 공유하기'}
          </button>
        )}
      </form>
    </div>
  );
}

const STEPS = [
  ['compressing', '줄이는 중'],
  ['uploading', '올리는 중'],
  ['done', '게시됨'],
] as const;

function UploadStatus({ phase, onCancel, onRetry }: { phase: Phase; onCancel: () => void; onRetry: () => void }) {
  const at = phase.kind === 'compressing' ? 0 : phase.kind === 'uploading' ? 1 : phase.kind === 'done' ? 2 : -1;
  const value = phase.kind === 'compressing' ? phase.progress : phase.kind === 'uploading' ? phase.sent / Math.max(1, phase.total) : 0;
  const label = STEPS.find((_, i) => i === at)?.[1] ?? '';
  return (
    <div className="upload-status card" aria-live="polite" data-testid="upload-status">
      {phase.kind === 'failed' ? (
        <>
          <p className="error" role="alert">
            <strong>실패</strong> · {phase.message}
          </p>
          <button type="button" className="btn" onClick={onRetry}>
            {phase.retryable ? '다시 시도' : '처음으로'}
          </button>
        </>
      ) : (
        <>
          <ol className="steps">
            {STEPS.map(([key, label], i) => (
              <li key={key} className={i < at ? 'past' : i === at ? 'now' : ''} aria-current={i === at ? 'step' : undefined}>
                {label}
              </li>
            ))}
          </ol>
          <div
            className="progress"
            role="progressbar"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.floor(value * 100)}
            aria-label={label}
          >
            <span style={{ width: percent(value) }} />
          </div>
          <div className="row between">
            <strong data-testid="progress-text">
              {label} {percent(value)}
            </strong>
            <button type="button" className="btn btn-small btn-ghost" onClick={onCancel}>
              취소
            </button>
          </div>
        </>
      )}
    </div>
  );
}

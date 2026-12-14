// 영상 고치기·지우기 (US-010): 올린 사람만. 연결 문제·결과·촬영일·설명·공개 범위. 지우면 저장소 파일도 지움
import { useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { useGym } from '../gymView.ts';
import { LoginPrompt } from '../RequireLogin.tsx';
import { ErrorState, Loading, Skeleton } from '../components/States.tsx';
import { ProblemPicker } from '../components/ProblemPicker.tsx';
import { VideoMetaFields, type VideoMeta } from '../components/VideoMetaFields.tsx';
import { VideoThumb } from '../components/Videos.tsx';
import { IconBack } from '../components/Icons.tsx';
import { descriptionError, shotDateError } from '../../domain/video.ts';
import { todayYmd } from '../../domain/format.ts';
import type { VideoRow } from '../../api/types.ts';
import { NotFoundPage } from './NotFoundPage.tsx';

export function VideoEditPage() {
  const { id = '' } = useParams();
  const { api, session, sessionReady } = useApi();
  const { view } = useGym();
  const q = useQuery({ queryKey: ['video', id, session?.userId], queryFn: () => api.getVideo(id), enabled: sessionReady });

  if (!sessionReady || q.isLoading) return <Loading />;
  if (!session) {
    return (
      <div className="page narrow">
        <h1>영상 고치기</h1>
        <LoginPrompt action="영상을 고치려면" />
      </div>
    );
  }
  if (q.isError) return <ErrorState onRetry={() => q.refetch()} />;
  if (!q.data || q.data.uploaderId !== session.userId) return <NotFoundPage what="내 영상" />;
  if (!view) return <Skeleton height={320} />;
  return <EditForm v={q.data} />;
}

function EditForm({ v }: { v: VideoRow }) {
  const { api } = useApi();
  const { view } = useGym();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [problemId, setProblemId] = useState(v.problemId);
  const [meta, setMeta] = useState<VideoMeta>({
    result: v.result,
    shotOn: v.shotOn ?? '',
    description: v.description,
    visibility: v.visibility,
  });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['gym'] });
    void queryClient.invalidateQueries({ queryKey: ['videos'] });
    void queryClient.invalidateQueries({ queryKey: ['my-videos'] });
    void queryClient.invalidateQueries({ queryKey: ['video', v.id] });
  };

  async function save(e: FormEvent) {
    e.preventDefault();
    setError('');
    const bad = shotDateError(meta.shotOn || null, todayYmd()) ?? descriptionError(meta.description);
    if (bad || !meta.result) return setError(bad ?? '결과를 골라 주세요');
    setBusy(true);
    const r = await api.updateVideo(v.id, {
      problemId,
      result: meta.result,
      shotOn: meta.shotOn || null,
      description: meta.description.trim(),
      visibility: meta.visibility,
    });
    setBusy(false);
    if (!r.ok) return setError(r.message);
    refresh();
    const to = view?.problemById.get(r.value.problemId);
    navigate(to ? `/gym/ara/problems/${to.slug}?video=${r.value.id}` : '/record', { replace: true });
  }

  async function remove() {
    setBusy(true);
    try {
      await api.deleteVideo(v.id);
      refresh();
      navigate('/record', { replace: true });
    } catch (e) {
      setError((e as Error).message);
      setBusy(false);
    }
  }

  if (!view) return null;
  return (
    <div className="page narrow">
      <header className="page-head">
        <Link to="/record" className="back">
          <IconBack /> 기록
        </Link>
        <h1>영상 고치기</h1>
      </header>
      <div className="edit-head">
        <span className="video-thumb small">
          <VideoThumb v={v} />
        </span>
        <span className="muted small">
          {v.provider === 'instagram' ? '인스타그램 링크' : '직접 올린 영상'} · 영상 자체는 바꿀 수 없어요
        </span>
      </div>
      <form className="form" onSubmit={save} noValidate>
        <section className="step" aria-labelledby="edit-problem">
          <h2 id="edit-problem">연결한 문제</h2>
          <ProblemPicker view={view} value={problemId} onChange={setProblemId} />
        </section>
        <section className="step">
          <VideoMetaFields meta={meta} onChange={setMeta} disabled={busy} />
        </section>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-block" disabled={busy}>
          저장
        </button>
      </form>
      <section className="danger-zone">
        {confirm ? (
          <div className="card" role="alertdialog" aria-label="영상 지우기 확인">
            <p>
              <strong>정말 지울까요?</strong> 영상{v.provider === 'upload' ? '과 저장소 파일' : ''}이 지워지고 되돌릴 수 없어요.
            </p>
            <div className="row">
              <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>
                지우기
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)} disabled={busy}>
                그만두기
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="btn btn-ghost danger-text" onClick={() => setConfirm(true)}>
            영상 지우기
          </button>
        )}
      </section>
    </div>
  );
}

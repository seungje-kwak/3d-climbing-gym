// 6단계: 비교·공개 (PRD US-023). "사진과 3D 비교"(사진을 찍은 자리에서 본 3D), 공개 요약
// (새 문제 n개, 보관될 공식 문제 m개, 보관될 유저 문제 k개) → 사진 올리기 → 한 번에 공개. 공개 뒤 24시간 안에는 되돌리기
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PublishedSet, SetPublishItem } from '../../api/types.ts';
import { blobStore } from '../../api/blobStore.ts';
import type { WallSection } from '../../domain/geometry.ts';
import { wallModel } from '../../domain/geometry.ts';
import { validatePublish } from '../../domain/photoSet.ts';
import { buildPayload, type SetDraft } from '../../domain/setDraft.ts';
import { wallFacetSummary } from '../../domain/wallFacets.ts';
import { useApi } from '../ApiContext.tsx';
import { GYM_SLUG } from '../gymView.ts';
import { Draft3D } from './Draft3D.tsx';
import { draftHoldRows } from './draftRows.ts';
import { useBlobUrl } from './PhotoCanvas.tsx';

const FACETS = wallFacetSummary(wallModel());

function Compare({ draft, section }: { draft: SetDraft; section: WallSection }) {
  const [index, setIndex] = useState(0);
  const photo = draft.photos[Math.min(index, draft.photos.length - 1)];
  const url = useBlobUrl(photo.blobKey);
  const rows = useMemo(() => draftHoldRows(draft.holds, section.id), [draft.holds, section.id]);
  const view = useMemo(() => (photo.camera ? { camera: photo.camera, width: photo.width, height: photo.height } : null), [photo]);
  return (
    <section className="stack" aria-label="사진과 3D 비교">
      <div className="row wrap between">
        <h2 className="section-title">사진과 3D 비교</h2>
        {draft.photos.length > 1 && (
          <div className="segmented" role="group" aria-label="사진 고르기">
            {draft.photos.map((p, i) => (
              <button key={p.id} type="button" aria-pressed={p.id === photo.id} onClick={() => setIndex(i)}>
                사진 {i + 1}
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="compare" data-testid="compare">
        <figure>
          {url ? (
            <img src={url} alt={`세팅 사진 ${index + 1}`} style={{ aspectRatio: `${photo.width} / ${photo.height}` }} />
          ) : (
            <div className="skeleton" />
          )}
          <figcaption className="muted small">세팅 사진</figcaption>
        </figure>
        <figure>
          <Draft3D holds={rows} sectionId={section.id} photo={view} label="같은 자리에서 본 3D" />
          <figcaption className="muted small">같은 자리에서 본 3D</figcaption>
        </figure>
      </div>
      <p className="muted small">홀드 자리·색·크기가 사진과 같은지 봐 주세요. 다르면 확인·고치기로 돌아가요.</p>
    </section>
  );
}

export function PublishStep({
  draft,
  section,
  onBack,
  onPublished,
}: {
  draft: SetDraft;
  section: WallSection;
  onBack: () => void;
  onPublished: (r: PublishedSet) => void;
}) {
  const { api } = useApi();
  const qc = useQueryClient();
  const summary = useQuery({ queryKey: ['photo-set-summary', draft.sectionId], queryFn: () => api.photoSetSummary(draft.sectionId) });
  const [status, setStatus] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const holds = draft.holds.filter((h) => h.kind === 'hold').length;
  const volumes = draft.holds.length - holds;

  const publish = async () => {
    setErrors([]);
    try {
      // 1) 사진 올리기 (비공개 저장소)
      const fileKeys: Record<string, string> = {};
      for (const [i, p] of draft.photos.entries()) {
        setStatus(`사진 올리는 중 (${i + 1}/${draft.photos.length})`);
        const blob = await blobStore.get(p.blobKey);
        if (!blob) throw new Error('사진을 찾지 못했어요. 사진 단계에서 다시 올려 주세요');
        const up = await api.uploadSetPhoto(blob, { width: p.width, height: p.height });
        if (!up.ok) {
          setErrors(up.errors);
          return;
        }
        fileKeys[p.id] = up.value.fileKey;
      }
      // 2) 공개 내용 검사 (서버도 같은 규칙으로 다시 검사)
      setStatus('공개하는 중');
      const { payload } = buildPayload(draft, fileKeys);
      const local = validatePublish(payload, FACETS[draft.sectionId] ?? null);
      if (local.length) {
        setErrors(local);
        return;
      }
      const r = await api.publishPhotoSet(payload);
      if (!r.ok) {
        setErrors(r.errors);
        return;
      }
      await qc.invalidateQueries({ queryKey: ['gym', GYM_SLUG] });
      await qc.invalidateQueries({ queryKey: ['set-publishes'] });
      onPublished(r.value);
    } catch (e) {
      setErrors([e instanceof Error ? e.message : '공개하지 못했어요. 잠시 뒤 다시 해 주세요']);
    } finally {
      setStatus(null);
    }
  };

  const s = summary.data?.ok ? summary.data.value : null;
  return (
    <div className="stack">
      <Compare draft={draft} section={section} />
      <section className="card stack" aria-label="공개 요약" data-testid="publish-summary">
        <h2 className="section-title">공개 요약</h2>
        <ul className="publish-summary">
          <li>
            <strong>새 문제 {draft.problems.length}개</strong> · 홀드 {holds}개 · 볼륨 {volumes}개 · 사진 {draft.photos.length}장
          </li>
          {s ? (
            <>
              <li>
                지금 세트의 <strong>공식 문제 {s.archivedOfficial}개</strong>를 보관해요
              </li>
              <li>
                지금 세트 홀드로 만든 <strong>유저 문제 {s.archivedUser}개</strong>를 보관해요
              </li>
              <li className="muted small">
                {section.label} 세트 {s.setNo} · 세팅일 {draft.setAt}
                {draft.plannedRemovalAt ? ` · 철거 예정 ${draft.plannedRemovalAt}` : ''}
              </li>
            </>
          ) : (
            <li className="muted small">{summary.data && !summary.data.ok ? summary.data.message : '지금 세트를 확인하는 중…'}</li>
          )}
        </ul>
        <p className="muted small">
          보관한 문제의 영상·기록은 그대로 남아요. 공개하고 24시간 안에는, 새 세트에 영상·유저 문제가 없으면 되돌릴 수 있어요.
        </p>
        {errors.length > 0 && (
          <ul className="error" role="alert" data-testid="publish-errors">
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        )}
        {status && (
          <p className="muted" role="status">
            <span className="spinner" aria-hidden /> {status}
          </p>
        )}
        <div className="editor-actions">
          <button type="button" className="btn btn-outline" onClick={onBack} disabled={!!status}>
            문제 묶기로
          </button>
          <button type="button" className="btn" onClick={() => void publish()} disabled={!!status || !s} data-testid="publish">
            공개하기
          </button>
        </div>
      </section>
    </div>
  );
}

const ago = (iso: string) => {
  const m = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 60 * 24 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 60 / 24)}일 전`;
};

/** 최근 공개와 되돌리기 */
export function PublishHistory({ highlight }: { highlight?: string | null }) {
  const { api } = useApi();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['set-publishes'], queryFn: () => api.listSetPublishes() });
  const [confirm, setConfirm] = useState<string | null>(null);
  const undo = useMutation({
    mutationFn: (id: string) => api.undoPhotoSet(id),
    onSuccess: async () => {
      setConfirm(null);
      await qc.invalidateQueries({ queryKey: ['set-publishes'] });
      await qc.invalidateQueries({ queryKey: ['gym', GYM_SLUG] });
    },
  });
  const list: SetPublishItem[] = q.data?.ok ? q.data.value : [];
  if (!list.length) return null;
  return (
    <section className="stack" aria-label="최근 공개" data-testid="publish-history">
      <h2 className="section-title">최근 공개</h2>
      <ul className="history-list">
        {list.slice(0, 5).map((p) => (
          <li key={p.id} className={p.id === highlight ? 'now' : undefined}>
            <div>
              <strong>
                {p.sectionName} 세트 {p.setNo}
              </strong>{' '}
              <span className="muted small">
                {ago(p.publishedAt)} · 새 문제 {p.summary.newProblems ?? 0}개 · 보관 공식 {p.summary.archivedOfficial ?? 0} · 유저{' '}
                {p.summary.archivedUser ?? 0}
              </span>
              {p.undoneAt && <span className="badge">되돌림</span>}
            </div>
            {!p.undoneAt &&
              (p.undoBlocked ? (
                <span className="muted small">{p.undoBlocked}</span>
              ) : confirm === p.id ? (
                <span className="row wrap">
                  <span className="small">새 세트를 지우고 전 세트로 돌아가요.</span>
                  <button
                    type="button"
                    className="btn btn-small btn-danger"
                    onClick={() => undo.mutate(p.id)}
                    disabled={undo.isPending}
                    data-testid="undo-confirm"
                  >
                    되돌리기
                  </button>
                  <button type="button" className="btn btn-small btn-ghost" onClick={() => setConfirm(null)}>
                    그만
                  </button>
                </span>
              ) : (
                <button type="button" className="btn btn-small btn-outline" onClick={() => setConfirm(p.id)} data-testid="undo">
                  되돌리기
                </button>
              ))}
          </li>
        ))}
      </ul>
      {undo.data && !undo.data.ok && (
        <p className="error" role="alert">
          {undo.data.message}
        </p>
      )}
    </section>
  );
}

export function PublishedPanel({ result, section, onAnother }: { result: PublishedSet; section: WallSection; onAnother: () => void }) {
  return (
    <div className="stack" data-testid="published">
      <p className="callout ok">
        {section.label} 세트 {result.setNo}를 공개했어요 · 새 문제 {result.problems.length}개, 보관한 공식 문제 {result.archivedOfficial}개,
        유저 문제 {result.archivedUser}개
      </p>
      <div className="row wrap">
        <Link to={`/gym/ara/sections/${section.id}`} className="btn">
          섹션 보기
        </Link>
        {result.problems[0] && (
          <Link to={`/gym/ara/problems/${result.problems[0].slug}`} className="btn btn-outline">
            첫 문제 보기
          </Link>
        )}
        <button type="button" className="btn btn-ghost" onClick={onAnother}>
          다른 섹션 등록
        </button>
      </div>
      <PublishHistory highlight={result.publishId} />
    </div>
  );
}

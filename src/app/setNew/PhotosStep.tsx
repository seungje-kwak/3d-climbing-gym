// 1단계: 섹션·날짜 고르기, 세팅 사진 1~3장 (카메라 또는 파일). 찍는 법 안내 (PRD US-019)
import { useRef, useState } from 'react';
import { blobStore } from '../../api/blobStore.ts';
import type { WallSection } from '../../domain/geometry.ts';
import { PHOTO_SET_RULES } from '../../domain/photoSet.ts';
import { draftId, type DraftPhoto, type SetDraft } from '../../domain/setDraft.ts';
import { preparePhoto } from '../../media/photoPrep.ts';
import { draftPhotoKey } from './draftStore.ts';
import { makeDemoPhoto } from './demoPhoto.ts';
import { useBlobUrl } from './PhotoCanvas.tsx';

export const SHOOTING_GUIDE = '섹션 정면에서, 면의 네 모서리가 다 나오게, 광각(0.5배)은 쓰지 말고, 사람이 나오지 않게';

function ShootingGuide() {
  return (
    <figure className="shoot-guide">
      <svg viewBox="0 0 220 120" aria-hidden>
        <rect x="40" y="10" width="140" height="80" rx="4" fill="#f1efe9" stroke="#6b6d72" strokeWidth="2" />
        <polygon points="60,80 100,24 160,30 168,82" fill="#dcd8cf" stroke="#1b1c1e" strokeWidth="2" />
        {[
          [60, 80],
          [100, 24],
          [160, 30],
          [168, 82],
        ].map(([x, y]) => (
          <circle key={`${x}`} cx={x} cy={y} r="5" fill="#e8562a" />
        ))}
        <rect x="96" y="96" width="28" height="20" rx="4" fill="#1b1c1e" />
        <circle cx="110" cy="106" r="5" fill="#fff" />
        <text x="196" y="40" fontSize="11" fill="#b3261e">
          ✕ 0.5×
        </text>
        <text x="190" y="62" fontSize="11" fill="#b3261e">
          ✕ 사람
        </text>
      </svg>
      <figcaption>{SHOOTING_GUIDE}</figcaption>
    </figure>
  );
}

function PhotoThumb({ photo, n, onRemove }: { photo: DraftPhoto; n: number; onRemove: () => void }) {
  const url = useBlobUrl(photo.blobKey);
  return (
    <li className="set-photo-thumb">
      {url ? <img src={url} alt={`세팅 사진 ${n}`} /> : <span className="thumb-fallback" />}
      <span className="small muted">
        사진 {n} · {photo.width}×{photo.height}
        {photo.demoCamera ? ' · 시연용' : ''}
      </span>
      <button type="button" className="btn btn-small btn-ghost" onClick={onRemove}>
        빼기
      </button>
    </li>
  );
}

export function PhotosStep({
  draft,
  sections,
  demo,
  onChange,
  onNext,
}: {
  draft: SetDraft;
  sections: WallSection[];
  demo: boolean;
  onChange: (fn: (d: SetDraft) => SetDraft) => void;
  onNext: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const section = sections.find((s) => s.id === draft.sectionId)!;
  const full = draft.photos.length >= PHOTO_SET_RULES.maxPhotos;

  const add = async (make: () => Promise<{ blob: Blob; width: number; height: number; camera?: DraftPhoto['demoCamera'] }>) => {
    setError(null);
    try {
      const p = await make();
      const id = draftId('p');
      await blobStore.put(draftPhotoKey(id), p.blob);
      const photo: DraftPhoto = {
        id,
        blobKey: draftPhotoKey(id),
        width: p.width,
        height: p.height,
        pins: {},
        camera: null,
        errCm: 0,
        covered: [],
      };
      if (p.camera) photo.demoCamera = p.camera;
      // 사진이 바뀌면 그 뒤 단계(찾은 홀드·문제)는 다시
      onChange((d) => ({ ...d, photos: [...d.photos, photo], holds: [], detections: [], detector: null, problems: [] }));
    } catch (e) {
      setError(e instanceof Error ? e.message : '사진을 읽지 못했어요');
    }
  };

  const onFiles = async (files: FileList | null) => {
    if (!files?.length) return;
    const list = [...files].slice(0, PHOTO_SET_RULES.maxPhotos - draft.photos.length);
    for (const [i, f] of list.entries()) {
      setBusy(`사진 줄이는 중 (${i + 1}/${list.length})`);
      await add(() => preparePhoto(f));
    }
    setBusy(null);
    if (input.current) input.current.value = '';
  };

  const remove = async (p: DraftPhoto) => {
    await blobStore.delete(p.blobKey);
    onChange((d) => ({ ...d, photos: d.photos.filter((x) => x.id !== p.id), holds: [], detections: [], detector: null, problems: [] }));
  };

  return (
    <div className="stack">
      <div className="form">
        <label className="field">
          <span className="field-label">섹션</span>
          <select
            className="select"
            value={draft.sectionId}
            disabled={draft.photos.length > 0}
            onChange={(e) => onChange((d) => ({ ...d, sectionId: e.target.value }))}
            data-testid="set-section"
          >
            {sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          {draft.photos.length > 0 && <span className="muted small field-note">섹션을 바꾸려면 사진을 먼저 빼 주세요</span>}
        </label>
        <div className="date-pair">
          <label className="field">
            <span className="field-label">세팅일</span>
            <input type="date" value={draft.setAt} onChange={(e) => onChange((d) => ({ ...d, setAt: e.target.value }))} />
          </label>
          <label className="field">
            <span className="field-label">철거 예정일</span>
            <input
              type="date"
              value={draft.plannedRemovalAt ?? ''}
              onChange={(e) => onChange((d) => ({ ...d, plannedRemovalAt: e.target.value || null }))}
            />
          </label>
        </div>
      </div>

      <ShootingGuide />

      {draft.photos.length > 0 && (
        <ul className="set-photo-thumbs">
          {draft.photos.map((p, i) => (
            <PhotoThumb key={p.id} photo={p} n={i + 1} onRemove={() => void remove(p)} />
          ))}
        </ul>
      )}

      <div className="row wrap">
        <label className={`btn btn-outline${full || busy ? ' disabled' : ''}`}>
          사진 찍기·고르기
          <input
            ref={input}
            type="file"
            accept="image/*"
            capture="environment"
            multiple
            className="sr-only"
            disabled={full || !!busy}
            onChange={(e) => void onFiles(e.target.files)}
            data-testid="set-photo-input"
          />
        </label>
        {demo && (
          <button
            type="button"
            className="btn btn-ghost"
            disabled={full || !!busy}
            onClick={async () => {
              setBusy('시연용 사진 만드는 중');
              await add(() => makeDemoPhoto(section, draft.photos.length));
              setBusy(null);
            }}
            data-testid="demo-photo"
          >
            시연용 합성 사진
          </button>
        )}
      </div>
      <p className="muted small">
        {PHOTO_SET_RULES.minPhotos}~{PHOTO_SET_RULES.maxPhotos}장. 한 장에 섹션이 다 안 들어오면 왼쪽·오른쪽을 나눠 찍어 주세요. 사진은 긴
        변 {PHOTO_SET_RULES.photoLongSide}px로 줄이고, 촬영 위치 같은 정보는 지워서 저장해요.
      </p>
      {busy && (
        <p className="muted" role="status">
          <span className="spinner" aria-hidden /> {busy}
        </p>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      <button type="button" className="btn btn-block" disabled={!draft.photos.length || !!busy} onClick={onNext} data-testid="step-next">
        벽 맞추기로
      </button>
    </div>
  );
}

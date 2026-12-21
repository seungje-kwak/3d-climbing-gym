// 2단계: 벽 맞추기 (PRD US-019). 섹션 모서리 점을 사진 속 실제 모서리로 끌어 놓으면 카메라를 풀고 벽 선·20cm 격자를 겹쳐 보여 줌.
// 모든 면이 어느 사진에든 맞춰져야 다음으로. 점이 4개 미만이면 대강(평행 이동·닮음·아핀) 보여 줌
import { useMemo, useState } from 'react';
import type { WallSection } from '../../domain/geometry.ts';
import {
  ALIGN_RULES,
  alignPhoto,
  gridSegments,
  missingFacets,
  sectionCorners,
  type Alignment,
  type Pins,
} from '../../domain/photoAlign.ts';
import type { DraftPhoto, SetDraft } from '../../domain/setDraft.ts';
import type { Vec2 } from '../../domain/vec.ts';
import { PhotoCanvas, type CanvasTools } from './PhotoCanvas.tsx';
import { demoPins } from './demoPhoto.ts';

/** 맞춘 점 → 사진 상태 (카메라·어긋남·담은 면) */
export function withAlignment(photo: DraftPhoto, section: WallSection, pins: Pins): DraftPhoto {
  const a = alignPhoto(section, photo, pins, photo.camera);
  return { ...photo, pins, camera: a.camera, errCm: a.mode === 'camera' ? Math.round(a.errCm * 10) / 10 : 0, covered: a.covered };
}

function AlignOverlay({
  photo,
  section,
  align,
  t,
  onPin,
}: {
  photo: DraftPhoto;
  section: WallSection;
  align: Alignment;
  t: CanvasTools;
  onPin: (id: string, p: Vec2) => void;
}) {
  const corners = useMemo(() => sectionCorners(section), [section]);
  const [drag, setDrag] = useState<{ id: string; p: Vec2 } | null>(null);
  const grid = useMemo(() => (align.camera ? gridSegments(align.camera, section.facets) : []), [align.camera, section.facets]);
  const r = 11 * t.k;
  const at = (id: string, pos: [number, number, number]): Vec2 | null =>
    drag?.id === id ? drag.p : (photo.pins[id] ?? align.project(pos));
  const covered = new Set(align.covered);
  const startDrag = (id: string, e: React.PointerEvent) => {
    e.stopPropagation();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    setDrag({ id, p: t.toPhoto(e.clientX, e.clientY) });
  };
  return (
    <g>
      {section.facets.map((f) => {
        const pts = f.points.map((p) => align.project(p));
        if (pts.some((p) => !p)) return null;
        return (
          <polygon
            key={f.id}
            points={pts.map((p) => p!.join(',')).join(' ')}
            className={`align-facet${covered.has(f.id) ? ' covered' : ''}`}
            vectorEffect="non-scaling-stroke"
          />
        );
      })}
      {grid.map(([a, b], i) => (
        <line key={i} x1={a[0]} y1={a[1]} x2={b[0]} y2={b[1]} className="align-grid" vectorEffect="non-scaling-stroke" />
      ))}
      {corners.map((c) => {
        const p = at(c.id, c.pos);
        if (!p) return null;
        const pinned = c.id in photo.pins;
        const worst = align.worst?.id === c.id && !align.ok;
        return (
          <g
            key={c.id}
            className={`align-pin${pinned ? ' pinned' : ''}${worst ? ' worst' : ''}`}
            transform={`translate(${p[0]},${p[1]})`}
            onPointerDown={(e) => startDrag(c.id, e)}
            onPointerMove={(e) => drag?.id === c.id && setDrag({ id: c.id, p: t.toPhoto(e.clientX, e.clientY) })}
            onPointerUp={(e) => {
              if (drag?.id !== c.id) return;
              e.stopPropagation();
              onPin(c.id, [Math.round(drag.p[0] * 10) / 10, Math.round(drag.p[1] * 10) / 10]);
              setDrag(null);
            }}
            onClick={(e) => e.stopPropagation()}
            role="button"
            aria-label={`모서리 점 ${c.id}${pinned ? ' (맞춤)' : ''}`}
            data-pin={c.id}
          >
            <circle r={r * 2.2} className="align-pin-hit" />
            <circle r={r} />
            <line x1={-r * 0.5} x2={r * 0.5} y1={0} y2={0} vectorEffect="non-scaling-stroke" />
            <line y1={-r * 0.5} y2={r * 0.5} x1={0} x2={0} vectorEffect="non-scaling-stroke" />
          </g>
        );
      })}
    </g>
  );
}

export function AlignStep({
  draft,
  section,
  demo,
  onChange,
  onBack,
  onNext,
}: {
  draft: SetDraft;
  section: WallSection;
  demo: boolean;
  onChange: (fn: (d: SetDraft) => SetDraft) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [index, setIndex] = useState(0);
  const photo = draft.photos[Math.min(index, draft.photos.length - 1)];
  const align = useMemo(() => alignPhoto(section, photo, photo.pins, photo.camera), [section, photo]);
  const missing = missingFacets(
    section,
    draft.photos.flatMap((p) => p.covered),
  );
  const aligned = draft.photos.every((p) => p.camera && p.errCm <= ALIGN_RULES.maxErrCm && p.covered.length);
  const pinCount = Object.keys(photo.pins).length;

  const setPins = (pins: Pins) =>
    onChange((d) => ({
      ...d,
      photos: d.photos.map((p) => (p.id === photo.id ? withAlignment(p, section, pins) : p)),
      holds: [],
      detections: [],
      detector: null,
      problems: [],
    }));

  return (
    <div className="stack">
      {draft.photos.length > 1 && (
        <div className="segmented" role="tablist" aria-label="사진 고르기">
          {draft.photos.map((p, i) => (
            <button
              key={p.id}
              type="button"
              role="tab"
              aria-selected={p.id === photo.id}
              aria-pressed={p.id === photo.id}
              onClick={() => setIndex(i)}
            >
              사진 {i + 1} {p.covered.length ? '✓' : ''}
            </button>
          ))}
        </div>
      )}
      <PhotoCanvas
        blobKey={photo.blobKey}
        width={photo.width}
        height={photo.height}
        label={`사진 ${index + 1} 벽 맞추기`}
        testId="align-canvas"
        className="align"
      >
        {(t) => <AlignOverlay photo={photo} section={section} align={align} t={t} onPin={(id, p) => setPins({ ...photo.pins, [id]: p })} />}
      </PhotoCanvas>

      <div className="align-status" role="status" data-testid="align-status">
        {pinCount < ALIGN_RULES.minPins ? (
          <span>
            주황 점을 사진 속 실제 모서리로 끌어 놓아 주세요. 점 {ALIGN_RULES.minPins}개부터 카메라를 맞춰요 (지금 {pinCount}개).
          </span>
        ) : align.mode === 'camera' && align.ok ? (
          <span className="ok">
            맞췄어요 · 평균 어긋남 {align.errCm.toFixed(1)}cm · 이 사진에 담긴 면 {align.covered.length}개. 벽 선과 20cm 격자가 볼트 줄과
            맞는지 봐 주세요.
          </span>
        ) : (
          <span className="danger-text">
            어긋남이 커요 ({align.errCm.toFixed(1)}cm, {ALIGN_RULES.maxErrCm}cm까지).{' '}
            {align.worst ? `빨간 점(${align.worst.id})을 다시 확인해 주세요.` : '점을 더 맞춰 주세요.'}
          </span>
        )}
      </div>
      {missing.length > 0 && (
        <p className="callout warn" data-testid="align-missing">
          아직 맞추지 않은 면이 있어요: {missing.join(', ')}.{' '}
          {draft.photos.length < 3 ? '다른 사진에서 맞추거나 사진을 더 올려 주세요.' : '사진마다 점을 더 맞춰 주세요.'}
        </p>
      )}
      <div className="editor-tools">
        <button type="button" className="btn btn-small btn-ghost" disabled={!pinCount} onClick={() => setPins({})}>
          점 모두 지우기
        </button>
        {demo && photo.demoCamera && (
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => setPins(demoPins(section, photo.demoCamera!))}
            data-testid="demo-pins"
          >
            모서리 점 자동 맞추기 (시연)
          </button>
        )}
      </div>
      <div className="editor-actions">
        <button type="button" className="btn btn-outline" onClick={onBack}>
          사진으로
        </button>
        <button type="button" className="btn" disabled={!aligned || missing.length > 0} onClick={onNext} data-testid="step-next">
          홀드 찾기로
        </button>
      </div>
    </div>
  );
}

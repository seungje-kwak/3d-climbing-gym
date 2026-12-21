// 4단계: 확인·고치기 (PRD US-021). 사진 위 윤곽 (점수 0.5 미만·종류 애매 = 점선 + "?"), "확인 필요만 보기",
// 홀드를 누르면 종류·색 바꾸기, 지우기, 홀드 ↔ 볼륨, 두 개 합치기. "홀드 추가": 누른 자리 둘레를 다시 찾고, 없으면 원을 그림.
// 되돌리기·다시 하기, 정면도 미리 보기, "3D로 미리 보기"
import { useMemo, useState } from 'react';
import type { WallSection } from '../../domain/geometry.ts';
import { buildElevation } from '../../domain/elevation.ts';
import { HOLD_COLOR_REF } from '../../domain/color.ts';
import { circlePolygon } from '../../domain/holdDetect.ts';
import { volumeDepthM, type VolumeRef } from '../../domain/holdMeasure.ts';
import { HOLD_COLOR_NAMES, HOLD_TYPES, HOLD_TYPE_ORDER } from '../../domain/holds.ts';
import { project } from '../../domain/photoAlign.ts';
import {
  addCircleCm,
  holdFromPolygon,
  mergeTwo,
  needsCheck,
  outlineIn,
  type DraftHold,
  type HoldAction,
  type HoldHistory,
  type SetDraft,
} from '../../domain/setDraft.ts';
import type { Vec2 } from '../../domain/vec.ts';
import { Sheet } from '../components/Sheet.tsx';
import { WallElevation } from '../components/WallElevation.tsx';
import { findAround, photoContext, photoPixels } from './detect.ts';
import { Draft3D } from './Draft3D.tsx';
import { centroid, draftHoldRows } from './draftRows.ts';
import { PhotoCanvas } from './PhotoCanvas.tsx';

const ADD_RADIUS_CM = 25;

export const holdTitle = (h: DraftHold) => `${h.colorName} ${HOLD_TYPES[h.type].label}`;

export function ReviewStep({
  draft,
  section,
  history,
  dispatch,
  onBack,
  onNext,
}: {
  draft: SetDraft;
  section: WallSection;
  history: HoldHistory;
  dispatch: (a: HoldAction) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const holds = history.present;
  const [index, setIndex] = useState(0);
  const photo = draft.photos[Math.min(index, draft.photos.length - 1)];
  const [only, setOnly] = useState<'all' | 'check' | 'type'>('all');
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<'view' | 'add' | 'merge'>('view');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [show3d, setShow3d] = useState(false);
  const elevation = useMemo(() => buildElevation(section), [section]);
  const rows = useMemo(() => draftHoldRows(holds, section.id), [holds, section.id]);
  const checkCount = holds.filter(needsCheck).length;
  const typeCount = holds.filter((h) => h.typeCheck).length;
  const sel = holds.find((h) => h.id === selected) ?? null;

  const visible = holds.filter((h) => only === 'all' || (only === 'check' ? needsCheck(h) : h.typeCheck));
  // 이 사진에 찍힌 홀드 (다른 사진 것을 남겼어도 이 사진 윤곽이 있으면 그 윤곽)
  const here = visible.flatMap((h) => {
    const poly = outlineIn(h, photo.id);
    return poly ? [{ h, poly }] : [];
  });
  // 이 사진에서는 못 찾은 홀드: 이 사진 위 자리에 점으로
  const elsewhere = visible
    .filter((h) => !outlineIn(h, photo.id) && photo.camera)
    .map((h) => ({ h, p: project(photo.camera!, h.pos) }))
    .filter((x): x is { h: DraftHold; p: Vec2 } => !!x.p && x.p[0] >= 0 && x.p[1] >= 0 && x.p[0] <= photo.width && x.p[1] <= photo.height);

  const pick = async (id: string) => {
    if (mode === 'merge' && sel && id !== sel.id) {
      const other = holds.find((h) => h.id === id)!;
      setBusy(true);
      try {
        const ph = draft.photos.find((p) => p.id === sel.photoId)!;
        const ctx = sel.photoId === other.photoId ? photoContext(ph, section, await photoPixels(ph, section)) : null;
        const merged = mergeTwo(sel, other, ctx);
        if (!merged) setNotice('합친 모양이 벽 밖으로 나가요. 다른 홀드를 골라 주세요');
        else {
          dispatch({ type: 'replace', remove: [sel.id, other.id], add: [merged] });
          setSelected(merged.id);
          setNotice('두 홀드를 하나로 합쳤어요');
        }
      } finally {
        setBusy(false);
        setMode('view');
      }
      return;
    }
    setSelected(id);
  };

  const addAt = async (p: Vec2) => {
    setBusy(true);
    try {
      const px = await photoPixels(photo, section);
      const ctx = photoContext(photo, section, px);
      const perCm = px.ppc / px.scale;
      const volumes: (VolumeRef & { id: string })[] = holds
        .filter((h) => h.kind === 'volume' && h.photoId === photo.id)
        .map((h) => ({ id: h.id, key: h.id, polygon: h.polygon, facet: h.facet, depthM: volumeDepthM(h.sizeHcm) }));
      const found = findAround(px, section.facets.length, p, ADD_RADIUS_CM * perCm);
      const polygon = found?.polygon ?? circlePolygon(p, addCircleCm('jug') * perCm);
      const cls = found?.cls ?? 'hold';
      const h = holdFromPolygon(ctx, polygon, cls, { confidence: null, detection: null, volumes });
      if (!h) {
        setNotice('벽 밖이에요. 벽 위를 눌러 주세요');
        return;
      }
      dispatch({ type: 'add', hold: { ...h, edited: true } });
      setSelected(h.id);
      setNotice(found ? '그 자리에서 홀드를 찾아 더했어요' : '찾지 못해 원으로 더했어요. 종류·색을 확인해 주세요');
      setMode('view');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="editor-grid">
      <section className="editor-wall" aria-label="찾은 홀드">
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
                사진 {i + 1}
              </button>
            ))}
          </div>
        )}
        <PhotoCanvas
          blobKey={photo.blobKey}
          width={photo.width}
          height={photo.height}
          label="찾은 홀드 윤곽"
          cursor={mode !== 'view' ? 'crosshair' : undefined}
          onTap={(p) => {
            if (busy) return;
            if (mode === 'add') void addAt(p);
            else if (mode === 'view') setSelected(null);
          }}
          testId="review-canvas"
        >
          {(t) => (
            <g>
              {here.map(({ h, poly }) => {
                const c = centroid(poly);
                const cls = `review-hold ${h.kind}${needsCheck(h) ? ' check' : ''}${h.id === selected ? ' selected' : ''}`;
                return (
                  <g
                    key={h.id}
                    className={cls}
                    role="button"
                    aria-label={`${holdTitle(h)}${needsCheck(h) ? ' · 확인 필요' : ''}`}
                    data-hold={h.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      if (!t.wasDrag()) void pick(h.id);
                    }}
                  >
                    <polygon points={poly.map((p) => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />
                    <circle cx={c[0]} cy={c[1]} r={14 * t.k} className="hit" />
                    {needsCheck(h) && (
                      <g transform={`translate(${c[0] + 12 * t.k},${c[1] - 12 * t.k})`} className="check-badge">
                        <circle r={8 * t.k} />
                        <text fontSize={11 * t.k} textAnchor="middle" dy={4 * t.k}>
                          ?
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
              {elsewhere.map(({ h, p }) => (
                <circle
                  key={h.id}
                  cx={p[0]}
                  cy={p[1]}
                  r={9 * t.k}
                  className={`review-elsewhere${h.id === selected ? ' selected' : ''}`}
                  vectorEffect="non-scaling-stroke"
                  role="button"
                  aria-label={`${holdTitle(h)} (다른 사진)`}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (!t.wasDrag()) void pick(h.id);
                  }}
                />
              ))}
            </g>
          )}
        </PhotoCanvas>
        {mode !== 'view' && (
          <p className="callout" role="status">
            {mode === 'add'
              ? '홀드가 있는 자리를 눌러 주세요. 둘레를 다시 찾고, 없으면 원을 그려요.'
              : `${sel ? holdTitle(sel) : ''}와(과) 합칠 홀드를 눌러 주세요.`}{' '}
            <button type="button" className="link-btn" onClick={() => setMode('view')}>
              그만
            </button>
          </p>
        )}
        {notice && mode === 'view' && (
          <p className="muted small" role="status">
            {notice}
          </p>
        )}
        <div className="editor-tools">
          <button
            type="button"
            className="chip"
            aria-pressed={only === 'check'}
            onClick={() => setOnly(only === 'check' ? 'all' : 'check')}
            data-testid="only-check"
          >
            확인 필요만 보기 {checkCount}
          </button>
          <button
            type="button"
            className="chip"
            aria-pressed={only === 'type'}
            onClick={() => setOnly(only === 'type' ? 'all' : 'type')}
            data-testid="only-type"
          >
            종류 확인 {typeCount}
          </button>
          <button
            type="button"
            className="btn btn-small btn-outline"
            aria-pressed={mode === 'add'}
            onClick={() => setMode(mode === 'add' ? 'view' : 'add')}
            data-testid="add-hold"
          >
            홀드 추가
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => dispatch({ type: 'undo' })}
            disabled={!history.past.length}
          >
            되돌리기
          </button>
          <button
            type="button"
            className="btn btn-small btn-ghost"
            onClick={() => dispatch({ type: 'redo' })}
            disabled={!history.future.length}
          >
            다시 하기
          </button>
          <span className="hold-total small" data-testid="hold-total">
            홀드 {holds.filter((h) => h.kind === 'hold').length} · 볼륨 {holds.filter((h) => h.kind === 'volume').length}
          </span>
        </div>
        <p className="muted small">
          점선과 ? 표시는 찾은 점수가 낮아 확인이 필요한 홀드예요. "종류 확인"은 크기만으로 종류를 정하기 애매해 저그로 둔 홀드예요.
          동그라미 점은 이 사진에서는 못 찾고 다른 사진에서 찾은 홀드예요.
        </p>
      </section>

      <section className="stack" aria-label="미리 보기">
        <h2 className="section-title">정면도 미리 보기</h2>
        <WallElevation
          elevation={elevation}
          holds={rows}
          selected={selected}
          onHoldClick={(id) => void pick(id)}
          label={`${section.label} 초안 정면도`}
        />
        <button type="button" className="btn btn-outline btn-small" onClick={() => setShow3d((v) => !v)} data-testid="preview-3d">
          {show3d ? '3D 닫기' : '3D로 미리 보기'}
        </button>
        {show3d && <Draft3D holds={rows} sectionId={section.id} label={`${section.label} 초안 3D`} />}
        <div className="editor-actions">
          <button type="button" className="btn btn-outline" onClick={onBack}>
            홀드 찾기로
          </button>
          <button type="button" className="btn" disabled={!holds.some((h) => h.kind === 'hold')} onClick={onNext} data-testid="step-next">
            문제 묶기로
          </button>
        </div>
      </section>

      {sel && mode === 'view' && (
        <Sheet title={holdTitle(sel)} onClose={() => setSelected(null)}>
          <HoldEditor
            hold={sel}
            onAction={(a) => {
              dispatch(a);
              if (a.type === 'delete') setSelected(null);
            }}
            onMerge={() => setMode('merge')}
          />
        </Sheet>
      )}
    </div>
  );
}

function HoldEditor({ hold, onAction, onMerge }: { hold: DraftHold; onAction: (a: HoldAction) => void; onMerge: () => void }) {
  return (
    <div className="stack" data-testid="hold-editor">
      <p className="muted small">
        {hold.kind === 'volume' ? '볼륨' : '홀드'} · {Math.round(hold.sizeWcm)}×{Math.round(hold.sizeHcm)}cm · 면 {hold.facet}
        {hold.confidence !== null ? ` · 점수 ${Math.round(hold.confidence * 100)}%` : ' · 직접 더함'}
        {hold.onVolume ? ' · 볼륨 위' : ''}
      </p>
      {(needsCheck(hold) || hold.typeCheck) && (
        <p className="callout warn">
          {[
            needsCheck(hold) && '찾은 점수가 낮아요. 홀드가 맞는지 봐 주세요',
            hold.typeCheck && '크기만으로 종류를 정하기 애매해 저그로 뒀어요',
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
      )}
      {hold.kind === 'hold' && (
        <fieldset className="field">
          <legend className="field-label">종류</legend>
          <div className="tag-pick" role="radiogroup" aria-label="홀드 종류">
            {HOLD_TYPE_ORDER.filter((t) => t !== 'volume').map((t) => (
              <button
                key={t}
                type="button"
                role="radio"
                className="chip"
                aria-checked={hold.type === t}
                onClick={() => onAction({ type: 'setType', id: hold.id, holdType: t })}
              >
                {HOLD_TYPES[t].label}
              </button>
            ))}
          </div>
        </fieldset>
      )}
      <fieldset className="field">
        <legend className="field-label">색</legend>
        <div className="tag-pick" role="radiogroup" aria-label="홀드 색">
          {Object.entries(HOLD_COLOR_REF).map(([key, hex]) => (
            <button
              key={key}
              type="button"
              role="radio"
              className="chip"
              aria-checked={hold.colorName === HOLD_COLOR_NAMES[key]}
              onClick={() => onAction({ type: 'setColor', id: hold.id, hex, name: HOLD_COLOR_NAMES[key] })}
            >
              <span className="hold-dot" style={{ background: hex }} aria-hidden />
              {HOLD_COLOR_NAMES[key]}
            </button>
          ))}
        </div>
      </fieldset>
      <div className="editor-actions">
        <button type="button" className="btn btn-outline" onClick={() => onAction({ type: 'toggleKind', id: hold.id })}>
          {hold.kind === 'volume' ? '홀드로 바꾸기' : '볼륨으로 바꾸기'}
        </button>
        <button type="button" className="btn btn-outline" onClick={onMerge}>
          다른 홀드와 합치기
        </button>
        <button type="button" className="btn btn-danger btn-block" onClick={() => onAction({ type: 'delete', ids: [hold.id] })}>
          지우기
        </button>
      </div>
    </div>
  );
}

// 사진 세팅 등록 초안 (PRD US-019~023): 브라우저에 임시 저장되는 작업 상태와 그 계산.
//  - 찾은 것 → 초안 홀드 (위치·크기·색·종류 제안·볼륨 위), 여러 사진 합치기
//  - 확인·고치기(US-021): 종류·색 바꾸기, 지우기, 홀드 ↔ 볼륨, 합치기, 더하기 + 되돌리기·다시 하기
//  - 문제 묶기(US-022) 요약, 공개 내용 만들기(US-023)
import type { Facet } from './geometry.ts';
import { HOLD_TYPES, type HoldRole, type HoldType } from './holds.ts';
import {
  type Detection,
  type DetectionClass,
  type RasterImage,
  type VolumeRef,
  convexHull,
  holdColor,
  measureHold,
  mergeAcrossPhotos,
  suggestType,
  volumeDepthM,
  volumeUnder,
} from './holdMeasure.ts';
import type { PhotoCamera, Pins } from './photoAlign.ts';
import {
  type CatalogHold,
  type PublishDetection,
  type PublishHold,
  type PublishPayload,
  type PublishProblem,
  chooseShape,
  sortProblems,
} from './photoSet.ts';
import type { GradeId } from './grades.ts';
import type { StyleTag } from './userProblem.ts';
import type { Vec2, Vec3 } from './vec.ts';

export type DraftStep = 'photos' | 'align' | 'detect' | 'review' | 'problems' | 'publish';
export const DRAFT_STEPS: { id: DraftStep; label: string }[] = [
  { id: 'photos', label: '사진' },
  { id: 'align', label: '벽 맞추기' },
  { id: 'detect', label: '홀드 찾기' },
  { id: 'review', label: '확인·고치기' },
  { id: 'problems', label: '문제 묶기' },
  { id: 'publish', label: '비교·공개' },
];

export interface DraftPhoto {
  id: string;
  /** 브라우저 저장소(IndexedDB) 키: 줄인 WebP */
  blobKey: string;
  width: number;
  height: number;
  pins: Pins;
  camera: PhotoCamera | null;
  /** 맞춘 점의 평균 어긋남 (cm) */
  errCm: number;
  covered: string[];
  /** 시연용 합성 사진: 찍은 카메라 ("모서리 점 자동 맞추기") */
  demoCamera?: PhotoCamera;
}

export interface DraftHold {
  /** 초안 안에서만 쓰는 id. 공개할 때 H1, H2… 키를 매김 */
  id: string;
  kind: DetectionClass;
  photoId: string;
  /** 세팅 사진 위 윤곽 (px) */
  polygon: Vec2[];
  facet: string;
  pos: Vec3;
  sizeWcm: number;
  sizeHcm: number;
  rotDeg: number;
  frontal: number;
  type: HoldType;
  /** 종류 제안이 애매함 ("종류 확인 필요") */
  typeCheck: boolean;
  colorHex: string;
  colorName: string;
  /** 모델 점수. 세터가 더한 홀드는 null */
  confidence: number | null;
  /** 붙어 있는 볼륨 (초안 id) */
  onVolume: string | null;
  /** 찾은 것 기록(detections)의 번호. 세터가 더한 홀드는 null */
  detection: number | null;
  /** 세터가 고쳤는지 (종류·색·종류 바꾸기·합치기) */
  edited: boolean;
  /** 다른 사진에도 찍힌 같은 홀드 (여러 사진 합치기에서 버린 쪽): 그 사진 위 윤곽과 찾은 것 번호 */
  also?: AlsoSeen[];
}

export interface AlsoSeen {
  photoId: string;
  polygon: Vec2[];
  detection: number | null;
}

export interface DraftDetection extends Detection {
  photoId: string;
}

export interface DraftProblem {
  id: string;
  gradeId: GradeId;
  name: string;
  setterName: string;
  styleTags: StyleTag[];
  plannedRemovalAt: string | null;
  holds: { holdId: string; role: HoldRole }[];
}

export interface SetDraft {
  version: 1;
  sectionId: string;
  setAt: string;
  plannedRemovalAt: string | null;
  step: DraftStep;
  photos: DraftPhoto[];
  holds: DraftHold[];
  detections: DraftDetection[];
  /** 홀드 찾기에 쓴 것: 인식 모델 / 색으로 찾는 대체 검출기 */
  detector: 'model' | 'color' | null;
  problems: DraftProblem[];
  updatedAt: string;
}

export const newDraft = (sectionId: string, setAt: string, plannedRemovalAt: string | null): SetDraft => ({
  version: 1,
  sectionId,
  setAt,
  plannedRemovalAt,
  step: 'photos',
  photos: [],
  holds: [],
  detections: [],
  detector: null,
  problems: [],
  updatedAt: new Date().toISOString(),
});

// ───────────── 찾은 것 → 초안 홀드 ─────────────

export interface PhotoContext {
  photoId: string;
  camera: PhotoCamera;
  facets: readonly Facet[];
  /** 색을 잴 사진 (줄였으면 scale로 윤곽을 맞춤: 사진 좌표 × scale = img 좌표) */
  img: RasterImage;
  scale: number;
}

let seq = 0;
export const draftId = (prefix = 'd') => `${prefix}${Date.now().toString(36)}${(seq++).toString(36)}`;

/** 윤곽 하나 → 초안 홀드 (면 밖이면 null) */
export function holdFromPolygon(
  ctx: PhotoContext,
  polygon: Vec2[],
  cls: DetectionClass,
  extra: { confidence: number | null; detection: number | null; volumes?: (VolumeRef & { id: string })[] },
): DraftHold | null {
  const vol = cls === 'hold' && extra.volumes ? (volumeUnder(polygon, extra.volumes) as (VolumeRef & { id: string }) | null) : null;
  const m = measureHold(ctx.camera, ctx.facets, polygon, vol);
  if (!m) return null;
  const color = holdColor(
    ctx.img,
    polygon.map(([x, y]) => [x * ctx.scale, y * ctx.scale] as Vec2),
  );
  const t = suggestType(cls, m.sizeWcm, m.sizeHcm);
  return {
    id: draftId(),
    kind: cls,
    photoId: ctx.photoId,
    polygon: polygon.map(([x, y]) => [Math.round(x * 10) / 10, Math.round(y * 10) / 10] as Vec2),
    facet: m.facet,
    pos: m.pos,
    sizeWcm: m.sizeWcm,
    sizeHcm: m.sizeHcm,
    rotDeg: m.rotDeg,
    frontal: m.frontal,
    type: t.type,
    typeCheck: t.check,
    colorHex: color.hex,
    colorName: color.name,
    confidence: extra.confidence,
    onVolume: vol?.id ?? null,
    detection: extra.detection,
    edited: false,
  };
}

/** 사진 한 장의 찾은 것 → 초안 홀드. 볼륨 먼저 재고, 그 안의 홀드는 볼륨 앞면에 붙임. firstIndex: 기록 번호 시작 */
export function holdsFromDetections(ctx: PhotoContext, dets: readonly Detection[], firstIndex: number): DraftHold[] {
  const out: DraftHold[] = [];
  const volumes: (VolumeRef & { id: string })[] = [];
  dets.forEach((d, i) => {
    if (d.cls !== 'volume') return;
    const h = holdFromPolygon(ctx, d.polygon, 'volume', { confidence: d.score, detection: firstIndex + i });
    if (!h) return;
    out.push(h);
    volumes.push({ id: h.id, key: h.id, polygon: d.polygon, facet: h.facet, depthM: volumeDepthM(h.sizeHcm) });
  });
  dets.forEach((d, i) => {
    if (d.cls !== 'hold') return;
    const h = holdFromPolygon(ctx, d.polygon, 'hold', { confidence: d.score, detection: firstIndex + i, volumes });
    if (h) out.push(h);
  });
  return out;
}

/** 버린 홀드를 남긴 홀드의 "다른 사진" 윤곽으로 (그 홀드가 다른 사진에서 보였던 것까지) */
export const absorb = (keep: DraftHold, drops: readonly DraftHold[]): AlsoSeen[] => [
  ...(keep.also ?? []),
  ...drops.flatMap((d) => [{ photoId: d.photoId, polygon: d.polygon, detection: d.detection }, ...(d.also ?? [])]),
];

/** 이 사진 위 윤곽: 홀드를 그린 사진이면 그 윤곽, 아니면 다른 사진 윤곽 중 첫 번째 */
export function outlineIn(h: DraftHold, photoId: string): Vec2[] | null {
  if (h.photoId === photoId) return h.polygon;
  return h.also?.find((a) => a.photoId === photoId)?.polygon ?? null;
}

/** 여러 사진에서 같은 홀드는 하나로 (정면에 가까운 사진 것을 남기고, 나머지 윤곽은 also에) */
export function mergeDraftHolds(holds: readonly DraftHold[]): DraftHold[] {
  const groups = mergeAcrossPhotos(holds.map((h) => ({ id: h.id, kind: h.kind, pos: h.pos, sizeWcm: h.sizeWcm, frontal: h.frontal })));
  const byId = new Map(holds.map((h) => [h.id, h]));
  const dropped = new Map<string, string>();
  for (const [keep, drops] of groups) for (const d of drops) dropped.set(d, keep);
  return holds
    .filter((h) => groups.has(h.id))
    .map((h) => {
      const drops = groups.get(h.id)!.map((id) => byId.get(id)!);
      const out = drops.length ? { ...h, also: absorb(h, drops) } : h;
      return out.onVolume && dropped.has(out.onVolume) ? { ...out, onVolume: dropped.get(out.onVolume)! } : out;
    });
}

// ───────────── 확인·고치기 (US-021) ─────────────

export interface HoldHistory {
  past: DraftHold[][];
  present: DraftHold[];
  future: DraftHold[][];
}

export type HoldAction =
  | { type: 'setType'; id: string; holdType: HoldType }
  | { type: 'setColor'; id: string; hex: string; name: string }
  | { type: 'delete'; ids: string[] }
  | { type: 'toggleKind'; id: string }
  /** 합치기·다시 찾기처럼 계산이 필요한 바꾸기: 지울 것과 더할 것 */
  | { type: 'replace'; remove: string[]; add: DraftHold[] }
  | { type: 'add'; hold: DraftHold }
  | { type: 'undo' }
  | { type: 'redo' }
  | { type: 'load'; holds: DraftHold[] };

export const startHoldHistory = (holds: DraftHold[]): HoldHistory => ({ past: [], present: holds, future: [] });

function applyHold(list: DraftHold[], a: Exclude<HoldAction, { type: 'undo' | 'redo' | 'load' }>): DraftHold[] {
  switch (a.type) {
    case 'setType':
      return list.map((h) =>
        h.id === a.id && h.kind === 'hold' && a.holdType !== 'volume' && h.type !== a.holdType
          ? { ...h, type: a.holdType, typeCheck: false, edited: true }
          : h,
      );
    case 'setColor':
      return list.map((h) => (h.id === a.id && h.colorHex !== a.hex ? { ...h, colorHex: a.hex, colorName: a.name, edited: true } : h));
    case 'delete': {
      const gone = new Set(a.ids);
      return list.filter((h) => !gone.has(h.id)).map((h) => (h.onVolume && gone.has(h.onVolume) ? { ...h, onVolume: null } : h));
    }
    case 'toggleKind':
      return list.map((h) => {
        if (h.id === a.id) {
          if (h.kind === 'volume') {
            const t = suggestType('hold', h.sizeWcm, h.sizeHcm);
            return { ...h, kind: 'hold', type: t.type, typeCheck: t.check, edited: true };
          }
          return { ...h, kind: 'volume', type: 'volume', typeCheck: false, onVolume: null, edited: true };
        }
        // 볼륨이 홀드가 되면 그 위의 홀드는 벽에 붙은 것으로
        return h.onVolume === a.id ? { ...h, onVolume: null } : h;
      });
    case 'replace': {
      const gone = new Set(a.remove);
      return [...list.filter((h) => !gone.has(h.id)), ...a.add];
    }
    case 'add':
      return [...list, a.hold];
  }
}

const HOLD_HISTORY_MAX = 80;

export function holdReducer(h: HoldHistory, action: HoldAction): HoldHistory {
  switch (action.type) {
    case 'undo': {
      const prev = h.past.at(-1);
      return prev ? { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] } : h;
    }
    case 'redo': {
      const [first, ...rest] = h.future;
      return first ? { past: [...h.past, h.present], present: first, future: rest } : h;
    }
    case 'load':
      return startHoldHistory(action.holds);
    default: {
      const next = applyHold(h.present, action);
      const same = next.length === h.present.length && next.every((x, i) => x === h.present[i]);
      if (same) return h;
      return { past: [...h.past, h.present].slice(-HOLD_HISTORY_MAX), present: next, future: [] };
    }
  }
}

/** 두 개로 잘못 나뉜 것 합치기: 같은 사진이면 두 윤곽의 볼록 껍질로 다시 잼, 다른 사진이면 더 정면인 것을 남김 */
export function mergeTwo(a: DraftHold, b: DraftHold, ctx: PhotoContext | null): DraftHold | null {
  if (a.photoId !== b.photoId || !ctx) {
    const [keep, drop] = a.frontal >= b.frontal ? [a, b] : [b, a];
    return { ...keep, also: absorb(keep, [drop]), edited: true };
  }
  const hull = convexHull([...a.polygon, ...b.polygon]);
  const kind: DetectionClass = a.kind === 'volume' || b.kind === 'volume' ? 'volume' : 'hold';
  const h = holdFromPolygon(ctx, hull, kind, { confidence: null, detection: a.detection ?? b.detection });
  if (!h) return null;
  const also = [...(a.also ?? []), ...(b.also ?? [])];
  return {
    ...h,
    confidence: Math.max(a.confidence ?? 0, b.confidence ?? 0) || null,
    edited: true,
    onVolume: kind === 'hold' ? (a.onVolume ?? b.onVolume) : null,
    ...(also.length ? { also } : {}),
  };
}

/** 확인 필요 (PRD US-021): 찾은 점수 0.5 미만. 종류만 애매한 것(typeCheck)은 따로 "종류 확인" */
export const needsCheck = (h: DraftHold) => h.confidence !== null && h.confidence < 0.5;

// ───────────── 문제 묶기 (US-022) ─────────────

export interface SectionTally {
  problems: number;
  byGrade: { gradeId: GradeId; count: number }[];
  /** 어느 문제에도 안 쓰인 홀드 (볼륨 빼고) */
  unusedHolds: number;
}

export function sectionTally(holds: readonly DraftHold[], problems: readonly DraftProblem[]): SectionTally {
  const used = new Set(problems.flatMap((p) => p.holds.map((h) => h.holdId)));
  const by = new Map<GradeId, number>();
  for (const p of problems) by.set(p.gradeId, (by.get(p.gradeId) ?? 0) + 1);
  return {
    problems: problems.length,
    byGrade: [...by].map(([gradeId, count]) => ({ gradeId, count })),
    unusedHolds: holds.filter((h) => h.kind === 'hold' && !used.has(h.id)).length,
  };
}

/** 지운 홀드는 문제에서도 뺌 */
export const pruneProblems = (problems: DraftProblem[], holds: readonly DraftHold[]): DraftProblem[] => {
  const alive = new Set(holds.map((h) => h.id));
  return problems.map((p) => (p.holds.every((h) => alive.has(h.holdId)) ? p : { ...p, holds: p.holds.filter((h) => alive.has(h.holdId)) }));
};

// ───────────── 공개 내용 (US-023) ─────────────

const r1 = (x: number) => Math.round(x * 10) / 10;

/** 초안 → 공개 내용. 홀드 키는 정면에서 왼쪽 → 오른쪽, 아래 → 위 순서로 H1, H2… */
export function buildPayload(
  draft: SetDraft,
  fileKeys: Record<string, string>,
  catalog: readonly CatalogHold[] = [],
): { payload: PublishPayload; keyOf: Map<string, string> } {
  const holds = [...draft.holds].sort((a, b) => a.pos[0] - b.pos[0] || a.pos[1] - b.pos[1]);
  const keyOf = new Map(holds.map((h, i) => [h.id, `H${i + 1}`]));
  const photoIndex = new Map(draft.photos.map((p, i) => [p.id, i]));
  // 다른 사진 윤곽: 사진마다 하나 (홀드를 그린 사진은 빼고)
  const outlines = (h: DraftHold) => {
    const seen = new Set([h.photoId]);
    const out: { photo: number; polygon: Vec2[] }[] = [];
    for (const a of h.also ?? []) {
      const i = photoIndex.get(a.photoId);
      if (i === undefined || seen.has(a.photoId) || a.polygon.length < 3) continue;
      seen.add(a.photoId);
      out.push({ photo: i, polygon: a.polygon.map(([x, y]) => [r1(x), r1(y)] as Vec2) });
    }
    return out;
  };
  const outHolds: PublishHold[] = holds.map((h) => {
    const shape = chooseShape(h.type, h.sizeWcm, h.sizeHcm, catalog);
    return {
      key: keyOf.get(h.id)!,
      kind: h.kind,
      facet: h.facet,
      pos: h.pos,
      rotDeg: Math.round(h.rotDeg),
      sizeWcm: Math.max(1, r1(h.sizeWcm)),
      sizeHcm: Math.max(1, r1(h.sizeHcm)),
      type: h.type,
      colorHex: h.colorHex,
      colorName: h.colorName,
      onVolumeKey: h.onVolume ? (keyOf.get(h.onVolume) ?? null) : null,
      photo: photoIndex.get(h.photoId) ?? null,
      polygon: h.polygon.length >= 3 ? h.polygon : null,
      ...(outlines(h).length ? { outlines: outlines(h) } : {}),
      confidence: h.confidence,
      catalogId: shape.catalogId,
      shape: shape.shape,
    };
  });
  const problems: PublishProblem[] = sortProblems(draft.problems).map((p) => ({
    name: p.name,
    gradeId: p.gradeId,
    setterName: p.setterName,
    styleTags: p.styleTags,
    footRule: p.holds.some((h) => h.role === 'foot') ? 'selected' : 'free',
    plannedRemovalAt: p.plannedRemovalAt,
    holds: p.holds.filter((h) => keyOf.has(h.holdId)).map((h) => ({ key: keyOf.get(h.holdId)!, role: h.role })),
  }));
  // 찾은 것 기록: 남김·고침·지움 + 세터가 더한 것. 여러 사진 합치기로 하나가 된 것은 남긴 홀드에 붙임
  const byDetection = new Map<number, DraftHold>();
  for (const h of draft.holds) {
    if (h.detection !== null) byDetection.set(h.detection, h);
    for (const a of h.also ?? []) if (a.detection !== null) byDetection.set(a.detection, h);
  }
  const detections: PublishDetection[] = draft.detections.map((d, i) => {
    const h = byDetection.get(i);
    return {
      photo: photoIndex.get(d.photoId) ?? 0,
      polygon: d.polygon.map(([x, y]) => [r1(x), r1(y)] as Vec2),
      cls: d.cls,
      score: d.score,
      action: !h ? 'deleted' : h.edited ? 'edited' : 'kept',
      holdKey: h ? keyOf.get(h.id)! : null,
    };
  });
  for (const h of draft.holds)
    if (h.detection === null)
      detections.push({
        photo: photoIndex.get(h.photoId) ?? 0,
        polygon: h.polygon,
        cls: h.kind,
        score: 1,
        action: 'added',
        holdKey: keyOf.get(h.id)!,
      });
  const payload: PublishPayload = {
    sectionKey: draft.sectionId,
    setAt: draft.setAt,
    plannedRemovalAt: draft.plannedRemovalAt,
    positionErrorCm: r1(Math.max(0, ...draft.photos.map((p) => p.errCm))),
    photos: draft.photos.map((p) => ({
      fileKey: fileKeys[p.id] ?? p.blobKey,
      width: p.width,
      height: p.height,
      camera: p.camera!,
      pins: p.pins,
      covered: p.covered,
    })),
    holds: outHolds,
    problems,
    detections,
  };
  return { payload, keyOf };
}

/** 종류별 기본 크기로 그린 원 반지름 (cm) — 세터가 원을 그려 더할 때 시작값 */
export const addCircleCm = (type: HoldType = 'jug') => Math.max(...HOLD_TYPES[type].defaultCm) / 2;

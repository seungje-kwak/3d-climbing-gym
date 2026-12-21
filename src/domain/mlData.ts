// 홀드 인식 모델 학습·평가 데이터 (PRD US-018·021). 브라우저와 Node 스크립트(npm run ml:eval, ml:export-corrections)가 같이 씀
//  - YOLO 분할 라벨: 한 줄에 "클래스 x1 y1 x2 y2 …" (사진 크기로 나눈 0~1 좌표). 클래스 0 = 홀드, 1 = 볼륨 (ml/scripts/merge_datasets.py와 같음)
//  - 평가: 윤곽(마스크) IoU 0.5 이상이면 맞힌 것. 점수 높은 것부터 아직 안 맞힌 정답 중 IoU가 가장 큰 것과 짝지음
import type { Detection, DetectionClass } from './holdMeasure.ts';
import { polygonMask } from './holdMeasure.ts';
import type { Vec2 } from './vec.ts';

export const ML_CLASSES: readonly DetectionClass[] = ['hold', 'volume'];

export interface LabeledShape {
  cls: DetectionClass;
  polygon: Vec2[];
}

const r6 = (v: number) => Math.round(v * 1e6) / 1e6;

/** 윤곽 → YOLO 분할 라벨 한 줄 (사진 밖은 가장자리로 자름) */
export function toYoloLine(shape: LabeledShape, width: number, height: number): string {
  const cls = ML_CLASSES.indexOf(shape.cls);
  const pts = shape.polygon.map(([x, y]) => `${r6(Math.min(1, Math.max(0, x / width)))} ${r6(Math.min(1, Math.max(0, y / height)))}`);
  return `${cls} ${pts.join(' ')}`;
}

/** YOLO 분할 라벨 파일 → 윤곽 (사진 px). 상자만 있는 줄(좌표 4개)은 직사각형으로 */
export function parseYoloLabels(text: string, width: number, height: number): LabeledShape[] {
  const out: LabeledShape[] = [];
  for (const line of text.split(/\r?\n/)) {
    const v = line.trim().split(/\s+/).filter(Boolean).map(Number);
    if (v.length < 5 || v.some((x) => !Number.isFinite(x))) continue;
    const cls = ML_CLASSES[v[0]] ?? null;
    if (!cls) continue;
    const rest = v.slice(1);
    let polygon: Vec2[];
    if (rest.length === 4) {
      const [cx, cy, w, h] = rest;
      polygon = [
        [cx - w / 2, cy - h / 2],
        [cx + w / 2, cy - h / 2],
        [cx + w / 2, cy + h / 2],
        [cx - w / 2, cy + h / 2],
      ].map(([x, y]) => [x * width, y * height] as Vec2);
    } else {
      if (rest.length % 2) continue;
      polygon = [];
      for (let i = 0; i < rest.length; i += 2) polygon.push([rest[i] * width, rest[i + 1] * height]);
    }
    if (polygon.length >= 3) out.push({ cls, polygon });
  }
  return out;
}

/** 두 윤곽의 마스크 IoU (픽셀 칸으로 셈) */
export function polygonIoU(a: Vec2[], b: Vec2[]): number {
  if (a.length < 3 || b.length < 3) return 0;
  const BIG = 1e7;
  const ma = polygonMask(a, BIG, BIG);
  const mb = polygonMask(b, BIG, BIG);
  let ca = 0;
  let cb = 0;
  let inter = 0;
  for (let i = 0; i < ma.m.length; i++) ca += ma.m[i];
  for (let i = 0; i < mb.m.length; i++) cb += mb.m[i];
  const x0 = Math.max(ma.x0, mb.x0);
  const y0 = Math.max(ma.y0, mb.y0);
  const x1 = Math.min(ma.x0 + ma.w, mb.x0 + mb.w);
  const y1 = Math.min(ma.y0 + ma.h, mb.y0 + mb.h);
  for (let y = y0; y < y1; y++)
    for (let x = x0; x < x1; x++) if (ma.m[(y - ma.y0) * ma.w + (x - ma.x0)] && mb.m[(y - mb.y0) * mb.w + (x - mb.x0)]) inter++;
  const union = ca + cb - inter;
  return union > 0 ? inter / union : 0;
}

export interface ClassScore {
  truth: number;
  found: number;
  matched: number;
  /** 맞힌 정답 / 정답 */
  recall: number;
  /** 맞힌 것 / 찾은 것 */
  precision: number;
  /** 맞힌 짝의 평균 IoU */
  meanIoU: number;
}

export interface ImageScore {
  byClass: Record<DetectionClass, ClassScore>;
  /** 놓친 정답과 잘못 찾은 것 (보고서용) */
  missed: LabeledShape[];
  extra: Detection[];
}

const score = (truth: number, found: number, matched: number, iouSum: number): ClassScore => ({
  truth,
  found,
  matched,
  recall: truth ? matched / truth : 1,
  precision: found ? matched / found : 1,
  meanIoU: matched ? iouSum / matched : 0,
});

/** 사진 한 장: 클래스마다 IoU threshold 이상인 짝을 셈 */
export function scoreImage(truth: readonly LabeledShape[], found: readonly Detection[], threshold = 0.5): ImageScore {
  const byClass = {} as Record<DetectionClass, ClassScore>;
  const missed: LabeledShape[] = [];
  const extra: Detection[] = [];
  for (const cls of ML_CLASSES) {
    const gt = truth.filter((t) => t.cls === cls);
    const dets = found.filter((d) => d.cls === cls).sort((a, b) => b.score - a.score);
    const used = new Set<number>();
    let iouSum = 0;
    for (const d of dets) {
      let best = -1;
      let bestIoU = threshold;
      gt.forEach((g, i) => {
        if (used.has(i)) return;
        const v = polygonIoU(g.polygon, d.polygon);
        if (v >= bestIoU) [best, bestIoU] = [i, v];
      });
      if (best >= 0) {
        used.add(best);
        iouSum += bestIoU;
      } else extra.push(d);
    }
    gt.forEach((g, i) => !used.has(i) && missed.push(g));
    byClass[cls] = score(gt.length, dets.length, used.size, iouSum);
  }
  return { byClass, missed, extra };
}

/** 여러 장 합계 (사진마다가 아니라 홀드 수로 합침) */
export function sumScores(images: readonly ImageScore[]): Record<DetectionClass, ClassScore> {
  const out = {} as Record<DetectionClass, ClassScore>;
  for (const cls of ML_CLASSES) {
    let truth = 0;
    let found = 0;
    let matched = 0;
    let iouSum = 0;
    for (const im of images) {
      const s = im.byClass[cls];
      truth += s.truth;
      found += s.found;
      matched += s.matched;
      iouSum += s.meanIoU * s.matched;
    }
    out[cls] = score(truth, found, matched, iouSum);
  }
  return out;
}

/** PRD US-018 기준: 홀드 재현율 90% 이상, 정밀도 85% 이상 (IoU 0.5) */
export const ML_TARGET = { recall: 0.9, precision: 0.85, iou: 0.5, minTestImages: 5 } as const;
export const meetsTarget = (s: ClassScore) => s.recall >= ML_TARGET.recall && s.precision >= ML_TARGET.precision;

// ───────────── 세터가 고친 것 내보내기 (US-021) ─────────────

/** 공개된 세트의 사진 한 장 */
export interface CorrectionPhoto {
  id: string;
  /** 세트 안 순서 (holds.photo_outlines의 photo와 같음) */
  sort: number;
  width: number;
  height: number;
}

/** 공개된 홀드 (세터 확인을 거친 정답) */
export interface CorrectionHold {
  id: string;
  kind: DetectionClass;
  type: string;
  photoId: string | null;
  polygon: Vec2[] | null;
  outlines: { photo: number; polygon: Vec2[] }[];
}

export interface CorrectionDetection {
  photoId: string;
  cls: DetectionClass;
  action: 'kept' | 'edited' | 'deleted' | 'added' | null;
}

/** 사진 한 장의 정답 라벨: 이 사진에 그린 윤곽 + 다른 사진에서 그렸지만 이 사진에도 찍힌 윤곽 */
export function photoLabels(photo: CorrectionPhoto, holds: readonly CorrectionHold[]): string[] {
  const lines: string[] = [];
  for (const h of holds) {
    const poly = h.photoId === photo.id ? h.polygon : (h.outlines.find((o) => o.photo === photo.sort)?.polygon ?? null);
    if (poly && poly.length >= 3) lines.push(toYoloLine({ cls: h.kind, polygon: poly }, photo.width, photo.height));
  }
  return lines;
}

/** 모델이 한 일과 세터가 고친 것 세기 (사진마다): 놓친 것(added)과 잘못 찾은 것(deleted)이 다음 학습에 가장 쓸모 있음 */
export function correctionCounts(dets: readonly CorrectionDetection[]) {
  const c = { kept: 0, edited: 0, deleted: 0, added: 0 };
  for (const d of dets) if (d.action) c[d.action]++;
  return c;
}

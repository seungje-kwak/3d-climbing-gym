// 찾은 홀드마다 계산 (PRD US-020, 7.3절 3): 위치(면 + 3D 좌표), 실제 크기(cm), 회전, 색, 종류 제안, 볼륨 위, 여러 사진 합치기.
// three.js·DOM 없이 계산 (화면·테스트가 함께 씀)
import type { Facet } from './geometry.ts';
import { HOLD_TYPES, type HoldType } from './holds.ts';
import { deltaE, kmeansLab, labToRgb, nearestColorName, rgbToHex, rgbToLab, type Lab } from './color.ts';
import { type PhotoCamera, facetFrame, fromFrame, pointOnWall, rayAt, rayPlane, toFrame } from './photoAlign.ts';
import { type Vec2, type Vec3, dot, length, normalize, pointInPolygon2, sub } from './vec.ts';

/** RGBA 사진 (ImageData와 같은 모양) */
export interface RasterImage {
  data: Uint8ClampedArray | Uint8Array;
  width: number;
  height: number;
}

export type DetectionClass = 'hold' | 'volume';

/** 모델(또는 대체 검출기)이 찾은 것 하나. 윤곽은 세팅 사진 좌표(px) */
export interface Detection {
  polygon: Vec2[];
  cls: DetectionClass;
  score: number;
}

export const DETECT_RULES = {
  /** 이 점수 미만은 버림 */
  minScore: 0.3,
  /** 이 점수 미만은 "확인 필요" (점선) */
  checkBelow: 0.5,
  /** 여러 사진에서 같은 홀드로 보는 중심 거리 (m) */
  mergeDistM: 0.05,
  /** 같은 홀드로 보는 크기 차이 (긴 변 기준 비율) */
  mergeSizeRatio: 0.3,
};

// ───────────── 다각형 ─────────────

/** 넓이 무게중심 (넓이가 0이면 꼭짓점 평균) */
export function polygonCentroid(poly: Vec2[]): Vec2 {
  let a = 0;
  let cx = 0;
  let cy = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x0, y0] = poly[i];
    const [x1, y1] = poly[(i + 1) % poly.length];
    const c = x0 * y1 - x1 * y0;
    a += c;
    cx += (x0 + x1) * c;
    cy += (y0 + y1) * c;
  }
  if (Math.abs(a) < 1e-9) {
    const s = poly.reduce((acc, p) => [acc[0] + p[0], acc[1] + p[1]] as Vec2, [0, 0] as Vec2);
    return [s[0] / poly.length, s[1] / poly.length];
  }
  return [cx / (3 * a), cy / (3 * a)];
}

/** 볼록 껍질 (단조 사슬) */
export function convexHull(pts: Vec2[]): Vec2[] {
  const p = [...pts].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (p.length < 3) return p;
  const cross = (o: Vec2, a: Vec2, b: Vec2) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Vec2[] = [];
  for (const q of p) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], q) <= 0) lower.pop();
    lower.push(q);
  }
  const upper: Vec2[] = [];
  for (let i = p.length - 1; i >= 0; i--) {
    const q = p[i];
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], q) <= 0) upper.pop();
    upper.push(q);
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)];
}

/** 가장 작은 둘러싼 직사각형: 긴 변 w, 짧은 변 h, 긴 변 방향 angle(도, −90 < angle ≤ 90) */
export function minAreaRect(pts: Vec2[]): { w: number; h: number; angleDeg: number } {
  const hull = convexHull(pts);
  if (hull.length < 2) return { w: 0, h: 0, angleDeg: 0 };
  let best = { area: Infinity, w: 0, h: 0, th: 0 };
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i];
    const b = hull[(i + 1) % hull.length];
    const th = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(th);
    const s = Math.sin(th);
    let [minU, maxU, minV, maxV] = [Infinity, -Infinity, Infinity, -Infinity];
    for (const p of hull) {
      const u = p[0] * c + p[1] * s;
      const v = -p[0] * s + p[1] * c;
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
    }
    const w = maxU - minU;
    const h = maxV - minV;
    if (w * h < best.area - 1e-12) best = { area: w * h, w, h, th };
  }
  let { w, h, th } = best;
  if (h > w) {
    [w, h] = [h, w];
    th += Math.PI / 2;
  }
  let deg = (th * 180) / Math.PI;
  while (deg > 90) deg -= 180;
  while (deg <= -90) deg += 180;
  return { w, h, angleDeg: deg };
}

// ───────────── 종류 제안 (7.3절 3) ─────────────

/** 볼륨이면 볼륨. 긴 변 30cm 이상 매크로, 짧은 변 4 미만·긴 변 8 미만 풋, 길쭉하면(2.5배) 긴 변 15 이상 레일 아니면 크림프, 나머지 저그 + 확인 필요 */
export function suggestType(cls: DetectionClass, longCm: number, shortCm: number): { type: HoldType; check: boolean } {
  if (cls === 'volume') return { type: 'volume', check: false };
  if (longCm >= 30) return { type: 'macro', check: false };
  if (shortCm < 4 && longCm < 8) return { type: 'foot', check: false };
  if (longCm / Math.max(shortCm, 0.1) >= 2.5) return { type: longCm >= 15 ? 'rail' : 'crimp', check: false };
  return { type: 'jug', check: true };
}

/** 볼륨 두께 어림: 짧은 변의 40%, 최대 40cm (7.3절 4) */
export const volumeDepthM = (shortCm: number) => Math.min(0.4, (shortCm / 100) * 0.4);

// ───────────── 위치·크기·회전 ─────────────

export interface MeasuredHold {
  facet: string;
  /** 벽(볼륨 위면 볼륨 앞면) 위 위치 (m) */
  pos: Vec3;
  /** 긴 변·짧은 변 (cm) */
  sizeWcm: number;
  sizeHcm: number;
  /** 긴 축 방향 (도, 벽의 위쪽 기준 오른쪽에서 반시계) */
  rotDeg: number;
  /** 정면에 가까울수록 1 (여러 사진 합칠 때 더 정면인 것을 남김) */
  frontal: number;
}

/** 볼륨 (같은 사진에서 먼저 잰 것): 안에 있는 홀드는 볼륨 앞면에 붙임 */
export interface VolumeRef {
  key: string;
  polygon: Vec2[];
  facet: string;
  depthM: number;
}

const round = (x: number, d: number) => Math.round(x * 10 ** d) / 10 ** d;

/**
 * 사진 위 윤곽 → 벽 위 홀드. 윤곽 무게중심을 쏜 광선이 처음 닿는 면에 붙이고, 윤곽 꼭짓점을 모두 그 면(볼륨 위면 볼륨 앞면)으로
 * 옮겨 크기·방향을 잼. 면 밖(바닥·프레임)이면 null
 */
export function measureHold(
  cam: PhotoCamera,
  facets: readonly Facet[],
  polygon: Vec2[],
  volume: VolumeRef | null = null,
): MeasuredHold | null {
  if (polygon.length < 3) return null;
  const c = polygonCentroid(polygon);
  const hit = pointOnWall(cam, facets, c);
  if (!hit) return null;
  const facet = volume ? (facets.find((f) => f.id === volume.facet) ?? hit.facet) : hit.facet;
  const fr = facetFrame(facet);
  const lift = volume?.depthM ?? 0;
  const onPlane: Vec2[] = [];
  for (const p of polygon) {
    const h = rayPlane(rayAt(cam, p), fr, lift);
    if (h) onPlane.push(toFrame(fr, h.point));
  }
  if (onPlane.length < 3) return null;
  const rect = minAreaRect(onPlane);
  const center = polygonCentroid(onPlane);
  const pos = fromFrame(fr, center, lift);
  return {
    facet: facet.id,
    pos: [round(pos[0], 4), round(pos[1], 4), round(pos[2], 4)],
    sizeWcm: round(rect.w * 100, 1),
    sizeHcm: round(rect.h * 100, 1),
    rotDeg: Math.round(rect.angleDeg),
    frontal: dot(facet.normal, normalize(sub(cam.pos, pos))),
  };
}

/** 홀드 윤곽 무게중심이 들어 있는 볼륨 (같은 사진) */
export function volumeUnder(polygon: Vec2[], volumes: readonly VolumeRef[]): VolumeRef | null {
  const c = polygonCentroid(polygon);
  return volumes.find((v) => pointInPolygon2(c, v.polygon)) ?? null;
}

// ───────────── 여러 사진 합치기 ─────────────

export interface MergeItem {
  id: string;
  kind: DetectionClass;
  pos: Vec3;
  sizeWcm: number;
  frontal: number;
}

/**
 * 벽 좌표에서 중심 거리 5cm 안이고 긴 변 차이 30% 안이면 같은 홀드: 정면에 더 가까운 사진의 것을 남김.
 * 돌려줌: 남길 id → 버릴 id 목록
 */
export function mergeAcrossPhotos(items: readonly MergeItem[]): Map<string, string[]> {
  const order = [...items].sort((a, b) => b.frontal - a.frontal);
  const kept: MergeItem[] = [];
  const out = new Map<string, string[]>();
  for (const it of order) {
    const same = kept.find(
      (k) =>
        k.kind === it.kind &&
        length(sub(k.pos, it.pos)) <= DETECT_RULES.mergeDistM &&
        Math.abs(k.sizeWcm - it.sizeWcm) / Math.max(k.sizeWcm, it.sizeWcm, 1e-6) <= DETECT_RULES.mergeSizeRatio,
    );
    if (same) out.get(same.id)!.push(it.id);
    else {
      kept.push(it);
      out.set(it.id, []);
    }
  }
  return out;
}

// ───────────── 픽셀 ─────────────

/** 다각형 안 픽셀 (둘레 pad만큼 넓힌 상자 안). m[i] = 1이면 안 */
export interface BoxMask {
  x0: number;
  y0: number;
  w: number;
  h: number;
  m: Uint8Array;
}

export function polygonMask(poly: Vec2[], width: number, height: number, pad = 0): BoxMask {
  const xs = poly.map((p) => p[0]);
  const ys = poly.map((p) => p[1]);
  const x0 = Math.max(0, Math.floor(Math.min(...xs)) - pad);
  const y0 = Math.max(0, Math.floor(Math.min(...ys)) - pad);
  const x1 = Math.min(width, Math.ceil(Math.max(...xs)) + pad + 1);
  const y1 = Math.min(height, Math.ceil(Math.max(...ys)) + pad + 1);
  const w = Math.max(0, x1 - x0);
  const h = Math.max(0, y1 - y0);
  const m = new Uint8Array(w * h);
  const xsAt: number[] = [];
  for (let y = 0; y < h; y++) {
    const py = y0 + y + 0.5;
    xsAt.length = 0;
    for (let i = 0; i < poly.length; i++) {
      const [ax, ay] = poly[i];
      const [bx, by] = poly[(i + 1) % poly.length];
      if (ay > py !== by > py) xsAt.push(ax + ((py - ay) * (bx - ax)) / (by - ay));
    }
    xsAt.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xsAt.length; k += 2) {
      const from = Math.max(0, Math.ceil(xsAt[k] - 0.5 - x0));
      const to = Math.min(w - 1, Math.floor(xsAt[k + 1] - 0.5 - x0));
      for (let x = from; x <= to; x++) m[y * w + x] = 1;
    }
  }
  return { x0, y0, w, h, m };
}

/** 정사각 이웃(반지름 r) 최댓값(넓히기) / 최솟값(줄이기) — 가로·세로로 나눠 계산 */
export function morph(m: Uint8Array, w: number, h: number, r: number, op: 'dilate' | 'erode'): Uint8Array {
  if (r <= 0) return m.slice();
  const pick = op === 'dilate' ? 1 : 0;
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 1 - pick;
      for (let k = -r; k <= r && v !== pick; k++) {
        const xx = x + k;
        // 바깥은 비어 있는 것으로 봄
        const s = xx < 0 || xx >= w ? 0 : m[y * w + xx];
        if (s === pick) v = pick;
      }
      tmp[y * w + x] = v;
    }
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      let v = 1 - pick;
      for (let k = -r; k <= r && v !== pick; k++) {
        const yy = y + k;
        const s = yy < 0 || yy >= h ? 0 : tmp[yy * w + x];
        if (s === pick) v = pick;
      }
      out[y * w + x] = v;
    }
  return out;
}

const labAt = (img: RasterImage, x: number, y: number): Lab => {
  const i = (y * img.width + x) * 4;
  return rgbToLab([img.data[i], img.data[i + 1], img.data[i + 2]]);
};

/**
 * 홀드 색 (7.3절 3): 윤곽을 2px 안으로 줄인 영역의 픽셀을 Lab에서 3개로 묶고, 바깥 테두리 띠(벽 색)와 가장 다른 큰 묶음을 대표 색으로.
 * 윤곽은 img 좌표 (사진을 줄였으면 윤곽도 같은 비율로)
 */
export function holdColor(img: RasterImage, polygon: Vec2[]): { hex: string; name: string; lab: Lab } {
  const band = 6;
  const box = polygonMask(polygon, img.width, img.height, band + 3);
  let inner = morph(box.m, box.w, box.h, 2, 'erode');
  if (inner.reduce((s, v) => s + v, 0) < 8) inner = box.m;
  const near = morph(box.m, box.w, box.h, 3, 'dilate');
  const far = morph(box.m, box.w, box.h, 3 + band, 'dilate');
  const pts: Lab[] = [];
  const ring: Lab[] = [];
  const innerCount = inner.reduce((s, v) => s + v, 0);
  const step = Math.max(1, Math.floor(Math.sqrt(innerCount / 1500)));
  for (let y = 0; y < box.h; y++)
    for (let x = 0; x < box.w; x++) {
      const i = y * box.w + x;
      if (inner[i] && x % step === 0 && y % step === 0) pts.push(labAt(img, box.x0 + x, box.y0 + y));
      else if (far[i] && !near[i] && (x + y) % 2 === 0) ring.push(labAt(img, box.x0 + x, box.y0 + y));
    }
  if (!pts.length) return { hex: '#888888', name: '회색', lab: [55, 0, 0] };
  const median = (arr: number[]) => [...arr].sort((a, b) => a - b)[Math.floor(arr.length / 2)];
  const wall: Lab | null = ring.length
    ? [median(ring.map((p) => p[0])), median(ring.map((p) => p[1])), median(ring.map((p) => p[2]))]
    : null;
  const clusters = kmeansLab(pts, 3);
  const big = clusters.filter((c) => c.count >= pts.length * 0.2);
  const pool = big.length ? big : clusters;
  const pick = wall
    ? pool.reduce((a, b) => (deltaE(b.center, wall) > deltaE(a.center, wall) ? b : a))
    : pool.reduce((a, b) => (b.count > a.count ? b : a));
  const hex = rgbToHex(labToRgb(pick.center));
  return { hex, name: nearestColorName(pick.center).name, lab: pick.center };
}

/** 종류별 기본 크기 (사람이 원을 그려 더한 홀드) */
export const defaultSizeCm = (type: HoldType) => HOLD_TYPES[type].defaultCm;

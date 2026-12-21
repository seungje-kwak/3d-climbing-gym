// 홀드 찾기 (PRD US-020, 7.3절 2).
//  - 인식 모델(US-018, YOLO 분할 → ONNX)의 출력 → 윤곽: yoloSegToDetections
//  - 모델 파일이 아직 없을 때 쓰는 대체 검출기: 벽 색과 다른 덩어리를 찾음 (detectByColor). 그림자·벽과 비슷한 색은 놓치므로
//    세터 확인(US-021)이 꼭 필요하고, 화면에 "모델 없이 색으로 찾음"을 알림
// DOM 없이 계산 (화면은 사진을 RasterImage로 넘김, 테스트는 합성 사진)
import type { Facet } from './geometry.ts';
import { rgbToLab } from './color.ts';
import { type Detection, type DetectionClass, DETECT_RULES, type RasterImage } from './holdMeasure.ts';
import { type PhotoCamera, depthOf, facetFrame, rayAt, rayPlane, toFrame } from './photoAlign.ts';
import { type Vec2, pointInPolygon2 } from './vec.ts';

/** 모델 입력 크기에 맞춰 줄인 사진에서 쓰는 카메라 (초점 거리·주점도 같은 비율로) */
export const scaleCamera = (cam: PhotoCamera, k: number): PhotoCamera => ({ ...cam, f: cam.f * k, cx: cam.cx * k, cy: cam.cy * k });

/**
 * 픽셀마다 보이는 면: 0 = 벽 아님(바닥·프레임·사진 밖 등), k = facets[k − 1].
 * 광선이 처음 닿는 면 (가려진 면은 안 셈). step 픽셀마다 계산해 채움
 */
export function facetMapFor(cam: PhotoCamera, facets: readonly Facet[], width: number, height: number, step = 2): Uint8Array {
  const map = new Uint8Array(width * height);
  const pre = facets.map((f) => {
    const fr = facetFrame(f);
    return { f, fr, poly: f.points.map((p) => toFrame(fr, p)) };
  });
  for (let y = 0; y < height; y += step)
    for (let x = 0; x < width; x += step) {
      const ray = rayAt(cam, [x + step / 2, y + step / 2]);
      let best = 0;
      let bt = Infinity;
      pre.forEach((p, i) => {
        if (ray.dir[0] * p.fr.n[0] + ray.dir[1] * p.fr.n[1] + ray.dir[2] * p.fr.n[2] >= 0) return;
        const hit = rayPlane(ray, p.fr);
        if (!hit || hit.t >= bt) return;
        if (!pointInPolygon2(toFrame(p.fr, hit.point), p.poly)) return;
        bt = hit.t;
        best = i + 1;
      });
      if (!best) continue;
      for (let yy = y; yy < Math.min(height, y + step); yy++)
        for (let xx = x; xx < Math.min(width, x + step); xx++) map[yy * width + xx] = best;
    }
  return map;
}

/** 벽 위에서 1cm가 몇 픽셀인지 (면 무게중심들의 중앙값) */
export function pxPerCm(cam: PhotoCamera, facets: readonly Facet[]): number {
  const vals = facets
    .map((f) => {
      const c = f.points.reduce((s, p) => [s[0] + p[0], s[1] + p[1], s[2] + p[2]], [0, 0, 0]).map((v) => v / f.points.length) as [
        number,
        number,
        number,
      ];
      const d = depthOf(cam, c);
      return d > 0.1 ? cam.f / d / 100 : NaN;
    })
    .filter((v) => Number.isFinite(v))
    .sort((a, b) => a - b);
  return vals.length ? vals[Math.floor(vals.length / 2)] : 1;
}

// ───────────── 윤곽 ─────────────

// 시계 방향 이웃 (y가 아래로 커지는 사진 좌표): W, NW, N, NE, E, SE, S, SW
const N8: Vec2[] = [
  [-1, 0],
  [-1, -1],
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
];

/** 바깥 윤곽 (무어 이웃 추적). mask는 w×h, 1 = 안 */
export function traceOuter(mask: Uint8Array, w: number, h: number): Vec2[] {
  const fg = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x] === 1;
  let s: Vec2 | null = null;
  for (let i = 0; i < w * h && !s; i++) if (mask[i] === 1) s = [i % w, Math.floor(i / w)];
  if (!s) return [];
  const out: Vec2[] = [s];
  const b0: Vec2 = [s[0] - 1, s[1]];
  let cur: Vec2 = s;
  let b: Vec2 = b0;
  const limit = w * h * 4 + 16;
  for (let n = 0; n < limit; n++) {
    const idx = N8.findIndex((d) => cur[0] + d[0] === b[0] && cur[1] + d[1] === b[1]);
    let next: Vec2 | null = null;
    let nb: Vec2 = b;
    for (let k = 1; k <= 8; k++) {
      const j = (idx + k) % 8;
      const p: Vec2 = [cur[0] + N8[j][0], cur[1] + N8[j][1]];
      if (fg(p[0], p[1])) {
        next = p;
        const pj = (j + 7) % 8;
        nb = [cur[0] + N8[pj][0], cur[1] + N8[pj][1]];
        break;
      }
    }
    if (!next) return out; // 외톨이 픽셀
    if (next[0] === s[0] && next[1] === s[1] && nb[0] === b0[0] && nb[1] === b0[1]) break;
    // 시작점으로 돌아왔는데 들어온 방향이 다르면 계속 (가는 목 부분)
    out.push(next);
    cur = next;
    b = nb;
  }
  // 마지막이 시작점이면 뺌
  const last = out[out.length - 1];
  if (out.length > 1 && last[0] === s[0] && last[1] === s[1]) out.pop();
  return out;
}

/** 더글러스-포이커 단순화 (닫힌 다각형) */
export function simplifyPolygon(pts: Vec2[], eps: number): Vec2[] {
  if (pts.length <= 4) return pts;
  // 첫 점에서 가장 먼 점으로 나눠 두 사슬로
  let far = 0;
  let fd = -1;
  pts.forEach((p, i) => {
    const d = (p[0] - pts[0][0]) ** 2 + (p[1] - pts[0][1]) ** 2;
    if (d > fd) {
      fd = d;
      far = i;
    }
  });
  const ring = [...pts, pts[0]];
  const keep = ring.map(() => false);
  keep[0] = keep[far] = keep[ring.length - 1] = true;
  const dp = (a: number, b: number) => {
    const [ax, ay] = ring[a];
    const [bx, by] = ring[b];
    const len = Math.hypot(bx - ax, by - ay) || 1e-9;
    let worst = -1;
    let wd = 0;
    for (let i = a + 1; i < b; i++) {
      const d = Math.abs((bx - ax) * (ay - ring[i][1]) - (ax - ring[i][0]) * (by - ay)) / len;
      if (d > wd) {
        wd = d;
        worst = i;
      }
    }
    if (worst > 0 && wd > eps) {
      keep[worst] = true;
      dp(a, worst);
      dp(worst, b);
    }
  };
  dp(0, far);
  dp(far, ring.length - 1);
  return ring.filter((_, i) => keep[i]).slice(0, -1);
}

/**
 * 다각형을 바깥으로 d만큼 넓힘 (꼭짓점마다 양쪽 변에서 d 떨어진 자리, 뾰족한 곳은 2d까지만).
 * 픽셀 가운데를 이은 윤곽은 실제 덩어리보다 둘레로 반 픽셀씩 작아서, 작은 홀드일수록 넓이·크기를 적게 잼
 */
export function growPolygon(poly: Vec2[], d: number): Vec2[] {
  const n = poly.length;
  if (n < 3 || d === 0) return poly;
  let a2 = 0;
  for (let i = 0; i < n; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % n];
    a2 += ax * by - bx * ay;
  }
  if (a2 === 0) return poly;
  const sign = a2 > 0 ? 1 : -1;
  const normal = (a: Vec2, b: Vec2): Vec2 => {
    const ex = b[0] - a[0];
    const ey = b[1] - a[1];
    const len = Math.hypot(ex, ey) || 1;
    return [(sign * ey) / len, (-sign * ex) / len];
  };
  return poly.map((p, i) => {
    const n1 = normal(poly[(i - 1 + n) % n], p);
    const n2 = normal(p, poly[(i + 1) % n]);
    const k = d / Math.max(0.5, 1 + n1[0] * n2[0] + n1[1] * n2[1]);
    return [p[0] + (n1[0] + n2[0]) * k, p[1] + (n1[1] + n2[1]) * k] as Vec2;
  });
}

function outlineOf(mask: Uint8Array, w: number, h: number, ox: number, oy: number, eps: number): Vec2[] {
  let poly = simplifyPolygon(traceOuter(mask, w, h), eps);
  for (let e = eps * 2; poly.length > 64; e *= 2) poly = simplifyPolygon(poly, e);
  // 픽셀 가운데 좌표로 옮기고, 픽셀 가장자리까지 반 픽셀 넓힘
  return growPolygon(
    poly.map(([x, y]) => [x + ox + 0.5, y + oy + 0.5]),
    0.5,
  );
}

// ───────────── 대체 검출기: 벽 색과 다른 덩어리 ─────────────

export interface ColorDetectOptions {
  /** 벽 색과의 차이 문턱 (Lab, 밝기는 반만 셈) */
  threshold?: number;
}

const COLOR_DEFAULTS = { threshold: 15 };
/** 이 넓이(cm²) 이상이면 볼륨으로 봄 */
const VOLUME_AREA_CM2 = 1400;
const MIN_SIDE_CM = 2.5;
const MAX_SIDE_CM = 220;

type LabPlanes = { L: Float32Array; A: Float32Array; B: Float32Array };

/** 픽셀마다 Lab */
function labPlanes(img: RasterImage): LabPlanes {
  const n = img.width * img.height;
  const L = new Float32Array(n);
  const A = new Float32Array(n);
  const B = new Float32Array(n);
  const cache = new Map<number, [number, number, number]>();
  for (let i = 0; i < n; i++) {
    const r = img.data[i * 4];
    const g = img.data[i * 4 + 1];
    const b = img.data[i * 4 + 2];
    // 같은 색이 많으므로 채널마다 6비트로 줄인 색으로 캐시
    const key = ((r >> 2) << 12) | ((g >> 2) << 6) | (b >> 2);
    let lab = cache.get(key);
    if (!lab) {
      lab = rgbToLab([r, g, b]);
      cache.set(key, lab);
    }
    L[i] = lab[0];
    A[i] = lab[1];
    B[i] = lab[2];
  }
  return { L, A, B };
}

const labDist = (l: number, a: number, b: number, m: ArrayLike<number>) => Math.hypot((l - m[0]) * 0.5, a - m[1], b - m[2]);

/**
 * 면마다 벽 색 모델: 채널마다 c(x, y) = p0 + p1·x + p2·y (조명이 고르게 바뀌는 정도까지).
 * 홀드·볼륨은 섞인 바깥 값이라, 맞지 않는 픽셀을 빼며 몇 번 다시 맞춤 (중앙값에서 시작)
 */
function facetBackground(lab: LabPlanes, map: Uint8Array, w: number, h: number, nFacets: number): (Float64Array | null)[] {
  const models: (Float64Array | null)[] = [];
  const step = Math.max(1, Math.round(Math.sqrt((w * h) / 200000)));
  for (let k = 1; k <= nFacets; k++) {
    const idx: number[] = [];
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) if (map[y * w + x] === k) idx.push(y * w + x);
    if (idx.length < 20) {
      models.push(null);
      continue;
    }
    const med = (arr: Float32Array) => {
      const v = idx.map((i) => arr[i]).sort((p, q) => p - q);
      return v[Math.floor(v.length / 2)];
    };
    // 모델: [L0, L1, L2, a0, a1, a2, b0, b1, b2] (x, y는 사진 크기로 나눈 값)
    const model = new Float64Array([med(lab.L), 0, 0, med(lab.A), 0, 0, med(lab.B), 0, 0]);
    const at = (i: number, c: number) => {
      const x = (i % w) / w;
      const y = Math.floor(i / w) / h;
      return model[c * 3] + model[c * 3 + 1] * x + model[c * 3 + 2] * y;
    };
    for (let it = 0; it < 4; it++) {
      const tol = it === 0 ? 14 : 10;
      const AtA = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];
      const Atb = [
        [0, 0, 0],
        [0, 0, 0],
        [0, 0, 0],
      ];
      let n = 0;
      for (const i of idx) {
        if (Math.hypot((lab.L[i] - at(i, 0)) * 0.5, lab.A[i] - at(i, 1), lab.B[i] - at(i, 2)) > tol) continue;
        const row = [1, (i % w) / w, Math.floor(i / w) / h];
        for (let r = 0; r < 3; r++) {
          for (let c = 0; c < 3; c++) AtA[r][c] += row[r] * row[c];
          Atb[0][r] += row[r] * lab.L[i];
          Atb[1][r] += row[r] * lab.A[i];
          Atb[2][r] += row[r] * lab.B[i];
        }
        n++;
      }
      if (n < 20) break;
      for (let c = 0; c < 3; c++) {
        // 면이 좁아 기울기를 못 재면 평균만
        const sol = solveSmall(AtA, Atb[c]) ?? [Atb[c][0] / AtA[0][0], 0, 0];
        model.set(sol, c * 3);
      }
    }
    models.push(model);
  }
  return models;
}

function solveSmall(A: number[][], b: number[]): number[] | null {
  const M = A.map((r, i) => [...r, b[i]]);
  for (let c = 0; c < 3; c++) {
    let p = c;
    for (let r = c + 1; r < 3; r++) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r;
    if (Math.abs(M[p][c]) < 1e-9 * Math.max(1, Math.abs(M[0][0]))) return null;
    [M[c], M[p]] = [M[p], M[c]];
    for (let r = 0; r < 3; r++) {
      if (r === c) continue;
      const f = M[r][c] / M[c][c];
      for (let j = c; j < 4; j++) M[r][j] -= f * M[c][j];
    }
  }
  return M.map((r, i) => r[3] / M[i][i]);
}

function binMorph(m: Uint8Array, w: number, h: number, r: number, op: 'dilate' | 'erode'): Uint8Array {
  const pick = op === 'dilate' ? 1 : 0;
  const pass = (src: Uint8Array, horiz: boolean) => {
    const out = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let v = 1 - pick;
        for (let k = -r; k <= r; k++) {
          const xx = horiz ? x + k : x;
          const yy = horiz ? y : y + k;
          const s = xx < 0 || yy < 0 || xx >= w || yy >= h ? 0 : src[yy * w + xx];
          if (s === pick) {
            v = pick;
            break;
          }
        }
        out[y * w + x] = v;
      }
    return out;
  };
  return pass(pass(m, true), false);
}

interface Blob {
  pixels: Int32Array;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** 이어진 덩어리 (8방향) */
function blobsOf(m: Uint8Array, w: number, h: number): Blob[] {
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const out: Blob[] = [];
  for (let i0 = 0; i0 < w * h; i0++) {
    if (!m[i0] || seen[i0]) continue;
    let sp = 0;
    stack[sp++] = i0;
    seen[i0] = 1;
    const px: number[] = [];
    let [x0, y0, x1, y1] = [w, h, 0, 0];
    while (sp) {
      const i = stack[--sp];
      px.push(i);
      const x = i % w;
      const y = (i - x) / w;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
      for (const [dx, dy] of N8) {
        const xx = x + dx;
        const yy = y + dy;
        if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
        const j = yy * w + xx;
        if (m[j] && !seen[j]) {
          seen[j] = 1;
          stack[sp++] = j;
        }
      }
    }
    out.push({ pixels: Int32Array.from(px), x0, y0, x1, y1 });
  }
  return out;
}

function blobOutline(b: Blob, w: number): Vec2[] {
  const bw = b.x1 - b.x0 + 1;
  const bh = b.y1 - b.y0 + 1;
  const sub = new Uint8Array(bw * bh);
  for (const i of b.pixels) sub[(Math.floor(i / w) - b.y0) * bw + ((i % w) - b.x0)] = 1;
  return outlineOf(sub, bw, bh, b.x0, b.y0, 0.8);
}

const scoreOf = (meanD: number, threshold: number, areaCm2: number) => {
  let s = 0.3 + ((meanD - threshold) / 40) * 0.65;
  if (areaCm2 < 25) s -= 0.1;
  return Math.round(Math.max(DETECT_RULES.minScore, Math.min(0.95, s)) * 100) / 100;
};

/**
 * 벽 색과 다른 덩어리 찾기. img·map은 같은 해상도(예: 긴 변 1280px). 윤곽은 그 해상도 좌표
 * map: facetMapFor 결과, nFacets: 면 수, ppc: 1cm당 픽셀 (pxPerCm)
 */
export function detectByColor(
  img: RasterImage,
  map: Uint8Array,
  nFacets: number,
  ppc: number,
  options: ColorDetectOptions = {},
): Detection[] {
  const { threshold } = { ...COLOR_DEFAULTS, ...options };
  const w = img.width;
  const h = img.height;
  const lab = labPlanes(img);
  const models = facetBackground(lab, map, w, h, nFacets);
  // 면 경계 근처는 맞추기가 몇 px 어긋날 수 있으므로 둘레 면들 중 가장 가까운 벽 색과 비교. 벽 밖이 가까우면 건너뜀
  const rr = Math.max(2, Math.round(ppc * 1.2));
  const offs: Vec2[] = [];
  for (const d of [rr, Math.ceil(rr / 2)]) for (const [dx, dy] of N8) offs.push([dx * d, dy * d]);
  const diff = new Float32Array(w * h);
  const cand = new Uint8Array(w * h);
  const ref = new Float64Array(3);
  const modelAt = (k: number, i: number) => {
    const md = models[k - 1];
    if (!md) return false;
    const x = (i % w) / w;
    const y = Math.floor(i / w) / h;
    for (let c = 0; c < 3; c++) ref[c] = md[c * 3] + md[c * 3 + 1] * x + md[c * 3 + 2] * y;
    return true;
  };
  for (let i = 0; i < w * h; i++) {
    const k = map[i];
    if (!k) continue;
    const x = i % w;
    const y = (i - x) / w;
    let near = 0;
    let wallEdge = false;
    for (const [dx, dy] of offs) {
      const xx = x + dx;
      const yy = y + dy;
      if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
      const kk = map[yy * w + xx];
      if (!kk) wallEdge = true;
      else if (kk !== k) near = kk;
    }
    if (wallEdge || !modelAt(k, i)) continue;
    let d = labDist(lab.L[i], lab.A[i], lab.B[i], ref);
    if (near && modelAt(near, i)) d = Math.min(d, labDist(lab.L[i], lab.A[i], lab.B[i], ref));
    diff[i] = d;
    if (d > threshold) cand[i] = 1;
  }
  // 잡티 지우고(열기) 구멍 메우기(닫기)
  const r = Math.max(1, Math.round(ppc * 0.6));
  let m = binMorph(binMorph(cand, w, h, 1, 'erode'), w, h, 1, 'dilate');
  m = binMorph(binMorph(m, w, h, r, 'dilate'), w, h, r, 'erode');

  const out: Detection[] = [];
  const minSide = MIN_SIDE_CM * ppc;
  const maxSide = MAX_SIDE_CM * ppc;
  const keepShape = (b: Blob) => {
    const bw = b.x1 - b.x0 + 1;
    const bh = b.y1 - b.y0 + 1;
    // 너무 작거나(T-nut 구멍·잡티), 너무 크거나, 가는 선(접힘선 그림자)은 뺌
    if (Math.min(bw, bh) < minSide || Math.max(bw, bh) > maxSide) return false;
    return b.pixels.length / Math.max(bw, bh) >= minSide * 0.8;
  };
  for (const b of blobsOf(m, w, h)) {
    if (!keepShape(b)) continue;
    const polygon = blobOutline(b, w);
    if (polygon.length < 3) continue;
    const area = b.pixels.length;
    const areaCm2 = area / (ppc * ppc);
    let sumD = 0;
    for (const i of b.pixels) sumD += diff[i];
    if (areaCm2 < VOLUME_AREA_CM2) {
      out.push({ polygon, cls: 'hold', score: scoreOf(sumD / area, threshold, areaCm2) });
      continue;
    }
    // 볼륨: 볼륨 색(중앙값)과 다른 덩어리는 볼륨 위 홀드로 따로
    const med = (arr: Float32Array) => {
      const v = Array.from(b.pixels, (i) => arr[i]).sort((p, q) => p - q);
      return v[Math.floor(v.length / 2)];
    };
    const vol = [med(lab.L), med(lab.A), med(lab.B)];
    const inner = new Uint8Array(w * h);
    const innerD = new Map<number, number>();
    for (const i of b.pixels) {
      const d = labDist(lab.L[i], lab.A[i], lab.B[i], vol);
      if (d > threshold) {
        inner[i] = 1;
        innerD.set(i, d);
      }
    }
    let onVol = binMorph(binMorph(inner, w, h, 1, 'erode'), w, h, 1, 'dilate');
    onVol = binMorph(binMorph(onVol, w, h, r, 'dilate'), w, h, r, 'erode');
    let volD = 0;
    let volN = 0;
    for (const i of b.pixels)
      if (!onVol[i]) {
        volD += diff[i];
        volN++;
      }
    out.push({ polygon, cls: 'volume', score: scoreOf(volN ? volD / volN : sumD / area, threshold, areaCm2) });
    for (const hb of blobsOf(onVol, w, h)) {
      if (!keepShape(hb)) continue;
      const hp = blobOutline(hb, w);
      if (hp.length < 3) continue;
      let s = 0;
      for (const i of hb.pixels) s += innerD.get(i) ?? threshold;
      const hcm2 = hb.pixels.length / (ppc * ppc);
      if (hcm2 >= VOLUME_AREA_CM2 * 0.5) continue;
      out.push({ polygon: hp, cls: 'hold', score: scoreOf(s / hb.pixels.length, threshold, hcm2) });
    }
  }
  return out;
}

/** "홀드 추가": 누른 자리 둘레(반지름 r px)만 더 낮은 문턱으로 다시 찾아, 그 점을 품은(없으면 가장 가까운) 덩어리 */
export function detectAround(img: RasterImage, map: Uint8Array, nFacets: number, ppc: number, point: Vec2, r: number): Detection | null {
  const x0 = Math.max(0, Math.floor(point[0] - r));
  const y0 = Math.max(0, Math.floor(point[1] - r));
  const x1 = Math.min(img.width, Math.ceil(point[0] + r));
  const y1 = Math.min(img.height, Math.ceil(point[1] + r));
  const w = x1 - x0;
  const h = y1 - y0;
  if (w < 4 || h < 4) return null;
  const data = new Uint8ClampedArray(w * h * 4);
  const sub = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    data.set(img.data.subarray(((y + y0) * img.width + x0) * 4, ((y + y0) * img.width + x1) * 4), y * w * 4);
    sub.set(map.subarray((y + y0) * img.width + x0, (y + y0) * img.width + x1), y * w);
  }
  const found = detectByColor({ data, width: w, height: h }, sub, nFacets, ppc, { threshold: 10 }).map((d) => ({
    ...d,
    polygon: d.polygon.map(([x, y]) => [x + x0, y + y0] as Vec2),
  }));
  const inside = found.find((d) => pointInPolygon2(point, d.polygon));
  if (inside) return inside;
  const dist = (d: Detection) => {
    const c = d.polygon.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]).map((v) => v / d.polygon.length);
    return Math.hypot(c[0] - point[0], c[1] - point[1]);
  };
  const near = found.filter((d) => dist(d) < r * 0.5).sort((a, b) => dist(a) - dist(b));
  return near[0] ?? null;
}

/** 원을 그려 더하는 홀드 윤곽 (사진 좌표, 16각형) */
export function circlePolygon(c: Vec2, r: number, n = 16): Vec2[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [c[0] + Math.cos(a) * r, c[1] + Math.sin(a) * r] as Vec2;
  });
}

// ───────────── 인식 모델 출력 (YOLO 분할, ONNX) ─────────────

/** 모델 입력에 맞춰 사진을 줄이고 가장자리를 채운 정보 (letterbox) */
export interface Letterbox {
  /** 모델 입력 한 변 (예: 640) */
  size: number;
  scale: number;
  padX: number;
  padY: number;
}

export function letterboxFor(width: number, height: number, size = 640): Letterbox {
  const scale = Math.min(size / width, size / height);
  return { size, scale, padX: (size - Math.round(width * scale)) / 2, padY: (size - Math.round(height * scale)) / 2 };
}

const sigmoid = (x: number) => 1 / (1 + Math.exp(-x));

function iou(a: number[], b: number[]) {
  const x0 = Math.max(a[0], b[0]);
  const y0 = Math.max(a[1], b[1]);
  const x1 = Math.min(a[2], b[2]);
  const y1 = Math.min(a[3], b[3]);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  const ua = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return ua > 0 ? inter / ua : 0;
}

export interface YoloOutputs {
  /** [1, 4 + 클래스 수 + 마스크 계수 수, 후보 수] */
  boxes: Float32Array;
  boxesDims: readonly number[];
  /** [1, 마스크 계수 수, mh, mw] */
  protos: Float32Array;
  protosDims: readonly number[];
}

/**
 * YOLOv8/11 분할 모델 출력 → 윤곽(원래 사진 좌표). 클래스 이름은 classes[i] ('hold' | 'volume').
 * 점수 0.3 미만은 버리고, 같은 클래스끼리 겹침(IoU 0.5) 정리
 */
export function yoloSegToDetections(
  out: YoloOutputs,
  lb: Letterbox,
  classes: readonly DetectionClass[] = ['hold', 'volume'],
  opts: { minScore?: number; iou?: number; maxDet?: number } = {},
): Detection[] {
  const minScore = opts.minScore ?? DETECT_RULES.minScore;
  const [, C, N] = out.boxesDims;
  const [, nm, mh, mw] = out.protosDims;
  const nc = C - 4 - nm;
  if (nc < 1) throw new Error('모델 출력 모양이 YOLO 분할과 다릅니다');
  const at = (row: number, i: number) => out.boxes[row * N + i];
  const cands: { box: number[]; cls: number; score: number; coef: Float32Array }[] = [];
  for (let i = 0; i < N; i++) {
    let best = -1;
    let bs = 0;
    for (let c = 0; c < nc; c++) {
      const s = at(4 + c, i);
      if (s > bs) {
        bs = s;
        best = c;
      }
    }
    if (best < 0 || bs < minScore) continue;
    const [cx, cy, bw, bh] = [at(0, i), at(1, i), at(2, i), at(3, i)];
    const coef = new Float32Array(nm);
    for (let k = 0; k < nm; k++) coef[k] = at(4 + nc + k, i);
    cands.push({ box: [cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], cls: best, score: bs, coef });
  }
  cands.sort((a, b) => b.score - a.score);
  const kept: typeof cands = [];
  for (const c of cands) {
    if (kept.some((k) => k.cls === c.cls && iou(k.box, c.box) > (opts.iou ?? 0.5))) continue;
    kept.push(c);
    if (kept.length >= (opts.maxDet ?? 300)) break;
  }
  const sx = mw / lb.size;
  const sy = mh / lb.size;
  const dets: Detection[] = [];
  for (const k of kept) {
    const bx0 = Math.max(0, Math.floor(k.box[0] * sx));
    const by0 = Math.max(0, Math.floor(k.box[1] * sy));
    const bx1 = Math.min(mw, Math.ceil(k.box[2] * sx));
    const by1 = Math.min(mh, Math.ceil(k.box[3] * sy));
    const w = bx1 - bx0;
    const h = by1 - by0;
    if (w < 1 || h < 1) continue;
    const mask = new Uint8Array(w * h);
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        let s = 0;
        const p = (by0 + y) * mw + (bx0 + x);
        for (let c = 0; c < nm; c++) s += k.coef[c] * out.protos[c * mh * mw + p];
        if (sigmoid(s) > 0.5) mask[y * w + x] = 1;
      }
    const poly = outlineOf(mask, w, h, bx0, by0, 0.6);
    if (poly.length < 3) continue;
    dets.push({
      polygon: poly.map(([x, y]) => [(x / sx - lb.padX) / lb.scale, (y / sy - lb.padY) / lb.scale] as Vec2),
      cls: classes[k.cls] ?? 'hold',
      score: Math.round(k.score * 100) / 100,
    });
  }
  return dets;
}

/** 사진(RGBA) → 모델 입력 (1×3×size×size, 0~1, 가장자리 회색 114) */
export function toModelInput(img: RasterImage, lb: Letterbox): Float32Array {
  const S = lb.size;
  const out = new Float32Array(3 * S * S).fill(114 / 255);
  const nw = Math.round(img.width * lb.scale);
  const nh = Math.round(img.height * lb.scale);
  const ox = Math.round(lb.padX);
  const oy = Math.round(lb.padY);
  for (let y = 0; y < nh; y++) {
    const sy = Math.min(img.height - 1, Math.floor((y + 0.5) / lb.scale));
    for (let x = 0; x < nw; x++) {
      const sxp = Math.min(img.width - 1, Math.floor((x + 0.5) / lb.scale));
      const i = (sy * img.width + sxp) * 4;
      const o = (oy + y) * S + (ox + x);
      out[o] = img.data[i] / 255;
      out[S * S + o] = img.data[i + 1] / 255;
      out[2 * S * S + o] = img.data[i + 2] / 255;
    }
  }
  return out;
}

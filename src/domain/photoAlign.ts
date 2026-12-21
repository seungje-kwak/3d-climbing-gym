// 사진 ↔ 벽 맞추기 (PRD US-019, 7.3절 1). three.js 없이 계산 (화면·테스트·서버가 함께 씀)
//
// PRD는 "면마다 네 점으로 호모그래피"를 쓰지만, 이 벽 모델은 삼각형 면이 많아(walls.js) 면마다 네 점을 받을 수 없음.
// 그래서 사진 한 장마다 **카메라 하나**(위치·방향·초점 거리)를 맞춤: 세터가 섹션 모서리 점(면 꼭짓점)을 사진 속
// 실제 모서리로 끌어 놓으면, 그 점들로 카메라를 풀고(레벤버그-마쿼트), 사진의 점은 카메라에서 쏜 광선이 처음 닿는
// 면 위의 점으로 옮김. 평평한 면 하나 안에서는 면마다 호모그래피를 쓴 것과 같은 결과이고, 삼각형 면·가려진 면도 됨
import type { Facet, WallSection } from './geometry.ts';
import { type Vec2, type Vec3, add, cross, dot, length, normalize, scale, sub, pointInPolygon2 } from './vec.ts';

/** 핀홀 카메라. 카메라는 −z를 보고 y가 위, x가 오른쪽 (three.js와 같음). 사진 좌표는 왼쪽 위 (0,0), 아래로 커짐 */
export interface PhotoCamera {
  /** 카메라 위치 (m, walls.js 좌표) */
  pos: Vec3;
  /** 월드 → 카메라 회전 (3×3, 행 우선) */
  rot: number[];
  /** 초점 거리 (px) */
  f: number;
  /** 주점 (px) = 사진 가운데 */
  cx: number;
  cy: number;
}

export interface PhotoSize {
  width: number;
  height: number;
}

/** 세터가 맞춘 점: 섹션 꼭짓점 id → 사진 위 위치 (px) */
export type Pins = Record<string, Vec2>;

export const ALIGN_RULES = {
  /** 카메라를 풀려면 맞춘 점이 이만큼 있어야 함 (모르는 값 7개: 위치 3, 방향 3, 초점 거리 1) */
  minPins: 4,
  /** 맞춘 점의 평균 어긋남이 이 값(cm, 벽 위)을 넘으면 "다시 맞춰 주세요" */
  maxErrCm: 3,
  /** 면이 사진에 담겼다고 보는 여유 (사진 크기 대비, 모서리가 조금 잘려도 됨) */
  coverMargin: 0.02,
  /** 확인용 격자 간격 (m) — 벽의 T-nut 줄과 비교 */
  gridM: 0.2,
};

// ───────────── 3×3 행렬 ─────────────

const mul3 = (a: number[], b: number[]): number[] => {
  const o = new Array(9).fill(0);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) for (let k = 0; k < 3; k++) o[i * 3 + j] += a[i * 3 + k] * b[k * 3 + j];
  return o;
};
const apply3 = (m: number[], v: Vec3): Vec3 => [
  m[0] * v[0] + m[1] * v[1] + m[2] * v[2],
  m[3] * v[0] + m[4] * v[1] + m[5] * v[2],
  m[6] * v[0] + m[7] * v[1] + m[8] * v[2],
];
const applyT3 = (m: number[], v: Vec3): Vec3 => [
  m[0] * v[0] + m[3] * v[1] + m[6] * v[2],
  m[1] * v[0] + m[4] * v[1] + m[7] * v[2],
  m[2] * v[0] + m[5] * v[1] + m[8] * v[2],
];

/** 회전 벡터 → 회전 행렬 (로드리게스) */
function rodrigues(r: Vec3): number[] {
  const th = length(r);
  if (th < 1e-12) return [1, 0, 0, 0, 1, 0, 0, 0, 1];
  const [x, y, z] = scale(r, 1 / th);
  const c = Math.cos(th);
  const s = Math.sin(th);
  const C = 1 - c;
  return [
    c + x * x * C,
    x * y * C - z * s,
    x * z * C + y * s,
    y * x * C + z * s,
    c + y * y * C,
    y * z * C - x * s,
    z * x * C - y * s,
    z * y * C + x * s,
    c + z * z * C,
  ];
}

/** eye에서 target을 보는 회전 (월드 → 카메라) */
export function lookAtRot(eye: Vec3, target: Vec3, up: Vec3 = [0, 1, 0]): number[] {
  const zc = normalize(sub(eye, target));
  let xc = cross(up, zc);
  if (length(xc) < 1e-6) xc = cross([0, 0, 1], zc);
  xc = normalize(xc);
  const yc = cross(zc, xc);
  return [...xc, ...yc, ...zc];
}

// ───────────── 투영과 광선 ─────────────

/** 벽 위 점 → 사진 위 점 (px). 카메라 뒤면 null */
export function project(cam: PhotoCamera, p: Vec3): Vec2 | null {
  const c = apply3(cam.rot, sub(p, cam.pos));
  const d = -c[2];
  if (d < 1e-3) return null;
  return [cam.cx + (cam.f * c[0]) / d, cam.cy - (cam.f * c[1]) / d];
}

/** 사진 위 점 → 카메라에서 쏜 광선 (월드) */
export function rayAt(cam: PhotoCamera, px: Vec2): { origin: Vec3; dir: Vec3 } {
  const dc: Vec3 = [(px[0] - cam.cx) / cam.f, -(px[1] - cam.cy) / cam.f, -1];
  return { origin: cam.pos, dir: normalize(applyT3(cam.rot, dc)) };
}

/** 점까지 깊이 (카메라가 보는 방향 거리, m) */
export const depthOf = (cam: PhotoCamera, p: Vec3) => -apply3(cam.rot, sub(p, cam.pos))[2];

/** 수직 화각 (도) — 3D 비교 화면의 카메라에 씀 */
export const verticalFovDeg = (cam: PhotoCamera, size: PhotoSize) => (2 * Math.atan(size.height / 2 / cam.f) * 180) / Math.PI;

// ───────────── 면 좌표 ─────────────

/** 면 위 2D 좌표계: ex = 오른쪽, ey = 벽의 위쪽 (3D 홀드 배치 holdMeshes.ts의 holdBasis와 같은 규칙) */
export interface FacetFrame {
  origin: Vec3;
  ex: Vec3;
  ey: Vec3;
  n: Vec3;
}

export function facetFrame(f: Pick<Facet, 'points' | 'normal'>): FacetFrame {
  const n = f.normal;
  const up: Vec3 = [0, 1, 0];
  let ey = sub(up, scale(n, dot(up, n)));
  if (length(ey) < 1e-2) {
    const back: Vec3 = [0, 0, -1];
    ey = sub(back, scale(n, dot(back, n)));
  }
  ey = normalize(ey);
  return { origin: f.points[0], ex: normalize(cross(ey, n)), ey, n };
}

export const toFrame = (fr: FacetFrame, p: Vec3): Vec2 => {
  const d = sub(p, fr.origin);
  return [dot(d, fr.ex), dot(d, fr.ey)];
};
export const fromFrame = (fr: FacetFrame, q: Vec2, lift = 0): Vec3 =>
  add(add(add(fr.origin, scale(fr.ex, q[0])), scale(fr.ey, q[1])), scale(fr.n, lift));

/** 광선과 면 평면(법선 방향으로 lift만큼 띄운 평면)의 교점. 뒤쪽이거나 평행이면 null */
export function rayPlane(ray: { origin: Vec3; dir: Vec3 }, fr: FacetFrame, lift = 0): { t: number; point: Vec3 } | null {
  const denom = dot(ray.dir, fr.n);
  if (Math.abs(denom) < 1e-9) return null;
  const t = dot(sub(add(fr.origin, scale(fr.n, lift)), ray.origin), fr.n) / denom;
  if (t <= 1e-6) return null;
  return { t, point: add(ray.origin, scale(ray.dir, t)) };
}

/** 사진 위 점 → 광선이 처음 닿는 면과 그 위의 점. 면 밖이면 null */
export function pointOnWall(cam: PhotoCamera, facets: readonly Facet[], px: Vec2): { facet: Facet; pos: Vec3 } | null {
  const ray = rayAt(cam, px);
  let best: { facet: Facet; pos: Vec3; t: number } | null = null;
  for (const f of facets) {
    // 뒷면은 안 봄 (면의 앞쪽에서만 보임)
    if (dot(ray.dir, f.normal) >= 0) continue;
    const fr = facetFrame(f);
    const hit = rayPlane(ray, fr);
    if (!hit || (best && hit.t >= best.t)) continue;
    const poly = f.points.map((p) => toFrame(fr, p));
    if (!pointInPolygon2(toFrame(fr, hit.point), poly)) continue;
    best = { facet: f, pos: hit.point, t: hit.t };
  }
  return best && { facet: best.facet, pos: best.pos };
}

// ───────────── 섹션 꼭짓점 ─────────────

export interface SectionCorner {
  id: string;
  pos: Vec3;
}

/** 맞출 점: 섹션의 클라이밍 면 꼭짓점 (바닥·꺾이는 선·꼭대기의 끝점) */
export function sectionCorners(section: Pick<WallSection, 'facets'>): SectionCorner[] {
  const seen = new Map<string, Vec3>();
  for (const f of section.facets) f.vertexIds.forEach((id, i) => seen.set(id, f.points[i]));
  return [...seen].map(([id, pos]) => ({ id, pos }));
}

// ───────────── 카메라 풀기 ─────────────

interface Corr {
  world: Vec3;
  px: Vec2;
}

const paramsCam = (base: PhotoCamera, p: number[]): PhotoCamera => ({
  pos: [p[0], p[1], p[2]],
  rot: mul3(rodrigues([p[3], p[4], p[5]]), base.rot),
  f: Math.exp(p[6]),
  cx: base.cx,
  cy: base.cy,
});

function residuals(cam: PhotoCamera, corr: Corr[]): number[] {
  const out: number[] = [];
  for (const c of corr) {
    const v = apply3(cam.rot, sub(c.world, cam.pos));
    // 카메라 뒤로 넘어간 점은 아주 멀리 보내 그 걸음을 받아들이지 않게
    const d = Math.max(-v[2], 0.05);
    const pen = -v[2] < 0.05 ? 1e4 : 0;
    out.push(cam.cx + (cam.f * v[0]) / d - c.px[0] + pen, cam.cy - (cam.f * v[1]) / d - c.px[1] + pen);
  }
  return out;
}

const sumSq = (r: number[]) => r.reduce((s, x) => s + x * x, 0);

/** n×n 선형 방정식 (가우스 소거, 부분 피벗). 풀 수 없으면 null */
export function solveLinear(A: number[][], b: number[]): number[] | null {
  const n = b.length;
  const M = A.map((row, i) => [...row, b[i]]);
  for (let c = 0; c < n; c++) {
    let piv = c;
    for (let r = c + 1; r < n; r++) if (Math.abs(M[r][c]) > Math.abs(M[piv][c])) piv = r;
    if (Math.abs(M[piv][c]) < 1e-14) return null;
    [M[c], M[piv]] = [M[piv], M[c]];
    for (let r = 0; r < n; r++) {
      if (r === c) continue;
      const k = M[r][c] / M[c][c];
      if (k) for (let j = c; j <= n; j++) M[r][j] -= k * M[c][j];
    }
  }
  return M.map((row, i) => row[n] / M[i][i]);
}

/** 레벤버그-마쿼트: 시작 카메라에서 다시 투영 오차(px²)를 줄임 */
function refine(start: PhotoCamera, corr: Corr[], maxIter = 120): { cam: PhotoCamera; cost: number } {
  let p = [...start.pos, 0, 0, 0, Math.log(start.f)];
  let cost = sumSq(residuals(paramsCam(start, p), corr));
  let lambda = 1e-3;
  const steps = [1e-5, 1e-5, 1e-5, 1e-7, 1e-7, 1e-7, 1e-7];
  for (let it = 0; it < maxIter; it++) {
    const r = residuals(paramsCam(start, p), corr);
    const J: number[][] = [];
    for (let k = 0; k < 7; k++) {
      const q = [...p];
      q[k] += steps[k];
      const rk = residuals(paramsCam(start, q), corr);
      J.push(rk.map((v, i) => (v - r[i]) / steps[k]));
    }
    const A = J.map((a) => J.map((b) => a.reduce((s, v, i) => s + v * b[i], 0)));
    const g = J.map((a) => a.reduce((s, v, i) => s + v * r[i], 0));
    let improved = false;
    for (let tries = 0; tries < 10; tries++) {
      const Al = A.map((row, i) => row.map((v, j) => (i === j ? v * (1 + lambda) + 1e-12 : v)));
      const d = solveLinear(
        Al,
        g.map((v) => -v),
      );
      if (!d) {
        lambda *= 10;
        continue;
      }
      const q = p.map((v, i) => v + d[i]);
      const c2 = sumSq(residuals(paramsCam(start, q), corr));
      if (c2 < cost) {
        const rel = (cost - c2) / Math.max(cost, 1e-12);
        p = q;
        cost = c2;
        lambda = Math.max(lambda / 3, 1e-9);
        improved = true;
        if (rel < 1e-10) return { cam: paramsCam(start, p), cost };
        break;
      }
      lambda *= 4;
    }
    if (!improved || cost < 1e-12) break;
  }
  return { cam: paramsCam(start, p), cost };
}

/** 섹션을 보는 기본 방향: 면 넓이로 가중한 법선의 수평 성분 */
function sectionFront(section: Pick<WallSection, 'facets'>): { target: Vec3; front: Vec3; radius: number } {
  const corners = sectionCorners(section).map((c) => c.pos);
  const target = scale(corners.reduce(add, [0, 0, 0] as Vec3), 1 / corners.length);
  let n: Vec3 = [0, 0, 0];
  for (const f of section.facets) n = add(n, scale(f.normal, f.area));
  let front: Vec3 = [n[0], 0, n[2]];
  front = length(front) < 1e-6 ? [0, 0, 1] : normalize(front);
  const radius = Math.max(...corners.map((p) => length(sub(p, target))));
  return { target, front, radius };
}

const turnY = (v: Vec3, deg: number): Vec3 => {
  const a = (deg * Math.PI) / 180;
  return [v[0] * Math.cos(a) + v[2] * Math.sin(a), v[1], -v[0] * Math.sin(a) + v[2] * Math.cos(a)];
};

/** 폰 기본 카메라(26mm 환산) 초점 거리 ≈ 긴 변 × 0.72 */
export const PHONE_F = 0.72;

/** eye에서 target을 보는 카메라 (주점은 사진 가운데) */
export function cameraLookingAt(eye: Vec3, target: Vec3, f: number, size: PhotoSize): PhotoCamera {
  return { pos: eye, rot: lookAtRot(eye, target), f, cx: size.width / 2, cy: size.height / 2 };
}
const camAt = cameraLookingAt;

/** 점을 하나도 맞추지 않았을 때 보여 줄 카메라: 섹션 정면, 눈높이 1.5m, 섹션이 사진의 90%에 들어오는 거리 */
export function guessCamera(section: Pick<WallSection, 'facets'>, size: PhotoSize): PhotoCamera {
  const { target, front } = sectionFront(section);
  const f = PHONE_F * Math.max(size.width, size.height);
  const corners = sectionCorners(section).map((c) => c.pos);
  const fits = (d: number) => {
    const eye: Vec3 = [target[0] + front[0] * d, 1.5, target[2] + front[2] * d];
    const cam = camAt(eye, [target[0], 1.5 + (target[1] - 1.5) * 0.6, target[2]], f, size);
    const ok = corners.every((p) => {
      const q = project(cam, p);
      return !!q && q[0] >= size.width * 0.05 && q[0] <= size.width * 0.95 && q[1] >= size.height * 0.05 && q[1] <= size.height * 0.95;
    });
    return { cam, ok };
  };
  let lo = 1;
  let hi = 60;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (fits(mid).ok) hi = mid;
    else lo = mid;
  }
  return fits(hi).cam;
}

/** 여러 시작점 (거리·좌우 각도·초점 거리)에서 풀어 가장 잘 맞는 것을 씀 */
function startCameras(section: Pick<WallSection, 'facets'>, size: PhotoSize): PhotoCamera[] {
  const { target, front, radius } = sectionFront(section);
  const long = Math.max(size.width, size.height);
  const out: PhotoCamera[] = [];
  for (const k of [0.6, 1.0, 1.6])
    for (const az of [-35, 0, 35])
      for (const dk of [1.2, 2.2, 3.5]) {
        const dir = turnY(front, az);
        const d = radius * dk;
        const eye: Vec3 = [target[0] + dir[0] * d, 1.5, target[2] + dir[2] * d];
        out.push(camAt(eye, target, k * PHONE_F * long, size));
      }
  return out;
}

export interface SolveResult {
  camera: PhotoCamera;
  /** 맞춘 점의 다시 투영 오차 (px, 제곱 평균의 제곱근) */
  rmsPx: number;
  /** 같은 오차를 벽 위 거리로 (cm) */
  errCm: number;
  /** 가장 어긋난 점 */
  worst: { id: string; px: number } | null;
}

/** 맞춘 점(4개 이상)으로 카메라를 풂. warm: 바로 전 결과 (끌 때마다 빠르게 이어 풀기) */
export function solveCamera(
  section: Pick<WallSection, 'facets'>,
  size: PhotoSize,
  pins: Pins,
  warm?: PhotoCamera | null,
): SolveResult | null {
  const corners = new Map(sectionCorners(section).map((c) => [c.id, c.pos]));
  const ids = Object.keys(pins).filter((id) => corners.has(id));
  if (ids.length < ALIGN_RULES.minPins) return null;
  const corr: Corr[] = ids.map((id) => ({ world: corners.get(id)!, px: pins[id] }));
  const starts = [...(warm ? [warm] : []), ...startCameras(section, size)];
  let best: { cam: PhotoCamera; cost: number } | null = null;
  for (const s of starts) {
    const r = refine(s, corr, s === warm ? 200 : 60);
    if (!best || r.cost < best.cost) best = r;
    // 먼저 푼 것이 거의 딱 맞으면 그만
    if (best.cost / corr.length < 0.01) break;
  }
  // 잘 맞은 것을 한 번 더 다듬음
  best = refine(best!.cam, corr, 200);
  const cam = best.cam;
  const res = residuals(cam, corr);
  let worst: SolveResult['worst'] = null;
  let cmSq = 0;
  ids.forEach((id, i) => {
    const px = Math.hypot(res[i * 2], res[i * 2 + 1]);
    if (!worst || px > worst.px) worst = { id, px };
    const cm = ((px * Math.max(depthOf(cam, corr[i].world), 0.1)) / cam.f) * 100;
    cmSq += cm * cm;
  });
  return { camera: cam, rmsPx: Math.sqrt(sumSq(res) / ids.length), errCm: Math.sqrt(cmSq / ids.length), worst };
}

// ───────────── 점이 적을 때 미리 보기 (2D 변환) ─────────────

type Affine = [number, number, number, number, number, number]; // x' = a x + b y + c, y' = d x + e y + f

const applyAff = (m: Affine, p: Vec2): Vec2 => [m[0] * p[0] + m[1] * p[1] + m[2], m[3] * p[0] + m[4] * p[1] + m[5]];

/** 점 1개: 옮기기, 2개: 옮기기+돌리기+크기, 3개: 아핀 */
export function fitPreviewTransform(from: Vec2[], to: Vec2[]): Affine {
  if (from.length === 0) return [1, 0, 0, 0, 1, 0];
  if (from.length === 1) return [1, 0, to[0][0] - from[0][0], 0, 1, to[0][1] - from[0][1]];
  if (from.length === 2) {
    // 복소수로: z' = a z + b
    const [p, q] = from;
    const [P, Q] = to;
    const dz: Vec2 = [q[0] - p[0], q[1] - p[1]];
    const dZ: Vec2 = [Q[0] - P[0], Q[1] - P[1]];
    const den = dz[0] * dz[0] + dz[1] * dz[1] || 1;
    const ar = (dZ[0] * dz[0] + dZ[1] * dz[1]) / den;
    const ai = (dZ[1] * dz[0] - dZ[0] * dz[1]) / den;
    return [ar, -ai, P[0] - (ar * p[0] - ai * p[1]), ai, ar, P[1] - (ai * p[0] + ar * p[1])];
  }
  const A: number[][] = [];
  const b: number[] = [];
  from.slice(0, 3).forEach((p, i) => {
    A.push([p[0], p[1], 1, 0, 0, 0], [0, 0, 0, p[0], p[1], 1]);
    b.push(to[i][0], to[i][1]);
  });
  const s = solveLinear(A, b);
  return s ? (s as Affine) : fitPreviewTransform(from.slice(0, 2), to.slice(0, 2));
}

// ───────────── 사진 한 장 맞추기 상태 ─────────────

export interface Alignment {
  /** 'guess' = 점이 4개 미만이라 대강 보여 주는 중, 'camera' = 카메라를 풂 */
  mode: 'guess' | 'camera';
  camera: PhotoCamera | null;
  /** 벽 위 점 → 사진 위 점 (지금 맞춘 상태로) */
  project: (p: Vec3) => Vec2 | null;
  rmsPx: number;
  errCm: number;
  worst: SolveResult['worst'];
  /** 다음 단계로 가도 되는지 (점 4개 이상, 어긋남 허용 안) */
  ok: boolean;
  /** 이 사진이 담은 클라이밍 면 id (ok일 때만) */
  covered: string[];
}

export function alignPhoto(section: Pick<WallSection, 'facets'>, size: PhotoSize, pins: Pins, warm?: PhotoCamera | null): Alignment {
  const ids = Object.keys(pins);
  if (ids.length >= ALIGN_RULES.minPins) {
    const s = solveCamera(section, size, pins, warm);
    if (s) {
      const ok = s.errCm <= ALIGN_RULES.maxErrCm;
      return {
        mode: 'camera',
        camera: s.camera,
        project: (p) => project(s.camera, p),
        rmsPx: s.rmsPx,
        errCm: s.errCm,
        worst: s.worst,
        ok,
        covered: ok ? coveredFacets(s.camera, section, size) : [],
      };
    }
  }
  const guess = guessCamera(section, size);
  const corners = new Map(sectionCorners(section).map((c) => [c.id, c.pos]));
  const used = ids.filter((id) => corners.has(id) && project(guess, corners.get(id)!));
  const m = fitPreviewTransform(
    used.map((id) => project(guess, corners.get(id)!)!),
    used.map((id) => pins[id]),
  );
  return {
    mode: 'guess',
    camera: null,
    project: (p) => {
      const q = project(guess, p);
      return q && applyAff(m, q);
    },
    rmsPx: 0,
    errCm: 0,
    worst: null,
    ok: false,
    covered: [],
  };
}

/** 사진이 담은 면: 카메라 쪽을 보고, 꼭짓점이 모두 사진 안(여유 2%)에 들어오는 클라이밍 면 */
export function coveredFacets(cam: PhotoCamera, section: Pick<WallSection, 'facets'>, size: PhotoSize): string[] {
  const mx = size.width * ALIGN_RULES.coverMargin;
  const my = size.height * ALIGN_RULES.coverMargin;
  return section.facets
    .filter((f) => {
      const c = scale(f.points.reduce(add, [0, 0, 0] as Vec3), 1 / f.points.length);
      if (dot(f.normal, normalize(sub(cam.pos, c))) <= 0.05) return false;
      return f.points.every((p) => {
        const q = project(cam, p);
        return !!q && q[0] >= -mx && q[0] <= size.width + mx && q[1] >= -my && q[1] <= size.height + my;
      });
    })
    .map((f) => f.id);
}

/** 사진 여러 장을 합쳐 아직 안 맞춘 면 */
export function missingFacets(section: Pick<WallSection, 'facets'>, covered: Iterable<string>): string[] {
  const have = new Set(covered);
  return section.facets.filter((f) => !have.has(f.id)).map((f) => f.id);
}

// ───────────── 확인용 격자 ─────────────

/** 볼록 다각형을 지나는 직선 a·q = c의 구간 (2D) */
function clipLine(poly: Vec2[], a: Vec2, c: number): [Vec2, Vec2] | null {
  const hits: Vec2[] = [];
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i];
    const q = poly[(i + 1) % poly.length];
    const fp = a[0] * p[0] + a[1] * p[1] - c;
    const fq = a[0] * q[0] + a[1] * q[1] - c;
    if ((fp <= 0 && fq > 0) || (fp > 0 && fq <= 0)) {
      const t = fp / (fp - fq);
      hits.push([p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t]);
    }
  }
  if (hits.length < 2) return null;
  // 직선 방향으로 가장 먼 두 점
  const dir: Vec2 = [-a[1], a[0]];
  hits.sort((u, v) => u[0] * dir[0] + u[1] * dir[1] - (v[0] * dir[0] + v[1] * dir[1]));
  return [hits[0], hits[hits.length - 1]];
}

/** 면마다 20cm 격자를 사진 위 선분으로 (벽 아래 모서리 기준) */
export function gridSegments(cam: PhotoCamera, facets: readonly Facet[], stepM = ALIGN_RULES.gridM): [Vec2, Vec2][] {
  const out: [Vec2, Vec2][] = [];
  for (const f of facets) {
    const fr = facetFrame(f);
    const poly = f.points.map((p) => toFrame(fr, p));
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    // 월드 x·높이에 맞춘 줄 (이웃 면과 줄이 이어지게): 면 좌표 원점을 월드 기준 격자에 맞춤
    const ox = dot(fr.origin, fr.ex);
    const oy = dot(fr.origin, fr.ey);
    const lines: { a: Vec2; c: number }[] = [];
    for (let k = Math.ceil((Math.min(...xs) + ox) / stepM); k * stepM - ox <= Math.max(...xs); k++)
      lines.push({ a: [1, 0], c: k * stepM - ox });
    for (let k = Math.ceil((Math.min(...ys) + oy) / stepM); k * stepM - oy <= Math.max(...ys); k++)
      lines.push({ a: [0, 1], c: k * stepM - oy });
    for (const l of lines) {
      const seg = clipLine(poly, l.a, l.c);
      if (!seg) continue;
      const a = project(cam, fromFrame(fr, seg[0]));
      const b = project(cam, fromFrame(fr, seg[1]));
      if (a && b) out.push([a, b]);
    }
  }
  return out;
}

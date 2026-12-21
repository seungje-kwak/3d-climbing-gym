// 시연 모드용 합성 세팅 사진 (실제 벽 사진이 없을 때): 섹션에 홀드·볼륨을 흩어 놓고 휴대폰 카메라로 찍은 것처럼 그림.
// 사진을 찍은 카메라를 알기 때문에 "모서리 점 자동 맞추기(시연)"도 할 수 있음
import type { WallSection } from '../../domain/geometry.ts';
import {
  cameraLookingAt,
  facetFrame,
  fromFrame,
  guessCamera,
  project,
  sectionCorners,
  toFrame,
  type PhotoCamera,
  type Pins,
} from '../../domain/photoAlign.ts';
import { renderSyntheticPhoto, type SyntheticHold } from '../../domain/syntheticPhoto.ts';
import { type Vec2, type Vec3, add, pointInPolygon2, scale } from '../../domain/vec.ts';
import { mulberry32 } from '../../util/rng.js';
import { canvasToPhoto, rasterToCanvas } from '../../media/photoPrep.ts';

export const DEMO_SIZE = { width: 1280, height: 960 };

const PALETTE = ['#c8302a', '#2d63c4', '#ecc52a', '#3b9a52', '#7c4ac0', '#e8679f', '#2a2a2c', '#e8782a'];
const SHAPES: [number, number][] = [
  [15, 10],
  [11, 4],
  [20, 15],
  [13, 6],
  [24, 5],
  [7, 4],
];

/** 섹션 면마다 홀드를 흩어 놓음 (가장 큰 면에 볼륨 하나) */
export function demoHolds(section: WallSection, seed = 7): SyntheticHold[] {
  const rnd = mulberry32(seed);
  const out: SyntheticHold[] = [];
  const facets = [...section.facets].map((f) => {
    const fr = facetFrame(f);
    const poly = f.points.map((p) => toFrame(fr, p));
    let area = 0;
    for (let i = 0; i < poly.length; i++) {
      const [a, b] = [poly[i], poly[(i + 1) % poly.length]];
      area += a[0] * b[1] - b[0] * a[1];
    }
    return { f, fr, poly, area: Math.abs(area) / 2 };
  });
  const inside = (poly: Vec2[], q: Vec2, m: number) =>
    [
      [0, 0],
      [m, 0],
      [-m, 0],
      [0, m],
      [0, -m],
    ].every(([dx, dy]) => pointInPolygon2([q[0] + dx, q[1] + dy], poly));
  const big = facets.reduce((a, b) => (b.area > a.area ? b : a));
  const taken: { facet: string; q: Vec2; r: number }[] = [];
  const free = (facet: string, q: Vec2, r: number) =>
    taken.every((t) => t.facet !== facet || Math.hypot(t.q[0] - q[0], t.q[1] - q[1]) > t.r + r);
  // 볼륨
  if (big.area > 2) {
    const xs = big.poly.map((p) => p[0]);
    const ys = big.poly.map((p) => p[1]);
    for (let k = 0; k < 40; k++) {
      const q: Vec2 = [
        xs.reduce((a, b) => Math.min(a, b)) + rnd() * (Math.max(...xs) - Math.min(...xs)),
        Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys)),
      ];
      if (!inside(big.poly, q, 0.5)) continue;
      out.push({
        facet: big.f.id,
        pos: fromFrame(big.fr, q),
        wCm: 64,
        hCm: 46,
        rotDeg: Math.round(rnd() * 30 - 15),
        colorHex: '#8a8a8e',
        kind: 'volume',
      });
      taken.push({ facet: big.f.id, q, r: 0.45 });
      break;
    }
  }
  for (const { f, fr, poly, area } of facets) {
    const want = Math.max(1, Math.round(area * 2.4));
    const xs = poly.map((p) => p[0]);
    const ys = poly.map((p) => p[1]);
    for (let n = 0, k = 0; n < want && k < want * 30; k++) {
      const q: Vec2 = [
        Math.min(...xs) + rnd() * (Math.max(...xs) - Math.min(...xs)),
        Math.min(...ys) + rnd() * (Math.max(...ys) - Math.min(...ys)),
      ];
      const [w, h] = SHAPES[Math.floor(rnd() * SHAPES.length)];
      const r = Math.max(w, h) / 200 + 0.12;
      if (!inside(poly, q, Math.max(w, h) / 200 + 0.06) || !free(f.id, q, r)) continue;
      out.push({
        facet: f.id,
        pos: fromFrame(fr, q),
        wCm: w,
        hCm: h,
        rotDeg: Math.round(rnd() * 50 - 25),
        colorHex: PALETTE[Math.floor(rnd() * PALETTE.length)],
        kind: 'hold',
      });
      taken.push({ facet: f.id, q, r });
      n++;
    }
  }
  return out;
}

/** 시연 사진 카메라: 0 = 섹션 정면, 1·2 = 왼쪽·오른쪽으로 비켜서 같은 곳을 봄 */
export function demoCamera(section: WallSection, variant = 0): PhotoCamera {
  const base = guessCamera(section, DEMO_SIZE);
  if (!variant) return base;
  const right: Vec3 = [base.rot[0], base.rot[1], base.rot[2]];
  const fwd: Vec3 = [-base.rot[6], -base.rot[7], -base.rot[8]];
  const target = add(base.pos, scale(fwd, 4));
  const eye = add(base.pos, scale(right, variant === 1 ? -1.1 : 1.1));
  return cameraLookingAt(eye, target, base.f, DEMO_SIZE);
}

/** 카메라를 아는 시연 사진의 모서리 점 (사진 안에 들어온 것만) */
export function demoPins(section: WallSection, cam: PhotoCamera): Pins {
  const pins: Pins = {};
  for (const c of sectionCorners(section)) {
    const q = project(cam, c.pos);
    if (q && q[0] >= 0 && q[0] <= DEMO_SIZE.width && q[1] >= 0 && q[1] <= DEMO_SIZE.height)
      pins[c.id] = [Math.round(q[0] * 10) / 10, Math.round(q[1] * 10) / 10];
  }
  return pins;
}

/** 합성 사진 만들기 (WebP) */
export async function makeDemoPhoto(
  section: WallSection,
  variant: number,
): Promise<{ blob: Blob; width: number; height: number; camera: PhotoCamera }> {
  const camera = demoCamera(section, variant);
  const img = renderSyntheticPhoto(camera, DEMO_SIZE, section.facets, demoHolds(section), { noise: 4, seed: 11 + variant });
  const blob = await canvasToPhoto(rasterToCanvas(img));
  return { blob, ...DEMO_SIZE, camera };
}

// 합성 세팅 사진: 벽 모델과 홀드를 주어진 카메라로 그림 (실제 사진이 없을 때)
//  - 테스트: 알려진 위치에 그린 홀드를 찾아 오차를 잼 (US-020 "합성 사진: 위치 오차 2cm 이내")
//  - 시연 모드: 세팅 사진 대신 써서 사진 세팅 등록 흐름을 끝까지 볼 수 있게
import { colors } from '../data/walls.js';
import type { Facet } from './geometry.ts';
import { hexToRgb } from './color.ts';
import type { RasterImage } from './holdMeasure.ts';
import { type PhotoCamera, type PhotoSize, facetFrame, fromFrame, project, rayAt, rayPlane, toFrame } from './photoAlign.ts';
import { mulberry32 } from '../util/rng.js';
import { type Vec2, type Vec3, pointInPolygon2 } from './vec.ts';

export interface SyntheticHold {
  facet: string;
  /** 면 위 위치 (m) */
  pos: Vec3;
  /** 긴 변·짧은 변 (cm), 회전 (도) */
  wCm: number;
  hCm: number;
  rotDeg: number;
  colorHex: string;
  kind: 'hold' | 'volume';
  /** 볼륨 위 홀드: 그 볼륨 두께만큼 띄움 (m) */
  lift?: number;
}

/** 면 위 홀드 윤곽 (3D): 홀드는 타원, 볼륨은 직사각형 */
export function holdOutline3D(f: Facet, h: SyntheticHold, n = 28): Vec3[] {
  const fr = facetFrame(f);
  const c = toFrame(fr, h.pos);
  const a = (h.rotDeg * Math.PI) / 180;
  const u: Vec2 = [Math.cos(a), Math.sin(a)];
  const v: Vec2 = [-Math.sin(a), Math.cos(a)];
  const W = h.wCm / 200;
  const H = h.hCm / 200;
  const pts: Vec2[] =
    h.kind === 'volume'
      ? [
          [-W, -H],
          [W, -H],
          [W, H],
          [-W, H],
        ]
      : Array.from({ length: n }, (_, i) => [Math.cos((i / n) * Math.PI * 2) * W, Math.sin((i / n) * Math.PI * 2) * H] as Vec2);
  return pts.map(([x, y]) => fromFrame(fr, [c[0] + u[0] * x + v[0] * y, c[1] + u[1] * x + v[1] * y], h.lift ?? 0));
}

const FACE_COLOR: Record<string, string> = colors as unknown as Record<string, string>;

/** 벽과 홀드를 그린 사진 (RGBA). 조명은 위가 조금 밝고, 잔잡음을 넣음 */
export function renderSyntheticPhoto(
  cam: PhotoCamera,
  size: PhotoSize,
  facets: readonly Facet[],
  holds: readonly SyntheticHold[],
  opts: { noise?: number; seed?: number } = {},
): RasterImage {
  const { width: w, height: h } = size;
  const data = new Uint8ClampedArray(w * h * 4);
  const pre = facets.map((f) => {
    const fr = facetFrame(f);
    // 면 밝기: 위를 보는 면은 밝고 아래를 보는 천장은 어두움
    const shade = 0.82 + 0.18 * Math.max(-1, Math.min(1, f.normal[1] + 0.3));
    return { f, fr, poly: f.points.map((p) => toFrame(fr, p)), rgb: hexToRgb(FACE_COLOR[f.color] ?? '#999999'), shade };
  });
  const facetAt = new Int16Array(w * h).fill(-1);
  const rnd = mulberry32(opts.seed ?? 1);
  const noise = opts.noise ?? 4;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const ray = rayAt(cam, [x + 0.5, y + 0.5]);
      let best = -1;
      let bt = Infinity;
      pre.forEach((p, i) => {
        if (ray.dir[0] * p.fr.n[0] + ray.dir[1] * p.fr.n[1] + ray.dir[2] * p.fr.n[2] >= 0) return;
        const hit = rayPlane(ray, p.fr);
        if (!hit || hit.t >= bt || !pointInPolygon2(toFrame(p.fr, hit.point), p.poly)) return;
        bt = hit.t;
        best = i;
      });
      const o = (y * w + x) * 4;
      let rgb: [number, number, number] = [38, 38, 40];
      let k = 1;
      if (best >= 0) {
        rgb = pre[best].rgb;
        k = pre[best].shade * (0.92 + 0.1 * (1 - y / h));
        facetAt[y * w + x] = best;
      }
      for (let c = 0; c < 3; c++) data[o + c] = rgb[c] * k + (rnd() - 0.5) * 2 * noise;
      data[o + 3] = 255;
    }
  // 볼륨 먼저, 그 위에 홀드. 그 면이 보이는 픽셀에만 (앞 면에 가려지면 안 그림)
  const byId = new Map(facets.map((f, i) => [f.id, i]));
  const order = [...holds].sort((a, b) => (a.kind === b.kind ? 0 : a.kind === 'volume' ? -1 : 1));
  for (const hd of order) {
    const fi = byId.get(hd.facet);
    if (fi == null) continue;
    const poly = holdOutline3D(facets[fi], hd).map((p) => project(cam, p));
    if (poly.some((p) => !p)) continue;
    const pts = poly as Vec2[];
    const xs = pts.map((p) => p[0]);
    const ys = pts.map((p) => p[1]);
    const rgb = hexToRgb(hd.colorHex);
    const c = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
    const rad = Math.max(...pts.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1]))) || 1;
    for (let y = Math.max(0, Math.floor(Math.min(...ys))); y <= Math.min(h - 1, Math.ceil(Math.max(...ys))); y++)
      for (let x = Math.max(0, Math.floor(Math.min(...xs))); x <= Math.min(w - 1, Math.ceil(Math.max(...xs))); x++) {
        if (facetAt[y * w + x] !== fi || !pointInPolygon2([x + 0.5, y + 0.5], pts)) continue;
        // 가운데가 조금 밝은 입체감
        const k = 1.04 - 0.12 * (Math.hypot(x - c[0], y - c[1]) / rad);
        const o = (y * w + x) * 4;
        for (let ch = 0; ch < 3; ch++) data[o + ch] = rgb[ch] * k + (rnd() - 0.5) * 2 * noise;
      }
  }
  return { data, width: w, height: h };
}

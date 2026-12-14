// 2D 정면도 (PRD US-002): 섹션 하나를 정면에서 펼친 그림의 좌표 계산
//
// 펼치는 방법
//  1. 정면에서 보이는 면(법선의 z 성분 ≥ FRONT_MIN): 정면으로 투영 → (x, y). 사진을 정면에서 찍은 모습과 같음
//  2. 옆을 보는 면(옆벽 등): 이미 놓인 이웃 면과 맞닿은 모서리를 경첩 삼아 책 펼치듯 바깥으로 붙임.
//     높이는 그대로 두고, 같은 높이에서 경첩까지의 수평 거리(면을 따라 잰 실제 길이)만큼 옆으로 놓음.
//     옆벽이 직벽이면 옆벽 모양이 실제 크기 그대로 그려짐.
//     경첩이 거의 수평(위·아래 모서리)이면 그 모서리를 축으로 돌려 펼침
//
// 정면도 좌표: x 오른쪽 +, y 위쪽 + (m). SVG로 그릴 때 y를 뒤집음
import type { Facet, WallSection } from './geometry.ts';
import {
  type Vec2,
  type Vec3,
  sub,
  dot,
  scale,
  add,
  length,
  cross,
  normalize,
  lerp,
  sub2,
  add2,
  scale2,
  length2,
  centroid2,
  dot2,
} from './vec.ts';

const FRONT_MIN = 0.2;
const EDGE_TOL = 0.01; // 1cm 안이면 같은 모서리 선 위로 봄

export interface ElevationFacet {
  facet: Facet;
  mode: 'front' | 'unfold';
  points2d: Vec2[];
  /** 이 면 위의 3D 점 → 정면도 좌표 */
  to2d: (p: Vec3) => Vec2;
}

export interface ElevationFold {
  a: Vec2;
  b: Vec2;
  /** 두 면이 꺾이는 각도 (도) */
  bendDeg: number;
}

export interface Elevation {
  sectionId: string;
  facets: ElevationFacet[];
  /** 섹션 바깥 윤곽 선분 */
  outline: [Vec2, Vec2][];
  /** 면끼리 꺾이는 선 (점선) */
  folds: ElevationFold[];
  bounds: { minX: number; maxX: number; minY: number; maxY: number };
}

const front = (p: Vec3): Vec2 => [p[0], p[1]];

interface Hinge {
  a3: Vec3;
  b3: Vec3;
  a2: Vec2;
  b2: Vec2;
  /** 정면도에서 면이 펼쳐지는 쪽 (경첩에 수직, 단위 벡터) */
  out: Vec2;
}

function hingeTo2d(h: Hinge, normal: Vec3) {
  const dy = h.b3[1] - h.a3[1];
  if (Math.abs(dy) > 0.2) {
    // 높이를 지키는 펼치기: 같은 높이의 경첩 점에서 면 위 수평 방향 거리
    const horiz = normalize(cross(normal, [0, 1, 0]));
    const side: Vec2 = [Math.sign(h.out[0]) || 1, 0];
    return (p: Vec3): Vec2 => {
      const t = (p[1] - h.a3[1]) / dy;
      const foot3 = lerp(h.a3, h.b3, t);
      const foot2: Vec2 = [h.a2[0] + (h.b2[0] - h.a2[0]) * t, h.a2[1] + (h.b2[1] - h.a2[1]) * t];
      const d = Math.abs(dot(sub(p, foot3), horiz));
      return add2(foot2, scale2(side, d));
    };
  }
  const ab = sub(h.b3, h.a3);
  const ab2 = sub2(h.b2, h.a2);
  const len2 = dot(ab, ab);
  return (p: Vec3): Vec2 => {
    const t = dot(sub(p, h.a3), ab) / len2;
    const foot = add(h.a3, scale(ab, t));
    const d = length(sub(p, foot));
    return add2(add2(h.a2, scale2(ab2, t)), scale2(h.out, d));
  };
}

// 점 p에서 선분 a–b가 놓인 직선까지 거리와, 직선 위 매개변수 t
function lineParam(p: Vec3, a: Vec3, b: Vec3): { dist: number; t: number } {
  const ab = sub(b, a);
  const t = dot(sub(p, a), ab) / dot(ab, ab);
  return { dist: length(sub(p, add(a, scale(ab, t)))), t };
}

const edgesOf = (pts: Vec3[]): [Vec3, Vec3][] => pts.map((p, i) => [p, pts[(i + 1) % pts.length]]);

/** 두 모서리가 같은 직선 위에서 길이 있게 겹치는지 */
function overlapping(e: [Vec3, Vec3], f: [Vec3, Vec3]): boolean {
  const p0 = lineParam(f[0], e[0], e[1]);
  const p1 = lineParam(f[1], e[0], e[1]);
  if (p0.dist > EDGE_TOL || p1.dist > EDGE_TOL) return false;
  const lo = Math.max(0, Math.min(p0.t, p1.t));
  const hi = Math.min(1, Math.max(p0.t, p1.t));
  return (hi - lo) * length(sub(e[1], e[0])) > 0.05;
}

export function buildElevation(section: WallSection): Elevation {
  const placed = new Map<string, ElevationFacet>();
  for (const f of section.facets) {
    if (f.normal[2] >= FRONT_MIN) placed.set(f.id, { facet: f, mode: 'front', points2d: f.points.map(front), to2d: front });
  }

  // 옆을 보는 면: 놓인 면과 맞닿은 모서리를 찾을 때까지 반복해서 펼침
  let pending = section.facets.filter((f) => !placed.has(f.id));
  for (let guard = 0; pending.length && guard < 20; guard++) {
    const next: Facet[] = [];
    for (const f of pending) {
      let hinge: Hinge | null = null;
      search: for (const e of edgesOf(f.points)) {
        for (const other of placed.values()) {
          for (const oe of edgesOf(other.facet.points)) {
            if (!overlapping(e, oe)) continue;
            const a2 = other.to2d(e[0]);
            const b2 = other.to2d(e[1]);
            const dir = sub2(b2, a2);
            let out: Vec2 = [-dir[1], dir[0]];
            out = scale2(out, 1 / (length2(out) || 1));
            // 이웃 면이 있는 쪽의 반대로 펼침
            if (dot2(sub2(centroid2(other.points2d), a2), out) > 0) out = scale2(out, -1);
            hinge = { a3: e[0], b3: e[1], a2, b2, out };
            break search;
          }
        }
      }
      if (!hinge) {
        next.push(f);
        continue;
      }
      const to2d = hingeTo2d(hinge, f.normal);
      placed.set(f.id, { facet: f, mode: 'unfold', points2d: f.points.map(to2d), to2d });
    }
    if (next.length === pending.length) {
      // 어디에도 붙지 않는 면은 정면 투영으로 둠
      for (const f of next) placed.set(f.id, { facet: f, mode: 'front', points2d: f.points.map(front), to2d: front });
      break;
    }
    pending = next;
  }

  const facets = section.facets.map((f) => placed.get(f.id)!);

  // 윤곽·꺾이는 선: 정면도 위 선분끼리 비교 (같은 선분이 두 면에 있으면 안쪽 선)
  const outline: [Vec2, Vec2][] = [];
  const folds: ElevationFold[] = [];
  const key = (p: Vec2) => `${p[0].toFixed(3)},${p[1].toFixed(3)}`;
  const segs = facets.flatMap((ef) =>
    ef.points2d.map((p, i) => ({ ef, a: p, b: ef.points2d[(i + 1) % ef.points2d.length] })),
  );
  // T자 이음(한 면의 모서리 위에 다른 면 꼭짓점이 있는 경우)도 겹침으로 처리
  const on = (p: Vec2, a: Vec2, b: Vec2) => {
    const ab = sub2(b, a);
    const t = dot2(sub2(p, a), ab) / dot2(ab, ab);
    const foot = add2(a, scale2(ab, t));
    return { d: length2(sub2(p, foot)), t };
  };
  const seen = new Set<string>();
  for (const s of segs) {
    let shared = false;
    for (const o of segs) {
      if (o.ef === s.ef) continue;
      const p0 = on(o.a, s.a, s.b);
      const p1 = on(o.b, s.a, s.b);
      if (p0.d > EDGE_TOL || p1.d > EDGE_TOL) continue;
      const lo = Math.max(0, Math.min(p0.t, p1.t));
      const hi = Math.min(1, Math.max(p0.t, p1.t));
      if (hi - lo < 1e-3) continue;
      shared = true;
      const bend = (Math.acos(Math.max(-1, Math.min(1, dot(s.ef.facet.normal, o.ef.facet.normal)))) * 180) / Math.PI;
      const a = add2(s.a, scale2(sub2(s.b, s.a), lo));
      const b = add2(s.a, scale2(sub2(s.b, s.a), hi));
      const k = [key(a), key(b)].sort().join('|');
      if (bend > 3 && !seen.has(k)) {
        seen.add(k);
        folds.push({ a, b, bendDeg: bend });
      }
    }
    if (!shared) outline.push([s.a, s.b]);
  }

  const all = facets.flatMap((f) => f.points2d);
  const bounds = {
    minX: Math.min(...all.map((p) => p[0])),
    maxX: Math.max(...all.map((p) => p[0])),
    minY: Math.min(...all.map((p) => p[1])),
    maxY: Math.max(...all.map((p) => p[1])),
  };
  return { sectionId: section.id, facets, outline, folds, bounds };
}

/** 홀드(면 id + 3D 위치) → 정면도 좌표 */
export function holdTo2d(elev: Elevation, facetId: string, pos: Vec3): Vec2 {
  const ef = elev.facets.find((f) => f.facet.id === facetId);
  if (!ef) return front(pos);
  return ef.to2d(pos);
}

/**
 * 정면도 좌표 → SVG 좌표 (viewBox 단위 = cm, y 아래쪽 +).
 * 여백 pad(cm)를 두고 왼쪽 위가 (0, 0)
 */
export function elevationViewport(elev: Elevation, pad = 20) {
  const { minX, maxX, minY, maxY } = elev.bounds;
  const width = (maxX - minX) * 100 + pad * 2;
  const height = (maxY - minY) * 100 + pad * 2;
  const toSvg = (p: Vec2): Vec2 => [(p[0] - minX) * 100 + pad, (maxY - p[1]) * 100 + pad];
  return { width, height, toSvg };
}

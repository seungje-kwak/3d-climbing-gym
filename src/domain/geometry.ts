// 벽 형상(src/data/walls.js) → 섹션·면 정보. three.js 없이 계산 (2D 화면, 스크립트, 테스트에서 씀)
import { vertices as rawVertices, sections as rawSections, orientTarget as rawOrient } from '../data/walls.js';
import { type Vec3, sub, cross, dot, normalize, centroid, length, lerp } from './vec.ts';

type RawVertex = Vec3 | { onEdge: [string, string, number] };

export interface RawFacet {
  id: string;
  v: string[];
  color: string;
}

export interface RawSection {
  id: string;
  label: string;
  facets: RawFacet[];
}

/** onEdge 표기를 실제 좌표로 바꾼다 (scene/facets.js의 resolveVertices와 같은 규칙) */
export function resolveVertices(raw: Record<string, RawVertex>): Record<string, Vec3> {
  const out: Record<string, Vec3> = {};
  const resolve = (id: string, stack: string[] = []): Vec3 => {
    if (out[id]) return out[id];
    const v = raw[id];
    if (!v) throw new Error(`정점 '${id}'가 없습니다`);
    if (Array.isArray(v)) return (out[id] = [v[0], v[1], v[2]]);
    if (stack.includes(id)) throw new Error(`정점 '${id}'가 순환 참조합니다`);
    const [a, b, y] = v.onEdge;
    const pa = resolve(a, [...stack, id]);
    const pb = resolve(b, [...stack, id]);
    return (out[id] = lerp(pa, pb, (y - pa[1]) / (pb[1] - pa[1])));
  };
  for (const id of Object.keys(raw)) resolve(id);
  return out;
}

/** Newell 방법 다각형 법선 (정규화) */
export function polygonNormal(pts: Vec3[]): Vec3 {
  const n: Vec3 = [0, 0, 0];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    n[0] += (a[1] - b[1]) * (a[2] + b[2]);
    n[1] += (a[2] - b[2]) * (a[0] + b[0]);
    n[2] += (a[0] - b[0]) * (a[1] + b[1]);
  }
  return normalize(n);
}

/**
 * 벽 각도(도): 수직 0°, 위가 사람 쪽으로 나오면(오버행) +, 뒤로 누우면(슬랩) −. 천장처럼 아래를 보면 90°.
 * 법선 n이 바깥(사람 쪽)을 볼 때 angle = asin(−n.y)
 */
export const wallAngleDeg = (n: Vec3): number => (Math.asin(Math.max(-1, Math.min(1, -n[1]))) * 180) / Math.PI;

/** 클라이밍 면이 아닌 것 (앞 프레임·바깥 마감) */
export const isClimbable = (f: RawFacet): boolean => f.color !== 'frame';

export interface Facet {
  id: string;
  sectionId: string;
  color: string;
  /** 앞쪽(사람 쪽)에서 반시계 방향으로 정렬한 꼭짓점 */
  vertexIds: string[];
  points: Vec3[];
  normal: Vec3;
  angleDeg: number;
  area: number;
}

function triangleArea(a: Vec3, b: Vec3, c: Vec3): number {
  return length(cross(sub(b, a), sub(c, a))) / 2;
}

export function buildFacet(sectionId: string, f: RawFacet, verts: Record<string, Vec3>, orient: Vec3): Facet {
  let ids = [...f.v];
  let pts = ids.map((id) => {
    const p = verts[id];
    if (!p) throw new Error(`면 '${f.id}': 정점 '${id}'가 없습니다`);
    return p;
  });
  let n = polygonNormal(pts);
  if (dot(n, sub(orient, centroid(pts))) < 0) {
    ids = ids.reverse();
    pts = [...pts].reverse();
    n = polygonNormal(pts);
  }
  let area = 0;
  for (let i = 1; i < pts.length - 1; i++) area += triangleArea(pts[0], pts[i], pts[i + 1]);
  return { id: f.id, sectionId, color: f.color, vertexIds: ids, points: pts, normal: n, angleDeg: wallAngleDeg(n), area };
}

export type AngleClass = 'slab' | 'vertical' | 'overhang' | 'steep';

export const ANGLE_CLASS_LABEL: Record<AngleClass, string> = {
  slab: '슬랩',
  vertical: '수직',
  overhang: '오버행',
  steep: '급경사',
};

/** 각도 구간 (PRD 7.3절 6): 0° 미만 슬랩, 0~10° 수직, 11~30° 오버행, 31° 이상 급경사. 반올림한 정수 각도 기준 */
export function angleClassOf(maxAngleDeg: number): AngleClass {
  const a = Math.round(maxAngleDeg);
  if (a < 0) return 'slab';
  if (a <= 10) return 'vertical';
  if (a <= 30) return 'overhang';
  return 'steep';
}

export interface WallSection {
  id: string;
  label: string;
  /** 벽 키 (slug 앞부분) */
  wallKey: string;
  /** 섹션 번호 (slug 가운데) */
  no: number;
  floor: string;
  /** 클라이밍 면만 */
  facets: Facet[];
  maxAngleDeg: number;
  angleClass: AngleClass;
}

export interface WallModel {
  verts: Record<string, Vec3>;
  orient: Vec3;
  sections: WallSection[];
}

/** walls.js의 섹션 id('comp-1') → 벽 키·번호. 지금은 1층 컴피 벽 하나 */
export function parseSectionId(id: string): { wallKey: string; no: number } {
  const m = /^([a-z]+)-(\d+)$/.exec(id);
  if (!m) throw new Error(`섹션 id '${id}'는 '{벽 키}-{번호}' 형식이어야 합니다`);
  return { wallKey: m[1], no: Number(m[2]) };
}

export function buildWallModel(
  raw: { vertices: Record<string, RawVertex>; sections: RawSection[]; orientTarget: Vec3 } = {
    vertices: rawVertices as unknown as Record<string, RawVertex>,
    sections: rawSections as RawSection[],
    orientTarget: rawOrient as Vec3,
  },
): WallModel {
  const verts = resolveVertices(raw.vertices);
  const orient = raw.orientTarget;
  const sections = raw.sections.map((s): WallSection => {
    const facets = s.facets.filter(isClimbable).map((f) => buildFacet(s.id, f, verts, orient));
    // 천장처럼 거의 눕는 면(75° 넘음)은 각도 구간 계산에서 빼지 않음: 케이브 천장도 급경사로 봄
    const maxAngleDeg = Math.max(...facets.map((f) => f.angleDeg));
    const { wallKey, no } = parseSectionId(s.id);
    return { id: s.id, label: s.label, wallKey, no, floor: '1F', facets, maxAngleDeg, angleClass: angleClassOf(maxAngleDeg) };
  });
  return { verts, orient, sections };
}

let cached: WallModel | null = null;
/** 이 암장의 벽 모델 (한 번만 계산) */
export function wallModel(): WallModel {
  return (cached ??= buildWallModel());
}

/** 화면 표시 순서: 실제 벽 배치와 같은 왼쪽 → 오른쪽 (컴피 3 · 2 · 1) */
export const SECTION_ORDER = ['comp-3', 'comp-2', 'comp-1'];

/** 면 위의 점인지 (면 평면까지 거리 tol 이하) */
export function distanceToPlane(f: Facet, p: Vec3): number {
  return Math.abs(dot(sub(p, f.points[0]), f.normal));
}

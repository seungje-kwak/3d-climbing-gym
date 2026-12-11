// 면(파셋) 목록 → 각진 벽면 지오메트리
import * as THREE from 'three';

const UV_SCALE = 1 / 1.6; // 벽판 텍스처(얼룩 + 티너트 구멍) 1장 = 1.6m
const PLANAR_TOLERANCE = 0.02; // 2cm 넘게 평면에서 벗어나면 경고

// onEdge 표기를 실제 좌표로 바꾼다
export function resolveVertices(raw) {
  const out = {};
  const resolve = (id, stack = []) => {
    if (out[id]) return out[id];
    const v = raw[id];
    if (!v) throw new Error(`정점 '${id}'가 없습니다`);
    if (Array.isArray(v)) return (out[id] = new THREE.Vector3(...v));
    if (stack.includes(id)) throw new Error(`정점 '${id}'가 순환 참조합니다`);
    const [a, b, y] = v.onEdge;
    const pa = resolve(a, [...stack, id]);
    const pb = resolve(b, [...stack, id]);
    const t = (y - pa.y) / (pb.y - pa.y);
    return (out[id] = pa.clone().lerp(pb, t));
  };
  for (const id of Object.keys(raw)) resolve(id);
  return out;
}

// Newell 방법으로 다각형 법선 (정규화 전)
function polygonNormal(pts) {
  const n = new THREE.Vector3();
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    n.x += (a.y - b.y) * (a.z + b.z);
    n.y += (a.z - b.z) * (a.x + b.x);
    n.z += (a.x - b.x) * (a.y + b.y);
  }
  return n.normalize();
}

// 면 하나의 꼭짓점 목록 (앞쪽이 orientTarget을 향하도록 정렬)
export function facetPoints(facet, verts, orientTarget) {
  let pts = facet.v.map((id) => {
    const p = verts[id];
    if (!p) throw new Error(`면 '${facet.id}': 정점 '${id}'가 없습니다`);
    return p;
  });
  const centroid = pts.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(pts.length);
  const normal = polygonNormal(pts);
  if (normal.dot(orientTarget.clone().sub(centroid)) < 0) pts = [...pts].reverse();
  return pts;
}

// 4각 이상 면이 평평한지 확인 (첫 세 점으로 만든 평면에서의 거리)
export function planarError(pts) {
  if (pts.length < 4) return 0;
  const plane = new THREE.Plane().setFromCoplanarPoints(pts[0], pts[1], pts[2]);
  return Math.max(...pts.slice(3).map((p) => Math.abs(plane.distanceToPoint(p))));
}

// 삼각형 하나를 positions/uvs 배열에 추가 (면 방향에 맞춘 평면 투영 UV)
function pushTriangle(pos, uv, a, b, c) {
  const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
  const ax = Math.abs(n.x);
  const ay = Math.abs(n.y);
  const az = Math.abs(n.z);
  for (const p of [a, b, c]) {
    pos.push(p.x, p.y, p.z);
    if (az >= ax && az >= ay) uv.push(p.x * UV_SCALE, p.y * UV_SCALE);
    else if (ax >= ay) uv.push(p.z * UV_SCALE, p.y * UV_SCALE);
    else uv.push(p.x * UV_SCALE, p.z * UV_SCALE);
  }
}

function makeGeometry(pos, uv) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  if (uv) g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.computeVertexNormals(); // 인덱스 없는 지오메트리 → 삼각형마다 따로 법선 (플랫)
  return g;
}

// 섹션 하나를 Group으로: 색별 메시 1개씩 + 접힘선
export function buildFacets(section, verts, materials, orientTarget) {
  const group = new THREE.Group();
  group.name = `${section.id}-facets`;
  const byColor = {};
  const allPos = [];

  for (const facet of section.facets) {
    const pts = facetPoints(facet, verts, orientTarget);
    const err = planarError(pts);
    if (err > PLANAR_TOLERANCE) {
      console.warn(`[walls] 면 '${facet.id}'가 평평하지 않습니다 (${(err * 100).toFixed(1)}cm). 삼각형으로 나눠 그립니다.`);
    }
    const bucket = (byColor[facet.color] ??= { pos: [], uv: [] });
    for (let i = 1; i < pts.length - 1; i++) {
      pushTriangle(bucket.pos, bucket.uv, pts[0], pts[i], pts[i + 1]);
      allPos.push(...[pts[0], pts[i], pts[i + 1]].flatMap((p) => [p.x, p.y, p.z]));
    }
  }

  for (const [color, { pos, uv }] of Object.entries(byColor)) {
    const material = materials.facets[color];
    if (!material) throw new Error(`색 '${color}'에 해당하는 재질이 없습니다`);
    const mesh = new THREE.Mesh(makeGeometry(pos, uv), material);
    mesh.name = `${section.id}-${color}`;
    group.add(mesh);
  }

  // 접힘선: 이웃 면과 3° 넘게 꺾이는 모서리 + 섹션 바깥 경계
  const edges = new THREE.EdgesGeometry(makeGeometry(allPos), 3);
  const lines = new THREE.LineSegments(edges, materials.line);
  lines.name = `${section.id}-edges`;
  group.add(lines);

  return group;
}

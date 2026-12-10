import * as THREE from 'three';
import { WALL_TILE } from './textures.js';

const UP = new THREE.Vector3(0, 1, 0);
const DEG = Math.PI / 180;
const BACK_GAP = 0.04;

// 벽 섹션 하나의 좌표계.
// u = 벽 진행 방향 거리(m), s = 바닥에서 시작해 벽면을 따라 올라간 거리(m)
export class SectionFrame {
  constructor({ origin, dir, width, profile, floorY }) {
    this.origin = origin.clone(); // 바닥 위 섹션 시작점 (건물 벽면 기준, y=0)
    this.dir = dir.clone().normalize();
    this.normal = new THREE.Vector3(this.dir.z, 0, -this.dir.x); // 실내 방향
    this.width = width;
    this.floorY = floorY;

    // 프로파일 → 단면 점들
    const segs = [];
    let out = 0, up = 0, s = 0, minOut = 0;
    for (const [len, angDeg] of profile) {
      const a = angDeg * DEG;
      segs.push({ s0: s, s1: s + len, out0: out, up0: up, sin: Math.sin(a), cos: Math.cos(a), angle: angDeg });
      out += len * Math.sin(a);
      up += len * Math.cos(a);
      s += len;
      minOut = Math.min(minOut, out);
    }
    // 슬랩은 아랫부분을 앞으로 내밀어 위쪽이 건물 벽에 닿게 하고,
    // 모든 벽은 건물 벽에서 4cm 띄워 면이 겹쳐 깜빡이지(z-fighting) 않게 한다
    const offset = -minOut + BACK_GAP;
    for (const g of segs) g.out0 += offset;
    this.segs = segs;
    this.length = s;
    this.offset = offset;
    this.points = [[offset, 0], ...segs.map((g) => [g.out0 + (g.s1 - g.s0) * g.sin, g.up0 + (g.s1 - g.s0) * g.cos])];
    this.height = up;
    this.topOut = this.points[this.points.length - 1][0];
    this.maxOut = Math.max(...this.points.map((p) => p[0]));
  }

  segAt(s) {
    for (const g of this.segs) if (s <= g.s1) return g;
    return this.segs[this.segs.length - 1];
  }

  // 로컬(u, s) → 월드 위치/법선/위쪽 접선
  at(u, s, target = {}) {
    const g = this.segAt(s);
    const t = s - g.s0;
    const out = g.out0 + t * g.sin;
    const up = g.up0 + t * g.cos;
    const pos = (target.pos || new THREE.Vector3())
      .copy(this.origin)
      .addScaledVector(this.dir, u)
      .addScaledVector(this.normal, out);
    pos.y = this.floorY + up;
    const normal = (target.normal || new THREE.Vector3()).copy(this.normal).multiplyScalar(g.cos).addScaledVector(UP, -g.sin);
    const upT = (target.up || new THREE.Vector3()).copy(this.normal).multiplyScalar(g.sin).addScaledVector(UP, g.cos);
    return { pos, normal, up: upT, right: this.dir, angle: g.angle, height: up, out };
  }

  // 주어진 높이 이하에서 벽이 실내로 튀어나온 최대 거리 (걷기 모드 충돌용)
  outBelow(height) {
    let m = this.offset;
    for (const [o, h] of this.points) if (h <= height) m = Math.max(m, o);
    for (const g of this.segs) {
      const h1 = g.up0 + (g.s1 - g.s0) * g.cos;
      if (g.up0 < height && h1 > height && g.cos > 1e-4) {
        m = Math.max(m, g.out0 + ((height - g.up0) / g.cos) * g.sin);
      }
    }
    return m;
  }
}

// 섹션 표면(꺾이는 면마다 평평한 법선) + 윗면 캡 + 옆판
export function buildSectionMeshes(frame, { surfaceMat, edgeMat, uOffset = 0 }) {
  const group = new THREE.Group();
  const pos = [], nor = [], uv = [], idx = [];
  const W = frame.width;
  for (const g of frame.segs) {
    const base = pos.length / 3;
    const n = frame.normal.clone().multiplyScalar(g.cos).addScaledVector(UP, -g.sin);
    for (const [u, s] of [[0, g.s0], [W, g.s0], [W, g.s1], [0, g.s1]]) {
      const t = s - g.s0;
      const P = frame.origin.clone().addScaledVector(frame.dir, u).addScaledVector(frame.normal, g.out0 + t * g.sin);
      P.y = frame.floorY + g.up0 + t * g.cos;
      pos.push(P.x, P.y, P.z);
      nor.push(n.x, n.y, n.z);
      uv.push((u + uOffset) / WALL_TILE, s / WALL_TILE);
    }
    // 감김 방향: 실내(법선) 쪽에서 반시계 → 앞면
    idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  const surface = new THREE.Mesh(geo, surfaceMat);
  surface.castShadow = true;
  surface.receiveShadow = true;
  surface.userData.kind = 'wallSurface';
  group.add(surface);

  // 단면 모양 (out, up) 폴리곤
  const shapePts = frame.points.map(([o, h]) => new THREE.Vector2(o, h));
  if (frame.topOut > 1e-3) shapePts.push(new THREE.Vector2(0, frame.height));
  if (frame.offset < 1e-3) {
    // 시작점이 (0,0)이면 이미 닫혀 있음
  } else {
    shapePts.push(new THREE.Vector2(0, 0));
  }
  const hasDepth = frame.maxOut > 0.01;
  const shape = new THREE.Shape(shapePts);
  const T = 0.02;
  const sideGeo = hasDepth ? new THREE.ExtrudeGeometry(shape, { depth: T, bevelEnabled: false }) : null;
  const basis = new THREE.Matrix4().makeBasis(frame.normal, UP, frame.dir);
  for (const u of hasDepth ? [0, W - T] : []) {
    const m = new THREE.Mesh(sideGeo, edgeMat);
    const o = frame.origin.clone().addScaledVector(frame.dir, u);
    o.y = frame.floorY;
    m.matrixAutoUpdate = false;
    m.matrix.copy(basis).setPosition(o);
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }

  // 윗면 캡
  if (frame.topOut > 1e-3) {
    const cap = new THREE.Mesh(new THREE.BoxGeometry(W, 0.03, frame.topOut), edgeMat);
    const c = frame.origin.clone().addScaledVector(frame.dir, W / 2).addScaledVector(frame.normal, frame.topOut / 2);
    c.y = frame.floorY + frame.height + 0.015;
    cap.position.copy(c);
    cap.rotation.y = Math.atan2(-frame.dir.z, frame.dir.x);
    cap.castShadow = true;
    group.add(cap);
  }
  return group;
}

// 벽 정의(wallDef) → 섹션 프레임 목록
export function wallFrames(wallDef, floorY) {
  const dir = new THREE.Vector3(wallDef.dir[0], 0, wallDef.dir[1]).normalize();
  let u = 0;
  return wallDef.sections.map((sec) => {
    const origin = new THREE.Vector3(wallDef.start[0], 0, wallDef.start[1]).addScaledVector(dir, u);
    const frame = new SectionFrame({ origin, dir, width: sec.width, profile: sec.profile, floorY });
    frame.uStart = u;
    u += sec.width;
    return frame;
  });
}

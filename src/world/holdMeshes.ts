// 3D 홀드: 종류별 기본 모양을 잰 크기에 맞게 늘리고 줄여 벽면에 붙임 (PRD 7.3절 4 "종류별 기본 모양")
// 홀드 수백 개를 InstancedMesh 2개(홀드, 볼륨)로 그려 draw call을 줄임
import * as THREE from 'three';
import type { HoldRow } from '../api/types.ts';
import type { Facet } from '../domain/geometry.ts';
import type { HoldRole } from '../domain/holds.ts';
import { ROLE_LETTER } from '../domain/holds.ts';

const DIM = new THREE.Color('#3a3a3c');

// 벽면 위 자리: 법선(z), 벽의 위쪽(y), 오른쪽(x) + 홀드 회전
function holdBasis(normal: THREE.Vector3, rotDeg: number) {
  const up = new THREE.Vector3(0, 1, 0);
  let y = up.clone().sub(normal.clone().multiplyScalar(up.dot(normal)));
  if (y.lengthSq() < 1e-4) y = new THREE.Vector3(0, 0, -1).sub(normal.clone().multiplyScalar(-normal.z));
  y.normalize();
  const x = new THREE.Vector3().crossVectors(y, normal).normalize();
  const q = new THREE.Quaternion().setFromAxisAngle(normal, (rotDeg * Math.PI) / 180);
  return { x: x.applyQuaternion(q), y: y.applyQuaternion(q), z: normal.clone() };
}

// 벽에 붙는 반쪽 타원체 (z ≥ 0)
function holdGeometry() {
  const g = new THREE.IcosahedronGeometry(0.5, 2);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.max(0, p.getZ(i)));
  g.computeVertexNormals();
  return g;
}

// 볼륨: 잘린 사각뿔 (바닥 1×1, 윗면 0.5×0.5, 높이 1)
function volumeGeometry() {
  const g = new THREE.CylinderGeometry(0.5 * Math.SQRT1_2, Math.SQRT1_2, 1, 4, 1);
  g.rotateY(Math.PI / 4);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, 0.5);
  return g.toNonIndexed();
}

function letterTexture(letter: string, bg: string) {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.beginPath();
  g.arc(32, 32, 28, 0, Math.PI * 2);
  g.fill();
  g.lineWidth = 4;
  g.strokeStyle = '#ffffff';
  g.stroke();
  g.fillStyle = '#ffffff';
  g.font = 'bold 34px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 32, 34);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const ROLE_BG: Record<HoldRole, string> = { start: '#1f7a3d', hand: '#2b2b2e', foot: '#5b5b60', top: '#b3261e' };

/** 강조할 때 나머지 홀드를 얼마나 어둡게: 공식 문제 / 유저 문제(더 어둡게, US-015) / 고르는 중(덜 어둡게, US-013) */
export type EmphasisDim = 'official' | 'user' | 'pick';
const DIM_AMOUNT: Record<EmphasisDim, number> = { official: 0.9, user: 0.96, pick: 0.62 };

export interface HoldLayer {
  group: THREE.Group;
  pickables: THREE.InstancedMesh[];
  /** 레이캐스트 결과 → 홀드 id */
  holdIdAt(mesh: THREE.Object3D, instanceId: number): string | null;
  /** 문제 강조: roles에 있는 홀드만 원래 색 + 역할 표시, 나머지 흐리게. null(또는 빈 지도)이면 모두 원래대로 */
  setEmphasis(roles: Map<string, HoldRole> | null, dim?: EmphasisDim): void;
  /** 깜빡임 링 (US-002 홀드 강조) */
  setRings(holdIds: string[], color?: string): void;
  /** 링 깜빡임 단계 (0~1) */
  pulse(t: number): void;
  centerOf(holdIds: string[]): THREE.Vector3 | null;
  dispose(): void;
}

export function buildHoldLayer(holds: HoldRow[], facetsById: Map<string, Facet>, clipPlanes: THREE.Plane[]): HoldLayer {
  const group = new THREE.Group();
  group.name = 'holds';
  const material = new THREE.MeshLambertMaterial({ clippingPlanes: clipPlanes });
  const kinds = { hold: holds.filter((h) => h.kind === 'hold'), volume: holds.filter((h) => h.kind === 'volume') };
  const geos = { hold: holdGeometry(), volume: volumeGeometry() };
  const meshes: Record<'hold' | 'volume', THREE.InstancedMesh> = {} as never;
  const baseColor = new Map<string, THREE.Color>();
  const slot = new Map<string, { mesh: THREE.InstancedMesh; index: number }>();
  const placement = new Map<string, { pos: THREE.Vector3; normal: THREE.Vector3; radius: number }>();
  const m = new THREE.Matrix4();

  for (const kind of ['hold', 'volume'] as const) {
    const list = kinds[kind];
    const mesh = new THREE.InstancedMesh(geos[kind], material, Math.max(1, list.length));
    mesh.count = list.length;
    mesh.name = `holds-${kind}`;
    list.forEach((h, i) => {
      const f = facetsById.get(h.facet);
      const normal = f ? new THREE.Vector3(...f.normal) : new THREE.Vector3(0, 0, 1);
      const { x, y, z } = holdBasis(normal, h.rotDeg);
      const w = h.sizeWcm / 100;
      const hh = h.sizeHcm / 100;
      const depth = kind === 'volume' ? Math.min(0.4, Math.min(w, hh) * 0.4) : Math.min(w, hh) * 0.75 + 0.01;
      const pos = new THREE.Vector3(...h.pos);
      m.makeBasis(x.multiplyScalar(w), y.multiplyScalar(hh), z.multiplyScalar(depth)).setPosition(pos);
      mesh.setMatrixAt(i, m);
      const c = new THREE.Color(h.colorHex);
      baseColor.set(h.id, c);
      mesh.setColorAt(i, c);
      slot.set(h.id, { mesh, index: i });
      placement.set(h.id, { pos, normal, radius: Math.max(w, hh) / 2 });
    });
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
    meshes[kind] = mesh;
    group.add(mesh);
  }
  const idsByMesh = new Map<THREE.Object3D, string[]>([
    [meshes.hold, kinds.hold.map((h) => h.id)],
    [meshes.volume, kinds.volume.map((h) => h.id)],
  ]);

  // 역할 표시 (S/H/F/T): 벽 뒤로 비치지 않게 깊이 검사를 켬
  const letterMats = Object.fromEntries(
    (Object.keys(ROLE_LETTER) as HoldRole[]).map((r) => [
      r,
      new THREE.SpriteMaterial({ map: letterTexture(ROLE_LETTER[r], ROLE_BG[r]), depthTest: true, depthWrite: false }),
    ]),
  ) as Record<HoldRole, THREE.SpriteMaterial>;
  const markers = new THREE.Group();
  markers.name = 'role-markers';
  group.add(markers);

  const ringGeo = new THREE.TorusGeometry(1, 0.08, 8, 32);
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ff8a00', transparent: true, opacity: 1, clippingPlanes: clipPlanes });
  const rings = new THREE.Group();
  rings.name = 'rings';
  group.add(rings);

  return {
    group,
    pickables: [meshes.hold, meshes.volume],
    holdIdAt(mesh, instanceId) {
      return idsByMesh.get(mesh)?.[instanceId] ?? null;
    },
    setEmphasis(roles, dim = 'official') {
      const dimmed = !!roles && roles.size > 0;
      for (const [id, { mesh, index }] of slot) {
        const c = baseColor.get(id)!.clone();
        if (dimmed && !roles.has(id)) c.lerp(DIM, DIM_AMOUNT[dim]);
        mesh.setColorAt(index, c);
      }
      for (const mesh of Object.values(meshes)) if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      markers.clear();
      if (!roles) return;
      for (const [id, role] of roles) {
        const p = placement.get(id);
        if (!p) continue;
        const s = new THREE.Sprite(letterMats[role]);
        s.position.copy(p.pos).addScaledVector(p.normal, 0.1 + p.radius * 0.5);
        s.scale.setScalar(0.17);
        s.renderOrder = 10;
        markers.add(s);
      }
    },
    setRings(holdIds, color = '#ff8a00') {
      rings.clear();
      ringMat.color.set(color);
      for (const id of holdIds) {
        const p = placement.get(id);
        if (!p) continue;
        const ring = new THREE.Mesh(ringGeo, ringMat);
        ring.position.copy(p.pos).addScaledVector(p.normal, 0.03);
        ring.lookAt(p.pos.clone().add(p.normal));
        ring.scale.setScalar(p.radius + 0.06);
        rings.add(ring);
      }
    },
    pulse(t) {
      ringMat.opacity = 0.35 + 0.65 * Math.abs(Math.cos(t * Math.PI * 2));
    },
    centerOf(holdIds) {
      const pts = holdIds.map((id) => placement.get(id)?.pos).filter(Boolean) as THREE.Vector3[];
      if (!pts.length) return null;
      return pts.reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(pts.length);
    },
    dispose() {
      for (const g of Object.values(geos)) g.dispose();
      material.dispose();
      ringGeo.dispose();
      ringMat.dispose();
      for (const mat of Object.values(letterMats)) {
        mat.map?.dispose();
        mat.dispose();
      }
      for (const mesh of Object.values(meshes)) mesh.dispose();
    },
  };
}

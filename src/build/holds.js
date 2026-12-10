import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { mulberry32, hashString } from '../util/rng.js';

// 홀드 종류별 기본 형태. s = (가로, 세로, 두께) 배율, extent = 충돌 반경 배율
export const HOLD_TYPES = {
  jug: { s: [1.0, 0.72, 0.72], amp: 0.1, extent: 1.0, label: '저그' },
  crimp: { s: [1.0, 0.34, 0.38], amp: 0.08, extent: 1.0, label: '크림프' },
  sloper: { s: [1.0, 0.85, 0.42], amp: 0.04, extent: 1.0, label: '슬로퍼' },
  pinch: { s: [0.42, 1.0, 0.55], amp: 0.08, extent: 1.0, label: '핀치' },
  pocket: { s: [0.8, 0.8, 0.6], amp: 0.07, extent: 0.85, label: '포켓' },
  rail: { s: [1.7, 0.3, 0.34], amp: 0.06, extent: 1.7, label: '레일' },
  macro: { s: [1.3, 1.0, 0.5], amp: 0.16, extent: 1.3, label: '매크로' },
  foot: { s: [0.6, 0.48, 0.4], amp: 0.12, extent: 0.65, label: '풋' },
};
const VARIANTS = 2;

const smooth = (x) => {
  const t = Math.min(1, Math.max(0, x));
  return t * t * (3 - 2 * t);
};

function buildHoldGeometry(type, def, seed) {
  const r = mulberry32(seed);
  const noise = new SimplexNoise({ random: r });
  let g = new THREE.IcosahedronGeometry(1, 5);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const p = g.attributes.position;
  const v = new THREE.Vector3();
  const pocketC = new THREE.Vector3(0, 0.25, 0.95);
  const f = 1.4 + r() * 0.9;
  const [sx, sy, sz] = def.s;
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise.noise3d(v.x * f, v.y * f, v.z * f) * def.amp +
      noise.noise3d(v.x * f * 3.1, v.y * f * 3.1, v.z * f * 3.1) * def.amp * 0.35;
    v.multiplyScalar(1 + n);
    if (type === 'jug' && v.y > 0.3 && v.z > -0.2) {
      // 윗면을 평평하게 눌러 손이 걸리는 턱(인컷)을 만든다
      const k = smooth((v.y - 0.3) / 0.6);
      v.y = 0.3 + (v.y - 0.3) * (1 - 0.85 * k) - 0.14 * (1 - Math.abs(v.x)) * k;
      v.z += 0.18 * k;
    }
    if ((type === 'crimp' || type === 'rail') && v.y > 0.55) v.y = 0.55 + (v.y - 0.55) * 0.2;
    if (type === 'pocket') v.multiplyScalar(1 - 0.5 * Math.exp(-v.distanceToSquared(pocketC) / 0.1));
    v.x *= sx;
    v.y *= sy;
    v.z = Math.max(v.z, 0) * sz;
    p.setXYZ(i, v.x, v.y, v.z);
  }
  // 초크: 손이 닿는 윗면/앞면에 하얀 초크가 묻은 느낌 (정점 속성)
  const chalk = new Float32Array(p.count);
  const maxZ = sz;
  for (let i = 0; i < p.count; i++) {
    const y = p.getY(i) / sy, z = p.getZ(i) / maxZ;
    const top = smooth((y + 0.1) / 0.8) * smooth(z / 0.5);
    const blotch = 0.55 + 0.45 * noise.noise3d(p.getX(i) * 4, p.getY(i) * 4, p.getZ(i) * 4 + 7);
    chalk[i] = type === 'foot' ? 0 : Math.max(0, Math.min(1, top * blotch * 0.75));
  }
  g.setAttribute('chalk', new THREE.BufferAttribute(chalk, 1));
  const uv = new Float32Array(p.count * 2);
  for (let i = 0; i < p.count; i++) {
    uv[i * 2] = p.getX(i) * 2.5 + p.getZ(i);
    uv[i * 2 + 1] = p.getY(i) * 2.5 + p.getZ(i) * 0.7;
  }
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export function makeHoldGeometries() {
  const out = {};
  for (const [type, def] of Object.entries(HOLD_TYPES)) {
    out[type] = [];
    for (let k = 0; k < VARIANTS; k++) out[type].push(buildHoldGeometry(type, def, hashString(type) + k * 977));
  }
  return out;
}

// 홀드 재질에 초크 효과를 주입 (instanceColor 적용 직후 섞음)
export function applyChalk(material, amount = 0.55) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.chalkAmount = { value: amount };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float chalk;\nvarying float vChalk;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvChalk = chalk;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vChalk;\nuniform float chalkAmount;')
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        #ifdef USE_INSTANCING_COLOR
          float lum = clamp(max(vColor.r, max(vColor.g, vColor.b)) * 1.6, 0.35, 1.0);
        #else
          float lum = 1.0;
        #endif
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.82) * lum, clamp(vChalk * chalkAmount, 0.0, 1.0));`,
      );
  };
  material.customProgramCacheKey = () => 'hold-chalk';
}

// 홀드 로컬 좌표계: x = 벽 진행 반대 방향(오른손 좌표계 유지), y = 벽면 위쪽, z = 벽 바깥(실내)
const _m = new THREE.Matrix4();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _s = new THREE.Vector3();
const _q = new THREE.Quaternion();
export function holdMatrix(frameAt, roll, scale, lift = 0.002, target = new THREE.Matrix4()) {
  const right = frameAt.right;
  const up = frameAt.up;
  const c = Math.cos(roll), s = Math.sin(roll);
  _x.copy(right).multiplyScalar(-c).addScaledVector(up, s);
  _y.copy(right).multiplyScalar(s).addScaledVector(up, c);
  _m.makeBasis(_x, _y, frameAt.normal);
  _q.setFromRotationMatrix(_m);
  const pos = frameAt.pos.clone().addScaledVector(frameAt.normal, lift);
  if (typeof scale === 'number') _s.setScalar(scale);
  else _s.copy(scale);
  return target.compose(pos, _q, _s);
}

// 층(floor)별 · 형태별 InstancedMesh 묶음
export class InstancedBuckets {
  constructor(material) {
    this.material = material;
    this.buckets = new Map();
    this.meshes = [];
  }

  add(floorId, key, geometry, matrix, color, ref) {
    const id = `${floorId}|${key}`;
    if (!this.buckets.has(id)) this.buckets.set(id, { floorId, geometry, items: [] });
    this.buckets.get(id).items.push({ matrix: matrix.clone(), color: color.clone(), ref });
  }

  build(floorGroups, { castShadow = true, receiveShadow = true } = {}) {
    for (const b of this.buckets.values()) {
      const mesh = new THREE.InstancedMesh(b.geometry, this.material, b.items.length);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      mesh.userData.refs = [];
      b.items.forEach((it, i) => {
        mesh.setMatrixAt(i, it.matrix);
        mesh.setColorAt(i, it.color);
        mesh.userData.refs.push(it.ref);
        if (it.ref) {
          it.ref.instances ??= [];
          it.ref.instances.push({ mesh, index: i, base: it.color.clone() });
        }
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
      floorGroups[b.floorId].add(mesh);
      this.meshes.push(mesh);
    }
  }
}

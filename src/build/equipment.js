import * as THREE from 'three';

// 시설/장비: 간단한 프리미티브 조합으로 만든 소품들
function B(w, h, d, mat, x, y, z) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function C(r, h, mat, x, y, z, { seg = 16, axis = 'y', rTop } = {}) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rTop ?? r, r, h, seg), mat);
  if (axis === 'x') m.rotation.z = Math.PI / 2;
  if (axis === 'z') m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

const builders = {
  powerRack(M) {
    const g = new THREE.Group();
    const w = 1.2, d = 1.3, h = 2.3, t = 0.075;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(B(t, h, t, M.rackSteel, (sx * w) / 2, h / 2, (sz * d) / 2));
    for (const sz of [-1, 1]) g.add(B(w + t, t, t, M.rackSteel, 0, h - t / 2, (sz * d) / 2));
    for (const sx of [-1, 1]) {
      g.add(B(t, t, d + t, M.rackSteel, (sx * w) / 2, h - t / 2, 0));
      g.add(B(t, t, d + 0.3, M.rackSteel, (sx * w) / 2, t / 2, 0));
      g.add(B(0.08, 0.06, 0.1, M.rackSteel, (sx * w) / 2, 1.35, -d / 2 + 0.06));
    }
    // 바벨 + 원판
    const bar = C(0.0145, 2.2, M.steel, 0, 1.4, -d / 2 + 0.06, { axis: 'x', seg: 10 });
    g.add(bar);
    for (const sx of [-1, 1]) {
      g.add(C(0.225, 0.045, M.rubberPlate, sx * 0.82, 1.4, -d / 2 + 0.06, { axis: 'x', seg: 28 }));
      g.add(C(0.225, 0.045, M.rubberPlate, sx * 0.87, 1.4, -d / 2 + 0.06, { axis: 'x', seg: 28 }));
    }
    // 원판 거치대
    g.add(B(0.5, 0.05, 0.5, M.rackSteel, 0, 0.025, d / 2 + 0.55));
    g.add(C(0.02, 0.7, M.rackSteel, 0, 0.4, d / 2 + 0.55, { seg: 8 }));
    for (let k = 0; k < 3; k++) g.add(C(0.18 - k * 0.03, 0.04, M.rubberPlate, 0, 0.12 + k * 0.05, d / 2 + 0.55, { seg: 24 }));
    return g;
  },
  weightBench(M) {
    const g = new THREE.Group();
    g.add(B(0.3, 0.07, 1.2, M.leather, 0, 0.45, 0));
    g.add(B(0.06, 0.4, 0.06, M.rackSteel, 0, 0.21, -0.45));
    g.add(B(0.06, 0.4, 0.06, M.rackSteel, 0, 0.21, 0.45));
    g.add(B(0.5, 0.05, 0.06, M.rackSteel, 0, 0.025, -0.45));
    g.add(B(0.5, 0.05, 0.06, M.rackSteel, 0, 0.025, 0.45));
    return g;
  },
  dumbbellRack(M, { w = 2.4 }) {
    const g = new THREE.Group();
    for (const sx of [-1, 1]) g.add(B(0.05, 0.75, 0.45, M.rackSteel, (sx * w) / 2, 0.375, 0));
    g.add(B(w, 0.04, 0.2, M.rackSteel, 0, 0.72, -0.06));
    g.add(B(w, 0.04, 0.2, M.rackSteel, 0, 0.42, 0.08));
    const n = 7;
    for (let k = 0; k < n; k++) {
      const x = -w / 2 + 0.2 + (k * (w - 0.4)) / (n - 1);
      for (const [y, z, s] of [[0.78, -0.06, 0.06 + k * 0.004], [0.48, 0.08, 0.08 + k * 0.006]]) {
        g.add(C(0.012, 0.2, M.steel, x, y, z, { axis: 'z', seg: 8 }));
        g.add(C(s, 0.05, M.rubberPlate, x, y, z - 0.1, { axis: 'z', seg: 6 }));
        g.add(C(s, 0.05, M.rubberPlate, x, y, z + 0.1, { axis: 'z', seg: 6 }));
      }
    }
    return g;
  },
  pullupStation(M, { w = 2.2 }) {
    const g = new THREE.Group();
    for (const sx of [-1, 1]) g.add(B(0.1, 2.5, 0.1, M.rackSteel, (sx * w) / 2, 1.25, 0));
    g.add(C(0.016, w, M.steel, 0, 2.35, 0.25, { axis: 'x', seg: 10 }));
    g.add(B(0.08, 0.08, 0.35, M.rackSteel, -w / 2, 2.35, 0.13));
    g.add(B(0.08, 0.08, 0.35, M.rackSteel, w / 2, 2.35, 0.13));
    // 행보드 판 + 행보드 (그립 트레이닝)
    g.add(B(w - 0.1, 0.6, 0.03, M.plywood, 0, 2.0, 0));
    for (const x of [-0.5, 0.5]) {
      const hb = B(0.6, 0.15, 0.05, M.plywoodDark, x, 2.05, 0.04);
      g.add(hb);
      for (let k = 0; k < 3; k++) g.add(B(0.56, 0.012, 0.03, M.groove, x, 2.0 + k * 0.045, 0.06));
    }
    // 그립 볼
    for (const x of [-0.25, 0.25]) {
      g.add(C(0.006, 0.4, M.rope, x, 1.5, 0.25, { seg: 6 }));
      const ball = new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), M.plywoodDark);
      ball.position.set(x, 1.28, 0.25);
      ball.castShadow = true;
      g.add(ball);
    }
    return g;
  },
  counter(M, { w = 3.2 }) {
    const g = new THREE.Group();
    g.add(B(w, 1.0, 0.6, M.plywood, 0, 0.5, 0));
    g.add(B(w + 0.06, 0.04, 0.7, M.counterTop, 0, 1.02, 0));
    g.add(B(0.5, 0.32, 0.03, M.screen, -w / 4, 1.3, 0.12));
    g.add(B(0.08, 0.15, 0.08, M.rackSteel, -w / 4, 1.1, 0.14));
    g.add(B(0.35, 0.02, 0.25, M.screen, w / 5, 1.05, 0.05));
    // 초크 통
    g.add(C(0.1, 0.18, M.chalkBin, w / 2 - 0.25, 1.13, -0.1, { seg: 18 }));
    return g;
  },
  lockers(M, { w = 2.4 }) {
    const g = new THREE.Group();
    const h = 1.9, d = 0.5;
    g.add(B(w, h, d, M.lockerBody, 0, h / 2, 0));
    const cols = Math.round(w / 0.4), rows = 3;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const cw = w / cols, ch = h / rows;
        g.add(B(cw - 0.02, ch - 0.02, 0.02, M.lockerDoor, -w / 2 + cw * (i + 0.5), ch * (j + 0.5), -d / 2 - 0.005));
        g.add(B(0.02, 0.06, 0.02, M.steel, -w / 2 + cw * (i + 0.8), ch * (j + 0.5), -d / 2 - 0.02));
      }
    }
    return g;
  },
  shoeRack(M, { w = 1.4 }) {
    const g = new THREE.Group();
    const colors = [0xd94b3a, 0x2a5bd7, 0x222222, 0xe8b10f, 0x3fa34d, 0xffffff];
    for (const sx of [-1, 1]) g.add(B(0.03, 1.0, 0.32, M.plywood, (sx * w) / 2, 0.5, 0));
    for (let j = 0; j < 4; j++) {
      g.add(B(w, 0.025, 0.32, M.plywood, 0, 0.05 + j * 0.3, 0));
      if (j < 3) {
        for (let i = 0; i < 4; i++) {
          if ((i + j) % 3 === 2) continue;
          const shoeMat = new THREE.MeshStandardMaterial({ color: colors[(i * 3 + j) % colors.length], roughness: 0.7 });
          g.add(B(0.22, 0.08, 0.26, shoeMat, -w / 2 + 0.2 + i * 0.33, 0.1 + j * 0.3, 0));
        }
      }
    }
    return g;
  },
  bench(M, { w = 2.2 }) {
    const g = new THREE.Group();
    g.add(B(w, 0.05, 0.4, M.plywood, 0, 0.45, 0));
    for (const sx of [-1, 1]) {
      g.add(B(0.04, 0.43, 0.04, M.rackSteel, sx * (w / 2 - 0.12), 0.215, -0.15));
      g.add(B(0.04, 0.43, 0.04, M.rackSteel, sx * (w / 2 - 0.12), 0.215, 0.15));
    }
    return g;
  },
  plant(M) {
    const g = new THREE.Group();
    g.add(C(0.22, 0.45, M.pot, 0, 0.225, 0, { rTop: 0.26, seg: 20 }));
    const leaves = new THREE.MeshStandardMaterial({ color: 0x3f7a3a, roughness: 0.8 });
    for (let k = 0; k < 7; k++) {
      const a = (k / 7) * Math.PI * 2;
      const leaf = new THREE.Mesh(new THREE.IcosahedronGeometry(0.22, 1), leaves);
      leaf.scale.set(0.8, 1.4, 0.8);
      leaf.position.set(Math.cos(a) * 0.15, 0.75 + (k % 3) * 0.22, Math.sin(a) * 0.15);
      leaf.castShadow = true;
      g.add(leaf);
    }
    return g;
  },
};

export function buildEquipment(gym, floorGroups, ctx, obstacles) {
  const M = ctx.materials;
  const floorY = Object.fromEntries(gym.building.floors.map((f) => [f.id, f.y]));
  for (const e of gym.equipment) {
    const y0 = floorY[e.floor];
    if (e.type === 'rubberFloor') {
      const w = e.x1 - e.x0, d = e.z1 - e.z0;
      const mat = M.rubber.clone();
      mat.map = ctx.tex.rubber.map.clone();
      mat.map.repeat.set(w, d);
      mat.map.needsUpdate = true;
      const m = new THREE.Mesh(new THREE.BoxGeometry(w, 0.015, d), mat);
      m.position.set(e.x0 + w / 2, y0 + 0.008, e.z0 + d / 2);
      m.receiveShadow = true;
      floorGroups[e.floor].add(m);
      continue;
    }
    const make = builders[e.type];
    if (!make) continue;
    const obj = make(M, e);
    obj.position.set(e.x, y0, e.z);
    obj.rotation.y = ((e.rot || 0) * Math.PI) / 180;
    floorGroups[e.floor].add(obj);
    obj.updateMatrixWorld(true);
    if (e.type !== 'plant') {
      const bb = new THREE.Box3().setFromObject(obj);
      obstacles[e.floor].push({ x0: bb.min.x, x1: bb.max.x, z0: bb.min.z, z1: bb.max.z });
    }
  }
}

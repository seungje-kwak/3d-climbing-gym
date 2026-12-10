import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { CONCRETE_TILE, MAT_TILE } from './textures.js';

function texRepeat(tex, rx, ry) {
  const t = tex.clone();
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function box(w, h, d, mat, x, y, z, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  m.position.set(x, y, z);
  m.castShadow = cast;
  m.receiveShadow = receive;
  return m;
}

function cylinderBetween(a, b, radius, mat, segments = 10) {
  const len = a.distanceTo(b);
  const m = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, len, segments), mat);
  m.position.copy(a).add(b).multiplyScalar(0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize());
  m.castShadow = true;
  return m;
}

// 바닥/천장용 외곽선 (계단 개구부를 뺀 다각형)
function slabShape(W, D, opening) {
  // shape 좌표: (x, -z)  → rotateX(-90°) 후 (x, 0, z)
  const pts = opening
    ? [
        [0, 0], [W, 0], [W, opening.z0], [opening.x0, opening.z0],
        [opening.x0, opening.z1], [W, opening.z1], [W, D], [0, D],
      ]
    : [[0, 0], [W, 0], [W, D], [0, D]];
  return new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
}

export function buildBuilding(gym, floorGroups, ctx) {
  const { width: W, depth: D, slab } = gym.building;
  const st = gym.building.stairs;
  const opening = { x0: st.x0 - 0.1, z0: st.z0, z1: st.z1 };
  const M = ctx.materials;
  const out = { ceilings: {}, roof: null, rectLights: [], obstacles: {}, lightFixtures: [], fixtureMeshes: [] };

  gym.building.floors.forEach((f, fi) => {
    const g = floorGroups[f.id];
    const y0 = f.y, H = f.height;
    const isTop = fi === gym.building.floors.length - 1;
    const hasOpening = fi > 0;
    out.obstacles[f.id] = [];

    // ── 바닥
    const floorGeo = new THREE.ShapeGeometry(slabShape(W, D, hasOpening ? opening : null));
    floorGeo.rotateX(-Math.PI / 2);
    const floorMat = M.concrete.clone();
    floorMat.map = texRepeat(ctx.tex.concrete.map, 1 / CONCRETE_TILE, 1 / CONCRETE_TILE);
    const floor = new THREE.Mesh(floorGeo, floorMat);
    floor.position.y = y0 + 0.001;
    floor.receiveShadow = true;
    floor.userData.kind = 'floor';
    g.add(floor);

    if (hasOpening) {
      // 개구부 둘레 슬래브 단면
      const edge = M.ceiling;
      g.add(box(0.06, slab, opening.z1 - opening.z0, edge, opening.x0 + 0.03, y0 - slab / 2, (opening.z0 + opening.z1) / 2));
      g.add(box(W - opening.x0, slab, 0.06, edge, (opening.x0 + W) / 2, y0 - slab / 2, opening.z0 - 0.03));
      g.add(box(W - opening.x0, slab, 0.06, edge, (opening.x0 + W) / 2, y0 - slab / 2, opening.z1 + 0.03));
      out.obstacles[f.id].push({ x0: opening.x0 - 0.05, x1: W, z0: opening.z0, z1: opening.z1 + 0.05 });
    }

    // ── 천장 (아래를 바라보는 면)
    const ceilGeo = new THREE.ShapeGeometry(slabShape(W, D, !isTop ? opening : null));
    ceilGeo.rotateX(Math.PI / 2);
    // rotateX(+90°): (x, -z) → (x, 0, -z) 이므로 z를 되돌린다
    ceilGeo.scale(1, 1, -1);
    const ceilMat = M.ceiling.clone();
    ceilMat.color = new THREE.Color(f.ceilingColor);
    ceilMat.side = THREE.FrontSide;
    const ceiling = new THREE.Mesh(ceilGeo, ceilMat);
    ceiling.position.y = y0 + H;
    ceiling.userData.kind = 'ceiling';
    ceiling.castShadow = false;
    // scale(-1)로 감김이 뒤집혔으니 법선이 아래(-y)를 향하는지 맞춘다
    ceilGeo.computeVertexNormals();
    fixFacing(ceilGeo, new THREE.Vector3(0, -1, 0));
    g.add(ceiling);
    if (isTop) out.roof = ceiling;
    else out.ceilings[f.id] = ceiling;

    // ── 외벽 (안쪽만 보이는 면 → 밖에서 보면 투명해서 내부가 보이는 '돌하우스' 효과)
    const wallMat = M.plaster.clone();
    wallMat.color = new THREE.Color(f.wallColor);
    const addWall = (len, rotY, x, z) => {
      const geo = new THREE.PlaneGeometry(len, H);
      const mat = wallMat.clone();
      mat.map = texRepeat(ctx.tex.plaster, len / 2, H / 2);
      const m = new THREE.Mesh(geo, mat);
      m.rotation.y = rotY;
      m.position.set(x, y0 + H / 2, z);
      m.receiveShadow = true;
      m.userData.kind = 'buildingWall';
      g.add(m);
    };
    addWall(W, Math.PI, W / 2, D); // 뒷벽
    addWall(D, Math.PI / 2, 0, D / 2); // 왼쪽
    addWall(D, -Math.PI / 2, W, D / 2); // 오른쪽

    // 정면 (개구부 포함)
    const front = new THREE.Shape([
      new THREE.Vector2(0, 0), new THREE.Vector2(W, 0), new THREE.Vector2(W, H), new THREE.Vector2(0, H),
    ]);
    for (const o of f.frontOpenings) {
      const hole = new THREE.Path([
        new THREE.Vector2(o.x0, Math.max(o.y0, 0.001)), new THREE.Vector2(o.x1, Math.max(o.y0, 0.001)),
        new THREE.Vector2(o.x1, o.y1), new THREE.Vector2(o.x0, o.y1),
      ]);
      front.holes.push(hole);
    }
    const frontGeo = new THREE.ShapeGeometry(front);
    const frontMat = wallMat.clone();
    frontMat.map = texRepeat(ctx.tex.plaster, 0.5, 0.5);
    const frontMesh = new THREE.Mesh(frontGeo, frontMat);
    frontMesh.position.set(0, y0, 0);
    frontMesh.receiveShadow = true;
    frontMesh.userData.kind = 'buildingWall';
    g.add(frontMesh);

    // 창/문: 유리 + 프레임
    for (const o of f.frontOpenings) {
      const w = o.x1 - o.x0, h = o.y1 - o.y0;
      const glass = new THREE.Mesh(new THREE.PlaneGeometry(w, h), M.glass);
      glass.position.set(o.x0 + w / 2, y0 + o.y0 + h / 2, 0.03);
      glass.userData.kind = 'glass';
      g.add(glass);
      const fr = M.frame;
      const t = 0.06;
      g.add(box(w + t, t, 0.12, fr, o.x0 + w / 2, y0 + o.y1, 0.03, { cast: false }));
      if (o.y0 > 0.01) g.add(box(w + t, t, 0.2, fr, o.x0 + w / 2, y0 + o.y0, 0.06, { cast: false }));
      g.add(box(t, h, 0.12, fr, o.x0, y0 + o.y0 + h / 2, 0.03, { cast: false }));
      g.add(box(t, h, 0.12, fr, o.x1, y0 + o.y0 + h / 2, 0.03, { cast: false }));
      if (o.type === 'window') {
        const n = Math.max(1, Math.round(w / 2.3));
        for (let k = 1; k < n; k++) {
          g.add(box(0.05, h, 0.1, fr, o.x0 + (w * k) / n, y0 + o.y0 + h / 2, 0.03, { cast: false }));
        }
        if (h > 3) g.add(box(w, 0.04, 0.1, fr, o.x0 + w / 2, y0 + o.y0 + h * 0.78, 0.03, { cast: false }));
      } else {
        // 출입문 손잡이
        g.add(box(0.03, 0.9, 0.05, M.steel, o.x1 - 0.18, y0 + 1.1, 0.12, { cast: false }));
      }
    }

    // ── 조명 (LED 라인 조명 + RectAreaLight)
    for (const z of f.lights.rows) {
      for (const x of f.lights.xs) {
        const yL = y0 + H - 0.35;
        const fix = box(f.lights.length, 0.06, 0.14, M.lightHousing, x, yL + 0.04, z, { cast: false, receive: false });
        g.add(fix);
        out.fixtureMeshes.push(fix);
        const lens = new THREE.Mesh(new THREE.PlaneGeometry(f.lights.length - 0.06, 0.1), M.ledEmissive);
        lens.rotation.x = Math.PI / 2;
        lens.position.set(x, yL + 0.009, z);
        g.add(lens);
        out.lightFixtures.push(lens);
        out.fixtureMeshes.push(lens);
        for (const dx of [-f.lights.length / 2 + 0.3, f.lights.length / 2 - 0.3]) {
          const wire = cylinderBetween(new THREE.Vector3(x + dx, yL + 0.07, z), new THREE.Vector3(x + dx, y0 + H, z), 0.004, M.steel, 4);
          g.add(wire);
          out.fixtureMeshes.push(wire);
        }
        const rl = new THREE.RectAreaLight(0xfff4e6, ctx.rectIntensity, f.lights.length, 0.5);
        rl.position.set(x, yL - 0.01, z);
        rl.lookAt(x, y0, z);
        g.add(rl);
        out.rectLights.push(rl);
      }
    }

    // ── 노출 덕트 (2층)
    if (f.ducts) {
      for (const z of [2.2, 9.6]) {
        const yD = y0 + H - 0.5;
        const duct = cylinderBetween(new THREE.Vector3(0.2, yD, z), new THREE.Vector3(W - 2.6, yD, z), 0.28, M.duct, 24);
        duct.castShadow = false;
        g.add(duct);
        out.fixtureMeshes.push(duct);
        for (let x = 1.5; x < W - 2.6; x += 3) {
          const hanger = cylinderBetween(new THREE.Vector3(x, yD + 0.28, z), new THREE.Vector3(x, y0 + H, z), 0.012, M.steel, 4);
          g.add(hanger);
          out.fixtureMeshes.push(hanger);
        }
      }
    }
  });

  buildStairs(gym, floorGroups, ctx, out);
  buildMats(gym, floorGroups, ctx, out);
  buildOutside(gym, ctx);
  return out;
}

// 법선이 원하는 방향을 보도록 삼각형 감김을 보정
function fixFacing(geo, want) {
  const n = geo.attributes.normal;
  if (!n) return;
  const first = new THREE.Vector3().fromBufferAttribute(n, 0);
  if (first.dot(want) >= 0) return;
  const idx = geo.index;
  if (idx) {
    for (let i = 0; i < idx.count; i += 3) {
      const a = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, a);
    }
    idx.needsUpdate = true;
  }
  geo.computeVertexNormals();
}

function buildStairs(gym, floorGroups, ctx, out) {
  const st = gym.building.stairs;
  const M = ctx.materials;
  const g = floorGroups['1F'];
  const top = gym.building.floors[1].y;
  const xMid = (st.x0 + st.x1) / 2;
  const n = 16;
  const run = (st.zLanding - st.z0) / n;
  const rise1 = st.landingY / n;
  const rise2 = (top - st.landingY) / n;
  // 1구간: 바닥에서 1.5층 참까지 (z+ 방향)
  for (let k = 0; k < n; k++) {
    const h = rise1 * (k + 1);
    g.add(box(st.x1 - xMid, h, run, M.stair, (xMid + st.x1) / 2, h / 2, st.z0 + run * (k + 0.5)));
  }
  // 1.5층 참
  const landingD = st.z1 - st.zLanding;
  g.add(box(st.x1 - st.x0, st.landingY, landingD, M.stair, (st.x0 + st.x1) / 2, st.landingY / 2, st.zLanding + landingD / 2));
  // 2구간: 참에서 2층까지 (z- 방향, 떠 있는 디딤판 + 경사 보)
  for (let k = 0; k < n; k++) {
    const y = st.landingY + rise2 * (k + 1);
    g.add(box(xMid - st.x0, 0.06, run + 0.02, M.stair, (st.x0 + xMid) / 2, y - 0.03, st.zLanding - run * (k + 0.5)));
    g.add(box(xMid - st.x0, rise2 - 0.06, 0.02, M.stairRiser, (st.x0 + xMid) / 2, y - 0.06 - (rise2 - 0.06) / 2, st.zLanding - run * k - 0.01, { cast: false }));
  }
  const a = new THREE.Vector3(st.x0 + 0.08, st.landingY - 0.15, st.zLanding);
  const b = new THREE.Vector3(st.x0 + 0.08, top - 0.15, st.z0);
  g.add(cylinderBetween(a, b, 0.05, M.frame, 4));
  // 가운데 난간 (스틸 핸드레일)
  const rail = (p, q) => g.add(cylinderBetween(p, q, 0.022, M.steel, 8));
  const hr = 0.95;
  rail(new THREE.Vector3(xMid, hr, st.z0 + 0.2), new THREE.Vector3(xMid, st.landingY + hr, st.zLanding));
  rail(new THREE.Vector3(xMid, st.landingY + hr, st.zLanding), new THREE.Vector3(xMid, top + hr, st.z0 + 0.1));
  for (let k = 0; k <= 4; k++) {
    const z = st.z0 + 0.2 + ((st.zLanding - st.z0 - 0.2) * k) / 4;
    const y1 = ((z - st.z0) / (st.zLanding - st.z0)) * st.landingY;
    rail(new THREE.Vector3(xMid, y1, z), new THREE.Vector3(xMid, top - ((z - st.z0) / (st.zLanding - st.z0)) * (top - st.landingY) + hr, z));
  }
  // 1.5층 표지
  const sign = makeLabelMesh('1.5F', 0.5);
  sign.position.set(st.x1 - 0.02, st.landingY + 1.7, (st.zLanding + st.z1) / 2);
  sign.rotation.y = -Math.PI / 2;
  g.add(sign);
  out.obstacles['1F'].push({ x0: st.x0 - 0.05, x1: st.x1, z0: st.z0 - 0.05, z1: st.z1 + 0.05 });

  // 2층 개구부 난간 (유리 + 스틸)
  const g2 = floorGroups['2F'];
  const y2 = top;
  const ox = st.x0 - 0.1;
  const glassRail = (x0, z0, x1, z1) => {
    const len = Math.hypot(x1 - x0, z1 - z0);
    const p = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.9), M.glass);
    p.position.set((x0 + x1) / 2, y2 + 0.5, (z0 + z1) / 2);
    p.rotation.y = Math.atan2(-(z1 - z0), x1 - x0);
    g2.add(p);
    g2.add(cylinderBetween(new THREE.Vector3(x0, y2 + 1.0, z0), new THREE.Vector3(x1, y2 + 1.0, z1), 0.025, M.steel, 8));
    for (let k = 0; k <= Math.ceil(len / 1.2); k++) {
      const t = k / Math.ceil(len / 1.2);
      const x = x0 + (x1 - x0) * t, z = z0 + (z1 - z0) * t;
      g2.add(cylinderBetween(new THREE.Vector3(x, y2, z), new THREE.Vector3(x, y2 + 1.0, z), 0.02, M.steel, 6));
    }
  };
  glassRail(ox, st.z0 + 0.9, ox, st.z1);
  glassRail(ox, st.z1, st.x1, st.z1);
  glassRail((st.x0 + st.x1) / 2, st.z0, st.x1, st.z0);
}

function buildMats(gym, floorGroups, ctx, out) {
  const H = gym.matHeight;
  const floorsById = Object.fromEntries(gym.building.floors.map((f) => [f.id, f]));
  out.matRects = { '1F': [], '2F': [] };
  for (const m of gym.mats) {
    const w = m.x1 - m.x0, d = m.z1 - m.z0;
    const geo = new RoundedBoxGeometry(w, H, d, 3, 0.06);
    const mat = ctx.materials.mat.clone();
    mat.map = texRepeat(ctx.tex.mat.map, w / MAT_TILE, d / MAT_TILE);
    mat.bumpMap = texRepeat(ctx.tex.mat.bump, w / MAT_TILE, d / MAT_TILE);
    const mesh = new THREE.Mesh(geo, mat);
    const y0 = floorsById[m.floor].y;
    mesh.position.set(m.x0 + w / 2, y0 + H / 2, m.z0 + d / 2);
    mesh.receiveShadow = true;
    mesh.castShadow = true;
    mesh.userData.kind = 'mat';
    floorGroups[m.floor].add(mesh);
    (out.matRects[m.floor] ??= []).push(m);
  }
}

function buildOutside(gym, ctx) {
  const { width: W, depth: D } = gym.building;
  const M = ctx.materials;
  const scene = ctx.scene;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(400, 400), M.asphalt);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set(W / 2, -0.03, D / 2);
  ground.receiveShadow = true;
  scene.add(ground);
  const walk = new THREE.Mesh(new THREE.PlaneGeometry(W + 8, 3.5), M.sidewalk);
  walk.rotation.x = -Math.PI / 2;
  walk.position.set(W / 2, -0.015, -1.75);
  walk.receiveShadow = true;
  scene.add(walk);
  // 건물 외곽 테두리 (밖에서 볼 때 건물 윤곽이 보이도록)
  const top = gym.building.floors.at(-1);
  const roofY = top.y + top.height;
  const edges = new THREE.LineSegments(
    new THREE.EdgesGeometry(new THREE.BoxGeometry(W, roofY, D)),
    new THREE.LineBasicMaterial({ color: 0x8a8f96, transparent: true, opacity: 0.5 }),
  );
  edges.position.set(W / 2, roofY / 2, D / 2);
  scene.add(edges);
  ctx.outlines = edges;

  // 하늘 + 원경 (창밖 풍경)
  const sky = new THREE.Mesh(
    new THREE.CylinderGeometry(260, 260, 200, 64, 1, true),
    new THREE.MeshBasicMaterial({ map: ctx.tex.sky, side: THREE.BackSide, fog: false, depthWrite: false }),
  );
  sky.position.set(W / 2, 62, D / 2);
  sky.renderOrder = -1;
  scene.add(sky);
}

// 캔버스 텍스트 라벨
export function makeLabelMesh(text, height = 0.4, { color = '#ffffff', bg = 'rgba(20,22,26,0.85)' } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const fs = 96;
  ctx.font = `700 ${fs}px Pretendard, "Noto Sans KR", system-ui, sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width + fs * 0.8);
  c.width = w;
  c.height = Math.ceil(fs * 1.5);
  const k = c.getContext('2d');
  k.fillStyle = bg;
  k.beginPath();
  k.roundRect(0, 0, c.width, c.height, 24);
  k.fill();
  k.font = `700 ${fs}px Pretendard, "Noto Sans KR", system-ui, sans-serif`;
  k.fillStyle = color;
  k.textBaseline = 'middle';
  k.textAlign = 'center';
  k.fillText(text, c.width / 2, c.height / 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry((height * c.width) / c.height, height),
    new THREE.MeshBasicMaterial({ map: t, transparent: true, toneMapped: false }),
  );
  return mesh;
}

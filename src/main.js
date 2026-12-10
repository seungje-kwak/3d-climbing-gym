import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { RectAreaLightUniformsLib } from 'three/addons/lights/RectAreaLightUniformsLib.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';

import { gym } from './data/gym.js';
import * as T from './build/textures.js';
import { buildBuilding } from './build/building.js';
import { buildEquipment } from './build/equipment.js';
import { buildClimbing } from './build/gymBuilder.js';
import { applyChalk } from './build/holds.js';
import { WalkController } from './controls.js';
import { initUI } from './ui.js';

const params = new URLSearchParams(location.search);
const isTouch = matchMedia('(pointer: coarse)').matches;
let quality = params.get('quality') || (isTouch ? 'low' : 'high');

// ── 렌더러
const canvas = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 2 : 1));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
renderer.toneMapping = THREE.NeutralToneMapping;
renderer.toneMappingExposure = 1.0;
RectAreaLightUniformsLib.init();

const scene = new THREE.Scene();
scene.background = new THREE.Color('#cdd7de');
const pmrem = new THREE.PMREMGenerator(renderer);
scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
scene.environmentIntensity = 0.95;

const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.05, 1000);

// ── 텍스처 · 재질
const aniso = renderer.capabilities.getMaxAnisotropy();
const tex = {
  wall: T.wallTextures(aniso),
  mat: T.matTextures(aniso),
  concrete: T.concreteTextures(aniso),
  rubber: T.rubberTextures(aniso),
  plywood: T.plywoodTexture(aniso),
  plaster: T.plasterTexture(aniso),
  holdBump: T.holdBumpTexture(aniso),
  sky: T.skyBandTexture(),
};
const std = (o) => new THREE.MeshStandardMaterial(o);
const materials = {
  concrete: std({ color: 0xffffff, roughness: 0.5, metalness: 0 }),
  ceiling: std({ color: 0x2b2d31, roughness: 0.95 }),
  plaster: std({ color: 0xffffff, roughness: 0.95 }),
  glass: new THREE.MeshPhysicalMaterial({
    color: 0xd6e6ee, roughness: 0.03, metalness: 0, transparent: true, opacity: 0.14,
    depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.6,
  }),
  frame: std({ color: 0x2a2c30, roughness: 0.45, metalness: 0.6 }),
  steel: std({ color: 0xc9ccd1, roughness: 0.28, metalness: 1 }),
  lightHousing: std({ color: 0xe2e2e2, roughness: 0.4, metalness: 0.4 }),
  ledEmissive: new THREE.MeshBasicMaterial({ color: new THREE.Color(1.6, 1.55, 1.45) }),
  duct: std({ color: 0xb9bdc3, roughness: 0.35, metalness: 0.9 }),
  stair: std({ color: 0x45484d, roughness: 0.75 }),
  stairRiser: std({ color: 0x2e3034, roughness: 0.8 }),
  mat: std({ color: new THREE.Color(gym.matColor), roughness: 0.82, bumpScale: 0.6 }),
  asphalt: std({ color: 0x55585d, roughness: 0.95 }),
  sidewalk: std({ color: 0xa3a6a2, roughness: 0.9 }),
  hold: std({ color: 0xffffff, roughness: 0.62, metalness: 0, bumpMap: tex.holdBump, bumpScale: 0.9 }),
  tape: std({ color: 0xffffff, roughness: 0.45, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  wallEdge: std({ color: 0xffffff, map: tex.plywood, roughness: 0.8 }),
  volumeWood: std({ color: 0xffffff, map: tex.plywood, roughness: 0.7, flatShading: true }),
  rubber: std({ color: 0xffffff, roughness: 0.92 }),
  rackSteel: std({ color: 0x1e1f22, roughness: 0.42, metalness: 0.7 }),
  rubberPlate: std({ color: 0x161616, roughness: 0.8 }),
  leather: std({ color: 0x141414, roughness: 0.5 }),
  plywood: std({ color: 0xffffff, map: tex.plywood, roughness: 0.7 }),
  plywoodDark: std({ color: 0xa07c55, map: tex.plywood, roughness: 0.65 }),
  groove: std({ color: 0x4a3420, roughness: 0.9 }),
  rope: std({ color: 0x303030, roughness: 0.9 }),
  counterTop: std({ color: 0xf2f2f0, roughness: 0.35 }),
  screen: std({ color: 0x0f1114, roughness: 0.2, metalness: 0.3 }),
  chalkBin: std({ color: 0xf5f5f5, roughness: 0.95 }),
  lockerBody: std({ color: 0x4c5259, roughness: 0.5, metalness: 0.4 }),
  lockerDoor: std({ color: 0x3e7f8f, roughness: 0.45, metalness: 0.3 }),
  pot: std({ color: 0xd8d2c8, roughness: 0.8 }),
};
materials.glass.userData.noAO = true;
applyChalk(materials.hold);

// ── 층 그룹
const floorGroups = {};
for (const f of gym.building.floors) {
  const g = new THREE.Group();
  g.name = f.id;
  floorGroups[f.id] = g;
  scene.add(g);
}
const ctx = { scene, tex, materials, rectIntensity: 3.2 };
const bld = buildBuilding(gym, floorGroups, ctx);
buildEquipment(gym, floorGroups, ctx, bld.obstacles);
const built = buildClimbing(gym, floorGroups, ctx, bld.obstacles);

// 반사 유리 / 하늘 / 라벨 등은 AO 계산에서 제외
scene.traverse((o) => {
  if (o.material && (o.material === materials.glass || o.material.isMeshBasicMaterial)) o.userData.noAO = true;
  if (o.isMesh) o.userData.cast = o.castShadow;
});

// ── 조명
// 바닥/매트에서 튀는 반사광을 흉내 내는 반구광
const hemi = new THREE.HemisphereLight(0xffffff, 0xb8b2a8, 0.85);
scene.add(hemi);
const { width: W, depth: D } = gym.building;
const sun = new THREE.DirectionalLight(0xfff5ea, 1.0);
sun.position.set(W / 2 - 3, 24, D / 2 - 14);
sun.target.position.set(W / 2, 0, D / 2);
sun.castShadow = true;
Object.assign(sun.shadow.camera, { left: -15, right: 15, top: 15, bottom: -15, near: 1, far: 60 });
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.02;
sun.shadow.radius = 3;
scene.add(sun, sun.target);
// 벽 조명(월워셔): 각 벽 앞 천장 쪽에서 벽면을 비스듬히 비추는 면광원
for (const w of built.walls) {
  const f = gym.building.floors.find((x) => x.id === w.def.floor);
  const first = w.sections[0].frame;
  const total = w.sections.reduce((n, s) => n + s.frame.width, 0);
  const maxOut = Math.max(...w.sections.map((s) => s.maxOut));
  const c = first.origin.clone().addScaledVector(first.dir, total / 2);
  const pos = c.clone().addScaledVector(first.normal, maxOut + 2.4);
  pos.y = f.y + f.height - 0.45;
  const look = c.clone().addScaledVector(first.normal, maxOut * 0.5);
  look.y = f.y + 1.6;
  const rl = new THREE.RectAreaLight(0xfff3e4, 4.0, total, 0.35);
  rl.position.copy(pos);
  rl.lookAt(look);
  floorGroups[w.def.floor].add(rl);
}

const setShadowRes = (n) => {
  sun.shadow.mapSize.set(n, n);
  if (sun.shadow.map) {
    sun.shadow.map.dispose();
    sun.shadow.map = null;
  }
};

// ── 후처리 (GTAO: 홀드와 벽 사이 접촉 그림자)
const composer = new EffectComposer(
  renderer,
  new THREE.WebGLRenderTarget(innerWidth, innerHeight, { type: THREE.HalfFloatType, samples: 4 }),
);
composer.addPass(new RenderPass(scene, camera));
const gtao = new GTAOPass(scene, camera, innerWidth, innerHeight);
gtao.updateGtaoMaterial({ radius: 0.35, distanceExponent: 1.2, thickness: 1.5, scale: 1.1, samples: 16, distanceFallOff: 1, screenSpaceRadius: false });
gtao.updatePdMaterial({ lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 6, rings: 2, samples: 16 });
gtao.blendIntensity = 0.9;
const origOverride = gtao._overrideVisibility.bind(gtao);
gtao._overrideVisibility = function () {
  origOverride();
  this.scene.traverse((o) => {
    if (o.userData.noAO && o.visible) {
      o.visible = false;
      this._visibilityCache.push(o);
    }
  });
};
composer.addPass(gtao);
composer.addPass(new OutputPass());

function applyQuality() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, quality === 'high' ? 2 : 1));
  renderer.setSize(innerWidth, innerHeight);
  composer.setPixelRatio(renderer.getPixelRatio());
  composer.setSize(innerWidth, innerHeight);
  setShadowRes(quality === 'high' ? 4096 : 2048);
  sun.shadow.radius = quality === 'high' ? 3 : 1;
}

// ── 카메라 조작
const orbit = new OrbitControls(camera, renderer.domElement);
orbit.enableDamping = true;
orbit.dampingFactor = 0.08;
orbit.maxPolarAngle = Math.PI / 2 - 0.03;
orbit.minDistance = 1.2;
orbit.maxDistance = 70;
orbit.screenSpacePanning = true;
const walk = new WalkController(camera, renderer.domElement);

const fly = { active: false };
function flyTo(pos, target, dur = 0.9) {
  fly.active = true;
  fly.t = 0;
  fly.dur = dur;
  fly.p0 = camera.position.clone();
  fly.t0 = orbit.target.clone();
  fly.p1 = pos.clone();
  fly.t1 = target.clone();
}

// ── 보기 상태
const state = { floor: '1F', mode: 'orbit', explode: 0, explodeTarget: 0, selected: null, filter: null };
const EXPLODE = 5.5;
const floorY = (id) => gym.building.floors.find((f) => f.id === id).y;

function setShadowCasting(group, on) {
  group.traverse((o) => {
    if (o.isMesh) o.castShadow = on && o.userData.cast;
  });
}

function applyVisibility() {
  const g1 = floorGroups['1F'], g2 = floorGroups['2F'];
  const walking = state.mode === 'walk';
  g2.visible = state.floor !== '1F' || walking;
  if (walking && state.floor === '1F') g2.visible = false;
  bld.ceilings['1F'].visible = walking && state.floor === '1F';
  bld.roof.visible = walking && state.floor === '2F';
  g1.visible = true;
  ctx.outlines.visible = !walking;
  for (const f of bld.fixtureMeshes) f.visible = walking;
  setShadowCasting(g2, state.floor === '2F');
  state.explodeTarget = state.floor === 'all' && !walking ? EXPLODE : 0;
}

function overviewFor(floor) {
  const y = floor === '2F' ? floorY('2F') : 0;
  const v = floor === 'all'
    ? { pos: new THREE.Vector3(W / 2 - 13, 21, -16), target: new THREE.Vector3(W / 2, 4.5, D / 2) }
    : { pos: new THREE.Vector3(W / 2 - 9, y + 15, -11), target: new THREE.Vector3(W / 2, y + 1.2, D / 2 + 0.5) };
  // 세로 화면(모바일)에서는 건물이 잘리지 않게 더 멀리서 본다
  if (camera.aspect < 1.2) {
    const k = 1 + (1.2 - camera.aspect) * 1.1;
    v.pos.sub(v.target).multiplyScalar(k).add(v.target);
  }
  return v;
}

function setFloor(id, { animate = true } = {}) {
  state.floor = id;
  ui?.setFloor(id);
  if (state.mode === 'walk') {
    enterWalk();
    return;
  }
  applyVisibility();
  const v = overviewFor(id);
  if (animate) flyTo(v.pos, v.target);
  else {
    camera.position.copy(v.pos);
    orbit.target.copy(v.target);
  }
}

const SPAWN = {
  '1F': { x: 2.4, z: 1.0, yaw: Math.PI },
  '2F': { x: 10.5, z: 3.0, yaw: Math.PI },
};
function enterWalk() {
  if (isTouch) return;
  const fid = state.floor === '2F' ? '2F' : '1F';
  if (state.floor === 'all') {
    state.floor = '1F';
    ui.setFloor('1F');
  }
  state.mode = 'walk';
  ui.setMode('walk');
  document.getElementById('panel').classList.add('collapsed');
  applyVisibility();
  floorGroups['2F'].position.y = 0;
  state.explode = 0;
  orbit.enabled = false;
  fly.active = false;
  walk.enter(
    {
      id: fid,
      y: floorY(fid),
      obstacles: bld.obstacles[fid],
      mats: bld.matRects[fid],
      matHeight: gym.matHeight,
      bounds: { x0: 0, x1: W, z0: 0, z1: D },
    },
    SPAWN[fid],
  );
}
function exitWalk() {
  walk.exit();
  state.mode = 'orbit';
  ui.setMode('orbit');
  orbit.enabled = true;
  applyVisibility();
  // 걷던 위치 근처를 내려다보는 시점으로
  const p = camera.position.clone();
  const dir = new THREE.Vector3();
  camera.getWorldDirection(dir);
  dir.y = 0;
  dir.normalize();
  orbit.target.copy(p).addScaledVector(dir, 3);
  orbit.target.y = p.y - 1;
  flyTo(p.clone().addScaledVector(dir, -4).add(new THREE.Vector3(0, 3, 0)), orbit.target.clone(), 0.6);
}
walk.plc.addEventListener('unlock', () => {
  if (state.mode === 'walk') ui.setPaused(true);
});
walk.plc.addEventListener('lock', () => ui.setPaused(false));

// ── 선택 · 강조
const DIM = new THREE.Color(0x8a8a8a);
const tmpC = new THREE.Color();
function applyHighlight() {
  const touched = new Set();
  for (const p of built.problems) {
    const filteredOut = state.filter && !state.filter.has(p.gradeKey);
    const dim = filteredOut || (state.selected && state.selected !== p);
    for (const inst of p.instances || []) {
      tmpC.copy(inst.base);
      if (dim) tmpC.lerp(DIM, filteredOut ? 0.85 : 0.7).multiplyScalar(filteredOut ? 0.35 : 0.55);
      inst.mesh.setColorAt(inst.index, tmpC);
      touched.add(inst.mesh);
    }
  }
  for (const m of touched) m.instanceColor.needsUpdate = true;
}

function worldOf(p, floor) {
  return floorGroups[floor].localToWorld(p.clone());
}

function selectProblem(p, { fly: doFly = false } = {}) {
  state.selected = p;
  ui.setSelected(p);
  applyHighlight();
  if (p && doFly && state.mode === 'orbit') {
    if (state.floor === '1F' && p.floor === '2F') setFloor('2F', { animate: false });
    if (state.floor === '2F' && p.floor === '1F') setFloor('1F', { animate: false });
    floorGroups['2F'].position.y = state.explode = state.explodeTarget;
    floorGroups['2F'].updateMatrixWorld(true);
    const c = worldOf(p.center, p.floor);
    const n = p.viewNormal;
    const dist = 4.6 + (p.angle > 30 ? 1.4 : 0) + (p.angle > 60 ? 1.0 : 0);
    const pos = c.clone().addScaledVector(n, dist);
    pos.y = Math.max(c.y + 0.3, worldOf(new THREE.Vector3(0, floorY(p.floor) + 2.0, 0), p.floor).y);
    flyTo(pos, c);
  }
}

function flyToSection(s, w) {
  if (state.mode !== 'orbit') return;
  const fid = w.def.floor;
  if (state.floor !== fid && state.floor !== 'all') setFloor(fid, { animate: false });
  floorGroups['2F'].position.y = state.explode = state.explodeTarget;
  floorGroups['2F'].updateMatrixWorld(true);
  const c = worldOf(s.center, fid);
  const pos = c.clone().addScaledVector(s.viewNormal, 5.2 + s.maxOut * 0.6);
  pos.y = c.y + 0.6;
  flyTo(pos, c);
}

// ── UI 연결
let ui = null;
ui = initUI({
  gym,
  built,
  handlers: {
    onSelectProblem: selectProblem,
    onFlySection: flyToSection,
    onFilter: (set) => {
      state.filter = set;
      applyHighlight();
    },
    onFloor: (id) => setFloor(id),
    onMode: (m) => (m === 'walk' ? enterWalk() : state.mode === 'walk' && exitWalk()),
    onQuality: () => {
      quality = quality === 'high' ? 'low' : 'high';
      ui.setQuality(quality);
      applyQuality();
    },
    onResumeWalk: () => walk.lock(),
  },
});
ui.setQuality(quality);

// ── 포인터: 호버 툴팁 · 클릭 선택
const ray = new THREE.Raycaster();
const wallSurfaces = [];
scene.traverse((o) => {
  if (o.isMesh && o.userData.kind === 'wallSurface') wallSurfaces.push(o);
});
const ndc = new THREE.Vector2();
function pickProblem(clientX, clientY, center = false) {
  if (center) ndc.set(0, 0);
  else ndc.set((clientX / innerWidth) * 2 - 1, -(clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const targets = built.holdMeshes.filter((m) => m.parent.visible);
  const blockers = wallSurfaces.filter((o) => o.parent.visible && o.parent.parent.visible);
  const hits = ray.intersectObjects([...targets, ...blockers], false);
  const h = hits[0];
  if (!h || h.object.userData.kind === 'wallSurface' || h.instanceId == null) return null;
  return h.object.userData.refs[h.instanceId] || null;
}
let down = null;
renderer.domElement.addEventListener('pointerdown', (e) => {
  down = { x: e.clientX, y: e.clientY };
});
renderer.domElement.addEventListener('pointerup', (e) => {
  if (state.mode === 'walk') {
    if (walk.locked) {
      const p = pickProblem(0, 0, true);
      selectProblem(p);
    }
    return;
  }
  if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) return;
  selectProblem(pickProblem(e.clientX, e.clientY));
});
let hoverPending = false;
renderer.domElement.addEventListener('pointermove', (e) => {
  if (state.mode !== 'orbit' || isTouch || e.buttons) {
    ui.tooltip(null);
    return;
  }
  if (hoverPending) return;
  hoverPending = true;
  requestAnimationFrame(() => {
    hoverPending = false;
    const p = pickProblem(e.clientX, e.clientY);
    ui.tooltip(p, e.clientX, e.clientY);
    renderer.domElement.style.cursor = p ? 'pointer' : '';
  });
});
renderer.domElement.addEventListener('pointerleave', () => ui.tooltip(null));
addEventListener('keydown', (e) => {
  if (e.code === 'Escape' && state.mode === 'orbit' && state.selected) selectProblem(null);
});

// ── 실측 스캔(GLB) 불러오기 (gym.scans)
if (gym.scans.length) {
  const loader = new GLTFLoader();
  for (const s of gym.scans) {
    loader.load(
      s.url,
      (gltf) => {
        const o = gltf.scene;
        o.position.fromArray(s.position || [0, 0, 0]);
        o.rotation.y = ((s.rotationY || 0) * Math.PI) / 180;
        o.scale.setScalar(s.scale || 1);
        o.traverse((m) => {
          if (m.isMesh) {
            m.castShadow = m.receiveShadow = true;
            m.userData.cast = true;
          }
        });
        floorGroups[s.floor].add(o);
      },
      undefined,
      (err) => console.warn('스캔 모델을 불러오지 못했습니다:', s.url, err),
    );
  }
}

// ── 리사이즈 · 루프
addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

applyQuality();
setFloor(params.get('floor') || '1F', { animate: false });
if (params.get('problem')) {
  const p = built.problems.find((x) => x.id === params.get('problem'));
  if (p) selectProblem(p, { fly: true });
}

const timer = new THREE.Timer();
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
let frames = 0;
renderer.setAnimationLoop((time) => {
  timer.update(time);
  const raw = timer.getDelta();
  const dt = Math.min(raw, 0.05);
  const animDt = Math.min(raw, 0.25); // 저사양에서도 카메라 이동이 제때 끝나도록
  // 2층 분해 보기 애니메이션
  if (Math.abs(state.explode - state.explodeTarget) > 1e-3) {
    state.explode += (state.explodeTarget - state.explode) * Math.min(1, animDt * 6);
    floorGroups['2F'].position.y = state.explode;
  }
  if (fly.active) {
    fly.t += animDt / fly.dur;
    const k = ease(Math.min(1, fly.t));
    camera.position.lerpVectors(fly.p0, fly.p1, k);
    orbit.target.lerpVectors(fly.t0, fly.t1, k);
    if (fly.t >= 1) fly.active = false;
  }
  if (state.mode === 'orbit') orbit.update();
  walk.update(dt);
  if (quality === 'high') composer.render(dt);
  else renderer.render(scene, camera);
  if (++frames === 2) ui.hideLoading();
});

// 디버그/자동화용
window.__gym = { THREE, scene, camera, orbit, state, built, setFloor, selectProblem, renderer, enterWalk, exitWalk };

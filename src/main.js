// 진입점: 렌더러, 장면 조립, 렌더 온디맨드, 뷰 전환 연결
import * as THREE from 'three';
import { colors, vertices, sections as sectionData, orientTarget, stage, cameras } from './data/walls.js';
import { createMaterials } from './scene/materials.js';
import { resolveVertices, buildFacets } from './scene/facets.js';
import { stageSpan, buildStage, buildBackdrop, buildLights } from './scene/stage.js';
import { createViews } from './views.js';
import { initUI, viewFromHash } from './ui.js';

const canvas = document.getElementById('scene');
const isTouch = matchMedia('(pointer: coarse)').matches;

// ── 렌더러: 그림자·후처리 없음, 픽셀 비율 상한 (데스크톱 2, 터치 1.5)
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
renderer.shadowMap.enabled = false;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#141414');
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

// ── 장면 조립
const materials = createMaterials(colors);
materials.textures.plywood.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
renderer.localClippingEnabled = true; // 섹션 보기에서 이웃 벽을 여유 폭까지만 자름
const verts = resolveVertices(vertices);
const target = new THREE.Vector3(...orientTarget);
const span = stageSpan(sectionData);
const overviewPoints = [];
const { floor: fl, roof: rf } = stage;

// 섹션이 차지하는 x 범위: 벽 면 정점 + 그 섹션 몫의 바닥·지붕
const extentOf = (data) => {
  const xs = [...data.facets.flatMap((f) => f.v.map((id) => verts[id].x)), ...data.floor, ...data.roof];
  return [Math.min(...xs), Math.max(...xs)];
};
const extents = sectionData.map(extentOf);
const whole = [Math.min(...extents.map((e) => e[0])), Math.max(...extents.map((e) => e[1]))];

const sections = sectionData.map((data, i) => {
  const group = new THREE.Group();
  group.name = data.id;
  group.add(buildFacets(data, verts, materials, target));
  scene.add(group);

  // 섹션 보기 범위: 섹션 좌우로 sideRoom만큼 이웃 벽·바닥·지붕을 더 보여 줌 (구조물 끝 쪽은 제한 없음)
  const extent = extents[i];
  const room = cameras.section.sideRoom;
  const range = [
    extent[0] - room <= whole[0] ? -Infinity : extent[0] - room,
    extent[1] + room >= whole[1] ? Infinity : extent[1] + room,
  ];
  const sectionStage = buildStage(`${data.id}-stage`, range, span, stage, materials);
  sectionStage.visible = false;
  scene.add(sectionStage);

  // 섹션 보기 카메라 맞춤용 박스: 벽 면 + 그 섹션 몫의 바닥·지붕 + 여유 폭의 절반
  // (세로로 긴 휴대폰 화면에서도 이웃 공간이 양옆에 조금 보이고, 나머지 절반은 돌려 보면 나옴)
  const fitBox = new THREE.Box3().setFromObject(group);
  fitBox.expandByPoint(new THREE.Vector3(data.floor[0], fl.y0, fl.z0)).expandByPoint(new THREE.Vector3(data.floor[1], fl.y1, fl.z1));
  fitBox.expandByPoint(new THREE.Vector3(data.roof[0], rf.y0, rf.z0)).expandByPoint(new THREE.Vector3(data.roof[1], rf.y1, rf.z1));
  if (Number.isFinite(range[0])) fitBox.min.x -= room / 2;
  if (Number.isFinite(range[1])) fitBox.max.x += room / 2;

  // 전체 보기 맞춤용: 벽 면 정점 + 바닥·지붕 앞 모서리
  overviewPoints.push(...data.facets.flatMap((f) => f.v.map((id) => verts[id])));
  for (const x of data.floor) overviewPoints.push(new THREE.Vector3(x, fl.y0, fl.z1));
  for (const x of data.roof) overviewPoints.push(new THREE.Vector3(x, rf.y1, rf.z1), new THREE.Vector3(x, rf.y0, rf.z1));

  return { ...data, group, sectionStage, fitBox, extent, range, targetZ: 0.5 };
});
const overviewStage = buildStage('overview-stage', [-Infinity, Infinity], span, stage, materials);
scene.add(overviewStage);
scene.add(buildBackdrop(stage, materials));
scene.add(buildLights());

// ── 렌더 온디맨드: 요청이 있을 때만 다음 프레임에 한 번 그림
let renderPending = false;
function requestRender() {
  if (renderPending) return;
  renderPending = true;
  requestAnimationFrame(() => {
    renderPending = false;
    if (views.controls.enabled) views.controls.update(); // 감속 중이면 change 이벤트로 다음 프레임을 다시 요청
    renderer.render(scene, camera);
    if (import.meta.env.DEV) window.__renderCount = (window.__renderCount ?? 0) + 1;
  });
}

const views = createViews({ camera, canvas, sections, overviewStage, overviewPoints, clip: materials.clip, config: cameras, onChange: requestRender });
const ui = initUI({
  sections,
  onReset: () => {
    views.reset();
    requestRender();
  },
});

function refreshOverlay() {
  ui.update(views.current);
  ui.placeLabels(views.labelRects());
}

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h);
  views.resize(w, h);
  refreshOverlay();
  requestRender();
}

// ── 뷰 전환: 0.2초 페이드 (0.1초 어두워짐 → 전환 → 0.1초 밝아짐), 카메라 비행 애니메이션 없음
let switchToken = 0;
function showView(id, animate) {
  const token = ++switchToken;
  const run = () => {
    if (token !== switchToken) return;
    views.set(id);
    refreshOverlay();
    requestRender();
    document.body.classList.remove('fading');
  };
  if (!animate) return run();
  document.body.classList.add('fading');
  setTimeout(run, 100);
}

addEventListener('resize', resize);
addEventListener('hashchange', () => {
  const id = viewFromHash();
  if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`); // 모르는 해시 → #overview
  showView(id, true);
});
canvas.addEventListener('dblclick', () => {
  views.reset();
  requestRender();
});

// 첫 화면: 해시가 없거나 모르는 값이면 #overview
const initial = viewFromHash();
if (location.hash !== `#${initial}`) history.replaceState(null, '', `#${initial}`);
views.resize(innerWidth, innerHeight);
renderer.setSize(innerWidth, innerHeight);
showView(initial, false);
document.getElementById('loading')?.remove();

if (import.meta.env.DEV) window.__app = { renderer, scene, camera, views, requestRender, THREE };

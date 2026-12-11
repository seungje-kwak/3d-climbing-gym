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
materials.textures.panel.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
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

  // 섹션 보기 기본 화면에 담을 점들 (view.frame: 왼쪽·오른쪽 끝 x, 없으면 구조물 끝까지)
  //  - fitPoints (가로·세로): frame 안에 있는 그 섹션의 벽 면 정점 + frame 경계선의 뒤 벽 위·아래 점
  //  - fitPointsY (세로만): frame 양 끝과 가운데의 지붕 앞 윗모서리, 바닥 매트 앞 아랫모서리
  const { left = -Infinity, right = Infinity } = data.view.frame ?? {};
  const facetPoints = [...new Set(data.facets.flatMap((f) => f.v))].map((id) => verts[id]);
  const wallTop = Math.max(...facetPoints.map((p) => p.y));
  const fitPoints = facetPoints.filter((p) => p.x >= left - 1e-6 && p.x <= right + 1e-6).map((p) => p.clone());
  for (const x of [left, right]) {
    if (Number.isFinite(x)) fitPoints.push(new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, wallTop, 1.2)); // 뒤 벽 윗모서리 z ≈ 0.9~1.5
  }
  const xs = fitPoints.map((p) => p.x);
  const [xMin, xMax] = [Math.min(...xs), Math.max(...xs)];
  const centerX = (xMin + xMax) / 2;
  const clampTo = ([a, b], x) => Math.min(b, Math.max(a, x));
  const fitPointsY = [xMin, centerX, xMax].flatMap((x) => [
    new THREE.Vector3(clampTo(span.roof, x), rf.y1, rf.z1),
    new THREE.Vector3(clampTo(span.floor, x), fl.y0, fl.z1),
  ]);

  // 전체 보기 맞춤용: 벽 면 정점 + 바닥·지붕 앞 모서리
  overviewPoints.push(...data.facets.flatMap((f) => f.v.map((id) => verts[id])));
  for (const x of data.floor) overviewPoints.push(new THREE.Vector3(x, fl.y0, fl.z1));
  for (const x of data.roof) overviewPoints.push(new THREE.Vector3(x, rf.y1, rf.z1), new THREE.Vector3(x, rf.y0, rf.z1));

  return { ...data, group, sectionStage, fitPoints, fitPointsY, centerX, extent, range, targetZ: 0.5 };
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

const views = createViews({
  camera,
  canvas,
  sections,
  overviewStage,
  overviewPoints,
  clip: materials.clip,
  getInsets: () => ui.insets(), // 섹션 보기 카메라가 위·아래 UI를 피해 벽을 맞추도록
  config: cameras,
  onChange: requestRender,
});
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
    ui.update(id); // UI를 먼저 바꿔야 섹션 보기 카메라가 그 UI 높이를 피해서 맞춤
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

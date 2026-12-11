// 진입점: 렌더러, 장면 조립, 렌더 온디맨드, 뷰 전환 연결
import * as THREE from 'three';
import { colors, vertices, sections as sectionData, orientTarget, stage, cameras } from './data/walls.js';
import { createMaterials } from './scene/materials.js';
import { resolveVertices, buildFacets } from './scene/facets.js';
import { buildSectionStage, buildOverviewStage, buildBackdrop, buildLights } from './scene/stage.js';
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
const verts = resolveVertices(vertices);
const target = new THREE.Vector3(...orientTarget);
const overviewPoints = [];

const sections = sectionData.map((data) => {
  const group = new THREE.Group();
  group.name = data.id;
  group.add(buildFacets(data, verts, materials, target));
  const sectionStage = buildSectionStage(data, stage, materials);
  group.add(sectionStage);
  scene.add(group);

  // 섹션 보기 카메라 맞춤용 박스: 벽 면 + 그 섹션의 바닥·지붕 (무대 한 칸이 통째로 보이게)
  const fitBox = new THREE.Box3().setFromObject(group);
  overviewPoints.push(...data.facets.flatMap((f) => f.v.map((id) => verts[id])));

  // 전체 보기 맞춤용: 바닥·지붕 앞 모서리
  const { floor: fl, roof: rf } = stage;
  for (const x of data.floor) overviewPoints.push(new THREE.Vector3(x, fl.y0, fl.z1));
  for (const x of data.roof) overviewPoints.push(new THREE.Vector3(x, rf.y1, rf.z1), new THREE.Vector3(x, rf.y0, rf.z1));

  return { ...data, group, sectionStage, fitBox, targetZ: 0.5 };
});
const overviewStage = buildOverviewStage(sectionData, stage, materials);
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

const views = createViews({ camera, canvas, sections, overviewStage, overviewPoints, config: cameras, onChange: requestRender });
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

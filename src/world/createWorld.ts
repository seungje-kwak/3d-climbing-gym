// 3D 월드 (PRD US-002): "3D로 보기"를 눌렀을 때만 이 모듈과 three.js를 내려받음.
// 화면(React)은 아래 API로만 조작함:
//   selectProblem(id), highlightHolds(holdIds, style), clearHighlight(), setFloor(id),
//   focusSection(wallKey, secIndex), showOverview(), focusEquipment(type), setMode('browse' | 'pick'), showRoles(roles, dim),
//   on('holdClick', fn), dispose()
// 렌더는 바뀔 때만 (가만히 있으면 그리지 않음). 그림자·후처리 없음
import * as THREE from 'three';
import { colors, vertices, sections as sectionData, orientTarget, stage, cameras } from '../data/walls.js';
import { createMaterials } from './scene/materials.js';
import { resolveVertices, buildFacets } from './scene/facets.js';
import { stageSpan, buildStage, buildBackdrop, buildLights } from './scene/stage.js';
import { createViews } from './views.js';
import { buildHoldLayer, type EmphasisDim } from './holdMeshes.ts';
import { wallModel, type Facet } from '../domain/geometry.ts';
import type { HoldRole } from '../domain/holds.ts';
import type { HoldRow, ProblemRow } from '../api/types.ts';

export type WorldMode = 'browse' | 'pick';
export type HighlightStyle = 'blink' | 'stuck';
type Listener = (holdId: string) => void;

export interface WorldApi {
  selectProblem(id: string | null): void;
  highlightHolds(holdIds: string[], style?: HighlightStyle): void;
  clearHighlight(): void;
  setFloor(id: string): boolean;
  focusSection(wallKey: string, secIndex: number): void;
  showOverview(): void;
  focusEquipment(type: string): boolean;
  setMode(mode: WorldMode): void;
  /** 홀드 역할 표시 (유저 문제 만들기 pick 모드): 고른 홀드만 원래 색 + 역할 글자, 나머지는 dim 만큼 어둡게 */
  showRoles(roles: Map<string, HoldRole>, dim?: EmphasisDim): void;
  on(event: 'holdClick', fn: Listener): () => void;
  /** 화면을 가리는 UI가 바뀌었을 때 (섹션 보기 카메라가 그 사이에 벽을 담음) */
  refit(): void;
  /** 지금 보는 화면: 'overview' 또는 섹션 id */
  readonly current: string;
  /** 전체 보기 라벨 위치 (CSS px) */
  labelRects(): { id: string; left: number; top: number; width: number; height: number }[];
  onViewChange(fn: () => void): () => void;
  /** 세팅 사진을 찍은 자리에서 보기 (사진 세팅 등록 "사진과 3D 비교", US-023). null이면 원래 보기로 */
  viewFromPhoto(cam: PhotoView | null): void;
  dispose(): void;
}

/** 사진 카메라 (domain/photoAlign PhotoCamera와 같은 모양) + 사진 크기 */
export interface PhotoView {
  pos: [number, number, number];
  /** 월드 → 카메라 회전 (3×3, 행 우선). 카메라는 −z를 보고 y가 위 */
  rot: number[];
  f: number;
  width: number;
  height: number;
}

export interface WorldOptions {
  container: HTMLElement;
  holds: HoldRow[];
  problems: ProblemRow[];
  /** 위·아래 UI 높이 (CSS px) */
  getInsets?: () => { top: number; bottom: number };
}

/** WebGL을 쓸 수 있는지 (three.js를 받기 전에 확인) */
export function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    const ok = !!(c.getContext('webgl2') || c.getContext('webgl'));
    return ok;
  } catch {
    return false;
  }
}

export function createWorld({ container, holds, problems, getInsets }: WorldOptions): WorldApi {
  const canvas = document.createElement('canvas');
  canvas.className = 'world-canvas';
  canvas.setAttribute('aria-label', '암장 3D 화면');
  container.append(canvas);
  const isTouch = matchMedia('(pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, isTouch ? 1.5 : 2));
  renderer.shadowMap.enabled = false;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#141414');
  const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 400);

  const materials = createMaterials(colors);
  materials.textures.panel.anisotropy = Math.min(4, renderer.capabilities.getMaxAnisotropy());
  const verts = resolveVertices(vertices) as Record<string, THREE.Vector3>;
  const target = new THREE.Vector3(...(orientTarget as [number, number, number]));
  const span = stageSpan(sectionData);
  const overviewPoints: THREE.Vector3[] = [];
  const { floor: fl, roof: rf } = stage;

  type SectionDatum = (typeof sectionData)[number];
  const extentOf = (data: SectionDatum) => {
    const xs = [...data.facets.flatMap((f: { v: string[] }) => f.v.map((id) => verts[id].x)), ...data.floor, ...data.roof] as number[];
    return [Math.min(...xs), Math.max(...xs)];
  };
  const extents = sectionData.map(extentOf);
  const whole = [Math.min(...extents.map((e) => e[0])), Math.max(...extents.map((e) => e[1]))];

  const sections = sectionData.map((data, i) => {
    const group = new THREE.Group();
    group.name = data.id;
    group.add(buildFacets(data, verts, materials, target));
    scene.add(group);

    const extent = extents[i];
    const room = cameras.section.sideRoom;
    const range: [number, number] = [
      extent[0] - room <= whole[0] ? -Infinity : extent[0] - room,
      extent[1] + room >= whole[1] ? Infinity : extent[1] + room,
    ];
    const sectionStage = buildStage(`${data.id}-stage`, range, span, stage, materials);
    sectionStage.visible = false;
    scene.add(sectionStage);

    const { left = -Infinity, right = Infinity } = (data.view.frame ?? {}) as { left?: number; right?: number };
    const facetPoints = [...new Set(data.facets.flatMap((f: { v: string[] }) => f.v))].map((id) => verts[id as string]);
    const wallTop = Math.max(...facetPoints.map((p) => p.y));
    const fitPoints = facetPoints.filter((p) => p.x >= left - 1e-6 && p.x <= right + 1e-6).map((p) => p.clone());
    for (const x of [left, right]) {
      if (Number.isFinite(x)) fitPoints.push(new THREE.Vector3(x, 0, 0), new THREE.Vector3(x, wallTop, 1.2));
    }
    const xs = fitPoints.map((p) => p.x);
    const [xMin, xMax] = [Math.min(...xs), Math.max(...xs)];
    const centerX = (xMin + xMax) / 2;
    const clampTo = ([a, b]: number[], x: number) => Math.min(b, Math.max(a, x));
    const fitPointsY = [xMin, centerX, xMax].flatMap((x) => [
      new THREE.Vector3(clampTo(span.roof, x), rf.y1, rf.z1),
      new THREE.Vector3(clampTo(span.floor, x), fl.y0, fl.z1),
    ]);

    overviewPoints.push(...data.facets.flatMap((f: { v: string[] }) => f.v.map((id) => verts[id])));
    for (const x of data.floor) overviewPoints.push(new THREE.Vector3(x, fl.y0, fl.z1));
    for (const x of data.roof) overviewPoints.push(new THREE.Vector3(x, rf.y1, rf.z1), new THREE.Vector3(x, rf.y0, rf.z1));

    return { ...data, group, sectionStage, fitPoints, fitPointsY, centerX, extent, range, targetZ: 0.5 };
  });
  const overviewStage = buildStage('overview-stage', [-Infinity, Infinity], span, stage, materials);
  scene.add(overviewStage);
  scene.add(buildBackdrop(stage, materials));
  scene.add(buildLights());

  // 홀드: 섹션 그룹에 넣어 섹션 보기에서 같이 숨김·잘림
  const facetsById = new Map<string, Facet>(wallModel().sections.flatMap((s) => s.facets.map((f) => [f.id, f] as const)));
  const layer = buildHoldLayer(holds, facetsById, materials.clipPlanes);
  scene.add(layer.group);
  const holdSection = new Map(holds.map((h) => [h.id, h.sectionId]));

  // ── 렌더 온디맨드
  let renderPending = false;
  let disposed = false;
  let pulseUntil = 0;
  function requestRender() {
    if (renderPending || disposed) return;
    renderPending = true;
    requestAnimationFrame((t) => {
      renderPending = false;
      if (disposed) return;
      if (views.controls.enabled) views.controls.update();
      if (t < pulseUntil) {
        layer.pulse((pulseUntil - t) / 1000);
        requestRender();
      } else layer.pulse(0);
      renderer.render(scene, camera);
      if (import.meta.env.DEV)
        (window as unknown as { __renderCount: number }).__renderCount =
          ((window as unknown as { __renderCount?: number }).__renderCount ?? 0) + 1;
    });
  }

  const viewListeners = new Set<() => void>();
  const views = createViews({
    camera,
    canvas,
    sections,
    overviewStage,
    overviewPoints,
    clip: materials.clip,
    getInsets,
    config: cameras,
    onChange: requestRender,
  });

  // 사진 자리에서 보기: 회전 행렬의 행이 카메라 x·y·z축. 화면 비율이 사진과 달라도 사진 테두리가 다 들어오게 화각을 맞춤
  let photoView: PhotoView | null = null;
  function applyPhotoView() {
    if (!photoView) return;
    const { pos, rot: r, f, width, height } = photoView;
    views.controls.enabled = false;
    camera.position.set(pos[0], pos[1], pos[2]);
    const basis = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(r[0], r[1], r[2]),
      new THREE.Vector3(r[3], r[4], r[5]),
      new THREE.Vector3(r[6], r[7], r[8]),
    );
    camera.quaternion.setFromRotationMatrix(basis);
    const aspect = size.w / size.h;
    const tanV = height / 2 / f;
    const tanH = width / 2 / f;
    camera.aspect = aspect;
    camera.fov = (2 * Math.atan(Math.max(tanV, tanH / aspect)) * 180) / Math.PI;
    camera.clearViewOffset();
    camera.updateProjectionMatrix();
  }

  let size = { w: 1, h: 1 };
  function resize() {
    const w = container.clientWidth || 1;
    const h = container.clientHeight || 1;
    if (w === size.w && h === size.h) return;
    size = { w, h };
    renderer.setSize(w, h);
    views.resize(w, h);
    applyPhotoView();
    for (const fn of viewListeners) fn();
    requestRender();
  }
  const ro = new ResizeObserver(resize);
  ro.observe(container);
  size = { w: 0, h: 0 };
  resize();

  function setView(id: string) {
    views.set(id);
    for (const fn of viewListeners) fn();
    requestRender();
  }
  setView('overview');

  // ── 홀드 누르기 (드래그와 구분: 6px 안에서 떼면 클릭)
  const listeners = new Set<Listener>();
  const ray = new THREE.Raycaster();
  let down: { x: number; y: number } | null = null;
  let mode: WorldMode = 'browse';
  const onDown = (e: PointerEvent) => {
    down = { x: e.clientX, y: e.clientY };
  };
  const onUp = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 6) return;
    down = null;
    const r = canvas.getBoundingClientRect();
    const ndc = new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hits = ray
      .intersectObjects(layer.pickables, false)
      .filter((h) => materials.clipPlanes.every((p: THREE.Plane) => p.distanceToPoint(h.point) >= 0));
    // 섹션 보기에서는 그 섹션이 보이는 홀드만
    for (const hit of hits) {
      if (hit.instanceId == null) continue;
      const id = layer.holdIdAt(hit.object, hit.instanceId);
      if (!id) continue;
      const sec = holdSection.get(id);
      const visible = sections.find((s) => s.id === sec)?.group.visible ?? true;
      if (!visible) continue;
      for (const fn of listeners) fn(id);
      return;
    }
  };
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  const onDbl = () => {
    if (photoView) return;
    views.reset();
    requestRender();
  };
  canvas.addEventListener('dblclick', onDbl);

  const problemById = new Map(problems.map((p) => [p.id, p]));

  const api: WorldApi = {
    selectProblem(id) {
      const p = id ? problemById.get(id) : null;
      if (!p) {
        layer.setEmphasis(null);
        requestRender();
        return;
      }
      // 유저 문제는 공식 문제보다 나머지를 더 어둡게 (US-015)
      layer.setEmphasis(new Map<string, HoldRole>(p.holds.map((h) => [h.holdId, h.role])), p.kind === 'user' ? 'user' : 'official');
      if (views.current !== p.sectionId) setView(p.sectionId);
      requestRender();
    },
    highlightHolds(holdIds, style = 'blink') {
      layer.setRings(holdIds, style === 'stuck' ? '#ff6d00' : '#ffb000');
      pulseUntil = style === 'blink' ? performance.now() + 3000 : 0;
      const sec = holdIds.map((h) => holdSection.get(h)).find(Boolean);
      if (sec && views.current !== sec) setView(sec);
      requestRender();
    },
    clearHighlight() {
      layer.setRings([]);
      layer.setEmphasis(null);
      pulseUntil = 0;
      requestRender();
    },
    setFloor(id) {
      // 지금 3D 모델은 1층 컴피 벽만 있음
      return id === '1F';
    },
    focusSection(wallKey, secIndex) {
      setView(`${wallKey}-${secIndex}`);
    },
    showOverview() {
      setView('overview');
    },
    focusEquipment() {
      // 지금 3D 모델에는 운동 장비(1층 그립·턱걸이 존)가 없음. 모델에 넣으면 여기서 카메라를 옮김
      return false;
    },
    showRoles(roles, dim = 'pick') {
      layer.setEmphasis(roles, dim);
      requestRender();
    },
    setMode(m) {
      mode = m;
      canvas.style.cursor = mode === 'pick' ? 'crosshair' : '';
    },
    on(_event, fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    refit() {
      views.resize(size.w, size.h);
      for (const fn of viewListeners) fn();
      requestRender();
    },
    get current() {
      return views.current as string;
    },
    labelRects() {
      return views.labelRects();
    },
    onViewChange(fn) {
      viewListeners.add(fn);
      return () => viewListeners.delete(fn);
    },
    viewFromPhoto(cam) {
      photoView = cam;
      if (cam) applyPhotoView();
      else setView(views.current as string);
      requestRender();
    },
    dispose() {
      disposed = true;
      ro.disconnect();
      canvas.removeEventListener('pointerdown', onDown);
      canvas.removeEventListener('pointerup', onUp);
      canvas.removeEventListener('dblclick', onDbl);
      views.controls.dispose();
      layer.dispose();
      scene.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        const mats = Array.isArray(mesh.material) ? mesh.material : mesh.material ? [mesh.material] : [];
        for (const m of mats) m.dispose();
      });
      for (const t of Object.values(materials.textures) as THREE.Texture[]) t.dispose();
      renderer.dispose();
      // 열고 닫기를 반복해도 "Too many active WebGL contexts"가 나지 않게 컨텍스트를 바로 돌려줌
      renderer.forceContextLoss();
      canvas.remove();
      listeners.clear();
      viewListeners.clear();
    },
  };
  if (import.meta.env.DEV) (window as unknown as { __world: unknown }).__world = { renderer, scene, camera, api };
  return api;
}

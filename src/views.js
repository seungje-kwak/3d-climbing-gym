// 뷰 전환: 전체 보기(고정 카메라) / 섹션 보기(선택한 컴피 + 좌우 여유 폭, 좁은 범위 회전)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DEG = Math.PI / 180;
export const VIEW_IDS = ['overview', 'comp-1', 'comp-2', 'comp-3'];

// 카메라 위치에서 본 점들이 화면(여백 포함) 안에 모두 들어오는지
function fitsInView(camera, points, margin) {
  camera.updateMatrixWorld();
  const limit = 1 - margin * 2;
  const v = new THREE.Vector3();
  for (const p of points) {
    v.copy(p).project(camera);
    if (v.z > 1 || Math.abs(v.x) > limit || Math.abs(v.y) > limit) return false;
  }
  return true;
}

function boxCorners(box) {
  const { min, max } = box;
  const out = [];
  for (const x of [min.x, max.x]) for (const y of [min.y, max.y]) for (const z of [min.z, max.z]) out.push(new THREE.Vector3(x, y, z));
  return out;
}

export function createViews({ camera, canvas, sections, overviewStage, overviewPoints, clip, config, onChange }) {
  const controls = new OrbitControls(camera, canvas);
  controls.enabled = false;
  controls.enablePan = false;
  controls.enableDamping = true;
  controls.dampingFactor = 0.12;
  controls.rotateSpeed = 0.55;
  controls.zoomSpeed = 0.8;
  controls.addEventListener('change', onChange);

  let current = null;

  // 감속(damping) 중 남은 회전·확대량을 버린다. 회전 한계에 걸린 채 멈추면 이 값이 남아 있다가
  // 다음 update()에서 카메라가 저절로 움직이므로, 초기화·뷰 전환 때 비운다.
  function clearInertia() {
    controls._sphericalDelta?.set(0, 0, 0);
    controls._panOffset?.set(0, 0, 0);
    if ('_scale' in controls) controls._scale = 1;
  }
  let size = { width: 1, height: 1 };

  // ── 전체 보기: 카메라는 고정(수평 시선), 렌즈 이동(setViewOffset)으로 구도를 맞춤
  // 수직선이 기울지 않고, 소실점이 화면 가운데보다 왼쪽에 오는 참고 이미지 구도를 그대로 재현
  function setupOverview() {
    const { width: W, height: H } = size;
    const [px, py, pz] = config.overview.position;
    const margin = config.overview.margin;
    let umin = Infinity, umax = -Infinity, vmin = Infinity, vmax = -Infinity;
    for (const p of overviewPoints) {
      const d = pz - p.z;
      const u = (p.x - px) / d;
      const v = (p.y - py) / d;
      umin = Math.min(umin, u); umax = Math.max(umax, u);
      vmin = Math.min(vmin, v); vmax = Math.max(vmax, v);
    }
    // 초점거리(px): 가로·세로 중 더 빡빡한 쪽에 맞춤
    const f = Math.min((W * (1 - 2 * margin)) / (umax - umin), (H * (1 - 2 * margin)) / (vmax - vmin));
    const cu = ((umin + umax) / 2) * f; // 구조물 중심이 소실점에서 떨어진 거리(px)
    const cv = ((vmin + vmax) / 2) * f;
    const fullW = W + 2 * Math.abs(cu);
    const fullH = H + 2 * Math.abs(cv);

    camera.position.set(px, py, pz);
    camera.rotation.set(0, 0, 0);
    camera.fov = (2 * Math.atan(fullH / 2 / f)) / DEG;
    camera.aspect = fullW / fullH;
    camera.setViewOffset(fullW, fullH, Math.abs(cu) + cu, Math.abs(cv) - cv, W, H);
    camera.updateProjectionMatrix();
    controls.enabled = false;
  }

  // ── 섹션 보기: 섹션의 바운딩 박스를 정면(또는 15° 돌린 각도)에서 화면에 꽉 차게
  function setupSection(section) {
    const cfg = config.section;
    camera.clearViewOffset();
    camera.fov = cfg.fov;
    camera.aspect = size.width / size.height;
    camera.updateProjectionMatrix();

    const box = section.fitBox;
    const target = new THREE.Vector3((box.min.x + box.max.x) / 2, cfg.targetHeight, section.targetZ);
    const azimuth = (section.view.azimuth ?? 0) * DEG;
    const corners = boxCorners(box);

    const placeAt = (dist) => {
      const cosPolar = THREE.MathUtils.clamp((cfg.eyeHeight - cfg.targetHeight) / dist, -1, 1);
      const sinPolar = Math.sqrt(1 - cosPolar * cosPolar);
      camera.position.set(
        target.x + dist * sinPolar * Math.sin(azimuth),
        target.y + dist * cosPolar,
        target.z + dist * sinPolar * Math.cos(azimuth),
      );
      camera.lookAt(target);
    };

    // 모든 모서리가 들어오는 가장 가까운 거리를 이분 탐색
    let lo = 1, hi = 200;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      placeAt(mid);
      if (fitsInView(camera, corners, cfg.margin)) hi = mid; else lo = mid;
    }
    const dist = hi;
    placeAt(dist);

    const polar = Math.acos(THREE.MathUtils.clamp((cfg.eyeHeight - cfg.targetHeight) / dist, -1, 1));
    controls.target.copy(target);
    controls.minAzimuthAngle = azimuth - cfg.azimuthRange * DEG;
    controls.maxAzimuthAngle = azimuth + cfg.azimuthRange * DEG;
    controls.minPolarAngle = polar - cfg.polarRange * DEG;
    controls.maxPolarAngle = polar + cfg.polarRange * DEG;
    controls.minDistance = dist * cfg.zoom[0];
    controls.maxDistance = dist * cfg.zoom[1];
    controls.enabled = true;
    controls.update();
    controls.saveState();
  }

  function apply() {
    clearInertia();
    const focus = sections.find((s) => s.id === current); // 전체 보기면 undefined
    // 섹션 보기: 선택한 섹션의 범위(섹션 + 좌우 여유 폭) 안의 벽만 남기고 자름.
    // 범위에 조금도 걸치지 않는 섹션은 아예 그리지 않음. 바닥·지붕은 그 범위로 만든 통짜 한 덩어리.
    clip.set(focus?.range);
    for (const s of sections) {
      s.group.visible = !focus || (s.extent[1] > focus.range[0] && s.extent[0] < focus.range[1]);
      s.sectionStage.visible = s === focus;
    }
    overviewStage.visible = !focus;
    if (focus) setupSection(focus);
    else setupOverview();
  }

  return {
    controls,
    get current() {
      return current;
    },
    set(viewId) {
      if (!VIEW_IDS.includes(viewId)) viewId = 'overview';
      if (viewId === current) return;
      current = viewId;
      apply();
    },
    resize(width, height) {
      size = { width, height };
      if (current) apply(); // 섹션 보기에서는 기본 시점으로 다시 맞춤
    },
    reset() {
      if (current === 'overview') return;
      clearInertia();
      controls.reset();
    },
    // 전체 보기 라벨 위치 (CSS px)
    labelRects() {
      if (current !== 'overview') return [];
      camera.updateMatrixWorld();
      const toScreen = (p) => {
        const v = new THREE.Vector3(...p).project(camera);
        return [((v.x + 1) / 2) * size.width, ((1 - v.y) / 2) * size.height];
      };
      return sections.map((s) => {
        const [x1, y1] = toScreen(s.labelRect.from);
        const [x2, y2] = toScreen(s.labelRect.to);
        return { id: s.id, left: Math.min(x1, x2), top: Math.min(y1, y2), width: Math.abs(x2 - x1), height: Math.abs(y2 - y1) };
      });
    },
  };
}

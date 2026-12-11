// 뷰 전환: 전체 보기(고정 카메라) / 섹션 보기(선택한 컴피 + 좌우 여유 폭, 좁은 범위 회전)
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const DEG = Math.PI / 180;
export const VIEW_IDS = ['overview', 'comp-1', 'comp-2', 'comp-3'];

// 카메라에서 본 점들의 화면 범위 (NDC). points는 가로·세로 모두, pointsY는 세로만 따짐
function projectedExtent(camera, points, pointsY) {
  camera.updateMatrixWorld();
  const v = new THREE.Vector3();
  const e = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, behind: false };
  for (const [list, withX] of [[points, true], [pointsY, false]]) {
    for (const p of list) {
      v.copy(p).project(camera);
      if (v.z > 1) e.behind = true;
      if (withX) {
        e.x0 = Math.min(e.x0, v.x);
        e.x1 = Math.max(e.x1, v.x);
      }
      e.y0 = Math.min(e.y0, v.y);
      e.y1 = Math.max(e.y1, v.y);
    }
  }
  return e;
}

export function createViews({ camera, canvas, sections, overviewStage, overviewPoints, clip, getInsets, config, onChange }) {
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

  // ── 섹션 보기: 섹션마다 정한 범위(view.frame → fitPoints: 벽 면, fitPointsY: 지붕 앞 윗모서리 ~ 바닥 앞 아랫모서리)를
  // 위·아래 UI(제목, 버튼 바)를 뺀 화면 한가운데에 꽉 차게 담음. 화면이 그보다 넓으면 양옆 이웃 벽이 조금 더 보임.
  // 화각을 좁게(약 32°) 하고 멀리서 잡아서, 가까이서 넓게 잡을 때처럼 지붕·바닥이 부채꼴로 벌어지지 않게 함
  function setupSection(section) {
    const cfg = config.section;
    const { width: W, height: H } = size;
    const { top = 0, bottom = 0 } = getInsets?.() ?? {};
    camera.clearViewOffset();
    camera.fov = cfg.fov;
    camera.aspect = W / H;
    camera.updateProjectionMatrix();

    // 담을 수 있는 화면 크기 (NDC 단위): 위·아래 UI 높이를 빼고, 사방으로 margin만큼 안쪽
    const m = cfg.margin * 2;
    const availW = 2 - 2 * m;
    const availH = 2 - (2 * (top + bottom)) / H - 2 * m;

    const target = new THREE.Vector3(section.centerX, cfg.targetHeight, section.targetZ);
    const azimuth = (section.view.azimuth ?? 0) * DEG;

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
    const extentAt = (dist) => {
      placeAt(dist);
      return projectedExtent(camera, section.fitPoints, section.fitPointsY);
    };

    // 범위가 담을 수 있는 크기 안에 들어오는 가장 가까운 거리를 이분 탐색
    let lo = 1, hi = 300;
    for (let i = 0; i < 40; i++) {
      const mid = (lo + hi) / 2;
      const e = extentAt(mid);
      if (!e.behind && e.x1 - e.x0 <= availW && e.y1 - e.y0 <= availH) hi = mid;
      else lo = mid;
    }
    const dist = hi;
    const e = extentAt(dist);

    // 렌즈 이동: 범위의 가운데가 UI를 뺀 영역의 가운데에 오도록 화면을 평행 이동 (원근은 그대로)
    const ox = (-(e.x0 + e.x1) / 2) * (W / 2); // 화면 px, 오른쪽 +
    const oy = ((e.y0 + e.y1) / 2 - (bottom - top) / H) * (H / 2); // 화면 px, 아래쪽 +
    const fullW = W + 2 * Math.abs(ox);
    const fullH = H + 2 * Math.abs(oy);
    camera.fov = (2 * Math.atan((Math.tan((cfg.fov * DEG) / 2) * fullH) / H)) / DEG;
    camera.aspect = fullW / fullH;
    camera.setViewOffset(fullW, fullH, Math.abs(ox) - ox, Math.abs(oy) - oy, W, H);
    camera.updateProjectionMatrix();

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

// 무대 요소: 바닥 매트·지붕 판, 공용 배경(벽돌 벽, 바깥 바닥, 조명 기구), 조명
import * as THREE from 'three';

// 바닥 매트 한 조각 (윗면 진회색, 앞면·양 끝면 밝은 회색). 재질 하나 + 정점 색 → draw call 1번
// 양 끝면은 윗면보다 3mm 낮게 끝내서, 이웃 조각과 맞닿는 선이 보이지 않게 함
function floorPiece([x0, x1], f, materials) {
  const top = new THREE.Color(materials.colors.matTop);
  const side = new THREE.Color(materials.colors.matSide);
  const pos = [];
  const col = [];
  const quad = (a, b, c, d, color) => {
    for (const p of [a, b, c, a, c, d]) {
      pos.push(...p);
      col.push(color.r, color.g, color.b);
    }
  };
  const { y0, y1, z0, z1 } = f;
  const ye = y1 - 0.003;
  quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], top); // 윗면
  quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], side); // 앞면
  quad([x0, y0, z0], [x0, y0, z1], [x0, ye, z1], [x0, ye, z0], side); // 왼쪽 끝
  quad([x1, y0, z1], [x1, y0, z0], [x1, ye, z0], [x1, ye, z1], side); // 오른쪽 끝
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.computeVertexNormals();
  return new THREE.Mesh(geo, materials.mat);
}

// 지붕 판 한 조각. chamfer = { x, x0, y }가 있으면 x에서 왼쪽 끝 x0까지 윗면이 y까지 비스듬히 낮아짐
// (조각이 경사 중간에서 시작해도 그 자리 높이에서 이어지게)
function roofPiece([x0, x1], r, chamfer, material) {
  const topAt = (x) =>
    !chamfer || x >= chamfer.x ? r.y1 : r.y1 + ((chamfer.y - r.y1) * (chamfer.x - x)) / (chamfer.x - chamfer.x0);
  const shape = new THREE.Shape();
  shape.moveTo(x0, r.y0);
  shape.lineTo(x1, r.y0);
  shape.lineTo(x1, topAt(x1));
  if (chamfer && chamfer.x > x0 && chamfer.x < x1) shape.lineTo(chamfer.x, r.y1);
  shape.lineTo(x0, topAt(x0));
  shape.closePath();
  const geo = new THREE.ExtrudeGeometry(shape, { depth: r.z1 - r.z0, bevelEnabled: false });
  geo.translate(0, 0, r.z0);
  return new THREE.Mesh(geo, material);
}

// 구조물 전체의 바닥·지붕 x 범위와 왼쪽 끝 지붕 경사
export function stageSpan(sections) {
  const span = (key) => [Math.min(...sections.map((s) => s[key][0])), Math.max(...sections.map((s) => s[key][1]))];
  const roof = span('roof');
  const left = sections.find((s) => s.roofChamfer);
  return { floor: span('floor'), roof, chamfer: left && { x: left.roof[1], x0: roof[0], y: left.roofChamfer } };
}

// x 범위 [x0, x1] 안의 바닥·지붕 한 덩어리. 구조물 끝을 넘는 쪽은 구조물 끝까지만.
// 전체 보기는 범위 제한 없이 한 번, 섹션 보기는 섹션 + 좌우 여유 폭으로 섹션마다 하나씩 만든다
// (조각을 이어 붙이면 경계에 가는 선이 보여서 늘 통짜로 만듦)
export function buildStage(name, [x0, x1], span, stage, materials) {
  const group = new THREE.Group();
  group.name = name;
  const cut = ([a, b]) => [Math.max(a, x0), Math.min(b, x1)];
  group.add(floorPiece(cut(span.floor), stage.floor, materials));
  group.add(roofPiece(cut(span.roof), stage.roof, span.chamfer, materials.roof));
  return group;
}

// 모든 화면에 공통으로 보이는 배경
export function buildBackdrop(stage, materials) {
  const group = new THREE.Group();
  group.name = 'backdrop';

  const b = stage.backdrop;
  const w = b.x1 - b.x0;
  const h = b.y1 - b.y0;
  materials.textures.brick.repeat.set(w / 3, h / 3);
  const wall = new THREE.Mesh(new THREE.PlaneGeometry(w, h), materials.brick);
  wall.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, b.z);
  group.add(wall);

  const g = stage.ground;
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(g.x1 - g.x0, g.z1 - g.z0), materials.ground);
  ground.rotation.x = -Math.PI / 2;
  ground.position.set((g.x0 + g.x1) / 2, g.y - 0.001, (g.z0 + g.z1) / 2);
  group.add(ground);

  // 조명 기구: 작은 원통 + 빛 번짐 스프라이트 2장 (밝은 점, 아래로 퍼지는 빛)
  const fixtureGeo = new THREE.CylinderGeometry(0.28, 0.34, 0.12, 20);
  const fixtureMat = new THREE.MeshBasicMaterial({ color: '#d8d2c6' });
  for (const [x, y, z] of stage.lamps) {
    const fixture = new THREE.Mesh(fixtureGeo, fixtureMat);
    fixture.position.set(x, y, z + 0.2);
    group.add(fixture);

    const hot = new THREE.Sprite(materials.glow);
    hot.position.set(x, y - 0.05, z + 0.3);
    hot.scale.set(2.2, 1.4, 1);
    group.add(hot);

    const wash = new THREE.Sprite(materials.glow.clone());
    wash.material.opacity = 0.35;
    wash.position.set(x, y - 1.6, z + 0.05);
    wash.scale.set(5.5, 5.0, 1);
    group.add(wash);
  }
  return group;
}

// 조명: 반구광 1개 + 방향광 2개 (그림자 없음). 이웃 면끼리 명암이 다르게 나오도록 방향을 정함
export function buildLights() {
  const group = new THREE.Group();
  group.name = 'lights';
  group.add(new THREE.HemisphereLight('#ffffff', '#6a6a6a', 1.5));

  const key = new THREE.DirectionalLight('#fff4e6', 2.6);
  key.position.set(16, 12, 20);
  key.target.position.set(8.8, 2, 0);
  group.add(key, key.target);

  const fill = new THREE.DirectionalLight('#e6eeff', 0.9);
  fill.position.set(-10, 5, 8);
  fill.target.position.set(8.8, 2, 0);
  group.add(fill, fill.target);
  return group;
}

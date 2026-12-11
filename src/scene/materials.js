// 재질과 캔버스 텍스처 (외부 이미지 파일 없음)
import * as THREE from 'three';
import { mulberry32 } from '../util/rng.js';

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

// 합판 얼룩: 밝은 회색 노이즈 (색은 재질 color가 곱해짐)
function plywoodTexture() {
  const size = 256;
  const [c, g] = canvas(size);
  const rand = mulberry32(7);
  g.fillStyle = '#f2f2f2';
  g.fillRect(0, 0, size, size);
  for (let i = 0; i < 700; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 3 + rand() * 16;
    const a = 0.015 + rand() * 0.03;
    g.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(150,130,110,${a})`;
    g.beginPath();
    g.ellipse(x, y, r * 1.6, r, rand() * Math.PI, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 어두운 벽돌 벽
function brickTexture() {
  const size = 512;
  const [c, g] = canvas(size);
  const rand = mulberry32(11);
  g.fillStyle = '#121212';
  g.fillRect(0, 0, size, size);
  const rows = 16;
  const bh = size / rows;
  const bw = bh * 2.6;
  for (let r = 0; r < rows; r++) {
    const off = r % 2 ? bw / 2 : 0;
    for (let x = -bw; x < size + bw; x += bw) {
      const v = 30 + Math.floor(rand() * 14);
      g.fillStyle = `rgb(${v},${v - 2},${v - 4})`;
      g.fillRect(x + off + 1.5, r * bh + 1.5, bw - 3, bh - 3);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// 조명 빛 번짐 (방사형 그라데이션)
function glowTexture() {
  const size = 128;
  const [c, g] = canvas(size);
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,240,215,1)');
  grad.addColorStop(0.12, 'rgba(255,225,180,0.75)');
  grad.addColorStop(0.45, 'rgba(255,200,140,0.18)');
  grad.addColorStop(1, 'rgba(255,190,120,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createMaterials(colors) {
  const plywood = plywoodTexture();
  const brick = brickTexture();
  const glow = glowTexture();

  // 섹션 보기에서 벽을 x 범위 [left, right] 밖은 잘라 내는 평면 2장 (전체 보기에서는 아주 멀리 둠)
  // 평면 수가 늘 2장이라 뷰를 바꿔도 셰이더를 다시 만들지 않는다
  const FAR = 1e6;
  const clipPlanes = [new THREE.Plane(new THREE.Vector3(1, 0, 0), FAR), new THREE.Plane(new THREE.Vector3(-1, 0, 0), FAR)];
  const clip = {
    set([left, right] = [-Infinity, Infinity]) {
      clipPlanes[0].constant = Number.isFinite(left) ? -left : FAR;
      clipPlanes[1].constant = Number.isFinite(right) ? right : FAR;
    },
  };

  // 면 재질: 플랫 셰이딩, 양면, 접힘선이 위에 보이도록 면을 살짝 뒤로 밀어 둠
  const face = (color, map) =>
    new THREE.MeshLambertMaterial({
      color,
      map: map ?? null,
      flatShading: true,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: 1,
      polygonOffsetUnits: 1,
      clippingPlanes: clipPlanes,
    });

  const facets = {
    orange: face(colors.orange, plywood),
    gray: face(colors.gray),
    grayDark: face(colors.grayDark),
    grayLight: face(colors.grayLight),
    frame: face(colors.frame),
  };

  return {
    facets,
    line: new THREE.LineBasicMaterial({ color: colors.line, transparent: true, opacity: 0.35, clippingPlanes: clipPlanes }),
    roof: new THREE.MeshLambertMaterial({ color: colors.frame, emissive: '#262626', flatShading: true }), // 아랫면이 새까맣지 않게
    mat: new THREE.MeshLambertMaterial({ vertexColors: true }), // 바닥 매트: 윗면·옆면 색은 정점 색으로
    brick: new THREE.MeshBasicMaterial({ map: brick, color: '#9a9a9a' }),
    ground: new THREE.MeshLambertMaterial({ color: '#202020' }),
    glow: new THREE.SpriteMaterial({ map: glow, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }),
    textures: { plywood, brick, glow },
    clip,
    colors,
  };
}

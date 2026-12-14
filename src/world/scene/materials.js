// 재질과 캔버스 텍스처 (외부 이미지 파일 없음)
import * as THREE from 'three';
import { mulberry32 } from '../../util/rng.js';

function canvas(size) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return [c, c.getContext('2d')];
}

// 벽판 텍스처: 밝은 회색 얼룩 + 티너트 구멍(홀드 볼트 구멍) 격자. 1장 = 1.6m (facets.js UV_SCALE)
// 색은 재질 color가 곱해지므로 합판(베이지)과 검정 패널이 같은 텍스처를 함께 씀
function wallPanelTexture() {
  const size = 512;
  const [c, g] = canvas(size);
  const rand = mulberry32(7);
  g.fillStyle = '#f6f6f6';
  g.fillRect(0, 0, size, size);
  // 얼룩: 가장자리에 걸친 것은 반대편에도 그려서 이음매 없이 반복되게
  for (let i = 0; i < 900; i++) {
    const x = rand() * size;
    const y = rand() * size;
    const r = 5 + rand() * 30;
    const a = 0.01 + rand() * 0.02;
    const rot = rand() * Math.PI;
    g.fillStyle = rand() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(150,135,118,${a})`;
    for (const dx of [-size, 0, size]) {
      for (const dy of [-size, 0, size]) {
        g.beginPath();
        g.ellipse(x + dx, y + dy, r * 1.8, r, rot, 0, Math.PI * 2);
        g.fill();
      }
    }
  }
  // 티너트 구멍: 20cm 간격 격자 + 칸 가운데 (대각선 간격 약 14cm). 1.6m에 8칸이라 이음매 없이 반복
  const cells = 8;
  const step = size / cells;
  g.fillStyle = 'rgba(20,18,16,0.85)';
  for (let i = 0; i < cells; i++) {
    for (let j = 0; j < cells; j++) {
      for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.75]]) {
        g.beginPath();
        g.arc((i + ox) * step, (j + oy) * step, 2.2, 0, Math.PI * 2);
        g.fill();
      }
    }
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
  const panel = wallPanelTexture();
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
    plywood: face(colors.plywood, panel),
    panel: face(colors.panel, panel),
    panelDark: face(colors.panelDark, panel),
    panelLight: face(colors.panelLight, panel),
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
    textures: { panel, brick, glow },
    clip,
    clipPlanes,
    colors,
  };
}

import * as THREE from 'three';
import { SimplexNoise } from 'three/addons/math/SimplexNoise.js';
import { mulberry32 } from '../util/rng.js';

// 모든 텍스처는 캔버스로 절차적으로 만듭니다 (외부 이미지 없음).
// 실제 암장 사진을 확보하면 같은 자리에 사진 텍스처를 넣으면 됩니다.

function canvas(w, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function finish(c, { color = true, aniso = 8, repeat = true } = {}) {
  const t = new THREE.CanvasTexture(c);
  if (color) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}

function fbm(noise, x, y, oct = 4) {
  let a = 0.5, f = 1, s = 0;
  for (let i = 0; i < oct; i++) {
    s += a * noise.noise(x * f, y * f);
    f *= 2;
    a *= 0.5;
  }
  return s;
}

// 볼더링 벽 패널: 모래 질감 도장 + T너트 구멍 격자 + 패널 이음매
// 한 장 = 1.22m × 1.22m
export const WALL_TILE = 1.22;
export function wallTextures(aniso) {
  const S = 1024, px = S / WALL_TILE;
  const c = canvas(S), ctx = c.getContext('2d');
  const b = canvas(S), btx = b.getContext('2d');
  const img = ctx.createImageData(S, S), bimg = btx.createImageData(S, S);
  const r = mulberry32(11);
  const noise = new SimplexNoise({ random: mulberry32(5) });
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const g = r();
      const blot = fbm(noise, x / 220, y / 220, 3) * 6;
      const v = 242 - g * g * 34 + blot;
      img.data[i] = v; img.data[i + 1] = v; img.data[i + 2] = v - 1; img.data[i + 3] = 255;
      const bv = 150 + (g - 0.5) * 120;
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = bv; bimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  btx.putImageData(bimg, 0, 0);

  // 패널 이음매 (타일 가장자리)
  ctx.fillStyle = 'rgba(70,70,70,0.55)';
  ctx.fillRect(0, 0, S, 3);
  ctx.fillRect(0, 0, 3, S);
  btx.fillStyle = '#202020';
  btx.fillRect(0, 0, S, 3);
  btx.fillRect(0, 0, 3, S);

  // T너트 구멍: 약 20cm 간격
  const n = 6, step = S / n;
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const cx = (i + 0.5) * step + (r() - 0.5) * 3;
      const cy = (j + 0.5) * step + (r() - 0.5) * 3;
      const rr = 0.0065 * px;
      ctx.fillStyle = 'rgba(160,160,160,0.9)';
      ctx.beginPath(); ctx.arc(cx, cy, rr * 1.7, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#2a2a2a';
      ctx.beginPath(); ctx.arc(cx, cy, rr, 0, Math.PI * 2); ctx.fill();
      btx.fillStyle = '#5a5a5a';
      btx.beginPath(); btx.arc(cx, cy, rr * 1.7, 0, Math.PI * 2); btx.fill();
      btx.fillStyle = '#000';
      btx.beginPath(); btx.arc(cx, cy, rr, 0, Math.PI * 2); btx.fill();
    }
  }
  return { map: finish(c, { aniso }), bump: finish(b, { color: false, aniso }) };
}

// 크래시 매트: 비닐 원단 + 2m 간격 이음매
export const MAT_TILE = 2.0;
export function matTextures(aniso) {
  const S = 1024;
  const c = canvas(S), ctx = c.getContext('2d');
  const b = canvas(S), btx = b.getContext('2d');
  const img = ctx.createImageData(S, S), bimg = btx.createImageData(S, S);
  const r = mulberry32(21);
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const weave = ((x & 3) === 0 || (y & 3) === 0) ? -6 : 0;
      const v = 236 + (r() - 0.5) * 14 + weave;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
      const bv = 140 + weave * 4 + (r() - 0.5) * 30;
      bimg.data[i] = bimg.data[i + 1] = bimg.data[i + 2] = bv; bimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  btx.putImageData(bimg, 0, 0);
  // 이음매 + 스티치
  for (const t of [ctx, btx]) {
    t.fillStyle = t === ctx ? 'rgba(20,20,25,0.75)' : '#000';
    t.fillRect(0, 0, S, 6);
    t.fillRect(0, 0, 6, S);
    t.fillStyle = t === ctx ? 'rgba(255,255,255,0.18)' : '#9a9a9a';
    for (let k = 10; k < S; k += 18) {
      t.fillRect(k, 12, 9, 2);
      t.fillRect(12, k, 2, 9);
      t.fillRect(k, S - 12, 9, 2);
      t.fillRect(S - 12, k, 2, 9);
    }
  }
  // 초크 자국 (밝은 얼룩)
  const noise = new SimplexNoise({ random: mulberry32(9) });
  ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 9; k++) {
    const x = r() * S, y = r() * S, rad = 40 + r() * 120;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, `rgba(255,255,255,${0.05 + 0.08 * Math.abs(noise.noise(x, y))})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  ctx.globalCompositeOperation = 'source-over';
  return { map: finish(c, { aniso }), bump: finish(b, { color: false, aniso }) };
}

// 폴리싱 콘크리트 바닥 (한 장 = 4m, 가장자리에 줄눈)
export const CONCRETE_TILE = 4.0;
export function concreteTextures(aniso) {
  const S = 1024;
  const c = canvas(S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const r = mulberry32(31);
  const noise = new SimplexNoise({ random: mulberry32(3) });
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const n = fbm(noise, x / 260, y / 260, 4);
      const speck = r() < 0.015 ? -22 : 0;
      const v = 170 + n * 11 + (r() - 0.5) * 9 + speck;
      img.data[i] = v; img.data[i + 1] = v - 1; img.data[i + 2] = v - 4; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = 'rgba(60,60,60,0.6)';
  ctx.fillRect(0, 0, S, 3);
  ctx.fillRect(0, 0, 3, S);
  return { map: finish(c, { aniso }) };
}

// 고무 매트 바닥 (트레이닝 존, 한 장 = 1m)
export function rubberTextures(aniso) {
  const S = 512;
  const c = canvas(S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const r = mulberry32(41);
  for (let i = 0; i < S * S; i++) {
    const fleck = r() < 0.04;
    const v = fleck ? 70 + r() * 40 : 28 + r() * 10;
    img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v + (fleck ? 12 : 2);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  ctx.fillStyle = '#0c0c0c';
  ctx.fillRect(0, 0, S, 3);
  ctx.fillRect(0, 0, 3, S);
  return { map: finish(c, { aniso }) };
}

// 합판 (볼륨, 벤치, 행보드 프레임)
export function plywoodTexture(aniso) {
  const S = 512;
  const c = canvas(S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const noise = new SimplexNoise({ random: mulberry32(51) });
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const w = noise.noise(x / 300, y / 18) * 0.6 + noise.noise(x / 90, y / 6) * 0.25;
      const ring = Math.sin((y + w * 40) / 7) * 0.5 + 0.5;
      const k = 0.86 + ring * 0.1 + w * 0.05;
      img.data[i] = 222 * k; img.data[i + 1] = 188 * k; img.data[i + 2] = 140 * k; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finish(c, { aniso });
}

// 페인트 벽 (건물 외벽 안쪽 면)
export function plasterTexture(aniso) {
  const S = 512;
  const c = canvas(S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const r = mulberry32(61);
  const noise = new SimplexNoise({ random: mulberry32(62) });
  for (let y = 0; y < S; y++) {
    for (let x = 0; x < S; x++) {
      const i = (y * S + x) * 4;
      const v = 240 + fbm(noise, x / 120, y / 120, 3) * 8 + (r() - 0.5) * 5;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = v; img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return finish(c, { aniso });
}

// 홀드 표면 미세 요철 (우레탄 수지 질감)
export function holdBumpTexture(aniso) {
  const S = 256;
  const c = canvas(S), ctx = c.getContext('2d');
  const img = ctx.createImageData(S, S);
  const r = mulberry32(71);
  for (let i = 0; i < S * S; i++) {
    const v = 128 + (r() - 0.5) * 140;
    img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return finish(c, { color: false, aniso });
}

// 창밖 풍경: 하늘 + 한라산 실루엣 + 저층 도시 (원통에 감음)
export function skyBandTexture() {
  const W = 4096, H = 1024;
  const c = canvas(W, H), ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#6fa6d8');
  g.addColorStop(0.55, '#bcd5e8');
  g.addColorStop(0.72, '#e4ecef');
  g.addColorStop(1, '#d9dcd8');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, W, H);

  // 구름
  const r = mulberry32(81);
  for (let k = 0; k < 40; k++) {
    const x = r() * W, y = H * (0.12 + r() * 0.35), rx = 80 + r() * 260, ry = 14 + r() * 30;
    const cg = ctx.createRadialGradient(x, y, 0, x, y, rx);
    cg.addColorStop(0, 'rgba(255,255,255,0.55)');
    cg.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(1, ry / rx);
    ctx.translate(-x, -y);
    ctx.fillStyle = cg;
    ctx.beginPath(); ctx.arc(x, y, rx, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  }

  // 한라산 (넓은 순상화산 실루엣) — 창 방향(u=0.5)에 배치
  const noise = new SimplexNoise({ random: mulberry32(82) });
  const horizon = H * 0.74;
  ctx.fillStyle = '#7f92a6';
  ctx.beginPath();
  ctx.moveTo(0, horizon);
  for (let x = 0; x <= W; x += 4) {
    const d = (x - W * 0.5) / (W * 0.16);
    const shield = Math.exp(-d * d) * H * 0.26;
    const top = Math.min(shield, H * 0.215) + noise.noise(x / 60, 0) * 3;
    const side = Math.exp(-(((x - W * 0.2) / (W * 0.08)) ** 2)) * H * 0.05 + Math.exp(-(((x - W * 0.82) / (W * 0.07)) ** 2)) * H * 0.04;
    ctx.lineTo(x, horizon - top - side - 8);
  }
  ctx.lineTo(W, horizon);
  ctx.closePath();
  ctx.fill();
  // 원경 안개
  const fog = ctx.createLinearGradient(0, horizon - H * 0.3, 0, horizon);
  fog.addColorStop(0, 'rgba(220,232,240,0)');
  fog.addColorStop(1, 'rgba(220,232,240,0.55)');
  ctx.fillStyle = fog;
  ctx.fillRect(0, horizon - H * 0.3, W, H * 0.3);

  // 저층 도시
  let x = 0;
  while (x < W) {
    const w = 30 + r() * 90, h = 20 + r() * 90 * (r() < 0.1 ? 2 : 1);
    const shade = 170 + r() * 50;
    ctx.fillStyle = `rgb(${shade},${shade + 2},${shade + 6})`;
    ctx.fillRect(x, horizon - h + 30, w, h + H);
    ctx.fillStyle = 'rgba(70,90,110,0.35)';
    for (let wy = horizon - h + 38; wy < horizon + 20; wy += 12) {
      for (let wx = x + 5; wx < x + w - 6; wx += 10) ctx.fillRect(wx, wy, 5, 6);
    }
    x += w + r() * 6;
  }
  ctx.fillStyle = '#9da39f';
  ctx.fillRect(0, horizon + 40, W, H);
  const t = finish(c, { repeat: false, aniso: 4 });
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

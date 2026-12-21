// 색 계산 (PRD 7.3절 3 "색"): sRGB ↔ Lab, 색 차이(ΔE76), 묶기(k-평균), 가장 가까운 색 이름
import { HOLD_COLOR_NAMES } from './holds.ts';

export type Lab = [number, number, number];
export type Rgb = [number, number, number];

const toLinear = (c: number) => {
  const v = c / 255;
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
};
const fromLinear = (v: number) => {
  const c = v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, c)) * 255);
};

// D65 기준 백색
const XN = 0.95047;
const YN = 1.0;
const ZN = 1.08883;
const fLab = (t: number) => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
const fInv = (t: number) => (t ** 3 > 216 / 24389 ? t ** 3 : (116 * t - 16) / (24389 / 27));

export function rgbToLab([r, g, b]: Rgb): Lab {
  const R = toLinear(r);
  const G = toLinear(g);
  const B = toLinear(b);
  const x = (0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / XN;
  const y = (0.2126729 * R + 0.7151522 * G + 0.072175 * B) / YN;
  const z = (0.0193339 * R + 0.119192 * G + 0.9503041 * B) / ZN;
  const fx = fLab(x);
  const fy = fLab(y);
  const fz = fLab(z);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

export function labToRgb([L, a, b]: Lab): Rgb {
  const fy = (L + 16) / 116;
  const fx = fy + a / 500;
  const fz = fy - b / 200;
  const x = fInv(fx) * XN;
  const y = fInv(fy) * YN;
  const z = fInv(fz) * ZN;
  return [
    fromLinear(3.2404542 * x - 1.5371385 * y - 0.4985314 * z),
    fromLinear(-0.969266 * x + 1.8760108 * y + 0.041556 * z),
    fromLinear(0.0556434 * x - 0.2040259 * y + 1.0572252 * z),
  ];
}

export const hexToRgb = (hex: string): Rgb => {
  const n = parseInt(hex.replace('#', ''), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
export const rgbToHex = ([r, g, b]: Rgb) => `#${[r, g, b].map((v) => v.toString(16).padStart(2, '0')).join('')}`;

export const deltaE = (p: Lab, q: Lab) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);

/** 색 이름표의 대표 색 (사진 속 홀드 색과 비교). 이름은 holds.ts의 HOLD_COLOR_NAMES */
export const HOLD_COLOR_REF: Record<keyof typeof HOLD_COLOR_NAMES, string> = {
  red: '#c8302a',
  orange: '#e8782a',
  yellow: '#ecc52a',
  green: '#3b9a52',
  blue: '#2d63c4',
  purple: '#7c4ac0',
  pink: '#e8679f',
  white: '#e9e7e1',
  black: '#2a2a2c',
  gray: '#8a8a8e',
  brown: '#80553a',
};
const REF_LAB = Object.entries(HOLD_COLOR_REF).map(([k, hex]) => ({ key: k, lab: rgbToLab(hexToRgb(hex)) }));

/** 가장 가까운 색 이름 (한국어) */
export function nearestColorName(lab: Lab): { key: string; name: string } {
  let best = REF_LAB[0];
  let bd = Infinity;
  for (const r of REF_LAB) {
    // 밝기 차이는 조명 탓이 크므로 반만 셈
    const d = Math.hypot((lab[0] - r.lab[0]) * 0.5, lab[1] - r.lab[1], lab[2] - r.lab[2]);
    if (d < bd) {
      bd = d;
      best = r;
    }
  }
  return { key: best.key, name: HOLD_COLOR_NAMES[best.key] };
}

/** k-평균 (Lab). 시작점은 밝기 순으로 고르게 골라 늘 같은 결과 */
export function kmeansLab(points: Lab[], k: number, iters = 12): { center: Lab; count: number }[] {
  if (!points.length) return [];
  const sorted = [...points].sort((p, q) => p[0] - q[0]);
  let centers: Lab[] = Array.from(
    { length: Math.min(k, points.length) },
    (_, i) => [...sorted[Math.floor(((i + 0.5) / k) * sorted.length)]] as Lab,
  );
  let assign = new Int32Array(points.length);
  for (let it = 0; it < iters; it++) {
    const sums = centers.map(() => [0, 0, 0, 0]);
    points.forEach((p, i) => {
      let bi = 0;
      let bd = Infinity;
      centers.forEach((c, j) => {
        const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2;
        if (d < bd) {
          bd = d;
          bi = j;
        }
      });
      assign[i] = bi;
      const s = sums[bi];
      s[0] += p[0];
      s[1] += p[1];
      s[2] += p[2];
      s[3]++;
    });
    centers = centers.map((c, j) => (sums[j][3] ? [sums[j][0] / sums[j][3], sums[j][1] / sums[j][3], sums[j][2] / sums[j][3]] : c));
  }
  const counts = centers.map(() => 0);
  assign.forEach((j) => counts[j]++);
  assign = new Int32Array(0);
  return centers.map((center, j) => ({ center, count: counts[j] }));
}

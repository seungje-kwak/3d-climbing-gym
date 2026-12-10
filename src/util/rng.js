// 결정적(seeded) 난수: 같은 데이터면 항상 같은 홀드 배치가 나오도록 합니다.
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

export const rand = (r, a, b) => a + (b - a) * r();
export const randInt = (r, a, b) => Math.floor(rand(r, a, b + 1));
export const pick = (r, arr) => arr[Math.floor(r() * arr.length) % arr.length];

export function weightedPick(r, entries) {
  // entries: [[value, weight], ...]
  let total = 0;
  for (const [, w] of entries) total += Math.max(0, w);
  let x = r() * total;
  for (const [v, w] of entries) {
    x -= Math.max(0, w);
    if (x <= 0) return v;
  }
  return entries[entries.length - 1][0];
}

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const lerp = (a, b, t) => a + (b - a) * t;

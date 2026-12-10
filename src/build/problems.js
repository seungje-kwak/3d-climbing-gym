import { HOLD_TYPES } from './holds.js';
import { mulberry32, hashString, rand, randInt, weightedPick, clamp, lerp } from '../util/rng.js';

const BASE_SIZE = { jug: 0.11, crimp: 0.075, sloper: 0.12, pinch: 0.09, pocket: 0.08, rail: 0.085, macro: 0.2, foot: 0.045 };

function shuffle(r, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function chooseType(r, t, angle, beginner) {
  if (beginner) return weightedPick(r, [['jug', 3], ['pinch', 0.6], ['sloper', 0.4], ['pocket', 0.3]]);
  return weightedPick(r, [
    ['jug', (1 - t) * 1.5 + (angle > 25 ? 0.5 : 0)],
    ['crimp', t * 1.1 + (angle < 5 ? 0.6 : 0)],
    ['sloper', 0.35 + t * 0.35 + (angle < 0 ? 0.3 : 0)],
    ['pinch', 0.3 + (angle > 20 ? 0.35 : 0)],
    ['pocket', 0.15],
    ['rail', 0.18],
    ['macro', 0.1 + (angle > 20 ? 0.12 : 0)],
  ]);
}

function rollFor(r, type) {
  switch (type) {
    case 'jug':
    case 'crimp':
    case 'rail':
      return rand(r, -0.35, 0.35);
    case 'pocket':
    case 'pinch':
      return rand(r, -0.5, 0.5);
    default:
      return rand(r, -Math.PI, Math.PI);
  }
}

// 섹션 하나의 볼륨과 문제(홀드 목록)를 만든다. 순수 데이터만 반환.
export function generateSection({ wall, sec, secIndex, frame, grades, matHeight }) {
  const r = mulberry32(hashString(`${wall.id}:${secIndex}:${sec.name}`));
  const W = frame.width, S = frame.length;
  const placed = [];
  const fits = (u, s, rad) => {
    if (u - rad < 0.06 || u + rad > W - 0.06 || s - rad < matHeight + 0.05 || s + rad > S - 0.05) return false;
    for (const p of placed) {
      const d = Math.hypot(p.u - u, p.s - s);
      if (d < p.r + rad + 0.025) return false;
    }
    return true;
  };
  const tryPlace = (u, s, rad, tries = 10, spread = 0.14) => {
    for (let k = 0; k < tries; k++) {
      const uu = k === 0 ? u : u + rand(r, -spread, spread) * (1 + k * 0.25);
      const ss = k === 0 ? s : s + rand(r, -spread, spread) * (1 + k * 0.25);
      if (fits(uu, ss, rad)) {
        placed.push({ u: uu, s: ss, r: rad });
        return { u: uu, s: ss };
      }
    }
    return null;
  };

  // 볼륨
  const volumes = [];
  for (let k = 0; k < (sec.volumes || 0); k++) {
    const size = rand(r, 0.35, 0.6);
    const pos = tryPlace(rand(r, 0.6, W - 0.6), rand(r, 1.6, S - 1.1), size * 0.9, 12, 0.4);
    if (!pos) continue;
    volumes.push({
      ...pos,
      size,
      sides: r() < 0.5 ? 3 : 4,
      roll: rand(r, 0, Math.PI * 2),
      height: rand(r, 0.16, 0.32),
      aspect: rand(r, 0.7, 1.3),
      wood: r() < 0.5,
    });
  }

  // 난이도: 섹션 안에서 겹치지 않게 섞어서 배정
  const [g0, g1] = sec.grade;
  const pool = [];
  for (let g = g0; g <= g1; g++) pool.push(g);
  shuffle(r, pool);
  const count = sec.problems;
  const beginner = wall.gradeSet === 'beginner';
  const N = grades.length;
  const problems = [];
  const order = shuffle(r, [...Array(count).keys()]);

  for (let i = 0; i < count; i++) {
    const gradeIndex = pool.length ? pool[i % pool.length] : g0;
    const t = beginner ? 0 : gradeIndex / Math.max(1, N - 1);
    const margin = 0.28;
    const band = (W - margin * 2) / count;
    const uCenter = margin + band * (order[i] + rand(r, 0.3, 0.7));
    const holds = [];
    const sizeMul = lerp(beginner ? 1.35 : 1.2, 0.82, t);

    const addHold = (u, s, role, forcedType) => {
      const angle = frame.segAt(s).angle;
      const type = forcedType || (role === 'foot' ? 'foot' : chooseType(r, t, angle, beginner));
      const size = BASE_SIZE[type] * sizeMul * rand(r, 0.85, 1.2);
      const rad = size * HOLD_TYPES[type].extent;
      const p = tryPlace(clamp(u, 0.1, W - 0.1), s, rad, role === 'top' || role === 'start' ? 16 : 9);
      if (!p) return null;
      const h = { ...p, type, size, roll: rollFor(r, type), role, variant: randInt(r, 0, 1) };
      holds.push(h);
      return h;
    };

    const sStart = matHeight + rand(r, 0.8, 1.15);
    const sTop = S - rand(r, 0.2, 0.32);
    const twoStart = r() < 0.5;
    if (twoStart) {
      const off = rand(r, 0.14, 0.26);
      addHold(uCenter - off, sStart + rand(r, -0.06, 0.06), 'start', beginner ? 'jug' : undefined);
      addHold(uCenter + off, sStart + rand(r, -0.06, 0.06), 'start', beginner ? 'jug' : undefined);
    } else {
      addHold(uCenter, sStart, 'start', beginner ? 'jug' : undefined);
    }

    const handCount = Math.round(lerp(beginner ? 10 : 9, 5, t) + rand(r, -1, 1));
    const steps = Math.max(2, handCount - (twoStart ? 2 : 1) - 1);
    const ds = (sTop - sStart) / (steps + 1);
    let u = uCenter;
    for (let k = 1; k <= steps; k++) {
      u = lerp(u + rand(r, -0.42, 0.42) * (1 + 0.6 * t), uCenter, 0.3);
      u = clamp(u, margin * 0.6, W - margin * 0.6);
      addHold(u, sStart + ds * k + rand(r, -0.08, 0.08), 'hand');
    }
    addHold(clamp(u + rand(r, -0.25, 0.25), margin, W - margin), sTop, 'top', beginner ? 'jug' : undefined);

    const feet = Math.round(lerp(beginner ? 4 : 3, 1, t)) + (r() < 0.5 ? 1 : 0);
    for (let k = 0; k < feet; k++) {
      addHold(uCenter + rand(r, -0.45, 0.45), rand(r, matHeight + 0.12, sStart - 0.2), 'foot');
    }

    // 시작/완등 테이프
    const tapes = [];
    for (const h of holds) {
      if (h.role === 'start') tapes.push({ u: h.u + rand(r, -0.03, 0.03), s: h.s - h.size * HOLD_TYPES[h.type].s[1] - 0.05, rot: rand(r, -0.3, 0.3) });
      if (h.role === 'top') tapes.push({ u: h.u + h.size * HOLD_TYPES[h.type].s[0] + 0.06, s: h.s, rot: rand(r, 1.2, 1.9) });
    }

    const n = problems.length + 1;
    problems.push({
      id: `${wall.id}-${secIndex + 1}-${n}`,
      name: `${wall.short} ${secIndex + 1}-${n}`,
      wallId: wall.id,
      wallName: wall.name,
      secIndex,
      secName: sec.name,
      floor: wall.floor,
      gradeSet: wall.gradeSet,
      gradeIndex,
      holds,
      tapes,
    });
  }
  return { volumes, problems };
}

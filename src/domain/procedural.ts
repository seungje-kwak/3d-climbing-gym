// 개발·시연용 절차 생성 세트 (PRD US-003 import:procedural). 운영 DB에는 넣지 않음 (FR-17)
// 같은 시드면 항상 같은 결과
import { mulberry32 } from '../util/rng.js';
import type { Facet, WallModel, WallSection } from './geometry.ts';
import { GRADES, type Grade } from './grades.ts';
import { HOLD_TYPES, type HoldRole, type HoldType } from './holds.ts';
import { defaultProblemName, mainHoldType, officialSlug, problemAngleClass } from './problem.ts';
import type { HoldSnap, ProblemSnap, SetSnap, Snapshot, StyleTag } from './snapshot.ts';
import { type Vec3, add, length, scale, sub } from './vec.ts';

const PALETTE: { name: string; label: string; hex: string }[] = [
  { name: 'red', label: '빨강', hex: '#d7322b' },
  { name: 'orange', label: '주황', hex: '#ef7d22' },
  { name: 'yellow', label: '노랑', hex: '#f2c71b' },
  { name: 'green', label: '초록', hex: '#3aa655' },
  { name: 'blue', label: '파랑', hex: '#2d6fd2' },
  { name: 'purple', label: '보라', hex: '#8a4fd0' },
  { name: 'pink', label: '분홍', hex: '#ef6aa6' },
  { name: 'white', label: '흰색', hex: '#efeee8' },
  { name: 'brown', label: '갈색', hex: '#8a5a34' },
];
const FILLER_EXTRA = [{ name: 'black', label: '검정', hex: '#2a2a2c' }, { name: 'gray', label: '회색', hex: '#8c8c90' }];

const SET_DATES: Record<string, string> = { 'comp-3': '2026-11-21', 'comp-2': '2026-11-28', 'comp-1': '2026-12-05' };

export const addDays = (ymd: string, days: number): string => {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

interface Spot {
  facet: Facet;
  pos: Vec3;
  used: boolean;
}

type Rng = () => number;
const pick = <T>(r: Rng, arr: readonly T[]): T => arr[Math.floor(r() * arr.length)];
function shuffle<T>(r: Rng, arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// 면 위에 고르게 점 뿌리기 (넓이 비례, 가장자리 여백, 최소 간격)
function sampleSpots(r: Rng, facets: Facet[], perM2: number, minGap: number): Spot[] {
  const tris: { f: Facet; a: Vec3; b: Vec3; c: Vec3; area: number }[] = [];
  for (const f of facets) {
    const p = f.points;
    for (let i = 1; i < p.length - 1; i++) {
      const a = p[0], b = p[i], c = p[i + 1];
      const area = length([
        (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
        (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
        (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
      ]) / 2;
      tris.push({ f, a, b, c, area });
    }
  }
  const total = tris.reduce((s, t) => s + t.area, 0);
  const target = Math.round(total * perM2);
  const spots: Spot[] = [];
  for (let tries = 0; spots.length < target && tries < target * 40; tries++) {
    let x = r() * total;
    let t = tris[0];
    for (const tt of tris) {
      if ((x -= tt.area) <= 0) {
        t = tt;
        break;
      }
    }
    let u = r(), v = r();
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    // 삼각형을 중심 쪽으로 85%로 줄여 모서리에 붙지 않게
    const g = scale(add(add(t.a, t.b), t.c), 1 / 3);
    const raw = add(t.a, add(scale(sub(t.b, t.a), u), scale(sub(t.c, t.a), v)));
    const pos = add(g, scale(sub(raw, g), 0.85));
    if (pos[1] < 0.2 || pos[1] > 4.35) continue;
    if (spots.some((s) => length(sub(s.pos, pos)) < minGap)) continue;
    spots.push({ facet: t.f, pos, used: false });
  }
  return spots;
}

const handTypeFor = (r: Rng, level: number): HoldType => {
  const easy: HoldType[] = ['jug', 'jug', 'jug', 'sloper', 'pinch', 'macro', 'rail'];
  const hard: HoldType[] = ['crimp', 'crimp', 'sloper', 'pinch', 'pocket', 'rail', 'jug'];
  return r() * 10 < level ? pick(r, hard) : pick(r, easy);
};

const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

interface Draft {
  spot: Spot;
  type: HoldType;
  color: { name: string; label: string; hex: string };
  kind: 'hold' | 'volume';
  sizeK: number;
  rotDeg: number;
  problem?: number;
  role?: HoldRole;
}

function generateSection(r: Rng, section: WallSection, setNo: number): SetSnap {
  const spots = sampleSpots(r, section.facets, 5.5, 0.24);
  const drafts: Draft[] = [];
  const reach = (a: Spot, b: Spot) => length(sub(a.pos, b.pos));

  const nProblems = 6 + Math.floor(r() * 3);
  const colors = shuffle(r, PALETTE).slice(0, nProblems);
  // 쉬운 문제부터 어려운 문제까지 고르게
  const levels = shuffle(
    r,
    Array.from({ length: nProblems }, (_, i) => Math.min(10, 1 + Math.floor((i * 10) / nProblems + r() * 1.5))),
  );
  const problems: { grade: Grade; color: (typeof PALETTE)[number]; holds: Draft[] }[] = [];
  const wallTop = Math.max(...spots.map((s) => s.pos[1]));

  for (let p = 0; p < nProblems; p++) {
    const grade = GRADES[levels[p] - 1];
    const color = colors[p];
    for (let attempt = 0; attempt < 30; attempt++) {
      const free = spots.filter((s) => !s.used);
      const starts = free.filter((s) => s.pos[1] > 0.7 && s.pos[1] < 1.5);
      if (!starts.length) break;
      const start = pick(r, starts);
      const path: Spot[] = [start];
      let cur = start;
      for (let step = 0; step < 12 && cur.pos[1] < wallTop - 0.6; step++) {
        const options = free.filter(
          (s) => !path.includes(s) && s.pos[1] - cur.pos[1] > 0.3 && s.pos[1] - cur.pos[1] < 1.0 && reach(s, cur) < 1.25,
        );
        if (!options.length) break;
        cur = pick(r, options);
        path.push(cur);
      }
      if (path.length < 4 || cur.pos[1] < wallTop - 1.1) continue;
      const holds: Draft[] = path.map((spot, i) => ({
        spot,
        type: i === path.length - 1 ? (r() < 0.6 ? 'jug' : handTypeFor(r, grade.level)) : handTypeFor(r, grade.level),
        color,
        kind: 'hold',
        sizeK: 0.85 + r() * 0.4,
        rotDeg: Math.round((r() - 0.5) * 60),
        problem: p,
        role: i === 0 ? 'start' : i === path.length - 1 ? 'top' : 'hand',
      }));
      // 두 번째 시작 홀드 (가끔)
      const pair = free.find((s) => !path.includes(s) && Math.abs(s.pos[1] - start.pos[1]) < 0.25 && reach(s, start) < 0.6);
      if (pair && r() < 0.3) {
        holds.splice(1, 0, { ...holds[0], spot: pair, rotDeg: Math.round((r() - 0.5) * 60) });
      }
      // 발 홀드 1~3개 (시작 아래)
      const feet = free.filter(
        (s) => !holds.some((h) => h.spot === s) && s.pos[1] < start.pos[1] - 0.2 && Math.abs(s.pos[0] - start.pos[0]) < 1.0,
      );
      for (const f of shuffle(r, feet).slice(0, 1 + Math.floor(r() * 3))) {
        holds.push({ spot: f, type: 'foot', color, kind: 'hold', sizeK: 0.85 + r() * 0.4, rotDeg: 0, problem: p, role: 'foot' });
      }
      for (const h of holds) h.spot.used = true;
      drafts.push(...holds);
      problems.push({ grade, color, holds });
      break;
    }
  }

  // 남은 자리 일부는 어느 문제에도 안 쓰인 홀드, 몇 개는 볼륨
  const leftovers = shuffle(r, spots.filter((s) => !s.used));
  const nVolumes = 1 + Math.floor(r() * 2);
  leftovers.slice(0, nVolumes).forEach((spot) => {
    spot.used = true;
    drafts.push({ spot, type: 'volume', color: pick(r, [PALETTE[7], FILLER_EXTRA[1]]), kind: 'volume', sizeK: 0.8 + r() * 0.5, rotDeg: Math.round((r() - 0.5) * 40) });
  });
  for (const spot of leftovers.slice(nVolumes, nVolumes + Math.round(leftovers.length * 0.35))) {
    if (drafts.some((d) => d.kind === 'volume' && reach(d.spot, spot) < 0.45)) continue;
    spot.used = true;
    drafts.push({
      spot,
      type: r() < 0.3 ? 'foot' : handTypeFor(r, 5),
      color: pick(r, [...PALETTE, ...FILLER_EXTRA]),
      kind: 'hold',
      sizeK: 0.85 + r() * 0.4,
      rotDeg: Math.round((r() - 0.5) * 60),
    });
  }

  // 홀드 키: 정면에서 왼쪽 → 오른쪽, 아래 → 위 순서로 H1, H2, …
  drafts.sort((a, b) => a.spot.pos[0] - b.spot.pos[0] || a.spot.pos[1] - b.spot.pos[1]);
  const keyOf = new Map<Draft, string>();
  const holds: HoldSnap[] = drafts.map((d, i) => {
    const key = `H${i + 1}`;
    keyOf.set(d, key);
    const [w, h] = HOLD_TYPES[d.type].defaultCm;
    return {
      key,
      kind: d.kind,
      facet: d.spot.facet.id,
      pos: [round(d.spot.pos[0]), round(d.spot.pos[1]), round(d.spot.pos[2])],
      rotDeg: d.rotDeg,
      sizeWcm: Math.round(w * d.sizeK),
      sizeHcm: Math.round(h * d.sizeK),
      type: d.type,
      colorHex: d.color.hex,
      colorName: d.color.label,
    };
  });

  const typeByKey = new Map(holds.map((h) => [h.key, h.type]));
  // 섹션 안 문제 순서: 쉬운 것부터
  problems.sort((a, b) => a.grade.level - b.grade.level);
  const perGrade = new Map<string, number>();
  const angleClass = problemAngleClass(section);
  const problemSnaps: ProblemSnap[] = problems.map((p, i) => {
    const n = (perGrade.get(p.grade.id) ?? 0) + 1;
    perGrade.set(p.grade.id, n);
    const refs = p.holds.map((d) => ({ key: keyOf.get(d)!, role: d.role! }));
    const main = mainHoldType(refs.map((h) => ({ role: h.role, type: typeByKey.get(h.key)! })));
    const tags = new Set<StyleTag>();
    if (main === 'crimp') tags.add('크림피');
    if (main === 'sloper') tags.add('슬로피');
    if (main === 'pinch') tags.add('핀치');
    if (angleClass === 'steep' && p.grade.level >= 5) tags.add('파워');
    if (r() < 0.5) tags.add(pick(r, ['다이나믹', '코디네이션', '밸런스·테크니컬', '발 기술', '지구력'] as const));
    return {
      slug: officialSlug(section.wallKey, section.no, setNo, i + 1),
      name: defaultProblemName(section.label, p.grade.label, n),
      gradeId: p.grade.id,
      setterName: '세터',
      styleTags: [...tags],
      footRule: refs.some((h) => h.role === 'foot') ? 'selected' : 'free',
      holds: refs.sort((a, b) => ROLE_ORDER[a.role] - ROLE_ORDER[b.role]),
      mainHoldType: main,
      angleClass,
    };
  });

  const setAt = SET_DATES[section.id] ?? '2026-12-01';
  return {
    sectionId: section.id,
    setNo,
    source: 'procedural',
    setAt,
    plannedRemovalAt: addDays(setAt, 28),
    positionErrorCm: 0,
    holds,
    problems: problemSnaps,
  };
}

const ROLE_ORDER: Record<HoldRole, number> = { start: 0, hand: 1, top: 2, foot: 3 };

export function generateProceduralSnapshot(model: WallModel, seed = 20261214): Snapshot {
  return {
    version: 1,
    gym: 'ara',
    source: 'procedural',
    sets: model.sections.map((s, i) => generateSection(mulberry32(seed + i * 7919), s, 1)),
  };
}

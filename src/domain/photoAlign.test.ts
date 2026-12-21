import { describe, expect, it } from 'vitest';
import { wallModel } from './geometry.ts';
import {
  alignPhoto,
  cameraLookingAt,
  coveredFacets,
  facetFrame,
  fitPreviewTransform,
  fromFrame,
  gridSegments,
  guessCamera,
  missingFacets,
  pointOnWall,
  project,
  sectionCorners,
  solveCamera,
  type Pins,
  type PhotoCamera,
} from './photoAlign.ts';
import { mulberry32 } from '../util/rng.js';
import { length, sub, type Vec2, type Vec3 } from './vec.ts';

const model = wallModel();
const sec = (id: string) => model.sections.find((s) => s.id === id)!;
const SIZE = { width: 2048, height: 1536 };

function pinsFrom(cam: PhotoCamera, ids: string[], section = sec('comp-1'), noise = 0, seed = 1): Pins {
  const r = mulberry32(seed);
  const corners = new Map(sectionCorners(section).map((c) => [c.id, c.pos]));
  const out: Pins = {};
  for (const id of ids) {
    const q = project(cam, corners.get(id)!)!;
    out[id] = [q[0] + (r() - 0.5) * 2 * noise, q[1] + (r() - 0.5) * 2 * noise];
  }
  return out;
}

/** 면 위 무작위 점들 (가장자리 10% 안쪽) */
function samplePoints(section: ReturnType<typeof sec>, n: number, seed = 7): { facet: string; pos: Vec3 }[] {
  const r = mulberry32(seed);
  const out: { facet: string; pos: Vec3 }[] = [];
  for (let i = 0; i < n; i++) {
    const f = section.facets[Math.floor(r() * section.facets.length)];
    const fr = facetFrame(f);
    const pts = f.points.map((p) => {
      const d = sub(p, fr.origin);
      return [d[0] * fr.ex[0] + d[1] * fr.ex[1] + d[2] * fr.ex[2], d[0] * fr.ey[0] + d[1] * fr.ey[1] + d[2] * fr.ey[2]] as Vec2;
    });
    // 첫 삼각형 안 무작위 점을 무게중심 쪽으로 당김
    let u = r();
    let v = r();
    if (u + v > 1) [u, v] = [1 - u, 1 - v];
    const a = pts[0];
    const b = pts[1];
    const c = pts[2];
    const q: Vec2 = [a[0] + (b[0] - a[0]) * u + (c[0] - a[0]) * v, a[1] + (b[1] - a[1]) * u + (c[1] - a[1]) * v];
    const g: Vec2 = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3];
    out.push({ facet: f.id, pos: fromFrame(fr, [g[0] + (q[0] - g[0]) * 0.8, g[1] + (q[1] - g[1]) * 0.8]) });
  }
  return out;
}

describe('사진 ↔ 벽 맞추기 (US-019)', () => {
  // 컴피 1 앞 6m, 왼쪽으로 조금 비켜 1.4m 높이에서 찍은 사진 (초점 거리 1500px)
  const truth = cameraLookingAt([13.4, 1.4, 6.5], [13.6, 1.8, 0.4], 1500, SIZE);

  it('맞춘 점으로 카메라를 풀면 알려진 점이 1cm 안으로 되돌아온다', () => {
    const section = sec('comp-1');
    const ids = sectionCorners(section).map((c) => c.id);
    const solved = solveCamera(section, SIZE, pinsFrom(truth, ids))!;
    expect(solved.rmsPx).toBeLessThan(0.05);
    expect(Math.abs(solved.camera.f - truth.f)).toBeLessThan(1);
    expect(length(sub(solved.camera.pos, truth.pos))).toBeLessThan(0.005);
    let worst = 0;
    for (const p of samplePoints(section, 200)) {
      const px = project(truth, p.pos);
      if (!px) continue;
      const hit = pointOnWall(solved.camera, section.facets, px);
      if (!hit) continue; // 다른 면에 가려진 점
      worst = Math.max(worst, length(sub(hit.pos, p.pos)));
    }
    expect(worst * 100).toBeLessThan(1);
  });

  it('점 4개만 맞춰도 풀리고, 2px 흔들림이 있어도 벽 위 오차는 몇 cm 안', () => {
    const section = sec('comp-2');
    const cam = cameraLookingAt([8.8, 1.5, 7.5], [8.6, 2.0, 0.5], 1600, SIZE);
    const ids = sectionCorners(section).map((c) => c.id);
    expect(solveCamera(section, SIZE, pinsFrom(cam, ids.slice(0, 3), section))).toBeNull();
    const four = solveCamera(section, SIZE, pinsFrom(cam, ids.slice(0, 4), section))!;
    expect(four.rmsPx).toBeLessThan(0.5);
    const noisy = solveCamera(section, SIZE, pinsFrom(cam, ids, section, 2, 3))!;
    let sum = 0;
    let n = 0;
    for (const p of samplePoints(section, 100, 11)) {
      const hit = pointOnWall(noisy.camera, section.facets, project(cam, p.pos)!);
      if (!hit) continue;
      sum += length(sub(hit.pos, p.pos));
      n++;
    }
    expect((sum / n) * 100).toBeLessThan(3);
    expect(noisy.errCm).toBeLessThan(2);
  });

  it('잘못 끌어 놓은 점이 있으면 어긋남이 커지고 그 점을 가리킨다', () => {
    const section = sec('comp-1');
    const ids = sectionCorners(section).map((c) => c.id);
    const pins = pinsFrom(truth, ids);
    pins[ids[3]] = [pins[ids[3]][0] + 160, pins[ids[3]][1] - 90];
    const a = alignPhoto(section, SIZE, pins);
    expect(a.mode).toBe('camera');
    expect(a.ok).toBe(false);
    expect(a.worst?.id).toBe(ids[3]);
  });

  it('사진이 담은 면만 맞춤으로 치고, 두 장을 합쳐야 모든 면이 된다', () => {
    const section = sec('comp-1');
    const ids = sectionCorners(section).map((c) => c.id);
    // 왼쪽(케이브 쪽, 옆벽이 안 보임) / 오른쪽(옆벽 쪽, 케이브 왼쪽 옆면이 안 보임)
    const left = cameraLookingAt([12.5, 1.5, 8], [12.6, 2.2, 0.5], 1500, SIZE);
    const right = cameraLookingAt([14, 1.6, 9], [15.8, 2.2, 1.5], 1400, SIZE);
    const cover = (cam: PhotoCamera) => {
      const visible = ids.filter((id) => {
        const q = project(cam, sectionCorners(section).find((c) => c.id === id)!.pos);
        return q && q[0] > 0 && q[0] < SIZE.width && q[1] > 0 && q[1] < SIZE.height;
      });
      return alignPhoto(section, SIZE, pinsFrom(cam, visible, section)).covered;
    };
    const a = cover(left);
    const b = cover(right);
    expect(a.length).toBeGreaterThan(0);
    expect(missingFacets(section, a).length).toBeGreaterThan(0);
    expect(missingFacets(section, [...a, ...b])).toEqual([]);
    const wide = cameraLookingAt([14, 1.6, 11], [14.5, 2.2, 1], 1100, SIZE);
    expect(coveredFacets(wide, section, SIZE).sort()).toEqual(section.facets.map((f) => f.id).sort());
  });

  it('점이 4개 미만이면 대강 맞춘 화면: 맞춘 점은 그 자리에 있다', () => {
    const section = sec('comp-3');
    const ids = sectionCorners(section).map((c) => c.id);
    const corners = new Map(sectionCorners(section).map((c) => [c.id, c.pos]));
    for (const n of [1, 2, 3]) {
      const pins: Pins = {};
      ids.slice(0, n).forEach((id, i) => (pins[id] = [400 + i * 300, 500 + i * 120]));
      const a = alignPhoto(section, SIZE, pins);
      expect(a.mode).toBe('guess');
      expect(a.ok).toBe(false);
      for (const id of Object.keys(pins)) {
        const q = a.project(corners.get(id)!)!;
        expect(Math.hypot(q[0] - pins[id][0], q[1] - pins[id][1])).toBeLessThan(1e-6);
      }
    }
    expect(fitPreviewTransform([], [])).toEqual([1, 0, 0, 0, 1, 0]);
  });

  it('기본 카메라는 섹션 전체를 사진 안에 담는다', () => {
    for (const s of model.sections) {
      const cam = guessCamera(s, SIZE);
      for (const c of sectionCorners(s)) {
        const q = project(cam, c.pos)!;
        expect(q[0]).toBeGreaterThan(0);
        expect(q[0]).toBeLessThan(SIZE.width);
        expect(q[1]).toBeGreaterThan(0);
        expect(q[1]).toBeLessThan(SIZE.height);
      }
    }
  });

  it('사진의 점은 가장 먼저 닿는 면으로 (케이브 천장이 안쪽 벽을 가림)', () => {
    const section = sec('comp-1');
    const ceiling = section.facets.find((f) => f.id === 'CV_T1')!;
    const fr = facetFrame(ceiling);
    const c = ceiling.points.reduce((s, p) => [s[0] + p[0] / 3, s[1] + p[1] / 3, s[2] + p[2] / 3] as Vec3, [0, 0, 0] as Vec3);
    const low = cameraLookingAt([12.2, 0.4, 2.5], c, 1300, SIZE);
    const hit = pointOnWall(low, section.facets, project(low, c)!)!;
    expect(hit.facet.id).toBe('CV_T1');
    expect(length(sub(hit.pos, c))).toBeLessThan(1e-6);
    expect(fr.n[1]).toBeLessThan(0); // 천장은 아래를 봄
  });

  it('20cm 격자 선분을 면마다 만든다', () => {
    const section = sec('comp-2');
    const cam = cameraLookingAt([8.8, 1.5, 7.5], [8.6, 2.0, 0.5], 1600, SIZE);
    const segs = gridSegments(cam, section.facets);
    // 패널 B(가로 약 3.7m, 세로 4.6m) 하나에도 40줄 넘게
    expect(segs.length).toBeGreaterThan(40);
    for (const [a, b] of segs) expect(Number.isFinite(a[0] + a[1] + b[0] + b[1])).toBe(true);
  });
});

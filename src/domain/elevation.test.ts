import { describe, expect, it } from 'vitest';
import { buildFacet, wallModel, type WallSection } from './geometry.ts';
import { buildElevation, elevationViewport, holdTo2d } from './elevation.ts';
import { type Vec3, lerp } from './vec.ts';
import { pointInPolygon2 } from './vec.ts';

// 시험용: 뒤 벽(직벽 4×4m) + 오른쪽 옆벽(직벽, 깊이 2m) + 뒤 벽 위에 30° 오버행 면
function syntheticSection(): WallSection {
  const v: Record<string, Vec3> = {
    A: [0, 0, 0],
    B: [4, 0, 0],
    C: [4, 3, 0],
    D: [0, 3, 0],
    E: [4, 0, 2],
    F: [4, 3, 2],
    G: [0, 3 + 2 * Math.cos(Math.PI / 6), 2 * Math.sin(Math.PI / 6)],
    H: [4, 3 + 2 * Math.cos(Math.PI / 6), 2 * Math.sin(Math.PI / 6)],
  };
  const orient: Vec3 = [1, 2, 10];
  const facets = [
    buildFacet('t', { id: 'back', v: ['A', 'B', 'C', 'D'], color: 'plywood' }, v, orient),
    buildFacet('t', { id: 'over', v: ['D', 'C', 'H', 'G'], color: 'plywood' }, v, orient),
    // 옆벽은 -x 쪽(안쪽)을 봄: orient가 x=1이라 그쪽을 향함
    buildFacet('t', { id: 'side', v: ['B', 'E', 'F', 'C'], color: 'plywood' }, v, orient),
  ];
  return { id: 'test-1', label: '시험', wallKey: 'test', no: 1, floor: '1F', facets, maxAngleDeg: 30, angleClass: 'overhang' };
}

describe('2D 정면도 펼치기', () => {
  it('정면을 보는 면은 정면 투영 (x, y)', () => {
    const e = buildElevation(syntheticSection());
    const back = e.facets.find((f) => f.facet.id === 'back')!;
    expect(back.mode).toBe('front');
    expect(back.to2d([1.5, 2.2, 0])).toEqual([1.5, 2.2]);
    // 오버행 면도 정면에서 보임 → 투영 (높이는 줄어 보임)
    const over = e.facets.find((f) => f.facet.id === 'over')!;
    expect(over.mode).toBe('front');
  });

  it('옆벽은 맞닿은 모서리를 경첩으로 바깥쪽에 펼치고, 면 안의 길이는 그대로', () => {
    const e = buildElevation(syntheticSection());
    const side = e.facets.find((f) => f.facet.id === 'side')!;
    expect(side.mode).toBe('unfold');
    // 경첩(뒤 벽 오른쪽 모서리 x=4)에서 오른쪽으로 2m
    const xs = side.points2d.map((p) => p[0]);
    expect(Math.min(...xs)).toBeCloseTo(4);
    expect(Math.max(...xs)).toBeCloseTo(6);
    // 옆벽 위 점 (깊이 1.2m, 높이 2m) → (5.2, 2)
    const p = side.to2d([4, 2, 1.2]);
    expect(p[0]).toBeCloseTo(5.2);
    expect(p[1]).toBeCloseTo(2);
  });

  it('꺾이는 선: 뒤 벽–오버행(30°), 뒤 벽–옆벽(90°)', () => {
    const e = buildElevation(syntheticSection());
    const bends = e.folds.map((f) => Math.round(f.bendDeg)).sort((a, b) => a - b);
    expect(bends).toEqual([30, 90]);
  });

  it('아라점: 컴피 3 왼쪽 옆벽은 왼쪽(x<0), 컴피 1 오른쪽 옆벽은 오른쪽으로 펼쳐짐', () => {
    const model = wallModel();
    const e3 = buildElevation(model.sections.find((s) => s.id === 'comp-3')!);
    const sl = e3.facets.find((f) => f.facet.id === 'SL')!;
    expect(sl.mode).toBe('unfold');
    expect(Math.max(...sl.points2d.map((p) => p[0]))).toBeLessThanOrEqual(0.001);

    const e1 = buildElevation(model.sections.find((s) => s.id === 'comp-1')!);
    for (const id of ['SR', 'SRK']) {
      const f = e1.facets.find((x) => x.facet.id === id)!;
      expect(f.mode).toBe('unfold');
      expect(Math.min(...f.points2d.map((p) => p[0]))).toBeGreaterThan(17.6);
    }
  });

  it('옆벽은 높이 그대로, 같은 높이의 경첩에서 수평 거리 그대로 (컴피 1 오른쪽 옆벽)', () => {
    const model = wallModel();
    const e1 = buildElevation(model.sections.find((s) => s.id === 'comp-1')!);
    const sr = e1.facets.find((x) => x.facet.id === 'SR')!;
    const C_TR = model.verts.C_TR;
    // 옆벽 앞 아래 (깊이 4.25m, 높이 0): 경첩 바닥은 뒤 벽 모서리(z=0) → x = 17.7 + 4.25
    const p0 = sr.to2d([17.7, 0, 4.25]);
    expect(p0[0]).toBeCloseTo(17.7 + 4.25, 3);
    expect(p0[1]).toBeCloseTo(0, 6);
    // 높이 3.56m: 경첩 z = C_TR.z × 3.56 / 4.5
    const p1 = sr.to2d([17.7, 3.56, 4.25]);
    expect(p1[0]).toBeCloseTo(17.7 + 4.25 - (C_TR[2] * 3.56) / 4.5, 3);
    expect(p1[1]).toBeCloseTo(3.56, 6);
    for (const [i, p] of sr.facet.points.entries()) expect(sr.points2d[i][1]).toBeCloseTo(p[1], 6);
  });

  it('면 안의 점은 정면도에서도 그 면 다각형 안에 들어간다', () => {
    for (const s of wallModel().sections) {
      const e = buildElevation(s);
      for (const ef of e.facets) {
        const [a, b, c] = ef.facet.points;
        const p = lerp(lerp(a, b, 0.3), c, 0.3);
        expect(pointInPolygon2(holdTo2d(e, ef.facet.id, p), ef.points2d)).toBe(true);
      }
    }
  });

  it('SVG 좌표: 왼쪽 위가 여백만큼 떨어진 (pad, pad), 단위 cm, y 아래쪽 +', () => {
    const e = buildElevation(syntheticSection());
    const vp = elevationViewport(e, 10);
    const top = Math.max(...e.facets.flatMap((f) => f.points2d.map((p) => p[1])));
    expect(vp.toSvg([0, top])).toEqual([10, 10]);
    const [, y0] = vp.toSvg([0, 0]);
    expect(y0).toBeCloseTo(top * 100 + 10);
  });
});

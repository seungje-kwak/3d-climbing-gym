import { describe, expect, it } from 'vitest';
import { angleClassOf, buildWallModel, wallAngleDeg, wallModel } from './geometry.ts';

describe('벽 각도와 각도 구간', () => {
  it('법선 방향으로 각도를 잰다 (수직 0°, 오버행 +, 슬랩 −)', () => {
    expect(wallAngleDeg([0, 0, 1])).toBeCloseTo(0);
    expect(wallAngleDeg([0, -Math.sin(Math.PI / 6), Math.cos(Math.PI / 6)])).toBeCloseTo(30);
    expect(wallAngleDeg([0, Math.sin(Math.PI / 12), Math.cos(Math.PI / 12)])).toBeCloseTo(-15);
    expect(wallAngleDeg([0, -1, 0])).toBeCloseTo(90);
  });

  it('구간 경계: 0° 미만 슬랩, 0~10 수직, 11~30 오버행, 31~ 급경사 (반올림)', () => {
    expect(angleClassOf(-0.6)).toBe('slab');
    expect(angleClassOf(-0.4)).toBe('vertical');
    expect(angleClassOf(10.4)).toBe('vertical');
    expect(angleClassOf(10.6)).toBe('overhang');
    expect(angleClassOf(30.4)).toBe('overhang');
    expect(angleClassOf(30.6)).toBe('steep');
  });
});

describe('아라점 벽 모델', () => {
  const model = wallModel();

  it('섹션 3개, 프레임 면은 클라이밍 면에서 빠짐', () => {
    expect(model.sections.map((s) => s.id).sort()).toEqual(['comp-1', 'comp-2', 'comp-3']);
    for (const s of model.sections) expect(s.facets.every((f) => f.color !== 'frame')).toBe(true);
  });

  it('섹션 id에서 벽 키와 번호를 꺼낸다', () => {
    const s = model.sections.find((x) => x.id === 'comp-1')!;
    expect(s.wallKey).toBe('comp');
    expect(s.no).toBe(1);
  });

  it('면 법선은 모두 사람 쪽(앞)을 본다', () => {
    for (const s of model.sections) for (const f of s.facets) expect(f.area).toBeGreaterThan(0);
    const back = model.sections.find((s) => s.id === 'comp-2')!.facets.find((f) => f.id === 'B')!;
    expect(back.normal[2]).toBeGreaterThan(0.9);
  });

  it('케이브가 있는 컴피 1은 급경사', () => {
    expect(model.sections.find((s) => s.id === 'comp-1')!.angleClass).toBe('steep');
  });

  it('onEdge 정점은 모서리 위 정확한 높이에 놓인다', () => {
    const m = buildWallModel({
      vertices: { A: [0, 0, 0], B: [0, 4, 2], C: { onEdge: ['A', 'B', 1] } },
      sections: [],
      orientTarget: [0, 0, 10],
    });
    expect(m.verts.C).toEqual([0, 1, 0.5]);
  });
});

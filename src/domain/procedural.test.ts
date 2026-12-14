import { describe, expect, it } from 'vitest';
import { wallModel } from './geometry.ts';
import { generateProceduralSnapshot } from './procedural.ts';
import { validateProblemHolds } from './problem.ts';
import { isGradeId } from './grades.ts';
import { distanceToPlane } from './geometry.ts';

describe('절차 생성 스냅샷 (개발·시연용)', () => {
  const model = wallModel();
  const snap = generateProceduralSnapshot(model);

  it('같은 입력이면 결과가 같다', () => {
    expect(JSON.stringify(generateProceduralSnapshot(model))).toBe(JSON.stringify(snap));
    expect(JSON.stringify(generateProceduralSnapshot(model, 1))).not.toBe(JSON.stringify(snap));
  });

  it('섹션마다 세트 1개, 문제 6개 이상, slug 형식', () => {
    expect(snap.sets).toHaveLength(3);
    for (const set of snap.sets) {
      expect(set.problems.length).toBeGreaterThanOrEqual(6);
      const sec = model.sections.find((s) => s.id === set.sectionId)!;
      set.problems.forEach((p, i) => expect(p.slug).toBe(`comp-${sec.no}-${i + 1}`));
    }
  });

  it('모든 문제가 문제 규칙을 통과하고, 홀드 키가 실제로 있다', () => {
    for (const set of snap.sets) {
      const keys = new Set(set.holds.map((h) => h.key));
      for (const p of set.problems) {
        expect(isGradeId(p.gradeId)).toBe(true);
        for (const ref of p.holds) expect(keys.has(ref.key)).toBe(true);
        const errs = validateProblemHolds(
          p.holds.map((r) => ({ key: r.key, role: r.role, sectionId: set.sectionId, setId: 'x' })),
        );
        expect(errs).toEqual([]);
      }
    }
  });

  it('홀드는 자기 면 위에 있다 (1mm 이내)', () => {
    for (const set of snap.sets) {
      const sec = model.sections.find((s) => s.id === set.sectionId)!;
      for (const h of set.holds) {
        const f = sec.facets.find((x) => x.id === h.facet)!;
        expect(f).toBeDefined();
        expect(distanceToPlane(f, h.pos)).toBeLessThan(0.002);
      }
    }
  });
});

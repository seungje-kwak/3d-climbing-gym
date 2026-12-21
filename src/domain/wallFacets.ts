// 섹션·면 요약 (서버 함수가 홀드 위치를 확인할 때 씀). supabase/functions/_shared/wallFacets.json은
// `npm run gen:wall-facets`로 이 함수의 결과를 적은 것 (shared-rules.test.ts가 같은지 확인)
import type { WallModel } from './geometry.ts';
import type { SectionInfo } from './photoSet.ts';

const r6 = (x: number) => Math.round(x * 1e6) / 1e6 + 0; // -0 → 0 (JSON에 적으면 0이 되므로)

export function wallFacetSummary(model: WallModel): Record<string, SectionInfo> {
  return Object.fromEntries(
    model.sections.map((s) => [
      s.id,
      {
        label: s.label,
        maxAngleDeg: r6(s.maxAngleDeg),
        angleClass: s.angleClass,
        facets: s.facets.map((f) => ({
          id: f.id,
          points: f.points.map((p) => [r6(p[0]), r6(p[1]), r6(p[2])] as [number, number, number]),
          normal: [r6(f.normal[0]), r6(f.normal[1]), r6(f.normal[2])] as [number, number, number],
        })),
      },
    ]),
  );
}

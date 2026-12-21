// 서버에서 받은 암장 데이터 + 벽 모델을 화면에서 쓰기 좋게 묶음
import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useApi } from './ApiContext.tsx';
import type { GymData, HoldRow, ProblemRow, SetRow } from '../api/types.ts';
import { wallModel, SECTION_ORDER, type WallSection } from '../domain/geometry.ts';
import { buildElevation, type Elevation } from '../domain/elevation.ts';

export const GYM_SLUG = 'ara';

export interface GymView {
  data: GymData;
  sections: WallSection[];
  sectionById: Map<string, WallSection>;
  activeSet: Map<string, SetRow>;
  setById: Map<string, SetRow>;
  holdById: Map<string, HoldRow>;
  holdsBySet: Map<string, HoldRow[]>;
  problemBySlug: Map<string, ProblemRow>;
  problemById: Map<string, ProblemRow>;
  /** 홀드 id → 그 홀드를 쓰는 문제 */
  problemsByHold: Map<string, ProblemRow[]>;
  elevation(sectionId: string): Elevation;
}

export function buildGymView(data: GymData): GymView {
  const model = wallModel();
  const sections = SECTION_ORDER.map((id) => model.sections.find((s) => s.id === id)!).filter(Boolean);
  const group = <K, V>(items: V[], key: (v: V) => K) => {
    const m = new Map<K, V[]>();
    for (const it of items) {
      const k = key(it);
      if (!m.has(k)) m.set(k, []);
      m.get(k)!.push(it);
    }
    return m;
  };
  const problemsByHold = new Map<string, ProblemRow[]>();
  for (const p of data.problems) {
    for (const h of p.holds) {
      if (!problemsByHold.has(h.holdId)) problemsByHold.set(h.holdId, []);
      problemsByHold.get(h.holdId)!.push(p);
    }
  }
  const elevCache = new Map<string, Elevation>();
  return {
    data,
    sections,
    sectionById: new Map(sections.map((s) => [s.id, s])),
    activeSet: new Map(data.sets.filter((s) => s.status === 'active').map((s) => [s.sectionId, s])),
    setById: new Map(data.sets.map((s) => [s.id, s])),
    holdById: new Map(data.holds.map((h) => [h.id, h])),
    holdsBySet: group(data.holds, (h) => h.setId),
    problemBySlug: new Map(data.problems.map((p) => [p.slug, p])),
    problemById: new Map(data.problems.map((p) => [p.id, p])),
    problemsByHold,
    elevation(sectionId) {
      if (!elevCache.has(sectionId)) elevCache.set(sectionId, buildElevation(model.sections.find((s) => s.id === sectionId)!));
      return elevCache.get(sectionId)!;
    },
  };
}

export function useGym() {
  const { api } = useApi();
  const q = useQuery({ queryKey: ['gym', GYM_SLUG], queryFn: () => api.getGymData(GYM_SLUG), staleTime: 60_000 });
  const view = useMemo(() => (q.data ? buildGymView(q.data) : null), [q.data]);
  return { ...q, view };
}

/** 문제의 세팅일·철거 예정일: 관리 화면에서 문제마다 정했으면 그 값, 아니면 세트의 날짜 (US-017) */
export const problemDates = (p: ProblemRow, set: SetRow | undefined) => ({
  setOn: p.setOn ?? set?.setAt ?? null,
  plannedRemovalAt: p.plannedRemovalAt ?? set?.plannedRemovalAt ?? null,
});

/** 활성 문제 (숨김 제외) */
export const isActive = (p: ProblemRow, view: GymView) => p.status === 'active' && view.setById.get(p.setId)?.status === 'active';

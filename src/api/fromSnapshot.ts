// 세트 스냅샷 → 화면용 데이터 (목 백엔드와 테스트가 씀)
import type { Snapshot } from '../domain/snapshot.ts';
import type { GymData, HoldRow, ProblemRow, SetRow } from './types.ts';

export function snapshotToGymData(snap: Snapshot, gymName = '픽스볼더 아라점'): GymData {
  const sets: SetRow[] = [];
  const holds: HoldRow[] = [];
  const problems: ProblemRow[] = [];
  for (const s of snap.sets) {
    const setId = `${s.sectionId}-s${s.setNo}`;
    sets.push({
      id: setId,
      sectionId: s.sectionId,
      setNo: s.setNo,
      source: s.source,
      status: 'active',
      setAt: s.setAt,
      removedAt: null,
      plannedRemovalAt: s.plannedRemovalAt,
      positionErrorCm: s.positionErrorCm,
      photo: null,
    });
    for (const h of s.holds) holds.push({ ...h, id: `${setId}-${h.key}`, setId, sectionId: s.sectionId });
    for (const p of s.problems) {
      problems.push({
        id: `p-${p.slug}`,
        slug: p.slug,
        kind: 'official',
        sectionId: s.sectionId,
        setId,
        name: p.name,
        gradeId: p.gradeId,
        setterName: p.setterName,
        creatorId: null,
        creatorNickname: null,
        footRule: p.footRule,
        description: '',
        angleClass: p.angleClass,
        mainHoldType: p.mainHoldType,
        styleTags: p.styleTags,
        status: 'active',
        setOn: null,
        plannedRemovalAt: null,
        hiddenReason: null,
        holds: p.holds.map((r) => ({ holdId: `${setId}-${r.key}`, role: r.role })),
        videoCount: 0,
        createdAt: `${s.setAt}T10:00:00Z`,
      });
    }
  }
  return { gym: { slug: snap.gym, name: gymName }, sets, holds, problems };
}

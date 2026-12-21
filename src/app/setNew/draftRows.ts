// 초안 홀드 → 화면 홀드 행 (정면도·3D 미리 보기가 같은 그림을 쓰게)
import type { HoldRow } from '../../api/types.ts';
import { polygonCentroid } from '../../domain/holdMeasure.ts';
import type { DraftHold } from '../../domain/setDraft.ts';
import type { Vec2 } from '../../domain/vec.ts';

export const DRAFT_SET_ID = 'draft';

export function draftHoldRows(holds: readonly DraftHold[], sectionId: string): HoldRow[] {
  const byId = new Map(holds.map((h) => [h.id, h]));
  return holds.map((h) => ({
    id: h.id,
    setId: DRAFT_SET_ID,
    sectionId,
    key: h.id,
    kind: h.kind,
    facet: h.facet,
    pos: h.pos,
    rotDeg: h.rotDeg,
    sizeWcm: h.sizeWcm,
    sizeHcm: h.sizeHcm,
    type: h.type,
    colorHex: h.colorHex,
    colorName: h.colorName,
    ...(h.onVolume && byId.has(h.onVolume) ? { onVolumeKey: h.onVolume } : {}),
  }));
}

export const centroid = (poly: Vec2[]): Vec2 => (poly.length >= 3 ? polygonCentroid(poly) : (poly[0] ?? [0, 0]));

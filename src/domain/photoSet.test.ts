import { describe, expect, it } from 'vitest';
import { wallModel } from './geometry.ts';
import { GRADES } from './grades.ts';
import { cameraLookingAt, coveredFacets, facetFrame, fromFrame, sectionCorners, project, toFrame } from './photoAlign.ts';
import { detectByColor, facetMapFor, pxPerCm } from './holdDetect.ts';
import { renderSyntheticPhoto, type SyntheticHold } from './syntheticPhoto.ts';
import {
  GRADE_LABEL,
  chooseShape,
  onFacet,
  photoSetSlug,
  problemNames,
  publishSummary,
  sortProblems,
  undoBlockReason,
  validatePublish,
  type PublishPayload,
} from './photoSet.ts';
import {
  buildPayload,
  holdReducer,
  holdsFromDetections,
  mergeDraftHolds,
  outlineIn,
  mergeTwo,
  needsCheck,
  newDraft,
  pruneProblems,
  sectionTally,
  startHoldHistory,
  type DraftHold,
  type PhotoContext,
  type SetDraft,
} from './setDraft.ts';
import { wallFacetSummary } from './wallFacets.ts';
import type { Vec3 } from './vec.ts';

const model = wallModel();
const section = model.sections.find((s) => s.id === 'comp-2')!;
const info = wallFacetSummary(model)['comp-2'];
const SIZE = { width: 1280, height: 960 };
const cam = cameraLookingAt([7.9, 1.6, 7.0], [7.8, 2.2, 0.8], 1000, SIZE);
const B = section.facets.find((f) => f.id === 'B')!;
const onB = (dx: number, dy: number): Vec3 => {
  const fr = facetFrame(B);
  const c = B.points.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4] as Vec3, [0, 0, 0] as Vec3);
  const q = toFrame(fr, c);
  return fromFrame(fr, [q[0] + dx, q[1] + dy]);
};
// 아래에서 위로 한 줄: 시작(초록) → 손 3개 → 완등, 옆에 발
const truth: SyntheticHold[] = [
  { facet: 'B', pos: onB(-0.4, -1.3), wCm: 16, hCm: 11, rotDeg: 0, colorHex: '#3aa655', kind: 'hold' },
  { facet: 'B', pos: onB(-0.2, -0.6), wCm: 15, hCm: 10, rotDeg: 10, colorHex: '#3aa655', kind: 'hold' },
  { facet: 'B', pos: onB(-0.4, 0.1), wCm: 12, hCm: 4, rotDeg: 0, colorHex: '#3aa655', kind: 'hold' },
  { facet: 'B', pos: onB(-0.1, 0.8), wCm: 26, hCm: 5, rotDeg: -5, colorHex: '#3aa655', kind: 'hold' },
  { facet: 'B', pos: onB(-0.3, 1.5), wCm: 18, hCm: 12, rotDeg: 0, colorHex: '#3aa655', kind: 'hold' },
  { facet: 'B', pos: onB(-0.6, -1.9), wCm: 7, hCm: 3, rotDeg: 0, colorHex: '#3aa655', kind: 'hold' },
  { facet: 'B', pos: onB(0.9, 0.0), wCm: 15, hCm: 12, rotDeg: 0, colorHex: '#d7322b', kind: 'hold' },
];

function draftFromSynthetic(): SetDraft {
  const img = renderSyntheticPhoto(cam, SIZE, section.facets, truth, { seed: 5 });
  const map = facetMapFor(cam, section.facets, SIZE.width, SIZE.height);
  const dets = detectByColor(img, map, section.facets.length, pxPerCm(cam, section.facets));
  const ctx: PhotoContext = { photoId: 'p1', camera: cam, facets: section.facets, img, scale: 1 };
  const holds = holdsFromDetections(ctx, dets, 0);
  const pins = Object.fromEntries(sectionCorners(section).map((c) => [c.id, project(cam, c.pos)!]));
  const d = newDraft('comp-2', '2026-12-20', '2027-01-17');
  return {
    ...d,
    photos: [
      {
        id: 'p1',
        blobKey: 'blob-1',
        width: SIZE.width,
        height: SIZE.height,
        pins,
        camera: cam,
        errCm: 0.4,
        covered: coveredFacets(cam, section, SIZE),
      },
    ],
    detections: dets.map((x) => ({ ...x, photoId: 'p1' })),
    holds,
    detector: 'color',
  };
}

/** 그린 홀드 i에 가장 가까운 초안 홀드 */
const nearest = (holds: DraftHold[], p: Vec3) =>
  holds.reduce((a, b) =>
    Math.hypot(...(b.pos.map((v, i) => v - p[i]) as Vec3)) < Math.hypot(...(a.pos.map((v, i) => v - p[i]) as Vec3)) ? b : a,
  );

describe('사진 세팅 등록 초안 → 공개 내용 (US-020~023)', () => {
  const draft = draftFromSynthetic();

  it('찾은 홀드로 문제를 묶어 공개 내용을 만들면 서버 규칙을 통과한다', () => {
    expect(draft.holds).toHaveLength(truth.length);
    const ids = truth.map((t) => nearest(draft.holds, t.pos).id);
    const problems = [
      {
        id: 'q1',
        gradeId: 'green' as const,
        name: '',
        setterName: '세터',
        styleTags: [],
        plannedRemovalAt: null,
        holds: [
          { holdId: ids[0], role: 'start' as const },
          { holdId: ids[1], role: 'hand' as const },
          { holdId: ids[2], role: 'hand' as const },
          { holdId: ids[3], role: 'hand' as const },
          { holdId: ids[4], role: 'top' as const },
          { holdId: ids[5], role: 'foot' as const },
        ],
      },
    ];
    const { payload, keyOf } = buildPayload({ ...draft, problems }, { p1: 'set-photos/abc.webp' });
    expect(validatePublish(payload, info)).toEqual([]);
    expect(payload.photos[0].fileKey).toBe('set-photos/abc.webp');
    expect(payload.problems[0].footRule).toBe('selected');
    // 키는 왼쪽 → 오른쪽: 빨강(오른쪽)이 마지막
    expect(keyOf.get(ids[6])).toBe(`H${truth.length}`);
    expect(payload.detections.every((d) => d.action === 'kept')).toBe(true);
    expect(payload.holds.every((h) => h.shape.startsWith('basic:'))).toBe(true);
    expect(sectionTally(draft.holds, problems)).toEqual({ problems: 1, byGrade: [{ gradeId: 'green', count: 1 }], unusedHolds: 1 });
  });

  it('규칙을 어기면 문장으로 알려 준다', () => {
    const base = buildPayload(
      {
        ...draft,
        problems: [
          {
            id: 'q',
            gradeId: 'red',
            name: '',
            setterName: '',
            styleTags: [],
            plannedRemovalAt: null,
            holds: [{ holdId: draft.holds[0].id, role: 'start' }],
          },
        ],
      },
      {},
    ).payload;
    const errs = validatePublish(base, info);
    expect(errs.some((e) => e.includes('완등 홀드는 정확히 1개'))).toBe(true);
    const noCover: PublishPayload = { ...base, photos: base.photos.map((p) => ({ ...p, covered: ['B'] })) };
    expect(validatePublish(noCover, info).some((e) => e.includes('맞추지 않은 면이 있어요: G2'))).toBe(true);
    const offWall: PublishPayload = {
      ...base,
      holds: base.holds.map((h, i) => (i ? h : { ...h, pos: [h.pos[0], h.pos[1], h.pos[2] + 1] as Vec3 })),
    };
    expect(validatePublish(offWall, info)).toContain('홀드 정보가 올바르지 않아요 (위치)');
    expect(validatePublish({ ...base, problems: [] }, info)).toContain('문제를 하나 이상 묶어 주세요');
    expect(validatePublish({ ...base, plannedRemovalAt: '2026-12-01' }, info)).toContain('철거 예정일은 세팅일 뒤여야 해요');
    expect(validatePublish(base, null)).toEqual(['섹션을 골라 주세요']);
  });

  it('면 위인지: 볼륨 앞(45cm 안)까지는 되고 면 밖은 안 됨', () => {
    const f = info.facets.find((x) => x.id === 'B')!;
    const p = onB(0, 0);
    expect(onFacet(f, p)).toBe(true);
    expect(onFacet(f, [p[0] + f.normal[0] * 0.3, p[1] + f.normal[1] * 0.3, p[2] + f.normal[2] * 0.3])).toBe(true);
    expect(onFacet(f, [p[0] - f.normal[0] * 0.2, p[1] - f.normal[1] * 0.2, p[2] - f.normal[2] * 0.2])).toBe(false);
    expect(onFacet(f, onB(3, 0))).toBe(false);
  });
});

describe('확인·고치기 (US-021)', () => {
  const draft = draftFromSynthetic();
  const [a, b] = draft.holds;

  it('종류·색 바꾸기, 지우기, 되돌리기·다시 하기', () => {
    let h = startHoldHistory(draft.holds);
    h = holdReducer(h, { type: 'setType', id: a.id, holdType: 'sloper' });
    expect(h.present.find((x) => x.id === a.id)).toMatchObject({ type: 'sloper', typeCheck: false, edited: true });
    h = holdReducer(h, { type: 'setColor', id: a.id, hex: '#2d6fd2', name: '파랑' });
    h = holdReducer(h, { type: 'delete', ids: [b.id] });
    expect(h.present).toHaveLength(draft.holds.length - 1);
    h = holdReducer(h, { type: 'undo' });
    expect(h.present).toHaveLength(draft.holds.length);
    h = holdReducer(h, { type: 'redo' });
    expect(h.present).toHaveLength(draft.holds.length - 1);
    // 아무것도 안 바뀌면 같은 상태
    expect(holdReducer(h, { type: 'setType', id: 'nope', holdType: 'jug' })).toBe(h);
  });

  it('홀드 ↔ 볼륨: 볼륨이 홀드가 되면 그 위의 홀드는 벽에 붙음', () => {
    const vol: DraftHold = { ...a, id: 'v', kind: 'volume', type: 'volume', onVolume: null };
    const on: DraftHold = { ...b, id: 'o', onVolume: 'v' };
    let h = startHoldHistory([vol, on]);
    h = holdReducer(h, { type: 'toggleKind', id: 'v' });
    expect(h.present[0].kind).toBe('hold');
    expect(h.present[0].type).not.toBe('volume');
    expect(h.present[1].onVolume).toBeNull();
    h = holdReducer(h, { type: 'toggleKind', id: 'v' });
    expect(h.present[0]).toMatchObject({ kind: 'volume', type: 'volume' });
    // 볼륨을 지우면 붙어 있던 홀드도 벽으로
    const h2 = holdReducer(startHoldHistory([vol, on]), { type: 'delete', ids: ['v'] });
    expect(h2.present[0].onVolume).toBeNull();
  });

  it('잘못 나뉜 둘 합치기, 확인 필요 표시, 문제에서 지운 홀드 빼기', () => {
    const img = renderSyntheticPhoto(cam, SIZE, section.facets, truth, { seed: 5 });
    const ctx: PhotoContext = { photoId: 'p1', camera: cam, facets: section.facets, img, scale: 1 };
    const m = mergeTwo(a, b, ctx)!;
    expect(m.sizeHcm).toBeGreaterThan(Math.max(a.sizeHcm, b.sizeHcm));
    expect(m.edited).toBe(true);
    expect(mergeTwo(a, { ...b, photoId: 'p2', frontal: 1 }, ctx)!.photoId).toBe('p2');
    expect(needsCheck({ ...a, confidence: 0.4, typeCheck: false })).toBe(true);
    expect(needsCheck({ ...a, confidence: null, typeCheck: false })).toBe(false);
    const problems = pruneProblems(
      [
        {
          id: 'q',
          gradeId: 'red',
          name: '',
          setterName: '',
          styleTags: [],
          plannedRemovalAt: null,
          holds: [
            { holdId: a.id, role: 'start' },
            { holdId: 'gone', role: 'top' },
          ],
        },
      ],
      draft.holds,
    );
    expect(problems[0].holds).toEqual([{ holdId: a.id, role: 'start' }]);
  });

  it('여러 사진: 같은 홀드는 정면에 가까운 사진 것만 남기고, 다른 사진 윤곽도 함께 공개', () => {
    const n = draft.detections.length;
    const twin = draft.holds.map((h, i) => ({
      ...h,
      id: `${h.id}-2`,
      photoId: 'p2',
      frontal: h.frontal - 0.1,
      pos: [h.pos[0] + 0.01, h.pos[1], h.pos[2]] as Vec3,
      polygon: h.polygon.map(([x, y]) => [x + 40, y] as [number, number]),
      detection: n + i,
    }));
    const merged = mergeDraftHolds([...twin, ...draft.holds]);
    expect(merged.map((h) => h.id).sort()).toEqual(draft.holds.map((h) => h.id).sort());
    const first = merged.find((h) => h.id === draft.holds[0].id)!;
    expect(first.also).toEqual([{ photoId: 'p2', polygon: twin[0].polygon, detection: n }]);
    expect(outlineIn(first, 'p2')).toEqual(twin[0].polygon);
    expect(outlineIn(first, 'p1')).toEqual(draft.holds[0].polygon);
    expect(outlineIn(first, 'p3')).toBeNull();
    // 다른 사진 것을 손으로 합쳐도 윤곽이 남음
    expect(mergeTwo(draft.holds[0], twin[0], null)!.also).toEqual([{ photoId: 'p2', polygon: twin[0].polygon, detection: n }]);

    const two: SetDraft = {
      ...draft,
      photos: [...draft.photos, { ...draft.photos[0], id: 'p2', blobKey: 'blob-2' }],
      detections: [...draft.detections, ...twin.map((h) => ({ polygon: h.polygon, cls: h.kind, score: 0.9, photoId: 'p2' }))],
      holds: merged,
      problems: [
        {
          id: 'q1',
          gradeId: 'green',
          name: '',
          setterName: '',
          styleTags: [],
          plannedRemovalAt: null,
          holds: [
            { holdId: merged[0].id, role: 'start' },
            { holdId: merged[1].id, role: 'hand' },
            { holdId: merged[2].id, role: 'top' },
          ],
        },
      ],
    };
    const { payload, keyOf } = buildPayload(two, {});
    expect(validatePublish(payload, info)).toEqual([]);
    const h1 = payload.holds.find((h) => h.key === keyOf.get(first.id))!;
    expect(h1.photo).toBe(0);
    expect(h1.outlines).toHaveLength(1);
    expect(h1.outlines![0].photo).toBe(1);
    // 합쳐진 쪽의 찾은 것 기록은 지운 것이 아니라 남긴 홀드에 붙음
    expect(payload.detections).toHaveLength(2 * n);
    expect(payload.detections.every((d) => d.action === 'kept' && d.holdKey)).toBe(true);
    // 윤곽이 잘못되면 거부
    const bad = {
      ...payload,
      holds: payload.holds.map((h) => (h.key === h1.key ? { ...h, outlines: [{ photo: 0, polygon: h.polygon! }] } : h)),
    };
    expect(validatePublish(bad, info)).toContain('홀드 정보가 올바르지 않아요 (윤곽)');
  });
});

describe('이름·순서·모양·요약·되돌리기', () => {
  it('이름 기본값은 "{섹션} {테이프 색} {n}", 테이프 색 쉬운 순', () => {
    const ps = sortProblems([
      { name: '', gradeId: 'red' },
      { name: ' 내 이름 ', gradeId: 'white' },
      { name: '', gradeId: 'red' },
      { name: '', gradeId: 'white' },
    ]);
    expect(ps.map((p) => p.gradeId)).toEqual(['white', 'white', 'red', 'red']);
    expect(problemNames(ps, '컴피 2')).toEqual(['내 이름', '컴피 2 흰색 2', '컴피 2 빨강 1', '컴피 2 빨강 2']);
    expect(photoSetSlug('comp-2', 2, 3)).toBe('comp-2-s2-3');
    expect(photoSetSlug('comp-2', 1, 3)).toBe('comp-2-3');
    expect(Object.fromEntries(GRADES.map((g) => [g.id, g.label]))).toEqual(GRADE_LABEL);
  });

  it('3D 모양: 카탈로그가 있으면 같은 종류 중 크기가 가장 가까운 것, 없으면 기본 모양', () => {
    expect(chooseShape('jug', 16, 11)).toEqual({ catalogId: null, shape: 'basic:jug' });
    const catalog = [
      { id: 'j-s', type: 'jug', wCm: 10, hCm: 7 },
      { id: 'j-m', type: 'jug', wCm: 17, hCm: 12 },
      { id: 'c-m', type: 'crimp', wCm: 16, hCm: 11 },
    ];
    expect(chooseShape('jug', 16, 11, catalog)).toEqual({ catalogId: 'j-m', shape: 'catalog:j-m' });
    expect(chooseShape('volume', 60, 50, catalog).shape).toBe('basic:volume');
  });

  it('공개 요약과 되돌리기 조건', () => {
    expect(
      publishSummary(
        { problems: [{}, {}] as never, holds: [{}, {}, {}] as never },
        {
          official: [{ status: 'active' }, { status: 'hidden' }, { status: 'archived' }],
          user: [{ status: 'active' }, { status: 'draft' }],
        },
      ),
    ).toEqual({ newProblems: 2, newHolds: 3, archivedOfficial: 2, archivedUser: 1 });
    const at = '2026-12-20T10:00:00Z';
    const t = Date.parse(at);
    expect(undoBlockReason(at, t + 3600_000, 0, 0)).toBeNull();
    expect(undoBlockReason(at, t + 25 * 3600_000, 0, 0)).toContain('24시간');
    expect(undoBlockReason(at, t + 60_000, 2, 0)).toContain('영상이 2개');
    expect(undoBlockReason(at, t + 60_000, 0, 1)).toContain('유저 문제가 1개');
  });
});

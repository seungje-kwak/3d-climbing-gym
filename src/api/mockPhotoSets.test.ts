import { describe, expect, it } from 'vitest';
import type { GymRole } from '../domain/account.ts';
import { wallModel } from '../domain/geometry.ts';
import { cameraLookingAt, coveredFacets, facetFrame, fromFrame, toFrame } from '../domain/photoAlign.ts';
import type { PublishPayload } from '../domain/photoSet.ts';
import { generateProceduralSnapshot } from '../domain/procedural.ts';
import type { Vec3 } from '../domain/vec.ts';
import { snapshotToGymData } from './fromSnapshot.ts';
import { applyOverlay } from './mockAdmin.ts';
import { applyPhotoSets, createMockPhotoSetApi, type PhotoSetDb } from './mockPhotoSets.ts';
import type { MockUserProblem } from './mockUserProblems.ts';
import type { MockVideo } from './mockVideos.ts';

const model = wallModel();
const section = model.sections.find((s) => s.id === 'comp-2')!;
const gym = snapshotToGymData(generateProceduralSnapshot(model));
const oldSet = gym.sets.find((s) => s.sectionId === 'comp-2')!;
const oldOfficial = gym.problems.filter((p) => p.setId === oldSet.id);
const SIZE = { width: 1280, height: 960 };
const cam = cameraLookingAt([7.9, 1.6, 7.0], [7.8, 2.2, 0.8], 1000, SIZE);
const B = section.facets.find((f) => f.id === 'B')!;
const onB = (dx: number, dy: number): Vec3 => {
  const fr = facetFrame(B);
  const c = B.points.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4] as Vec3, [0, 0, 0] as Vec3);
  const q = toFrame(fr, c);
  return fromFrame(fr, [q[0] + dx, q[1] + dy]);
};

const userProblem = (id: string, status: MockUserProblem['status']): MockUserProblem => ({
  ...oldOfficial[0],
  id,
  slug: id,
  kind: 'user',
  creatorId: 'a',
  setterName: null,
  status,
  updatedAt: '2026-12-01T00:00:00Z',
});

function payload(fileKey: string, extra: Partial<PublishPayload> = {}): PublishPayload {
  const hold = (key: string, pos: Vec3, type: 'jug' | 'crimp') => ({
    key,
    kind: 'hold' as const,
    facet: 'B',
    pos,
    rotDeg: 0,
    sizeWcm: 12,
    sizeHcm: 8,
    type,
    colorHex: '#3b9a52',
    colorName: '초록',
    onVolumeKey: null,
    photo: 0,
    polygon: [
      [10, 10],
      [20, 10],
      [20, 20],
    ] as [number, number][],
    confidence: 0.8,
    catalogId: null,
    shape: `basic:${type}`,
  });
  return {
    sectionKey: 'comp-2',
    setAt: '2026-12-20',
    plannedRemovalAt: '2027-01-17',
    positionErrorCm: 0.8,
    photos: [{ fileKey, width: SIZE.width, height: SIZE.height, camera: cam, pins: {}, covered: coveredFacets(cam, section, SIZE) }],
    holds: [hold('H1', onB(-0.3, -1.2), 'jug'), hold('H2', onB(-0.2, -0.2), 'crimp'), hold('H3', onB(-0.3, 1.2), 'jug')],
    problems: [
      {
        name: '',
        gradeId: 'green',
        setterName: '세터',
        styleTags: [],
        footRule: 'free',
        plannedRemovalAt: null,
        holds: [
          { key: 'H1', role: 'start' },
          { key: 'H2', role: 'hand' },
          { key: 'H3', role: 'top' },
        ],
      },
    ],
    detections: [],
    ...extra,
  };
}

function setup() {
  let db: PhotoSetDb = {
    overlays: { [oldOfficial[1].id]: { status: 'hidden', hiddenReason: '관리자' } },
    userProblems: [userProblem('u-1', 'active'), userProblem('u-2', 'hidden'), userProblem('u-3', 'draft')],
    videos: [],
  };
  let me: { userId: string; roles: GymRole[]; method: 'id' | 'password' } | null = { userId: 's', roles: ['setter'], method: 'password' };
  let clock = Date.parse('2026-12-20T10:00:00Z');
  const blobs = new Map<string, Blob>();
  const ctx = {
    load: () => structuredClone(db),
    save: (d: PhotoSetDb) => (db = structuredClone(d)),
    me: () => me,
    baseGym: () => applyPhotoSets(gym, db.photoSets ?? [], async (k) => (blobs.has(k) ? `blob:${k}` : null)),
    blob: {
      put: async (k: string, b: Blob) => void blobs.set(k, b),
      get: async (k: string) => blobs.get(k) ?? null,
      delete: async (k: string) => void blobs.delete(k),
    },
    now: () => clock,
  };
  const api = createMockPhotoSetApi(ctx);
  const status = async (id: string) => {
    const user = db.userProblems!.find((p) => p.id === id);
    if (user) return `${user.status}/${user.statusBeforeHidden ?? '-'}`;
    const p = (await ctx.baseGym()).problems.find((x) => x.id === id)!;
    return applyOverlay(p, db.overlays?.[id]).status;
  };
  return {
    api,
    db: () => db,
    blobs,
    gym: ctx.baseGym,
    status,
    as: (m: typeof me) => (me = m),
    tick: (ms: number) => (clock += ms),
  };
}

const upload = async (api: ReturnType<typeof setup>['api']) => {
  const r = await api.uploadSetPhoto(new Blob(['x'], { type: 'image/webp' }), SIZE);
  if (!r.ok) throw new Error(r.message);
  return r.value.fileKey;
};

describe('목 사진 세팅 공개·되돌리기 (US-023)', () => {
  it('세터·관리자 + 비밀번호 세션만', async () => {
    const t = setup();
    t.as({ userId: 's', roles: ['setter'], method: 'id' });
    expect(await t.api.photoSetSummary('comp-2')).toMatchObject({ ok: false, reason: 'forbidden' });
    t.as({ userId: 'a', roles: [], method: 'password' });
    expect(await t.api.uploadSetPhoto(new Blob(['x']), SIZE)).toMatchObject({ ok: false, reason: 'forbidden' });
    t.as(null);
    expect(await t.api.listSetPublishes()).toMatchObject({ ok: false, reason: 'login' });
  });

  it('공개: 지난 세트 보관, 새 세트·홀드·문제, 지난 공식·유저 문제 보관 (요약과 같은 수)', async () => {
    const t = setup();
    const summary = await t.api.photoSetSummary('comp-2');
    expect(summary).toEqual({ ok: true, value: { setNo: 2, archivedOfficial: oldOfficial.length, archivedUser: 1 } });
    const key = await upload(t.api);
    const r = await t.api.publishPhotoSet(payload(key));
    if (!r.ok) throw new Error(r.errors.join(', '));
    expect(r.value).toMatchObject({ setNo: 2, archivedOfficial: oldOfficial.length, archivedUser: 1 });
    expect(r.value.problems.map((p) => p.slug)).toEqual(['comp-2-s2-1']);

    const data = await t.gym();
    expect(data.sets.find((s) => s.id === oldSet.id)).toMatchObject({ status: 'archived' });
    const fresh = data.sets.find((s) => s.id === r.value.setId)!;
    expect(fresh).toMatchObject({ status: 'active', source: 'photo', setNo: 2, photo: { url: `blob:${key}` } });
    expect(data.holds.filter((h) => h.setId === fresh.id)).toHaveLength(3);
    expect(data.holds.find((h) => h.setId === fresh.id)?.photoIndex).toBe(0);
    const made = data.problems.find((p) => p.id === r.value.problems[0].id)!;
    expect(made).toMatchObject({ name: '컴피 2 초록 1', kind: 'official', mainHoldType: 'jug', status: 'active' });

    expect(await t.status(oldOfficial[0].id)).toBe('archived');
    expect(await t.status(oldOfficial[1].id)).toBe('archived'); // 숨김 → 보관
    expect(await t.status('u-1')).toBe('archived/-');
    expect(await t.status('u-2')).toBe('hidden/archived');
    expect(await t.status('u-3')).toBe('draft/-');
  });

  it('검사에 걸리거나, 올리지 않은 사진·이미 쓴 사진이면 공개하지 않는다', async () => {
    const t = setup();
    const key = await upload(t.api);
    const bad = await t.api.publishPhotoSet(payload(key, { photos: [{ ...payload(key).photos[0], covered: ['G2'] }] }));
    expect(bad).toMatchObject({ ok: false, reason: 'invalid' });
    if (!bad.ok) expect(bad.message).toContain('벽과 맞추지 않은 면');
    expect(await t.api.publishPhotoSet(payload('sp/없는.webp'))).toMatchObject({ ok: false, reason: 'invalid' });
    expect((await t.api.publishPhotoSet(payload(key))).ok).toBe(true);
    expect(await t.api.publishPhotoSet(payload(key))).toMatchObject({ ok: false, reason: 'invalid' });
    expect(t.db().photoSets).toHaveLength(1);
  });

  it('되돌리기: 새 세트 영상이 있으면 거부, 없으면 지난 세트·문제 상태를 원래대로', async () => {
    const t = setup();
    const key = await upload(t.api);
    const r = await t.api.publishPhotoSet(payload(key));
    if (!r.ok) throw new Error(r.message);
    const db = t.db();
    db.videos = [{ id: 'v1', problemId: r.value.problems[0].id } as MockVideo];
    t.db().videos = db.videos;
    const list = await t.api.listSetPublishes();
    expect(list.ok && list.value[0].undoBlocked).toContain('영상이 1개');
    expect(await t.api.undoPhotoSet(r.value.publishId)).toMatchObject({ ok: false, reason: 'has_videos' });

    t.db().videos = [];
    expect(await t.api.undoPhotoSet(r.value.publishId)).toEqual({ ok: true, value: { undone: true } });
    const data = await t.gym();
    expect(data.sets.find((s) => s.id === oldSet.id)).toMatchObject({ status: 'active', removedAt: null });
    expect(data.sets.some((s) => s.id === r.value.setId)).toBe(false);
    expect(await t.status(oldOfficial[0].id)).toBe('active');
    expect(await t.status(oldOfficial[1].id)).toBe('hidden');
    expect(await t.status('u-1')).toBe('active/-');
    expect(await t.status('u-2')).toBe('hidden/-');
    expect(t.blobs.has(key)).toBe(false);
    expect(await t.api.undoPhotoSet(r.value.publishId)).toMatchObject({ ok: false, reason: 'not_found' });
  });

  it('새 세트 홀드로 만든 유저 문제가 있거나 24시간이 지나면 되돌릴 수 없다', async () => {
    const t = setup();
    const r = await t.api.publishPhotoSet(payload(await upload(t.api)));
    if (!r.ok) throw new Error(r.message);
    t.db().userProblems!.push({ ...userProblem('u-new', 'draft'), setId: r.value.setId });
    expect(await t.api.undoPhotoSet(r.value.publishId)).toMatchObject({ ok: false, reason: 'has_user_problems' });
    t.db().userProblems = t.db().userProblems!.filter((p) => p.id !== 'u-new');
    t.tick(25 * 3600 * 1000);
    expect(await t.api.undoPhotoSet(r.value.publishId)).toMatchObject({ ok: false, reason: 'too_late' });
  });

  it('같은 섹션을 다시 공개하면 앞 공개는 되돌릴 수 없다', async () => {
    const t = setup();
    const first = await t.api.publishPhotoSet(payload(await upload(t.api)));
    const second = await t.api.publishPhotoSet(payload(await upload(t.api)));
    if (!first.ok || !second.ok) throw new Error('공개 실패');
    expect(second.value.setNo).toBe(3);
    expect(second.value.problems[0].slug).toBe('comp-2-s3-1');
    expect(await t.api.undoPhotoSet(first.value.publishId)).toMatchObject({ ok: false, reason: 'superseded' });
    expect((await t.api.undoPhotoSet(second.value.publishId)).ok).toBe(true);
    expect((await t.gym()).sets.find((s) => s.id === first.value.setId)).toMatchObject({ status: 'active' });
  });
});

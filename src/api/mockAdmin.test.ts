import { describe, expect, it } from 'vitest';
import type { GymRole } from '../domain/account.ts';
import { wallModel } from '../domain/geometry.ts';
import { generateProceduralSnapshot } from '../domain/procedural.ts';
import { snapshotToGymData } from './fromSnapshot.ts';
import { applyOverlay, createMockAdminApi, type AdminDb } from './mockAdmin.ts';
import type { MockVideo } from './mockVideos.ts';
import type { OfficialProblemInput } from './types.ts';

const gym = snapshotToGymData(generateProceduralSnapshot(wallModel()));
const official = gym.problems.find((p) => gym.sets.find((s) => s.id === p.setId)?.status === 'active')!;
const set = gym.sets.find((s) => s.id === official.setId)!;

const account = (userId: string, roles: GymRole[] = []) => ({
  userId,
  nickname: userId,
  roles,
  createdAt: '2026-12-01T00:00:00Z',
  deletedAt: null,
});

const video = (id: string, uploaderId: string): MockVideo => ({
  id,
  problemId: official.id,
  uploaderId,
  provider: 'upload',
  result: 'send',
  shotOn: null,
  description: '',
  visibility: 'public',
  status: 'published',
  hiddenReason: null,
  durationMs: 1000,
  bytes: 10,
  fileKey: null,
  thumbKey: null,
  instagram: null,
  likes: [],
  createdAt: '2026-12-01T00:00:00Z',
});

function setup() {
  let db: AdminDb = {
    accounts: [account('a'), account('b'), account('c'), account('d'), account('boss', ['admin']), account('setter', ['setter'])],
    videos: [video('v1', 'a')],
  };
  let me: { userId: string; roles: GymRole[]; method: 'id' | 'password' } | null = { userId: 'b', roles: [], method: 'id' };
  const api = createMockAdminApi({
    load: () => structuredClone(db),
    save: (d) => (db = structuredClone(d)),
    me: () => me,
    baseGym: async () => gym,
    publicVideos: () => 0,
    blobUrl: async () => null,
  });
  const as = (userId: string, method: 'id' | 'password' = 'password') => {
    me = { userId, roles: db.accounts.find((a) => a.userId === userId)!.roles, method };
  };
  return { api, db: () => db, as };
}

describe('목 백엔드 신고 (US-016)', () => {
  it('초상권·사생활은 1건이면 바로 숨기고, 같은 사람은 두 번 신고할 수 없다', async () => {
    const { api, db, as } = setup();
    as('b');
    const r = await api.reportContent({ targetType: 'video', targetId: 'v1', reason: 'privacy', detail: '' });
    expect(r).toEqual({ ok: true, value: { hidden: true } });
    expect(db().videos![0]).toMatchObject({ status: 'hidden', hiddenReason: '초상권·사생활 신고 (관리자 확인 전 임시 숨김)' });
    const again = await api.reportContent({ targetType: 'video', targetId: 'v1', reason: 'spam', detail: '' });
    // 숨긴 대상은 남에게 안 보이므로 찾을 수 없음
    expect(again.ok).toBe(false);
  });

  it('그 밖의 사유는 3건째에 숨기고, 내 것과 같은 사람의 두 번째 신고는 거부', async () => {
    const { api, db, as } = setup();
    as('a');
    expect(await api.reportContent({ targetType: 'video', targetId: 'v1', reason: 'spam', detail: '' })).toMatchObject({ reason: 'own' });
    as('b');
    expect(await api.reportContent({ targetType: 'video', targetId: 'v1', reason: 'spam', detail: '' })).toEqual({
      ok: true,
      value: { hidden: false },
    });
    expect(await api.reportContent({ targetType: 'video', targetId: 'v1', reason: 'abuse', detail: '' })).toMatchObject({
      reason: 'duplicate',
    });
    as('c');
    await api.reportContent({ targetType: 'video', targetId: 'v1', reason: 'abuse', detail: '' });
    expect(db().videos![0].status).toBe('published');
    as('d');
    expect(await api.reportContent({ targetType: 'video', targetId: 'v1', reason: 'other', detail: '광고' })).toEqual({
      ok: true,
      value: { hidden: true },
    });
  });

  it('관리자만 목록을 보고, 문제없음이면 다시 보이고 숨김이면 확정', async () => {
    const { api, db, as } = setup();
    as('b');
    await api.reportContent({ targetType: 'profile', targetId: 'a', reason: 'privacy', detail: '' });
    expect(db().accounts[0].hiddenAt).toBeTruthy();
    expect(await api.listReports()).toMatchObject({ ok: false, reason: 'forbidden' });
    as('boss', 'id');
    expect(await api.listReports()).toMatchObject({ ok: false, reason: 'forbidden' });
    as('boss');
    const list = await api.listReports();
    expect(list.ok && list.value).toMatchObject([
      { targetType: 'profile', targetId: 'a', count: 1, hidden: true, preview: { kind: 'profile', nickname: 'a' } },
    ]);
    expect(await api.resolveReport('profile', 'a', 'dismiss')).toEqual({ ok: true, value: 'dismissed' });
    expect(db().accounts[0]).toMatchObject({ hiddenAt: null, hiddenReason: null });
    expect(db().reports![0].status).toBe('dismissed');
    const empty = await api.listReports();
    expect(empty.ok && empty.value).toEqual([]);
  });

  it('숨김된 프로필은 본인에게만 사유와 함께', async () => {
    const { api, as } = setup();
    as('b');
    await api.reportContent({ targetType: 'profile', targetId: 'a', reason: 'privacy', detail: '' });
    expect(await api.getProfile('a')).toBeNull();
    as('a');
    expect(await api.getProfile('a')).toMatchObject({ hidden: true, hiddenReason: '초상권·사생활 신고 (관리자 확인 전 임시 숨김)' });
  });
});

describe('목 백엔드 관리 (US-017)', () => {
  const holds = official.holds;
  const input = (extra: Partial<OfficialProblemInput> = {}): OfficialProblemInput => ({
    problemId: official.id,
    info: {
      name: official.name,
      gradeId: official.gradeId,
      setterName: official.setterName,
      setOn: set.setAt,
      plannedRemovalAt: set.plannedRemovalAt,
      status: 'active',
      styleTags: official.styleTags,
    },
    holds: null,
    confirmHolds: false,
    ...extra,
  });

  it('세터·관리자 + 비밀번호 세션만 고치고, 바뀐 것만 이력에 남긴다', async () => {
    const { api, db, as } = setup();
    as('a');
    expect(await api.saveOfficialProblem(input())).toMatchObject({ ok: false, reason: 'forbidden' });
    as('setter', 'id');
    expect(await api.saveOfficialProblem(input())).toMatchObject({ ok: false, reason: 'forbidden' });
    as('setter');
    // 건드리지 않고 저장하면 바뀐 것 없음 (세트 날짜를 그대로 따라감)
    expect(await api.saveOfficialProblem(input())).toEqual({ ok: true, value: { changed: [] } });
    const r = await api.saveOfficialProblem(input({ info: { ...input().info, name: '새 이름', status: 'hidden' } }));
    expect(r).toEqual({ ok: true, value: { changed: ['name', 'status'] } });
    expect(applyOverlay(official, db().overlays![official.id])).toMatchObject({ name: '새 이름', status: 'hidden' });
    const changes = await api.listProblemChanges(official.id);
    expect(changes).toMatchObject([{ changedBy: 'setter', changes: { name: { from: official.name, to: '새 이름' } } }]);
    as('a');
    expect(await api.listProblemChanges(official.id)).toEqual([]);
  });

  it('영상이 달린 문제의 홀드를 바꾸려면 확인이 필요하다', async () => {
    const { api, as } = setup();
    as('boss');
    const next = holds.map((h) => (h.role === 'hand' ? { ...h, role: 'foot' as const } : h));
    const r = await api.saveOfficialProblem(input({ holds: next }));
    expect(r).toMatchObject({ ok: false, reason: 'confirm' });
    expect(await api.saveOfficialProblem(input({ holds: next, confirmHolds: true }))).toMatchObject({
      ok: true,
      value: { changed: ['holds'] },
    });
    expect(await api.problemVideoTotal(official.id)).toBe(1);
  });

  it('규칙을 어기면 문장으로', async () => {
    const { api, as } = setup();
    as('boss');
    const r = await api.saveOfficialProblem(input({ info: { ...input().info, name: '' }, holds: holds.filter((h) => h.role !== 'top') }));
    expect(r.ok).toBe(false);
    expect(!r.ok && r.errors).toEqual(expect.arrayContaining(['문제 이름을 적어 주세요', expect.stringMatching('완등 홀드')]));
  });

  it('역할은 관리자만 주고 빼며, 마지막 관리자는 뺄 수 없다', async () => {
    const { api, db, as } = setup();
    as('setter');
    await expect(api.setMemberRole('a', 'coach', true)).rejects.toThrow('권한');
    expect(await api.listMembers()).toEqual([]);
    as('boss');
    await api.setMemberRole('a', 'coach', true);
    expect(db().accounts[0].roles).toEqual(['coach']);
    await expect(api.setMemberRole('boss', 'admin', false)).rejects.toThrow('마지막 관리자');
    await api.setMemberRole('a', 'admin', true);
    await api.setMemberRole('boss', 'admin', false);
    expect(db().accounts.find((x) => x.userId === 'boss')!.roles).toEqual([]);
  });
});

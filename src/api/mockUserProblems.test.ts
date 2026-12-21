import { describe, expect, it } from 'vitest';
import { wallModel } from '../domain/geometry.ts';
import { generateProceduralSnapshot } from '../domain/procedural.ts';
import { snapshotToGymData } from './fromSnapshot.ts';
import { createMockUserProblemApi, type MockUserProblem } from './mockUserProblems.ts';
import type { UserProblemInput } from './types.ts';

const gym = snapshotToGymData(generateProceduralSnapshot(wallModel()));
const set = gym.sets.find((s) => s.sectionId === 'comp-2')!;
const [h1, h2, h3, h4] = gym.holds.filter((h) => h.setId === set.id && h.kind === 'hold');
const other = gym.holds.find((h) => h.sectionId === 'comp-1')!;

function setup() {
  let list: MockUserProblem[] = [];
  let me: { userId: string } | null = { userId: 'u1' };
  const videos = new Map<string, number>();
  const api = createMockUserProblemApi({
    list: () => list,
    save: (l) => (list = l),
    me: () => me,
    nicknameOf: () => '나',
    gym: async () => gym,
    lockVideos: (id) => videos.get(id) ?? 0,
    publicVideos: () => 0,
  });
  return { api, videos, setMe: (m: typeof me) => (me = m), all: () => list };
}

const input = (extra: Partial<UserProblemInput> = {}): UserProblemInput => ({
  sectionId: 'comp-2',
  name: '첫 문제',
  proposedGradeId: 'green',
  footRule: 'selected',
  description: '',
  styleTags: [],
  status: 'active',
  holds: [
    { holdId: h1.id, role: 'start' },
    { holdId: h2.id, role: 'hand' },
    { holdId: h3.id, role: 'top' },
  ],
  ...extra,
});

describe('목 백엔드 유저 문제 (서버 함수와 같은 규칙)', () => {
  it('공개하면 u- slug, 규칙을 어기면 문장으로', async () => {
    const { api } = setup();
    const r = await api.saveUserProblem(input());
    expect(r.ok && r.value.slug).toMatch(/^u-[a-z2-9]{6}$/);
    const bad = await api.saveUserProblem(
      input({
        holds: [
          { holdId: h1.id, role: 'hand' },
          { holdId: other.id, role: 'top' },
        ],
      }),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors).toContain('한 섹션 안의 홀드만 고를 수 있어요');
    const banned = await api.saveUserProblem(input({ name: '금 칙 어 문제' }));
    expect(!banned.ok && banned.message).toBe('이름에 쓸 수 없는 말이 있어요: 금칙어');
  });

  it('임시 저장은 홀드가 모자라도 되고, 내 문제 목록에만 나옴', async () => {
    const { api } = setup();
    const r = await api.saveUserProblem(input({ status: 'draft', holds: [{ holdId: h1.id, role: 'hand' }] }));
    expect(r.ok).toBe(true);
    const mine = await api.listMyProblems();
    expect(mine.map((p) => [p.status, p.creatorNickname, p.lockVideos])).toEqual([['draft', '나', 0]]);
  });

  it('영상이 생기면 홀드는 그대로, 이름·설명만 바뀜. 지우면 보관', async () => {
    const { api, videos, all } = setup();
    const r = await api.saveUserProblem(input());
    if (!r.ok) throw new Error(r.message);
    videos.set(r.value.id, 1);
    const edit = await api.saveUserProblem(
      input({ id: r.value.id, name: '새 이름', description: '설명', holds: [{ holdId: h4.id, role: 'start' }], proposedGradeId: 'red' }),
    );
    expect(edit.ok && edit.value.holdsLocked).toBe(true);
    expect(all()[0]).toMatchObject({ name: '새 이름', description: '설명', gradeId: 'green' });
    expect(all()[0].holds).toHaveLength(3);
    expect(await api.deleteUserProblem(r.value.id)).toEqual({ ok: true, value: 'archived' });
    expect(all()[0].status).toBe('archived');
  });

  it('영상이 없으면 지움. 남의 문제는 고치거나 지울 수 없음', async () => {
    const { api, setMe, all } = setup();
    const r = await api.saveUserProblem(input());
    if (!r.ok) throw new Error(r.message);
    setMe({ userId: 'u2' });
    expect((await api.saveUserProblem(input({ id: r.value.id }))).ok).toBe(false);
    expect((await api.deleteUserProblem(r.value.id)).ok).toBe(false);
    setMe(null);
    const out = await api.saveUserProblem(input());
    expect(!out.ok && out.reason).toBe('login');
    setMe({ userId: 'u1' });
    expect(await api.deleteUserProblem(r.value.id)).toEqual({ ok: true, value: 'deleted' });
    expect(all()).toEqual([]);
  });
});

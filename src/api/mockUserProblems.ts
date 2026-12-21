// 목 백엔드의 유저 문제 부분 (US-013~015). 서버 함수 supabase/functions/user-problems와 같은 규칙을 흉내 냄
import { wallModel } from '../domain/geometry.ts';
import { problemAngleClass } from '../domain/problem.ts';
import { cleanProblemName, mainHoldType, validateProblemInfo, validateUserProblem, type CandidateHold } from '../domain/userProblem.ts';
import type { Api, GymData, MyProblem, ProblemFailure, ProblemResultOf, ProblemRow, SavedProblem } from './types.ts';

/** 목 백엔드에 저장하는 유저 문제 (만든 사람 닉네임·영상 수는 읽을 때 붙임) */
export type MockUserProblem = Omit<ProblemRow, 'creatorNickname' | 'videoCount'> & {
  creatorId: string;
  updatedAt: string;
  /** 신고로 숨기기 전 상태 (문제없음이면 되돌림) */
  statusBeforeHidden?: 'active' | 'archived';
};

/** 시연·시험용 금칙어 (실제 목록은 관리자가 DB에 넣음, US-032) */
export const MOCK_BANNED_WORDS = ['금칙어'];

interface Ctx {
  list(): MockUserProblem[];
  save(list: MockUserProblem[]): void;
  me(): { userId: string } | null;
  nicknameOf(userId: string): string;
  /** 세트·홀드 (유저 문제 빼고) */
  gym(): Promise<GymData>;
  /** 문제에 달린 영상 수 (상태·공개 범위와 상관없이) */
  lockVideos(problemId: string): number;
  /** 게시된 공개 영상 수 */
  publicVideos(problemId: string): number;
}

const SLUG_CHARS = 'abcdefghijkmnpqrstuvwxyz23456789';
const newSlug = () => 'u-' + [...crypto.getRandomValues(new Uint8Array(6))].map((b) => SLUG_CHARS[b % SLUG_CHARS.length]).join('');

const fail = <T>(reason: ProblemFailure, message: string, errors: string[] = [message]): ProblemResultOf<T> => ({
  ok: false,
  reason,
  message,
  errors,
});

export function toProblemRow(p: MockUserProblem, ctx: Pick<Ctx, 'nicknameOf' | 'publicVideos'>): ProblemRow {
  const { updatedAt: _u, statusBeforeHidden: _s, ...row } = p;
  void _u;
  void _s;
  return {
    ...row,
    // 예전에 저장한 행에는 없을 수 있음
    setOn: p.setOn ?? null,
    plannedRemovalAt: p.plannedRemovalAt ?? null,
    hiddenReason: p.hiddenReason ?? null,
    creatorNickname: ctx.nicknameOf(p.creatorId),
    videoCount: ctx.publicVideos(p.id),
  };
}

export function createMockUserProblemApi(ctx: Ctx): Pick<Api, 'saveUserProblem' | 'deleteUserProblem' | 'listMyProblems'> {
  const mine = (id: string | undefined, userId: string) => ctx.list().find((p) => p.id === id && p.creatorId === userId) ?? null;

  return {
    async saveUserProblem(input) {
      const me = ctx.me();
      if (!me) return fail('login', '로그인이 필요해요');
      const existing = input.id ? mine(input.id, me.userId) : null;
      if (input.id && !existing) return fail('not_found', '문제를 찾지 못했어요');
      if (existing?.status === 'hidden') return fail('locked', '신고로 숨겨진 문제는 고칠 수 없어요');
      const section = wallModel().sections.find((s) => s.id === input.sectionId);
      if (!section) return fail('invalid', '섹션을 골라 주세요');
      const gym = await ctx.gym();
      const activeSet = gym.sets.find((s) => s.sectionId === section.id && s.status === 'active');
      const now = new Date().toISOString();

      // 홀드 잠금: 영상이 있거나, 만든 세트가 지금 세트가 아니거나, 보관된 문제 → 이름·설명만
      if (existing) {
        const locked =
          existing.status === 'archived' ||
          existing.setId !== activeSet?.id ||
          existing.sectionId !== section.id ||
          ctx.lockVideos(existing.id) > 0;
        if (locked) {
          const errors = validateProblemInfo(
            { ...input, proposedGradeId: existing.gradeId, footRule: existing.footRule, styleTags: existing.styleTags },
            MOCK_BANNED_WORDS,
          );
          if (errors.length) return fail('invalid', errors[0], errors);
          ctx.save(
            ctx
              .list()
              .map((p) =>
                p.id === existing.id ? { ...p, name: cleanProblemName(input.name), description: input.description, updatedAt: now } : p,
              ),
          );
          return { ok: true, value: { id: existing.id, slug: existing.slug, holdsLocked: true } satisfies SavedProblem };
        }
      }
      if (!activeSet) return fail('invalid', '이 섹션에는 홀드 정보가 있는 활성 세트가 없어요');

      const holdById = new Map(gym.holds.map((h) => [h.id, h]));
      if (input.holds.some((h) => !holdById.has(h.holdId)))
        return fail('invalid', '지금 벽에 없는 홀드가 있어요. 새로 고친 뒤 다시 골라 주세요');
      const candidates: CandidateHold[] = input.holds.map((h) => {
        const row = holdById.get(h.holdId)!;
        return { key: h.holdId, role: h.role, sectionId: row.sectionId, setId: row.setId };
      });
      const errors = validateUserProblem({ ...input, holds: candidates }, { activeSetId: activeSet.id, banned: MOCK_BANNED_WORDS });
      if (errors.length) return fail('invalid', errors[0], errors);

      const row: Omit<MockUserProblem, 'id' | 'slug' | 'createdAt'> = {
        kind: 'user',
        sectionId: section.id,
        setId: activeSet.id,
        name: cleanProblemName(input.name),
        gradeId: input.proposedGradeId,
        setterName: null,
        creatorId: me.userId,
        footRule: input.footRule,
        description: input.description,
        angleClass: problemAngleClass(section),
        mainHoldType: mainHoldType(input.holds.map((h) => ({ role: h.role, type: holdById.get(h.holdId)!.type }))),
        styleTags: [...input.styleTags],
        status: input.status,
        setOn: null,
        plannedRemovalAt: null,
        hiddenReason: null,
        holds: input.holds.map((h) => ({ holdId: h.holdId, role: h.role })),
        updatedAt: now,
      };
      if (existing) {
        ctx.save(ctx.list().map((p) => (p.id === existing.id ? { ...p, ...row } : p)));
        return { ok: true, value: { id: existing.id, slug: existing.slug, holdsLocked: false } };
      }
      const taken = new Set([...ctx.list().map((p) => p.slug), ...gym.problems.map((p) => p.slug)]);
      let slug = newSlug();
      while (taken.has(slug)) slug = newSlug();
      const made: MockUserProblem = { ...row, id: `up-${crypto.randomUUID()}`, slug, createdAt: now };
      ctx.save([...ctx.list(), made]);
      return { ok: true, value: { id: made.id, slug, holdsLocked: false } };
    },

    async deleteUserProblem(id) {
      const me = ctx.me();
      if (!me) return fail('login', '로그인이 필요해요');
      const p = mine(id, me.userId);
      if (!p) return fail('not_found', '문제를 찾지 못했어요');
      if (ctx.lockVideos(p.id) > 0) {
        if (p.status === 'hidden') return fail('locked', '신고로 숨겨진 문제는 관리자가 확인할 때까지 보관할 수 없어요');
        ctx.save(ctx.list().map((x) => (x.id === id ? { ...x, status: 'archived', updatedAt: new Date().toISOString() } : x)));
        return { ok: true, value: 'archived' };
      }
      ctx.save(ctx.list().filter((x) => x.id !== id));
      return { ok: true, value: 'deleted' };
    },

    async listMyProblems(): Promise<MyProblem[]> {
      const me = ctx.me();
      if (!me) return [];
      return ctx
        .list()
        .filter((p) => p.creatorId === me.userId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((p) => ({ ...toProblemRow(p, ctx), lockVideos: ctx.lockVideos(p.id) }));
    },
  };
}

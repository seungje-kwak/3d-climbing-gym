// 목 백엔드의 신고·관리 부분 (US-016·017). 서버 함수 supabase/functions/reports, official-problems와
// RLS(역할 주기, 변경 이력 읽기)의 규칙을 흉내 냄
import type { GymRole } from '../domain/account.ts';
import type { GradeId } from '../domain/grades.ts';
import { wallModel } from '../domain/geometry.ts';
import { mainHoldType, validateProblemHolds, type CandidateHold } from '../domain/userProblem.ts';
import {
  cleanOfficialInfo,
  diffOfficial,
  followSetDates,
  validateOfficialInfo,
  type OfficialProblemInfo,
  type ProblemChanges,
} from '../domain/officialProblem.ts';
import {
  hiddenReasonText,
  reasonCounts,
  reportInputError,
  shouldAutoHide,
  type ReportReason,
  type ReportTarget,
} from '../domain/report.ts';
import type { MockVideo } from './mockVideos.ts';
import type { MockUserProblem } from './mockUserProblems.ts';
import type {
  AdminFailure,
  AdminResultOf,
  Api,
  GymData,
  ProblemRow,
  ReportFailure,
  ReportItem,
  ReportPreview,
  ReportResultOf,
} from './types.ts';

export interface MockReport {
  id: string;
  targetType: ReportTarget;
  targetId: string;
  reporterId: string;
  reason: ReportReason;
  detail: string | null;
  status: 'open' | 'hidden' | 'dismissed';
  createdAt: string;
  resolvedBy?: string;
  resolvedAt?: string;
}

/** 시연 문제(공식 + 데모 유저 문제) 위에 덮는 값: 관리 화면에서 고친 것, 신고로 숨긴 것 */
export type ProblemOverlay = Partial<
  Pick<
    ProblemRow,
    'name' | 'gradeId' | 'setterName' | 'setOn' | 'plannedRemovalAt' | 'status' | 'styleTags' | 'holds' | 'mainHoldType' | 'hiddenReason'
  >
> & { statusBeforeHidden?: 'active' | 'archived' };

export interface MockChange {
  id: string;
  problemId: string;
  changedBy: string;
  at: string;
  changes: ProblemChanges;
}

export interface AdminAccount {
  userId: string;
  nickname: string;
  roles: GymRole[];
  createdAt: string;
  deletedAt: string | null;
  hiddenAt?: string | null;
  hiddenReason?: string | null;
}

/** 목 DB 중 여기서 쓰는 부분 */
export interface AdminDb {
  accounts: AdminAccount[];
  videos?: MockVideo[];
  userProblems?: MockUserProblem[];
  reports?: MockReport[];
  overlays?: Record<string, ProblemOverlay>;
  problemChanges?: MockChange[];
}

interface Ctx {
  load(): AdminDb;
  save(db: AdminDb): void;
  me(): { userId: string; roles: GymRole[]; method: 'id' | 'password' } | null;
  /** 시연 문제 (덮어쓰기 전) */
  baseGym(): Promise<GymData>;
  /** 영상 수 등을 붙인 화면용 문제 (덮어쓴 뒤) */
  publicVideos(problemId: string): number;
  blobUrl(key: string | null): Promise<string | null>;
}

export function applyOverlay(p: ProblemRow, o: ProblemOverlay | undefined): ProblemRow {
  if (!o) return p;
  const { statusBeforeHidden: _s, ...rest } = o;
  void _s;
  return { ...p, ...rest };
}

const failR = <T>(reason: ReportFailure, message: string): ReportResultOf<T> => ({ ok: false, reason, message });
const failA = <T>(reason: AdminFailure, message: string, errors: string[] = [message]): AdminResultOf<T> => ({
  ok: false,
  reason,
  message,
  errors,
});

type Target = { type: ReportTarget; id: string; ownerId: string; hidden: boolean; visible: boolean };

export function createMockAdminApi(
  ctx: Ctx,
): Pick<
  Api,
  | 'reportContent'
  | 'listReports'
  | 'resolveReport'
  | 'getProfile'
  | 'listMembers'
  | 'setMemberRole'
  | 'listOfficialProblems'
  | 'saveOfficialProblem'
  | 'listProblemChanges'
  | 'problemVideoTotal'
> {
  const isStaff = (roles: GymRole[]) => {
    const me = ctx.me();
    return !!me && me.method === 'password' && me.roles.some((r) => roles.includes(r));
  };
  const rawNick = (db: AdminDb, userId: string) => {
    const a = db.accounts.find((x) => x.userId === userId);
    return !a ? (userId === 'demo' ? '데모' : null) : a.deletedAt ? '탈퇴한 사용자' : a.nickname;
  };

  async function findTarget(db: AdminDb, type: ReportTarget, id: string): Promise<Target | null> {
    if (type === 'video') {
      const v = (db.videos ?? []).find((x) => x.id === id);
      if (!v) return null;
      return {
        type,
        id,
        ownerId: v.uploaderId,
        hidden: v.status === 'hidden',
        visible: v.status === 'published' && v.visibility === 'public',
      };
    }
    if (type === 'problem') {
      const up = (db.userProblems ?? []).find((x) => x.id === id);
      if (up) {
        const owner = db.accounts.find((a) => a.userId === up.creatorId);
        const visible = (up.status === 'active' || up.status === 'archived') && !owner?.deletedAt;
        return { type, id, ownerId: up.creatorId, hidden: up.status === 'hidden', visible };
      }
      const base = (await ctx.baseGym()).problems.find((p) => p.id === id && p.kind === 'user');
      if (!base) return null;
      const p = applyOverlay(base, db.overlays?.[id]);
      return {
        type,
        id,
        ownerId: p.creatorId ?? '',
        hidden: p.status === 'hidden',
        visible: p.status === 'active' || p.status === 'archived',
      };
    }
    const a = db.accounts.find((x) => x.userId === id);
    if (!a) return null;
    return { type, id, ownerId: a.userId, hidden: !!a.hiddenAt, visible: !a.deletedAt && !a.hiddenAt };
  }

  function setProblem(
    db: AdminDb,
    id: string,
    fn: (p: { status: ProblemRow['status']; hiddenReason: string | null; statusBeforeHidden?: 'active' | 'archived' }) => void,
  ) {
    const up = (db.userProblems ?? []).find((x) => x.id === id);
    if (up) {
      const box = { status: up.status, hiddenReason: up.hiddenReason ?? null, statusBeforeHidden: up.statusBeforeHidden };
      fn(box);
      Object.assign(up, box, { updatedAt: new Date().toISOString() });
      return;
    }
    db.overlays ??= {};
    const o = (db.overlays[id] ??= {});
    const box = { status: o.status ?? ('active' as const), hiddenReason: o.hiddenReason ?? null, statusBeforeHidden: o.statusBeforeHidden };
    fn(box);
    Object.assign(o, box);
  }

  function hide(db: AdminDb, t: Target, reasons: ReportReason[], confirmed: boolean) {
    const reason = hiddenReasonText(reasons, confirmed);
    if (t.type === 'video') {
      const v = db.videos!.find((x) => x.id === t.id)!;
      v.status = 'hidden';
      v.hiddenReason = reason;
    } else if (t.type === 'problem') {
      setProblem(db, t.id, (p) => {
        if (p.status !== 'hidden') p.statusBeforeHidden = p.status === 'archived' ? 'archived' : 'active';
        p.status = 'hidden';
        p.hiddenReason = reason;
      });
    } else {
      const a = db.accounts.find((x) => x.userId === t.id)!;
      a.hiddenAt ??= new Date().toISOString();
      a.hiddenReason = reason;
    }
  }

  function unhide(db: AdminDb, t: Target) {
    if (!t.hidden) return;
    if (t.type === 'video') {
      const v = db.videos!.find((x) => x.id === t.id)!;
      v.status = 'published';
      v.hiddenReason = null;
    } else if (t.type === 'problem') {
      setProblem(db, t.id, (p) => {
        p.status = p.statusBeforeHidden ?? 'active';
        p.statusBeforeHidden = undefined;
        p.hiddenReason = null;
      });
    } else {
      const a = db.accounts.find((x) => x.userId === t.id)!;
      a.hiddenAt = null;
      a.hiddenReason = null;
    }
  }

  async function preview(db: AdminDb, t: Target): Promise<ReportPreview> {
    if (t.type === 'video') {
      const v = db.videos!.find((x) => x.id === t.id)!;
      const all = [...(await ctx.baseGym()).problems, ...(db.userProblems ?? [])];
      const p = all.find((x) => x.id === v.problemId);
      return {
        kind: 'video',
        uploader: rawNick(db, v.uploaderId),
        description: v.description,
        problemName: p?.name ?? null,
        problemSlug: p?.slug ?? null,
        provider: v.provider,
        videoUrl: v.provider === 'upload' ? await ctx.blobUrl(v.fileKey) : null,
        thumbUrl: v.provider === 'upload' ? await ctx.blobUrl(v.thumbKey) : null,
        instagramUrl: v.instagram ? `https://www.instagram.com/${v.instagram.kind}/${v.instagram.code}/` : null,
      };
    }
    if (t.type === 'problem') {
      const up = (db.userProblems ?? []).find((x) => x.id === t.id);
      const p = up ?? (await ctx.baseGym()).problems.find((x) => x.id === t.id)!;
      return {
        kind: 'problem',
        creator: rawNick(db, t.ownerId),
        name: p.name,
        slug: p.slug,
        gradeId: p.gradeId,
        description: p.description,
        sectionName: wallModel().sections.find((s) => s.id === p.sectionId)?.label ?? null,
      };
    }
    const a = db.accounts.find((x) => x.userId === t.id)!;
    return { kind: 'profile', nickname: a.nickname, joinedAt: a.createdAt };
  }

  /** 공식 문제 (덮어쓴 값, 영상 수 붙임) */
  async function officialProblems(db: AdminDb): Promise<ProblemRow[]> {
    const gym = await ctx.baseGym();
    return gym.problems
      .filter((p) => p.kind === 'official')
      .map((p) => ({ ...applyOverlay(p, db.overlays?.[p.id]), videoCount: ctx.publicVideos(p.id) }));
  }

  return {
    async reportContent(input) {
      const me = ctx.me();
      if (!me) return failR('login', '로그인이 필요해요');
      const bad = reportInputError(input);
      if (bad) return failR('invalid', bad);
      const db = ctx.load();
      const t = await findTarget(db, input.targetType, input.targetId);
      if (!t || !t.visible) return failR('not_found', '신고할 대상을 찾을 수 없어요');
      if (t.ownerId === me.userId) return failR('own', '내 것은 신고할 수 없어요');
      db.reports ??= [];
      if (db.reports.some((r) => r.targetType === t.type && r.targetId === t.id && r.reporterId === me.userId)) {
        return failR('duplicate', '이미 신고했어요. 관리자가 확인할게요');
      }
      db.reports.push({
        id: crypto.randomUUID(),
        targetType: t.type,
        targetId: t.id,
        reporterId: me.userId,
        reason: input.reason,
        detail: input.detail.trim() || null,
        status: 'open',
        createdAt: new Date().toISOString(),
      });
      const reasons = db.reports.filter((r) => r.targetType === t.type && r.targetId === t.id && r.status === 'open').map((r) => r.reason);
      const hidden = shouldAutoHide(reasons);
      if (hidden) hide(db, t, reasons, false);
      ctx.save(db);
      return { ok: true, value: { hidden } };
    },

    async listReports() {
      if (!isStaff(['admin'])) return failR('forbidden', '권한이 없어요');
      const db = ctx.load();
      const groups = new Map<string, MockReport[]>();
      for (const r of [...(db.reports ?? [])].filter((x) => x.status === 'open').sort((a, b) => a.createdAt.localeCompare(b.createdAt))) {
        const k = `${r.targetType}:${r.targetId}`;
        groups.set(k, [...(groups.get(k) ?? []), r]);
      }
      const items: ReportItem[] = [];
      for (const rows of groups.values()) {
        const t = await findTarget(db, rows[0].targetType, rows[0].targetId);
        if (!t) continue;
        items.push({
          targetType: t.type,
          targetId: t.id,
          count: rows.length,
          reasons: reasonCounts(rows.map((r) => r.reason)),
          details: rows.filter((r) => r.detail).map((r) => ({ reason: r.reason, detail: r.detail!, at: r.createdAt })),
          firstAt: rows[0].createdAt,
          lastAt: rows[rows.length - 1].createdAt,
          hidden: t.hidden,
          preview: await preview(db, t),
        });
      }
      return { ok: true, value: items };
    },

    async resolveReport(targetType, targetId, decision) {
      const me = ctx.me();
      if (!isStaff(['admin']) || !me) return failR('forbidden', '권한이 없어요');
      const db = ctx.load();
      const t = await findTarget(db, targetType, targetId);
      if (!t) return failR('not_found', '대상을 찾을 수 없어요');
      const open = (db.reports ?? []).filter((r) => r.targetType === t.type && r.targetId === t.id && r.status === 'open');
      if (!open.length) return failR('not_found', '이미 처리한 신고예요');
      if (decision === 'hide')
        hide(
          db,
          t,
          open.map((r) => r.reason),
          true,
        );
      else unhide(db, t);
      const at = new Date().toISOString();
      for (const r of open)
        Object.assign(r, { status: decision === 'hide' ? 'hidden' : 'dismissed', resolvedBy: me.userId, resolvedAt: at });
      ctx.save(db);
      return { ok: true, value: decision === 'hide' ? 'hidden' : 'dismissed' };
    },

    async getProfile(nickname) {
      const me = ctx.me();
      const a = ctx.load().accounts.find((x) => !x.deletedAt && x.nickname === nickname);
      if (!a) return null;
      const mine = me?.userId === a.userId;
      if (a.hiddenAt && !mine) return null;
      return {
        userId: a.userId,
        nickname: a.nickname,
        createdAt: a.createdAt,
        hidden: !!a.hiddenAt,
        hiddenReason: mine ? (a.hiddenReason ?? null) : null,
      };
    },

    async listMembers() {
      if (!isStaff(['admin'])) return [];
      return ctx
        .load()
        .accounts.filter((a) => !a.deletedAt)
        .map((a) => ({ userId: a.userId, nickname: a.nickname, roles: [...a.roles], createdAt: a.createdAt, hidden: !!a.hiddenAt }))
        .sort((a, b) => a.nickname.localeCompare(b.nickname, 'ko'));
    },

    async setMemberRole(userId, role, on) {
      if (!isStaff(['admin'])) throw new Error('권한이 없어요');
      const db = ctx.load();
      const a = db.accounts.find((x) => x.userId === userId && !x.deletedAt);
      if (!a) throw new Error('회원을 찾지 못했어요');
      if (on) {
        if (!a.roles.includes(role)) a.roles.push(role);
      } else {
        if (role === 'admin' && !db.accounts.some((x) => x !== a && !x.deletedAt && x.roles.includes('admin'))) {
          throw new Error('마지막 관리자 역할은 뺄 수 없어요');
        }
        a.roles = a.roles.filter((r) => r !== role);
      }
      ctx.save(db);
    },

    async listOfficialProblems() {
      if (!isStaff(['setter', 'admin'])) return [];
      return officialProblems(ctx.load());
    },

    async saveOfficialProblem(input) {
      const me = ctx.me();
      if (!me) return failA('login', '로그인이 필요해요');
      if (!isStaff(['setter', 'admin'])) return failA('forbidden', '권한이 없어요');
      const gym = await ctx.baseGym();
      const db = ctx.load();
      const base = gym.problems.find((p) => p.id === input.problemId && p.kind === 'official');
      if (!base) return failA('not_found', '문제를 찾지 못했어요');
      const cur = applyOverlay(base, db.overlays?.[base.id]);
      const set = gym.sets.find((s) => s.id === cur.setId)!;
      // 지난 세트 문제는 상태를 바꾸지 않음
      const archived = set.status !== 'active' || cur.status === 'archived';
      const raw: OfficialProblemInfo = { ...input.info, status: archived ? 'active' : input.info.status };
      const errors = validateOfficialInfo(raw);

      let holds: { holdId: string; role: CandidateHold['role']; type: ProblemRow['mainHoldType'] }[] | null = null;
      if (input.holds) {
        const byId = new Map(gym.holds.map((h) => [h.id, h]));
        if (input.holds.some((h) => !byId.has(h.holdId))) return failA('invalid', '없는 홀드가 섞여 있어요');
        const candidates: CandidateHold[] = input.holds.map((h) => ({
          key: h.holdId,
          role: h.role,
          sectionId: byId.get(h.holdId)!.sectionId,
          setId: byId.get(h.holdId)!.setId,
        }));
        errors.push(...validateProblemHolds(candidates, cur.setId).map((e) => e.replace('지금 세트', '이 문제의 세트')));
        holds = input.holds.map((h) => ({ holdId: h.holdId, role: h.role, type: byId.get(h.holdId)!.type }));
      }
      if (errors.length) return failA('invalid', errors[0], errors);

      const info = followSetDates(cleanOfficialInfo({ ...raw, status: archived ? cur.status : raw.status }), set);
      const before = { ...cur, holds: cur.holds };
      const changes = diffOfficial(before, { ...info, holds });
      if (!Object.keys(changes).length) return { ok: true, value: { changed: [] } };
      if (changes.holds && !input.confirmHolds) {
        const n = (db.videos ?? []).filter((v) => v.problemId === cur.id && v.status !== 'uploading').length;
        if (n > 0) return failA('confirm', `영상 ${n}개가 달린 문제예요. 홀드를 바꾸면 영상 속 문제와 달라질 수 있어요`);
      }
      db.overlays ??= {};
      db.overlays[cur.id] = {
        ...db.overlays[cur.id],
        name: info.name,
        gradeId: info.gradeId as GradeId,
        setterName: info.setterName,
        setOn: info.setOn,
        plannedRemovalAt: info.plannedRemovalAt,
        status: info.status as ProblemRow['status'],
        styleTags: info.styleTags as ProblemRow['styleTags'],
        ...(holds ? { holds: holds.map(({ holdId, role }) => ({ holdId, role })), mainHoldType: mainHoldType(holds) } : {}),
      };
      db.problemChanges ??= [];
      db.problemChanges.push({ id: crypto.randomUUID(), problemId: cur.id, changedBy: me.userId, at: new Date().toISOString(), changes });
      ctx.save(db);
      return { ok: true, value: { changed: Object.keys(changes) } };
    },

    async listProblemChanges(problemId) {
      if (!isStaff(['setter', 'admin'])) return [];
      const db = ctx.load();
      return (db.problemChanges ?? [])
        .filter((c) => c.problemId === problemId)
        .sort((a, b) => b.at.localeCompare(a.at))
        .map((c) => ({ id: c.id, problemId: c.problemId, changedBy: rawNick(db, c.changedBy), at: c.at, changes: c.changes }));
    },

    async problemVideoTotal(problemId) {
      if (!isStaff(['setter', 'admin'])) return 0;
      return (ctx.load().videos ?? []).filter((v) => v.problemId === problemId && v.status !== 'uploading').length;
    },
  };
}

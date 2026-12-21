// 목 백엔드의 사진 세팅 등록 부분 (US-019~023). 서버 함수 supabase/functions/photo-sets와
// publish_photo_set·undo_photo_set(한 트랜잭션)의 규칙을 흉내 냄. 사진 파일은 IndexedDB(blobStore)
import type { GymRole } from '../domain/account.ts';
import { wallModel } from '../domain/geometry.ts';
import {
  PHOTO_SET_RULES,
  photoSetSlug,
  problemMainType,
  problemNames,
  publishSummary,
  sortProblems,
  undoBlockReason,
  validatePublish,
  type PublishPhoto,
} from '../domain/photoSet.ts';
import { wallFacetSummary } from '../domain/wallFacets.ts';
import type { HoldSnap } from '../domain/snapshot.ts';
import { applyOverlay, type ProblemOverlay } from './mockAdmin.ts';
import type { MockUserProblem } from './mockUserProblems.ts';
import type { MockVideo } from './mockVideos.ts';
import type { Api, GymData, HoldRow, PhotoSetFailure, PhotoSetResultOf, ProblemRow, SetPhotoRow, SetRow } from './types.ts';

type Status = ProblemRow['status'];

/** 보관한 문제와 보관 전 상태 (되돌리기용) */
interface ArchivedEntry {
  id: string;
  /** base = 시연 문제(덮어쓰기로 바꿈), user = 목 DB 유저 문제 */
  where: 'base' | 'user';
  status: Status;
  /** base: 보관 전 덮어쓰기 값 (없었으면 null) */
  overlayStatus?: Status | null;
  statusBeforeHidden?: 'active' | 'archived' | null;
}

export interface MockPhotoSet {
  publishId: string;
  sectionKey: string;
  setId: string;
  setNo: number;
  setAt: string;
  plannedRemovalAt: string | null;
  positionErrorCm: number;
  photos: Pick<PublishPhoto, 'fileKey' | 'width' | 'height' | 'camera' | 'covered'>[];
  holds: (HoldSnap & {
    photoIndex: number | null;
    photoPolygon: [number, number][] | null;
    otherOutlines?: { photoIndex: number; polygon: [number, number][] }[];
  })[];
  problems: ProblemRow[];
  archived: ArchivedEntry[];
  summary: { newProblems: number; newHolds: number; photos: number; archivedOfficial: number; archivedUser: number };
  publishedBy: string;
  publishedAt: string;
  undoneAt: string | null;
}

/** 목 DB 중 여기서 쓰는 부분 */
export interface PhotoSetDb {
  photoSets?: MockPhotoSet[];
  overlays?: Record<string, ProblemOverlay>;
  userProblems?: MockUserProblem[];
  videos?: MockVideo[];
}

interface Ctx {
  load(): PhotoSetDb;
  save(db: PhotoSetDb): void;
  me(): { userId: string; roles: GymRole[]; method: 'id' | 'password' } | null;
  /** 사진 세트를 씌운 시연 데이터 (덮어쓰기 전) */
  baseGym(): Promise<GymData>;
  blob: {
    put(key: string, blob: Blob): Promise<void>;
    get(key: string): Promise<Blob | null>;
    delete(key: string): Promise<void>;
  };
  now?: () => number;
}

const SECTIONS = wallFacetSummary(wallModel());

const fail = <T>(reason: PhotoSetFailure, message: string, errors: string[] = [message]): PhotoSetResultOf<T> => ({
  ok: false,
  reason,
  message,
  errors,
});

/** 공개한 사진 세트를 시연 데이터에 씌움: 지난 세트 보관, 새 세트·사진·홀드·공식 문제 (되돌린 것은 빼고) */
export async function applyPhotoSets(
  base: GymData,
  list: readonly MockPhotoSet[],
  url: (key: string) => Promise<string | null>,
): Promise<GymData> {
  const live = list.filter((p) => !p.undoneAt);
  if (!live.length) return base;
  const sets: SetRow[] = base.sets.map((s) => ({ ...s }));
  const holds: HoldRow[] = [...base.holds];
  const problems: ProblemRow[] = [...base.problems];
  for (const ps of [...live].sort((a, b) => a.publishedAt.localeCompare(b.publishedAt))) {
    const old = sets.find((s) => s.sectionId === ps.sectionKey && s.status === 'active');
    if (old) {
      old.status = 'archived';
      old.removedAt = ps.publishedAt;
    }
    const photos: SetPhotoRow[] = [];
    for (const ph of ps.photos) photos.push({ url: (await url(ph.fileKey)) ?? '', width: ph.width, height: ph.height });
    sets.push({
      id: ps.setId,
      sectionId: ps.sectionKey,
      setNo: ps.setNo,
      source: 'photo',
      status: 'active',
      setAt: ps.setAt,
      removedAt: null,
      plannedRemovalAt: ps.plannedRemovalAt,
      positionErrorCm: ps.positionErrorCm,
      photo: photos[0] ?? null,
      photos,
    });
    for (const h of ps.holds) {
      const { photoIndex, photoPolygon, otherOutlines, ...snap } = h;
      holds.push({
        ...snap,
        id: `${ps.setId}-${h.key}`,
        setId: ps.setId,
        sectionId: ps.sectionKey,
        ...(photoPolygon ? { photoPolygon, photoIndex: photoIndex ?? 0 } : {}),
        ...(otherOutlines?.length ? { otherOutlines } : {}),
      });
    }
    problems.push(...ps.problems);
  }
  return { ...base, sets, holds, problems };
}

export function createMockPhotoSetApi(
  ctx: Ctx,
): Pick<Api, 'uploadSetPhoto' | 'photoSetSummary' | 'publishPhotoSet' | 'undoPhotoSet' | 'listSetPublishes'> {
  const now = () => (ctx.now ?? Date.now)();
  const staff = () => {
    const me = ctx.me();
    if (!me) return { error: fail<never>('login', '로그인이 필요해요') };
    if (me.method !== 'password' || !me.roles.some((r) => r === 'setter' || r === 'admin'))
      return { error: fail<never>('forbidden', '권한이 없어요') };
    return { me };
  };

  /** 지금 세트의 문제 (덮어쓰기 반영) + 목 DB 유저 문제 */
  async function currentProblems(sectionKey: string) {
    const data = await ctx.baseGym();
    const db = ctx.load();
    const active = data.sets.find((s) => s.sectionId === sectionKey && s.status === 'active') ?? null;
    if (!active) return { data, active, base: [] as ProblemRow[], users: [] as MockUserProblem[] };
    const base = data.problems.filter((p) => p.setId === active.id).map((p) => applyOverlay(p, db.overlays?.[p.id]));
    const users = (db.userProblems ?? []).filter((p) => p.setId === active.id);
    return { data, active, base, users };
  }

  const nextSetNo = (data: GymData, sectionKey: string) =>
    Math.max(0, ...data.sets.filter((s) => s.sectionId === sectionKey).map((s) => s.setNo)) + 1;

  function blockReason(db: PhotoSetDb, ps: MockPhotoSet): string | null {
    if (ps.undoneAt) return '이미 되돌렸어요';
    const later = (db.photoSets ?? []).some((o) => !o.undoneAt && o.sectionKey === ps.sectionKey && o.setNo > ps.setNo);
    if (later) return '그 뒤에 이 섹션을 다시 공개해서 되돌릴 수 없어요';
    const ids = new Set(ps.problems.map((p) => p.id));
    const videos = (db.videos ?? []).filter((v) => ids.has(v.problemId)).length;
    const users = (db.userProblems ?? []).filter((p) => p.setId === ps.setId).length;
    return undoBlockReason(ps.publishedAt, now(), videos, users);
  }

  return {
    async uploadSetPhoto(blob, size, onProgress) {
      const s = staff();
      if (s.error) return s.error;
      if (!(blob.size > 0) || blob.size > PHOTO_SET_RULES.maxPhotoBytes) return fail('too_big', '사진 파일이 너무 커요. 다시 골라 주세요');
      if (Math.max(size.width, size.height) > PHOTO_SET_RULES.photoLongSide)
        return fail('invalid', `사진은 긴 변 ${PHOTO_SET_RULES.photoLongSide}px까지예요`);
      const fileKey = `sp/${crypto.randomUUID()}.webp`;
      onProgress?.(0.5);
      await ctx.blob.put(fileKey, blob);
      onProgress?.(1);
      return { ok: true, value: { fileKey } };
    },

    async photoSetSummary(sectionKey) {
      const s = staff();
      if (s.error) return s.error;
      if (!SECTIONS[sectionKey]) return fail('not_found', '섹션을 찾지 못했어요');
      const { data, base, users } = await currentProblems(sectionKey);
      const sum = publishSummary(
        { problems: [], holds: [] },
        { official: base.filter((p) => p.kind === 'official'), user: [...base.filter((p) => p.kind === 'user'), ...users] },
      );
      return {
        ok: true,
        value: { setNo: nextSetNo(data, sectionKey), archivedOfficial: sum.archivedOfficial, archivedUser: sum.archivedUser },
      };
    },

    async publishPhotoSet(payload) {
      const s = staff();
      if (s.error) return s.error;
      const info = SECTIONS[payload?.sectionKey] ?? null;
      const errors = validatePublish(payload, info);
      if (errors.length) return fail('invalid', errors[0], errors);
      const db = ctx.load();
      const used = new Set((db.photoSets ?? []).filter((p) => !p.undoneAt).flatMap((p) => p.photos.map((x) => x.fileKey)));
      for (const ph of payload.photos) {
        if (used.has(ph.fileKey) || !(await ctx.blob.get(ph.fileKey))) return fail('invalid', '올리지 않았거나 이미 쓴 사진이 섞여 있어요');
      }

      const { data, active, base, users } = await currentProblems(payload.sectionKey);
      const setNo = nextSetNo(data, payload.sectionKey);
      const setId = `${payload.sectionKey}-s${setNo}-${crypto.randomUUID().slice(0, 8)}`;
      const publishedAt = new Date(now()).toISOString();
      const angleClass =
        data.problems.find((p) => p.sectionId === payload.sectionKey)?.angleClass ?? SECTIONS[payload.sectionKey].angleClass;
      const sorted = sortProblems(payload.problems);
      const names = problemNames(sorted, info!.label);
      const holdId = (key: string) => `${setId}-${key}`;
      const problems: ProblemRow[] = sorted.map((p, i) => ({
        id: `ps-${crypto.randomUUID()}`,
        slug: photoSetSlug(payload.sectionKey, setNo, i + 1),
        kind: 'official',
        sectionId: payload.sectionKey,
        setId,
        name: names[i],
        gradeId: p.gradeId as ProblemRow['gradeId'],
        setterName: p.setterName.trim() || null,
        creatorId: null,
        creatorNickname: null,
        footRule: p.footRule,
        description: '',
        angleClass: angleClass as ProblemRow['angleClass'],
        mainHoldType: problemMainType(p, payload.holds),
        styleTags: p.styleTags as ProblemRow['styleTags'],
        status: 'active',
        setOn: null,
        plannedRemovalAt: p.plannedRemovalAt ?? payload.plannedRemovalAt,
        hiddenReason: null,
        holds: p.holds.map((h) => ({ holdId: holdId(h.key), role: h.role })),
        videoCount: 0,
        createdAt: publishedAt,
      }));

      // 지난 세트 문제 보관 (공식: 활성·숨김 → 보관 / 유저: 활성 → 보관, 숨김은 풀리면 보관 / 임시 저장은 그대로)
      const archived: ArchivedEntry[] = [];
      let archivedOfficial = 0;
      let archivedUser = 0;
      if (active) {
        db.overlays ??= {};
        for (const p of base) {
          const o = db.overlays[p.id];
          if (p.kind === 'official' && (p.status === 'active' || p.status === 'hidden')) {
            archived.push({ id: p.id, where: 'base', status: p.status, overlayStatus: o?.status ?? null });
            db.overlays[p.id] = { ...o, status: 'archived' };
            archivedOfficial++;
          } else if (p.kind === 'user' && p.status === 'active') {
            archived.push({ id: p.id, where: 'base', status: p.status, overlayStatus: o?.status ?? null });
            db.overlays[p.id] = { ...o, status: 'archived' };
            archivedUser++;
          } else if (p.kind === 'user' && p.status === 'hidden') {
            archived.push({
              id: p.id,
              where: 'base',
              status: p.status,
              overlayStatus: o?.status ?? null,
              statusBeforeHidden: o?.statusBeforeHidden ?? null,
            });
            db.overlays[p.id] = { ...o, statusBeforeHidden: 'archived' };
          }
        }
        for (const p of users) {
          const row = db.userProblems!.find((x) => x.id === p.id)!;
          if (p.status === 'active') {
            archived.push({ id: p.id, where: 'user', status: 'active' });
            row.status = 'archived';
            row.updatedAt = publishedAt;
            archivedUser++;
          } else if (p.status === 'hidden') {
            archived.push({ id: p.id, where: 'user', status: 'hidden', statusBeforeHidden: row.statusBeforeHidden ?? null });
            row.statusBeforeHidden = 'archived';
          }
        }
      }

      const record: MockPhotoSet = {
        publishId: crypto.randomUUID(),
        sectionKey: payload.sectionKey,
        setId,
        setNo,
        setAt: payload.setAt,
        plannedRemovalAt: payload.plannedRemovalAt,
        positionErrorCm: payload.positionErrorCm,
        photos: payload.photos.map(({ fileKey, width, height, camera, covered }) => ({ fileKey, width, height, camera, covered })),
        holds: payload.holds.map((h) => ({
          key: h.key,
          kind: h.kind,
          facet: h.facet,
          pos: h.pos,
          rotDeg: h.rotDeg,
          sizeWcm: h.sizeWcm,
          sizeHcm: h.sizeHcm,
          type: h.type,
          colorHex: h.colorHex,
          colorName: h.colorName,
          ...(h.onVolumeKey ? { onVolumeKey: h.onVolumeKey } : {}),
          photoIndex: h.photo,
          photoPolygon: h.polygon,
          ...(h.outlines?.length ? { otherOutlines: h.outlines.map((o) => ({ photoIndex: o.photo, polygon: o.polygon })) } : {}),
        })),
        problems,
        archived,
        summary: {
          newProblems: problems.length,
          newHolds: payload.holds.length,
          photos: payload.photos.length,
          archivedOfficial,
          archivedUser,
        },
        publishedBy: s.me.userId,
        publishedAt,
        undoneAt: null,
      };
      db.photoSets = [...(db.photoSets ?? []), record];
      ctx.save(db);
      return {
        ok: true,
        value: {
          publishId: record.publishId,
          setId,
          setNo,
          problems: problems.map((p) => ({ id: p.id, slug: p.slug })),
          archivedOfficial,
          archivedUser,
        },
      };
    },

    async undoPhotoSet(publishId) {
      const s = staff();
      if (s.error) return s.error;
      const db = ctx.load();
      const ps = (db.photoSets ?? []).find((p) => p.publishId === publishId);
      if (!ps || ps.undoneAt) return fail('not_found', '되돌릴 공개를 찾지 못했어요');
      const why = blockReason(db, ps);
      if (why) {
        const reason: PhotoSetFailure = why.includes('시간')
          ? 'too_late'
          : why.includes('영상')
            ? 'has_videos'
            : why.includes('유저 문제')
              ? 'has_user_problems'
              : 'superseded';
        return fail(reason, why);
      }
      for (const a of ps.archived) {
        if (a.where === 'user') {
          const row = (db.userProblems ?? []).find((x) => x.id === a.id);
          if (!row) continue;
          row.status = a.status;
          if (a.statusBeforeHidden !== undefined) row.statusBeforeHidden = a.statusBeforeHidden ?? undefined;
        } else {
          const o = { ...(db.overlays?.[a.id] ?? {}) };
          if (a.overlayStatus) o.status = a.overlayStatus;
          else delete o.status;
          if (a.statusBeforeHidden !== undefined) {
            if (a.statusBeforeHidden) o.statusBeforeHidden = a.statusBeforeHidden;
            else delete o.statusBeforeHidden;
          }
          db.overlays ??= {};
          if (Object.keys(o).length) db.overlays[a.id] = o;
          else delete db.overlays[a.id];
        }
      }
      // 새 세트 문제에 덮은 값도 함께 지움 (서버는 문제 행이 지워짐)
      for (const p of ps.problems) delete db.overlays?.[p.id];
      ps.undoneAt = new Date(now()).toISOString();
      ctx.save(db);
      for (const ph of ps.photos) await ctx.blob.delete(ph.fileKey);
      return { ok: true, value: { undone: true } };
    },

    async listSetPublishes() {
      const s = staff();
      if (s.error) return s.error;
      const db = ctx.load();
      const list = [...(db.photoSets ?? [])].sort((a, b) => b.publishedAt.localeCompare(a.publishedAt)).slice(0, 20);
      return {
        ok: true,
        value: list.map((ps) => ({
          id: ps.publishId,
          sectionKey: ps.sectionKey,
          sectionName: SECTIONS[ps.sectionKey]?.label ?? ps.sectionKey,
          setNo: ps.setNo,
          summary: ps.summary,
          publishedAt: ps.publishedAt,
          undoneAt: ps.undoneAt,
          undoBlocked: blockReason(db, ps),
        })),
      };
    },
  };
}

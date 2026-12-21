// 목 백엔드: 브라우저 안에서 Supabase 대신 동작 (VITE_SUPABASE_URL이 없을 때).
// 데이터는 이 브라우저의 localStorage에만 남음 (못 쓰면 메모리, storage.ts). 서버 함수(supabase/functions)와 같은 규칙을 흉내 냄.
// 운영에서는 쓰지 않음.
import { storage } from './storage.ts';
import { allowAttempt, loginIdError, nicknameError, passwordError, type GymRole } from '../domain/account.ts';
import { wallModel } from '../domain/geometry.ts';
import { generateProceduralSnapshot, addDays } from '../domain/procedural.ts';
import { mainHoldType, validateProblemHolds } from '../domain/problem.ts';
import { todayYmd, daysBetween } from '../domain/format.ts';
import { snapshotToGymData } from './fromSnapshot.ts';
import { createMockVideoApi, mockVideoCounts, type MockVideo } from './mockVideos.ts';
import { createMockUserProblemApi, toProblemRow, type MockUserProblem } from './mockUserProblems.ts';
import { applyOverlay, createMockAdminApi, type MockChange, type MockReport, type ProblemOverlay } from './mockAdmin.ts';
import { blobStore } from './blobStore.ts';
import { applyPhotoSets, createMockPhotoSetApi, type MockPhotoSet } from './mockPhotoSets.ts';
import type { Api, AuthResult, GymData, LoginNotice, ProblemRow, Session, SignupInput } from './types.ts';

const DB_KEY = 'fb-mock-db-v1';
const SESSION_KEY = 'fb-mock-session';
const DEVICE_KEY = 'fb-device-id';

interface MockAccount {
  userId: string;
  loginId: string;
  nickname: string;
  passwordHash: string | null;
  roles: GymRole[];
  devices: string[];
  /** 기기별 "새 기기 로그인" 알림 */
  notices: (LoginNotice & { forDevice: string })[];
  /** 세션이 이 시각 이전에 시작됐으면 무효 ("다른 기기 모두 로그아웃") */
  revokedBefore: number;
  createdAt: string;
  deletedAt: string | null;
  /** 신고로 숨긴 프로필 (US-016) */
  hiddenAt?: string | null;
  hiddenReason?: string | null;
}

interface MockDb {
  accounts: MockAccount[];
  joinCode: string | null;
  /** 영상 (US-009~012). 예전에 저장한 DB에는 없을 수 있음 */
  videos?: MockVideo[];
  /** 유저 문제 (US-013~015). 시연용 데모 문제는 여기 없이 늘 보임 */
  userProblems?: MockUserProblem[];
  /** 신고 (US-016) */
  reports?: MockReport[];
  /** 시연 문제(공식·데모 유저 문제)에 덮는 값: 관리 화면에서 고친 것, 신고로 숨긴 것 (US-016·017) */
  overlays?: Record<string, ProblemOverlay>;
  /** 공식 문제 변경 이력 (US-017) */
  problemChanges?: MockChange[];
  /** 사진 세팅 등록으로 공개한 세트 (US-019~023) */
  photoSets?: MockPhotoSet[];
}

interface StoredSession {
  userId: string;
  method: 'id' | 'password';
  startedAt: number;
}

const rid = () => crypto.randomUUID();

function deviceId(): string {
  let id = storage.get(DEVICE_KEY);
  if (!id) {
    id = rid();
    storage.set(DEVICE_KEY, id);
  }
  return id;
}

function loadDb(): MockDb {
  try {
    const raw = storage.get(DB_KEY);
    if (raw) return JSON.parse(raw) as MockDb;
  } catch {
    /* 깨진 값은 새로 시작 */
  }
  return { accounts: [], joinCode: null };
}
const saveDb = (db: MockDb) => storage.set(DB_KEY, JSON.stringify(db));

async function hashPassword(userId: string, pw: string): Promise<string> {
  const data = new TextEncoder().encode(`${userId}:${pw}`);
  const buf = await crypto.subtle.digest('SHA-256', data);
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// 같은 곳(IP)에서의 시도 기록. 목에서는 이 탭 하나
const attempts: number[] = [];
function rateLimited(): boolean {
  const now = Date.now();
  if (!allowAttempt(attempts, now)) return true;
  attempts.push(now);
  return false;
}

// 날짜를 오늘에 맞춰 옮김: 가장 최근 세팅이 9일 전이 되게 (시연 화면이 늘 "지금"처럼 보이도록)
function rebaseDates(data: GymData): GymData {
  const latest = data.sets.reduce((m, s) => (s.setAt > m ? s.setAt : m), '0000-00-00');
  const shift = daysBetween(latest, addDays(todayYmd(), -9));
  if (!shift) return data;
  const mv = (d: string | null) => (d ? addDays(d, shift) : d);
  return {
    ...data,
    sets: data.sets.map((s) => ({ ...s, setAt: mv(s.setAt)!, plannedRemovalAt: mv(s.plannedRemovalAt) })),
    problems: data.problems.map((p) => ({ ...p, createdAt: `${mv(p.createdAt.slice(0, 10))}${p.createdAt.slice(10)}` })),
  };
}

// 시연용 유저 문제 2개 (컴피 2 지금 세트의 홀드로)
function demoUserProblems(data: GymData): ProblemRow[] {
  const out: ProblemRow[] = [];
  const set = data.sets.find((s) => s.sectionId === 'comp-2')!;
  const pool = data.holds.filter((h) => h.setId === set.id && h.kind === 'hold').sort((a, b) => a.pos[1] - b.pos[1]);
  const lanes: [number, number, string, string][] = [
    [7.4, 8.6, '데모 · 왼쪽 길', 'pink'],
    [8.6, 9.9, '데모 · 오른쪽 크림프', 'red'],
  ];
  lanes.forEach(([x0, x1, name, grade], i) => {
    const lane = pool.filter((h) => h.pos[0] >= x0 && h.pos[0] < x1);
    const path: typeof lane = [];
    for (const h of lane) {
      const last = path[path.length - 1];
      if (!last ? h.pos[1] > 0.6 : h.pos[1] - last.pos[1] > 0.45) path.push(h);
    }
    if (path.length < 3) return;
    const holds = path.map((h, j) => ({
      holdId: h.id,
      role: j === 0 ? ('start' as const) : j === path.length - 1 ? ('top' as const) : ('hand' as const),
    }));
    const errs = validateProblemHolds(
      holds.map((h) => ({ key: h.holdId, role: h.role, sectionId: 'comp-2', setId: set.id })),
      set.id,
    );
    if (errs.length) return;
    const typeOf = new Map(path.map((h) => [h.id, h.type]));
    out.push({
      id: `u-demo-${i + 1}`,
      slug: `u-demo-${i + 1}`,
      kind: 'user',
      sectionId: 'comp-2',
      setId: set.id,
      name,
      gradeId: grade as ProblemRow['gradeId'],
      setterName: null,
      creatorId: 'demo',
      creatorNickname: '데모',
      footRule: 'free',
      description: '시연용 유저 문제예요.',
      angleClass: data.problems.find((p) => p.sectionId === 'comp-2')!.angleClass,
      mainHoldType: mainHoldType(holds.map((h) => ({ role: h.role, type: typeOf.get(h.holdId)! }))),
      styleTags: [],
      status: 'active',
      setOn: null,
      plannedRemovalAt: null,
      hiddenReason: null,
      holds,
      videoCount: 0,
      createdAt: `${set.setAt}T12:00:00Z`,
    });
  });
  return out;
}

let gymCache: GymData | null = null;

export function createMockApi(): Api {
  const listeners = new Set<(s: Session | null) => void>();

  const readSession = (): StoredSession | null => {
    try {
      const raw = storage.get(SESSION_KEY);
      return raw ? (JSON.parse(raw) as StoredSession) : null;
    } catch {
      return null;
    }
  };

  function currentAccount(db = loadDb()): { acc: MockAccount; stored: StoredSession } | null {
    const stored = readSession();
    if (!stored) return null;
    const acc = db.accounts.find((a) => a.userId === stored.userId);
    if (!acc || acc.deletedAt) return null;
    if (stored.startedAt < acc.revokedBefore) return null;
    return { acc, stored };
  }

  const toSession = (acc: MockAccount, method: 'id' | 'password'): Session => ({
    userId: acc.userId,
    nickname: acc.nickname,
    roles: acc.roles,
    method,
    hasPassword: !!acc.passwordHash,
    createdAt: acc.createdAt,
    profileHiddenReason: acc.hiddenAt ? (acc.hiddenReason ?? '신고') : null,
  });

  async function emit() {
    const s = await api.getSession();
    for (const cb of listeners) cb(s);
  }

  function startSession(db: MockDb, acc: MockAccount, method: 'id' | 'password'): Session {
    const dev = deviceId();
    const now = Date.now();
    if (!acc.devices.includes(dev)) {
      // 새 기기: 원래 기기들에 알림 (US-005)
      for (const other of acc.devices) {
        acc.notices.push({
          id: rid(),
          forDevice: other,
          at: new Date().toISOString(),
          message: "새 기기에서 로그인했어요. 내가 아니면 '다른 기기 모두 로그아웃'을 누르고 비밀번호를 걸어 주세요",
        });
      }
      acc.devices.push(dev);
    }
    saveDb(db);
    storage.set(SESSION_KEY, JSON.stringify({ userId: acc.userId, method, startedAt: now } satisfies StoredSession));
    return toSession(acc, method);
  }

  /** 시연 데이터 (절차 생성 + 데모 유저 문제) 위에 사진 등록으로 공개한 세트를 씌운 것 (덮어쓰기 전) */
  async function gymData(): Promise<GymData> {
    if (!gymCache) {
      const data = rebaseDates(snapshotToGymData(generateProceduralSnapshot(wallModel())));
      gymCache = { ...data, problems: [...data.problems, ...demoUserProblems(data)] };
    }
    return applyPhotoSets(gymCache, loadDb().photoSets ?? [], (key) => blobStore.url(key));
  }

  /** 화면에 쓰는 이름 (서버의 profile_names 뷰처럼): 숨김된 프로필은 본인 말고는 "숨김된 사용자" */
  const nicknameOf = (userId: string) => {
    const acc = loadDb().accounts.find((a) => a.userId === userId);
    if (!acc) return '알 수 없음';
    if (acc.deletedAt) return '탈퇴한 사용자';
    if (acc.hiddenAt && readSession()?.userId !== userId) return '숨김된 사용자';
    return acc.nickname;
  };
  /** 시연 문제에 관리 화면·신고로 덮은 값을 씌움 */
  async function overlaid(): Promise<ProblemRow[]> {
    const overlays = loadDb().overlays ?? {};
    return (await gymData()).problems.map((p) => applyOverlay(p, overlays[p.id]));
  }
  const publicCounts = () => mockVideoCounts(loadDb().videos ?? []);

  /** 공개된 유저 문제 (활성·보관). 탈퇴한 사람의 문제는 바로 안 보임 (FR-5) */
  function liveUserProblems(): ProblemRow[] {
    const db = loadDb();
    const gone = new Set(db.accounts.filter((a) => a.deletedAt).map((a) => a.userId));
    const counts = mockVideoCounts(db.videos ?? []);
    return (db.userProblems ?? [])
      .filter((p) => (p.status === 'active' || p.status === 'archived') && !gone.has(p.creatorId))
      .map((p) => toProblemRow(p, { nicknameOf, publicVideos: (id) => counts.get(id) ?? 0 }));
  }

  const videoApi = createMockVideoApi({
    videos: () => loadDb().videos ?? [],
    save(videos) {
      const db = loadDb();
      db.videos = videos;
      saveDb(db);
    },
    me: () => {
      const cur = currentAccount();
      return cur ? { userId: cur.acc.userId } : null;
    },
    nicknameOf,
    problemExists: async (problemId) =>
      [...(await overlaid()), ...liveUserProblems()].some((p) => p.id === problemId && p.status === 'active'),
  });

  const userProblemApi = createMockUserProblemApi({
    list: () => loadDb().userProblems ?? [],
    save(list) {
      const db = loadDb();
      db.userProblems = list;
      saveDb(db);
    },
    me: () => {
      const cur = currentAccount();
      return cur ? { userId: cur.acc.userId } : null;
    },
    nicknameOf,
    gym: gymData,
    lockVideos: (problemId) => (loadDb().videos ?? []).filter((v) => v.problemId === problemId).length,
    publicVideos: (problemId) => publicCounts().get(problemId) ?? 0,
  });

  const adminApi = createMockAdminApi({
    load: loadDb,
    save: (db) => saveDb(db as MockDb),
    me: () => {
      const cur = currentAccount();
      return cur ? { userId: cur.acc.userId, roles: cur.acc.roles, method: cur.stored.method } : null;
    },
    baseGym: gymData,
    publicVideos: (problemId) => publicCounts().get(problemId) ?? 0,
    blobUrl: (key) => blobStore.url(key),
  });

  const photoSetApi = createMockPhotoSetApi({
    load: loadDb,
    save: (db) => saveDb(db as MockDb),
    me: () => {
      const cur = currentAccount();
      return cur ? { userId: cur.acc.userId, roles: cur.acc.roles, method: cur.stored.method } : null;
    },
    baseGym: gymData,
    blob: blobStore,
  });

  const api: Api = {
    mode: 'mock',
    ...videoApi,
    ...userProblemApi,
    ...adminApi,
    ...photoSetApi,

    async getGymData() {
      const data = await gymData();
      // 영상 수·유저 문제·관리 화면에서 고친 것은 그때그때. 숨김(관리자가 숨긴 공식 문제, 신고로 숨긴 문제)은 빠짐
      const counts = publicCounts();
      const problems = (await overlaid()).filter((p) => p.status !== 'hidden').map((p) => ({ ...p, videoCount: counts.get(p.id) ?? 0 }));
      return { ...data, problems: [...problems, ...liveUserProblems()] };
    },

    async getAdminAlerts() {
      const cur = currentAccount();
      const s = cur ? toSession(cur.acc, cur.stored.method) : null;
      if (!s || !s.roles.includes('admin') || s.method !== 'password') return [];
      // 저장 사용량이 무료 한도(10GB)의 80%에 닿으면 (서버는 storage_usage_check가 매일 확인)
      const limit = 10 * 1024 ** 3;
      const used = (loadDb().videos ?? []).reduce((n, v) => n + (v.bytes ?? 0), 0);
      if (used < limit * 0.8) return [];
      const gb = (n: number) => (n / 1024 ** 3).toFixed(1);
      return [
        {
          id: 'storage',
          kind: 'storage' as const,
          message: `파일 저장 사용량이 ${gb(used)} GB로 무료 한도(10 GB)의 80%를 넘었어요. 7.4절의 정리 방법을 골라 주세요`,
          createdAt: new Date().toISOString(),
        },
      ];
    },

    async getSession() {
      const cur = currentAccount();
      return cur ? toSession(cur.acc, cur.stored.method) : null;
    },

    onSessionChange(cb) {
      listeners.add(cb);
      const onStorage = (e: StorageEvent) => {
        if (e.key === SESSION_KEY || e.key === DB_KEY) void emit();
      };
      addEventListener('storage', onStorage);
      return () => {
        listeners.delete(cb);
        removeEventListener('storage', onStorage);
      };
    },

    async checkLoginId(loginId) {
      if (rateLimited()) return 'rate_limited';
      return loadDb().accounts.some((a) => a.loginId === loginId) ? 'taken' : 'available';
    },

    async signup(input: SignupInput): Promise<AuthResult> {
      if (rateLimited()) return { ok: false, reason: 'rate_limited' };
      const idErr = loginIdError(input.loginId);
      const nickErr = nicknameError(input.nickname);
      if (idErr || nickErr || !input.ageConfirmed || !input.termsAgreed) {
        return { ok: false, reason: 'invalid', message: idErr ?? nickErr ?? '확인 항목에 모두 체크해 주세요' };
      }
      const db = loadDb();
      if (db.joinCode && input.joinCode?.trim() !== db.joinCode) return { ok: false, reason: 'join_code' };
      if (db.accounts.some((a) => a.loginId === input.loginId)) return { ok: false, reason: 'id_taken' };
      if (db.accounts.some((a) => !a.deletedAt && a.nickname === input.nickname)) return { ok: false, reason: 'nickname_taken' };
      const acc: MockAccount = {
        userId: rid(),
        loginId: input.loginId,
        nickname: input.nickname,
        passwordHash: null,
        roles: [],
        devices: [],
        notices: [],
        revokedBefore: 0,
        createdAt: new Date().toISOString(),
        deletedAt: null,
      };
      db.accounts.push(acc);
      const session = startSession(db, acc, 'id');
      void emit();
      return { ok: true, session };
    },

    async login(loginId, password) {
      if (rateLimited()) return { ok: false, reason: 'rate_limited' };
      const db = loadDb();
      const acc = db.accounts.find((a) => a.loginId === loginId && !a.deletedAt);
      if (!acc) return { ok: false, reason: 'not_found' };
      let method: 'id' | 'password' = 'id';
      if (password) {
        if (!acc.passwordHash || (await hashPassword(acc.userId, password)) !== acc.passwordHash) {
          return { ok: false, reason: 'wrong_password' };
        }
        method = 'password';
      } else if (acc.passwordHash) {
        // 비밀번호를 건 계정은 아이디만으로 들어올 수 없음.
        // 관리 역할을 받았지만 아직 비밀번호가 없으면 아이디로 들어오되, 관리 기능은 막히고 비밀번호를 정하라고 안내함
        return { ok: false, reason: 'password_required' };
      }
      const session = startSession(db, acc, method);
      void emit();
      return { ok: true, session };
    },

    async logout() {
      storage.remove(SESSION_KEY);
      void emit();
    },

    async logoutOtherDevices() {
      const db = loadDb();
      const cur = currentAccount(db);
      if (!cur) return;
      // 이 기기 세션만 새로 시작한 것으로 바꾸고, 그 전에 시작한 세션은 모두 무효
      const now = Date.now();
      cur.acc.revokedBefore = now;
      saveDb(db);
      storage.set(SESSION_KEY, JSON.stringify({ ...cur.stored, startedAt: now } satisfies StoredSession));
    },

    async setPassword(password) {
      const err = passwordError(password);
      if (err) throw new Error(err);
      const db = loadDb();
      const cur = currentAccount(db);
      if (!cur) throw new Error('로그인이 필요해요');
      cur.acc.passwordHash = await hashPassword(cur.acc.userId, password);
      saveDb(db);
      // 비밀번호를 정했으니 이 세션은 비밀번호 세션으로 취급
      storage.set(SESSION_KEY, JSON.stringify({ ...cur.stored, method: 'password' }));
      void emit();
    },

    async updateNickname(nickname) {
      const err = nicknameError(nickname);
      if (err) throw new Error(err);
      const db = loadDb();
      const cur = currentAccount(db);
      if (!cur) throw new Error('로그인이 필요해요');
      if (db.accounts.some((a) => a !== cur.acc && !a.deletedAt && a.nickname === nickname)) throw new Error('이미 있는 닉네임이에요');
      cur.acc.nickname = nickname;
      saveDb(db);
      void emit();
    },

    async deleteAccount() {
      const db = loadDb();
      const cur = currentAccount(db);
      if (!cur) return;
      cur.acc.deletedAt = new Date().toISOString();
      saveDb(db);
      storage.remove(SESSION_KEY);
      void emit();
    },

    async getLoginNotices() {
      const cur = currentAccount();
      if (!cur) return [];
      const dev = deviceId();
      return cur.acc.notices.filter((n) => n.forDevice === dev).map(({ id, at, message }) => ({ id, at, message }));
    },

    async dismissLoginNotice(id) {
      const db = loadDb();
      const cur = currentAccount(db);
      if (!cur) return;
      cur.acc.notices = cur.acc.notices.filter((n) => n.id !== id);
      saveDb(db);
    },

    async joinCodeRequired() {
      return !!loadDb().joinCode;
    },
  };
  return api;
}

/** 개발용: 지금 계정에 관리 역할 주기 (목 백엔드에서만. 실제로는 /admin/members에서 관리자가 줌) */
export function mockGrantRole(role: GymRole) {
  const db = loadDb();
  const stored = JSON.parse(storage.get(SESSION_KEY) ?? 'null') as StoredSession | null;
  const acc = db.accounts.find((a) => a.userId === stored?.userId);
  if (!acc) return;
  if (!acc.roles.includes(role)) acc.roles.push(role);
  saveDb(db);
}

// 목 백엔드: 브라우저 안에서 Supabase 대신 동작 (VITE_SUPABASE_URL이 없을 때).
// 데이터는 이 브라우저의 localStorage에만 남음. 서버 함수(supabase/functions)와 같은 규칙을 흉내 냄.
// 운영에서는 쓰지 않음.
import { allowAttempt, loginIdError, nicknameError, passwordError, type GymRole } from '../domain/account.ts';
import { wallModel } from '../domain/geometry.ts';
import { generateProceduralSnapshot, addDays } from '../domain/procedural.ts';
import { mainHoldType, validateProblemHolds } from '../domain/problem.ts';
import { todayYmd, daysBetween } from '../domain/format.ts';
import { snapshotToGymData } from './fromSnapshot.ts';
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
}

interface MockDb {
  accounts: MockAccount[];
  joinCode: string | null;
}

interface StoredSession {
  userId: string;
  method: 'id' | 'password';
  startedAt: number;
}

const rid = () => crypto.randomUUID();

function deviceId(): string {
  let id = localStorage.getItem(DEVICE_KEY);
  if (!id) {
    id = rid();
    localStorage.setItem(DEVICE_KEY, id);
  }
  return id;
}

function loadDb(): MockDb {
  try {
    const raw = localStorage.getItem(DB_KEY);
    if (raw) return JSON.parse(raw) as MockDb;
  } catch {
    /* 깨진 값은 새로 시작 */
  }
  return { accounts: [], joinCode: null };
}
const saveDb = (db: MockDb) => localStorage.setItem(DB_KEY, JSON.stringify(db));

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
      creatorNickname: '데모',
      footRule: 'free',
      description: '시연용 유저 문제예요.',
      angleClass: data.problems.find((p) => p.sectionId === 'comp-2')!.angleClass,
      mainHoldType: mainHoldType(holds.map((h) => ({ role: h.role, type: typeOf.get(h.holdId)! }))),
      styleTags: [],
      status: 'active',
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
      const raw = localStorage.getItem(SESSION_KEY);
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
    localStorage.setItem(SESSION_KEY, JSON.stringify({ userId: acc.userId, method, startedAt: now } satisfies StoredSession));
    return toSession(acc, method);
  }

  const api: Api = {
    mode: 'mock',

    async getGymData() {
      if (!gymCache) {
        const data = rebaseDates(snapshotToGymData(generateProceduralSnapshot(wallModel())));
        gymCache = { ...data, problems: [...data.problems, ...demoUserProblems(data)] };
      }
      return gymCache;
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
      localStorage.removeItem(SESSION_KEY);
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
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...cur.stored, startedAt: now } satisfies StoredSession));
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
      localStorage.setItem(SESSION_KEY, JSON.stringify({ ...cur.stored, method: 'password' }));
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
      localStorage.removeItem(SESSION_KEY);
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
  const stored = JSON.parse(localStorage.getItem(SESSION_KEY) ?? 'null') as StoredSession | null;
  const acc = db.accounts.find((a) => a.userId === stored?.userId);
  if (!acc) return;
  if (!acc.roles.includes(role)) acc.roles.push(role);
  saveDb(db);
}

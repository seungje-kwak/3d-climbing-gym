// 화면이 쓰는 데이터 접근 인터페이스. 구현은 두 가지:
//  - mock.ts: 브라우저 안의 목 백엔드 (VITE_SUPABASE_URL이 없을 때, 개발·시연용, localStorage)
//  - supabase.ts: Supabase (DB + 서버 함수)
import type { GymRole } from '../domain/account.ts';
import type { GradeId } from '../domain/grades.ts';
import type { AngleClass } from '../domain/geometry.ts';
import type { HoldRole, HoldType } from '../domain/holds.ts';
import type { FootRule, HoldSnap, SetSource, StyleTag } from '../domain/snapshot.ts';

export interface SetRow {
  id: string;
  sectionId: string;
  setNo: number;
  source: SetSource;
  status: 'draft' | 'active' | 'archived';
  setAt: string;
  removedAt: string | null;
  plannedRemovalAt: string | null;
  positionErrorCm: number;
  /** 세팅 사진 (사진 세팅 등록, US-019). 없으면 정면도가 기본 */
  photo: SetPhotoRow | null;
}

export interface SetPhotoRow {
  url: string;
  width: number;
  height: number;
}

export interface HoldRow extends HoldSnap {
  id: string;
  setId: string;
  sectionId: string;
  /** 세팅 사진 위 윤곽 (px, 사진 좌표). 사진 등록 세트만 */
  photoPolygon?: [number, number][];
}

export interface ProblemHold {
  holdId: string;
  role: HoldRole;
}

export interface ProblemRow {
  id: string;
  slug: string;
  kind: 'official' | 'user';
  sectionId: string;
  setId: string;
  name: string;
  /** 공식 문제: 테이프 색 / 유저 문제: 제안 난이도 */
  gradeId: GradeId;
  setterName: string | null;
  creatorNickname: string | null;
  footRule: FootRule;
  description: string;
  angleClass: AngleClass;
  mainHoldType: HoldType;
  styleTags: StyleTag[];
  status: 'active' | 'hidden' | 'archived';
  holds: ProblemHold[];
  videoCount: number;
  createdAt: string;
}

export interface GymData {
  gym: { slug: string; name: string };
  sets: SetRow[];
  holds: HoldRow[];
  problems: ProblemRow[];
}

export type AuthMethod = 'id' | 'password';

export interface Session {
  userId: string;
  nickname: string;
  roles: GymRole[];
  /** 이 세션의 로그인 방식. 관리 기능은 'password'일 때만 (US-005) */
  method: AuthMethod;
  hasPassword: boolean;
  createdAt: string;
}

export interface LoginNotice {
  id: string;
  at: string;
  message: string;
}

export type AuthFailure =
  | 'not_found'
  | 'password_required'
  | 'wrong_password'
  | 'rate_limited'
  | 'id_taken'
  | 'nickname_taken'
  | 'invalid'
  | 'join_code';

export type AuthResult = { ok: true; session: Session } | { ok: false; reason: AuthFailure; message?: string };

export interface SignupInput {
  loginId: string;
  nickname: string;
  ageConfirmed: boolean;
  termsAgreed: boolean;
  joinCode?: string;
}

export interface Api {
  mode: 'mock' | 'supabase';
  getGymData(gymSlug: string): Promise<GymData>;

  getSession(): Promise<Session | null>;
  onSessionChange(cb: (s: Session | null) => void): () => void;
  checkLoginId(loginId: string): Promise<'available' | 'taken' | 'rate_limited'>;
  signup(input: SignupInput): Promise<AuthResult>;
  login(loginId: string, password?: string): Promise<AuthResult>;
  logout(): Promise<void>;
  logoutOtherDevices(): Promise<void>;
  setPassword(password: string): Promise<void>;
  updateNickname(nickname: string): Promise<void>;
  deleteAccount(): Promise<void>;
  getLoginNotices(): Promise<LoginNotice[]>;
  dismissLoginNotice(id: string): Promise<void>;
  /** 가입 코드가 켜져 있는지 (관리자 설정, 기본 꺼짐) */
  joinCodeRequired(): Promise<boolean>;
}

export const AUTH_MESSAGES: Record<AuthFailure, string> = {
  not_found: '그런 아이디가 없어요. 아이디를 잊었으면 암장에서 사장님께 말해 주세요',
  password_required: '비밀번호를 건 계정이에요. 비밀번호를 함께 넣어 주세요',
  wrong_password: '비밀번호가 맞지 않아요',
  rate_limited: '시도가 너무 많아요. 1분 뒤에 다시 해 주세요',
  id_taken: '이미 있는 아이디예요',
  nickname_taken: '이미 있는 닉네임이에요',
  invalid: '입력을 다시 확인해 주세요',
  join_code: '가입 코드가 맞지 않아요. 암장에 붙여 둔 코드를 넣어 주세요',
};

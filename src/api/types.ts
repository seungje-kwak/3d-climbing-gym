// 화면이 쓰는 데이터 접근 인터페이스. 구현은 두 가지:
//  - mock.ts: 브라우저 안의 목 백엔드 (VITE_SUPABASE_URL이 없을 때, 개발·시연용, localStorage)
//  - supabase.ts: Supabase (DB + 서버 함수)
import type { GymRole } from '../domain/account.ts';
import type { GradeId } from '../domain/grades.ts';
import type { AngleClass } from '../domain/geometry.ts';
import type { HoldRole, HoldType } from '../domain/holds.ts';
import type { FootRule, HoldSnap, SetSource, StyleTag } from '../domain/snapshot.ts';
import type { VideoResult, VideoVisibility } from '../domain/video.ts';
import type { InstagramKind } from '../domain/instagram.ts';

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
  /** 유저 문제를 만든 사람 (공식 문제는 null) */
  creatorId: string | null;
  creatorNickname: string | null;
  footRule: FootRule;
  description: string;
  angleClass: AngleClass;
  mainHoldType: HoldType;
  styleTags: StyleTag[];
  /** draft(임시 저장)는 만든 사람의 "내 문제"에만 나옴. archived = 지난 세트 문제 또는 보관한 유저 문제 */
  status: 'draft' | 'active' | 'hidden' | 'archived';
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

// ───────────── 영상 (US-009~012) ─────────────

export type VideoProvider = 'upload' | 'instagram';
export type VideoStatus = 'uploading' | 'published' | 'failed' | 'hidden';

export interface VideoRow {
  id: string;
  problemId: string;
  uploaderId: string;
  uploaderNickname: string;
  provider: VideoProvider;
  result: VideoResult;
  /** 촬영일 YYYY-MM-DD */
  shotOn: string | null;
  description: string;
  visibility: VideoVisibility;
  status: VideoStatus;
  /** 숨김 사유 (올린 사람에게만 보임) */
  hiddenReason: string | null;
  durationMs: number | null;
  bytes: number | null;
  /** 직접 올린 영상 주소 (MP4). 나만 보기 영상은 짧게 유효한 주소 */
  videoUrl: string | null;
  thumbUrl: string | null;
  instagram: { kind: InstagramKind; code: string; url: string; author: string | null; gone: boolean } | null;
  likeCount: number;
  likedByMe: boolean;
  createdAt: string;
}

/** 문제 연결과 정보 (US-010). 직접 올림과 인스타그램 링크가 같이 씀 */
export interface VideoMetaInput {
  problemId: string;
  result: VideoResult;
  shotOn: string | null;
  description: string;
  visibility: VideoVisibility;
  /** "영상에 다른 사람이 알아볼 수 있게 나오면 동의를 받았어요" */
  consent: boolean;
}

export interface CreateUploadInput extends VideoMetaInput {
  bytes: number;
  thumbBytes: number;
  durationMs: number;
  width: number;
  height: number;
  contentType: string;
  thumbType: string;
}

/** 서명 주소 하나 (PUT) */
export interface UploadTarget {
  url: string;
  partNumber: number;
}

/** 서버 함수가 발급한 올리기 표 (10분 유효). 나눠 올리면 조각마다 주소 */
export interface UploadTicket {
  videoId: string;
  multipart: boolean;
  partBytes: number;
  parts: UploadTarget[];
  thumb: UploadTarget;
}

export type VideoFailure = 'login' | 'daily_limit' | 'too_big' | 'invalid' | 'not_found' | 'not_public' | 'unsupported_link' | 'server';
export type VideoResultOf<T> = { ok: true; value: T } | { ok: false; reason: VideoFailure; message: string };

export interface CompletedPart {
  partNumber: number;
  etag: string;
}

// ───────────── 유저 문제 (US-013~015) ─────────────

export interface UserProblemInput {
  /** 고칠 때 문제 id */
  id?: string;
  /** 섹션 ('comp-2') */
  sectionId: string;
  name: string;
  proposedGradeId: GradeId;
  footRule: FootRule;
  description: string;
  styleTags: StyleTag[];
  /** 임시 저장(나만) / 공개 */
  status: 'draft' | 'active';
  holds: ProblemHold[];
}

export interface MyProblem extends ProblemRow {
  /** 달린 영상 수 (남의 나만 보기 영상 포함). 하나라도 있으면 홀드를 고칠 수 없음 */
  lockVideos: number;
}

export interface SavedProblem {
  id: string;
  slug: string;
  /** 홀드가 잠겨 이름·설명만 고쳤으면 true */
  holdsLocked: boolean;
}

export type ProblemFailure = 'login' | 'invalid' | 'not_found' | 'locked' | 'server';
export type ProblemResultOf<T> = { ok: true; value: T } | { ok: false; reason: ProblemFailure; message: string; errors: string[] };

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

  // 영상
  /** 오늘 더 올릴 수 있는 영상 수 (로그인 필요) */
  uploadsLeftToday(): Promise<number>;
  /** 올리기 시작: 로그인·한도·크기 확인 뒤 영상 행을 만들고 서명 주소를 받음 */
  createVideoUpload(input: CreateUploadInput): Promise<VideoResultOf<UploadTicket>>;
  /** 이어 올리기: 같은 영상의 서명 주소를 새로 받음 (만료 대비) */
  resumeVideoUpload(videoId: string): Promise<VideoResultOf<UploadTicket>>;
  /** 서명 주소로 조각 하나를 올리고 ETag를 돌려받음 */
  putUploadPart(target: UploadTarget, body: Blob, onProgress: (sentBytes: number) => void, signal: AbortSignal): Promise<string>;
  /** 다 올림: 실제 크기 확인 뒤 "게시됨" */
  completeVideoUpload(videoId: string, parts: CompletedPart[]): Promise<VideoResultOf<VideoRow>>;
  /** 올리다 그만둠: 행과 올라간 조각을 지움 */
  cancelVideoUpload(videoId: string): Promise<void>;
  /** 인스타그램 링크 공유: 서버가 공개 게시물인지 확인 */
  addInstagramVideo(link: string, meta: VideoMetaInput): Promise<VideoResultOf<VideoRow>>;
  /** 문제의 영상 (게시된 공개 영상 + 내 영상) */
  listProblemVideos(problemId: string): Promise<VideoRow[]>;
  listMyVideos(): Promise<VideoRow[]>;
  getVideo(id: string): Promise<VideoRow | null>;
  /** 올린 사람만: 연결 문제·결과·촬영일·설명·공개 범위 바꾸기 */
  updateVideo(id: string, meta: Omit<VideoMetaInput, 'consent'>): Promise<VideoResultOf<VideoRow>>;
  /** 올린 사람만: 지우면 저장소 파일도 지움 */
  deleteVideo(id: string): Promise<void>;
  setVideoLike(id: string, liked: boolean): Promise<{ likeCount: number; likedByMe: boolean }>;

  // 유저 문제
  /** 만들기·고치기: 서버가 금칙어·홀드 규칙·잠금을 확인. 공개하면 slug(공유 링크) */
  saveUserProblem(input: UserProblemInput): Promise<ProblemResultOf<SavedProblem>>;
  /** 영상이 없으면 지우고, 있으면 보관 */
  deleteUserProblem(id: string): Promise<ProblemResultOf<'deleted' | 'archived'>>;
  /** 내가 만든 유저 문제 (임시 저장·보관 포함, 최근 고친 순) */
  listMyProblems(): Promise<MyProblem[]>;

  /** 관리자 알림 (저장 사용량 80% 등). 관리자 + 비밀번호 세션만 */
  getAdminAlerts(): Promise<AdminAlert[]>;
}

export interface AdminAlert {
  id: string;
  kind: 'storage' | 'instagram';
  message: string;
  createdAt: string;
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

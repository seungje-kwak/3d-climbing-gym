// ⚠ src/domain/account.ts의 복사본 (서버 함수는 supabase/functions 밖을 import할 수 없음).
// 고칠 때는 두 파일을 함께 고치세요. supabase/tests/shared-rules.test.ts가 둘이 같은지 확인합니다
import { findBannedWord } from './words.ts';

export const LOGIN_ID_RE = /^[a-z0-9_]{4,20}$/;

/** 아이디 검사: 영문 소문자·숫자·밑줄 4~20자. 문제가 있으면 문장, 없으면 null */
export function loginIdError(id: string, banned: readonly string[] = []): string | null {
  if (!id) return '아이디를 넣어 주세요';
  if (id.length < 4 || id.length > 20) return '아이디는 4~20자예요';
  if (!LOGIN_ID_RE.test(id)) return '아이디는 영문 소문자, 숫자, 밑줄(_)만 쓸 수 있어요';
  const bad = findBannedWord(id, banned);
  if (bad) return `이 표현은 쓸 수 없어요: ${bad}`;
  return null;
}

/** 닉네임 검사: 1~20자, 한글 가능, 앞뒤 공백 없음, 줄바꿈·제어 문자 없음 */
export function nicknameError(nick: string, banned: readonly string[] = []): string | null {
  const n = nick.trim();
  if (!n) return '닉네임을 넣어 주세요';
  if ([...n].length > 20) return '닉네임은 20자까지예요';
  if (n !== nick) return '닉네임 앞뒤에 빈칸을 둘 수 없어요';
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f/\\?#%]/.test(n)) return '닉네임에 쓸 수 없는 글자가 있어요';
  const bad = findBannedWord(n, banned);
  if (bad) return `이 표현은 쓸 수 없어요: ${bad}`;
  return null;
}

export function passwordError(pw: string): string | null {
  if (pw.length < 8) return '비밀번호는 8자 이상이어야 해요';
  if (pw.length > 72) return '비밀번호는 72자까지예요';
  return null;
}

/** 관리 역할: 이 역할이 있으면 비밀번호 필수 */
export type GymRole = 'setter' | 'admin' | 'coach';
export const needsPassword = (roles: readonly GymRole[]) => roles.length > 0;

/**
 * 시도 제한: 같은 곳(IP)에서 로그인·아이디 중복 확인을 1분에 10번까지.
 * attempts = 그 IP의 최근 시도 시각(ms). 허용이면 true
 */
export const RATE_LIMIT = { windowMs: 60_000, max: 10 } as const;
export function allowAttempt(attempts: readonly number[], now: number, limit = RATE_LIMIT): boolean {
  const recent = attempts.filter((t) => now - t < limit.windowMs);
  return recent.length < limit.max;
}

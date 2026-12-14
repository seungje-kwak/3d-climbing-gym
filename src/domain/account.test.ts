import { describe, expect, it } from 'vitest';
import { allowAttempt, loginIdError, nicknameError, passwordError } from './account.ts';
import { findBannedWord, normalizeForBan } from './words.ts';
import { legacyRedirect } from './legacy.ts';
import { formatDate, removalBadge } from './format.ts';

describe('아이디 규칙', () => {
  it('영문 소문자·숫자·밑줄 4~20자', () => {
    expect(loginIdError('climber_92')).toBeNull();
    expect(loginIdError('abc')).toBe('아이디는 4~20자예요');
    expect(loginIdError('a'.repeat(21))).toBe('아이디는 4~20자예요');
    expect(loginIdError('Climber')).toMatch(/소문자/);
    expect(loginIdError('클라이머클라이머')).toMatch(/소문자/);
    expect(loginIdError('')).toBe('아이디를 넣어 주세요');
  });

  it('금칙어가 든 아이디·닉네임은 막는다', () => {
    expect(loginIdError('xx_badword_xx', ['badword'])).toBe('이 표현은 쓸 수 없어요: badword');
    expect(nicknameError('나쁜 말', ['나쁜말'])).toBe('이 표현은 쓸 수 없어요: 나쁜말');
  });

  it('닉네임 1~20자, 한글 가능, 앞뒤 빈칸·제어 문자 불가', () => {
    expect(nicknameError('볼더러')).toBeNull();
    expect(nicknameError(' 볼더러')).toMatch(/빈칸/);
    expect(nicknameError('가'.repeat(21))).toMatch(/20자/);
    expect(nicknameError('a/b')).toMatch(/쓸 수 없는/);
  });

  it('비밀번호 8자 이상', () => {
    expect(passwordError('1234567')).toMatch(/8자/);
    expect(passwordError('12345678')).toBeNull();
  });

  it('시도 제한: 1분에 10번까지', () => {
    const now = 1_000_000;
    const nine = Array.from({ length: 9 }, (_, i) => now - i * 1000);
    expect(allowAttempt(nine, now)).toBe(true);
    expect(allowAttempt([...nine, now - 500], now)).toBe(false);
    // 1분 지난 시도는 세지 않음
    expect(allowAttempt([...nine, now - 60_000], now)).toBe(true);
  });
});

describe('금칙어 정규화', () => {
  it('띄어쓰기·특수문자·숫자 끼워 넣기를 잡는다', () => {
    expect(normalizeForBan('B a-d.W0rd!')).toBe('badword');
    expect(findBannedWord('b.a.d w o r d', ['badword'])).toBe('badword');
    expect(findBannedWord('나 쁜 1 말', ['나쁜말'])).toBe('나쁜말');
  });

  it('정상 단어를 잘못 막지 않는다', () => {
    expect(findBannedWord('오버행 크림프 좋아요', ['나쁜말', 'badword'])).toBeNull();
    // 한 글자 금칙어는 전체가 그 글자일 때만
    expect(findBannedWord('개구리 홀드', ['개'])).toBeNull();
    expect(findBannedWord('개', ['개'])).toBe('개');
  });
});

describe('예전 주소 넘기기', () => {
  it('처음 3D 버전 검색어', () => {
    expect(legacyRedirect('/', '?floor=2F&problem=m1-2-1', '')).toBe('/gym/ara/3d?floor=2F&problem=m1-2-1');
  });
  it('컴피 벽 버전 해시', () => {
    expect(legacyRedirect('/', '', '#comp-1')).toBe('/gym/ara/3d?section=comp-1');
    expect(legacyRedirect('/', '', '#overview')).toBe('/gym/ara/3d');
  });
  it('그 밖은 그대로', () => {
    expect(legacyRedirect('/', '', '')).toBeNull();
    expect(legacyRedirect('/gym/ara', '?floor=1F', '')).toBeNull();
    expect(legacyRedirect('/', '?utm=x', '#top')).toBeNull();
  });
});

describe('날짜 표시', () => {
  it('2026.12.11 형식, 철거 D-n은 7일 이내만', () => {
    expect(formatDate('2026-12-11')).toBe('2026.12.11');
    expect(removalBadge('2026-12-20', '2026-12-14')).toBe('철거 D-6');
    expect(removalBadge('2026-12-14', '2026-12-14')).toBe('철거 D-day');
    expect(removalBadge('2026-12-22', '2026-12-14')).toBeNull();
    expect(removalBadge('2026-12-13', '2026-12-14')).toBeNull();
  });
});

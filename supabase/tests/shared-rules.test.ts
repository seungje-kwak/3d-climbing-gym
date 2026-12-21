// 서버 함수용 규칙 복사본이 화면 쪽 원본과 같은지 (주석 줄만 다를 수 있음)
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../..');
const code = (p: string) =>
  readFileSync(resolve(root, p), 'utf8')
    .split('\n')
    .filter((l) => !l.startsWith('//'))
    .join('\n')
    .trim();

describe('서버 함수 규칙 복사본', () => {
  it.each([
    ['src/domain/account.ts', 'supabase/functions/_shared/account.ts'],
    ['src/domain/words.ts', 'supabase/functions/_shared/words.ts'],
    ['src/domain/video.ts', 'supabase/functions/_shared/video.ts'],
    ['src/domain/instagram.ts', 'supabase/functions/_shared/instagram.ts'],
    ['src/domain/userProblem.ts', 'supabase/functions/_shared/userProblem.ts'],
    ['src/domain/report.ts', 'supabase/functions/_shared/report.ts'],
    ['src/domain/officialProblem.ts', 'supabase/functions/_shared/officialProblem.ts'],
  ])('%s = %s', (a, b) => {
    expect(code(b)).toBe(code(a));
  });
});

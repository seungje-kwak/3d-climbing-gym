import { describe, expect, it } from 'vitest';
import {
  OFFICIAL_RULES,
  cleanOfficialInfo,
  diffOfficial,
  followSetDates,
  holdChangeSummary,
  isYmd,
  validateOfficialInfo,
  type OfficialProblemInfo,
} from './officialProblem.ts';

const info = (extra: Partial<OfficialProblemInfo> = {}): OfficialProblemInfo => ({
  name: '컴피 1 파랑 1',
  gradeId: 'blue',
  setterName: '사장님',
  setOn: '2026-12-01',
  plannedRemovalAt: '2026-12-29',
  status: 'active',
  styleTags: ['크림피'],
  ...extra,
});

describe('공식 문제 정보 검사 (US-017)', () => {
  it('정상 입력은 통과', () => {
    expect(validateOfficialInfo(info())).toEqual([]);
    expect(validateOfficialInfo(info({ setterName: null, setOn: null, plannedRemovalAt: null, styleTags: [] }))).toEqual([]);
  });

  it('이름은 1~60자', () => {
    expect(validateOfficialInfo(info({ name: '  ' }))).toContain('문제 이름을 적어 주세요');
    expect(validateOfficialInfo(info({ name: '가'.repeat(OFFICIAL_RULES.nameMax) }))).toEqual([]);
    expect(validateOfficialInfo(info({ name: '가'.repeat(OFFICIAL_RULES.nameMax + 1) })).join()).toMatch('60자');
  });

  it('테이프 색·상태·태그는 목록 안에서', () => {
    expect(validateOfficialInfo(info({ gradeId: 'black' }))).toContain('테이프 색을 골라 주세요');
    expect(validateOfficialInfo(info({ status: 'archived' }))).toContain('상태를 골라 주세요');
    expect(validateOfficialInfo(info({ styleTags: ['맛있음'] }))).toContain('목록에 없는 스타일 태그가 있어요');
    expect(validateOfficialInfo(info({ styleTags: ['파워', '파워'] }))).toContain('같은 스타일 태그를 두 번 고를 수 없어요');
  });

  it('날짜는 진짜 날짜이고 철거 예정일이 세팅일보다 뒤', () => {
    expect(isYmd('2026-02-29')).toBe(false);
    expect(isYmd('2028-02-29')).toBe(true);
    expect(validateOfficialInfo(info({ setOn: '2026-13-01' }))).toContain('세팅일이 올바른 날짜가 아니에요');
    expect(validateOfficialInfo(info({ plannedRemovalAt: '2026-11-30' }))).toContain('철거 예정일은 세팅일보다 뒤여야 해요');
  });

  it('다듬기: 공백, 빈 값은 null, 태그는 목록 순서', () => {
    expect(cleanOfficialInfo(info({ name: ' 컴피  1 ', setterName: ' ', setOn: '', styleTags: ['파워', '크림피'] }))).toMatchObject({
      name: '컴피 1',
      setterName: null,
      setOn: null,
      styleTags: ['크림피', '파워'],
    });
  });
});

describe('세트 날짜 따라가기', () => {
  it('세트 날짜와 같으면 비워 둠', () => {
    const set = { setAt: '2026-12-01', plannedRemovalAt: '2026-12-29' };
    expect(followSetDates(info(), set)).toMatchObject({ setOn: null, plannedRemovalAt: null });
    expect(followSetDates(info({ setOn: '2026-12-02' }), set)).toMatchObject({ setOn: '2026-12-02', plannedRemovalAt: null });
  });
});

describe('변경 이력 내용', () => {
  const holds = [
    { holdId: 'h1', role: 'start' },
    { holdId: 'h2', role: 'hand' },
    { holdId: 'h3', role: 'top' },
  ];

  it('바뀐 항목만 전과 후를 남김', () => {
    const before = { ...info(), holds };
    expect(diffOfficial(before, { ...info(), holds })).toEqual({});
    expect(diffOfficial(before, { ...info({ name: '새 이름', styleTags: ['크림피', '파워'] }), holds: null })).toEqual({
      name: { from: '컴피 1 파랑 1', to: '새 이름' },
      styleTags: { from: ['크림피'], to: ['크림피', '파워'] },
    });
  });

  it('홀드는 순서와 상관없이 비교하고 요약', () => {
    const before = { ...info(), holds };
    expect(diffOfficial(before, { ...info(), holds: [...holds].reverse() })).toEqual({});
    const next = [
      { holdId: 'h1', role: 'start' },
      { holdId: 'h2', role: 'foot' },
      { holdId: 'h4', role: 'top' },
    ];
    const d = diffOfficial(before, { ...info(), holds: next });
    expect(Object.keys(d)).toEqual(['holds']);
    const { from, to } = d.holds as { from: string[]; to: string[] };
    expect(holdChangeSummary(from, to)).toEqual({ added: 1, removed: 1, roleChanged: 1 });
  });
});

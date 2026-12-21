import { describe, expect, it } from 'vitest';
import {
  MAIN_TYPE_ORDER,
  PROPOSABLE_GRADE_IDS,
  STYLE_TAGS,
  USER_PROBLEM_RULES,
  cleanProblemName,
  validateProblemInfo,
  validateUserProblem,
  type CandidateHold,
  type UserProblemInfo,
} from './userProblem.ts';
import { HOLD_TYPE_ORDER } from './holds.ts';
import { GRADES } from './grades.ts';

const info = (extra: Partial<UserProblemInfo> = {}): UserProblemInfo => ({
  name: '아라 첫 문제',
  proposedGradeId: 'green',
  footRule: 'selected',
  description: '',
  styleTags: [],
  ...extra,
});
const h = (key: string, role: CandidateHold['role'], extra: Partial<CandidateHold> = {}): CandidateHold => ({
  key,
  role,
  sectionId: 'comp-2',
  setId: 's1',
  ...extra,
});
const ok = [h('H1', 'start'), h('H2', 'hand'), h('H3', 'top')];

describe('유저 문제 규칙의 목록이 화면 쪽 원본과 같은지', () => {
  it('주요 홀드 종류 순서 = HOLD_TYPE_ORDER', () => {
    expect([...MAIN_TYPE_ORDER]).toEqual(HOLD_TYPE_ORDER);
  });
  it('제안 난이도 = GRADES', () => {
    expect([...PROPOSABLE_GRADE_IDS]).toEqual(GRADES.map((g) => g.id));
  });
});

describe('입력값 검사 (US-014)', () => {
  it('맞으면 빈 배열', () => {
    expect(validateProblemInfo(info({ styleTags: ['크림피', '발 기술'], description: '오른발 힐훅' }))).toEqual([]);
  });

  it('이름 1~30자 (앞뒤 공백 빼고, 이모지는 한 글자)', () => {
    expect(validateProblemInfo(info({ name: '   ' }))).toEqual(['문제 이름을 적어 주세요']);
    expect(validateProblemInfo(info({ name: '가'.repeat(30) }))).toEqual([]);
    expect(validateProblemInfo(info({ name: '가'.repeat(31) }))).toEqual(['이름은 30자까지 쓸 수 있어요 (지금 31자)']);
    expect(validateProblemInfo(info({ name: '🧗'.repeat(30) }))).toEqual([]);
    expect(cleanProblemName('  긴   벽  문제 ')).toBe('긴 벽 문제');
  });

  it('이름 금칙어 (변형 포함)', () => {
    expect(validateProblemInfo(info({ name: '나 쁜 말 문제' }), ['나쁜말'])).toEqual(['이름에 쓸 수 없는 말이 있어요: 나쁜말']);
  });

  it('제안 난이도·발 규칙·설명 300자·태그', () => {
    const errs = validateProblemInfo(
      info({ proposedGradeId: 'orange', footRule: 'any', description: 'x'.repeat(301), styleTags: ['크림피', '크림피', '없는 태그'] }),
    );
    expect(errs).toEqual([
      '제안 난이도를 골라 주세요',
      '발 규칙을 골라 주세요',
      '설명은 300자까지 쓸 수 있어요 (지금 301자)',
      '목록에 없는 스타일 태그가 있어요',
      '같은 스타일 태그를 두 번 고를 수 없어요',
    ]);
    expect(validateProblemInfo(info({ description: 'x'.repeat(USER_PROBLEM_RULES.descriptionMax) }))).toEqual([]);
    expect(STYLE_TAGS).toHaveLength(9);
  });
});

describe('validateUserProblem (US-014)', () => {
  it('공개: 홀드 규칙 + 입력값 모두', () => {
    expect(validateUserProblem({ ...info(), holds: ok, status: 'active' }, { activeSetId: 's1' })).toEqual([]);
    const errs = validateUserProblem({ ...info({ name: '' }), holds: [h('H1', 'hand')], status: 'active' }, { activeSetId: 's1' });
    expect(errs).toEqual([
      '시작 홀드는 1~2개여야 해요 (지금 0개)',
      '완등 홀드는 정확히 1개여야 해요 (지금 0개)',
      '시작·손·완등 홀드를 합쳐 3개 이상 골라 주세요',
      '문제 이름을 적어 주세요',
    ]);
  });

  it('임시 저장: 시작·완등 개수는 따지지 않고, 섹션·세트·중복·40개는 따짐', () => {
    expect(validateUserProblem({ ...info(), holds: [], status: 'draft' })).toEqual([]);
    expect(validateUserProblem({ ...info(), holds: [h('H1', 'hand')], status: 'draft' }, { activeSetId: 's1' })).toEqual([]);
    expect(
      validateUserProblem(
        { ...info(), holds: [h('H1', 'hand'), h('H1', 'foot'), h('H2', 'hand', { setId: 'old' })], status: 'draft' },
        { activeSetId: 's1' },
      ),
    ).toEqual(['지금 세트의 홀드만 고를 수 있어요', '같은 홀드를 두 번 고를 수 없어요']);
    const many = Array.from({ length: 41 }, (_, i) => h(`F${i}`, 'foot'));
    expect(validateUserProblem({ ...info(), holds: many, status: 'draft' })).toEqual(['홀드는 40개까지 고를 수 있어요 (지금 41개)']);
  });
});

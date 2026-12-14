import { describe, expect, it } from 'vitest';
import { mainHoldType, officialSlug, validateProblemHolds, type CandidateHold } from './problem.ts';
import { GRADES, gradeById, gradeBadgeText } from './grades.ts';

describe('난이도 체계 (테이프 색 10단계)', () => {
  it('흰색 1 ~ 회색b 10, 같은 색은 글자로 구분', () => {
    expect(GRADES.map((g) => g.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(gradeById('purple-a').hex).toBe(gradeById('purple-b').hex);
    expect(gradeById('purple-a').label).toBe('보라 A');
    expect(gradeBadgeText(gradeById('gray-b'))).toBe('회B');
    expect(gradeBadgeText(gradeById('purple-b'))).toBe('보B');
    expect(gradeBadgeText(gradeById('blue'))).toBe('4');
    expect(() => gradeById('orange')).toThrow();
  });
});

describe('문제 값 계산', () => {
  it('slug: 첫 세트와 다음 세트', () => {
    expect(officialSlug('comp', 1, 1, 3)).toBe('comp-1-3');
    expect(officialSlug('comp', 2, 4, 1)).toBe('comp-2-s4-1');
  });

  it('주요 홀드 종류: 발 홀드·볼륨은 세지 않고, 같으면 HOLD_TYPES 순서가 앞선 것', () => {
    expect(
      mainHoldType([
        { role: 'start', type: 'crimp' },
        { role: 'hand', type: 'crimp' },
        { role: 'hand', type: 'jug' },
        { role: 'foot', type: 'foot' },
        { role: 'foot', type: 'foot' },
        { role: 'foot', type: 'foot' },
      ]),
    ).toBe('crimp');
    expect(
      mainHoldType([
        { role: 'start', type: 'sloper' },
        { role: 'top', type: 'jug' },
      ]),
    ).toBe('jug');
  });
});

describe('문제 검사 (유저 문제·사진 등록 공통)', () => {
  const h = (key: string, role: CandidateHold['role'], extra: Partial<CandidateHold> = {}): CandidateHold => ({
    key,
    role,
    sectionId: 'comp-1',
    setId: 's1',
    ...extra,
  });

  it('규칙에 맞으면 빈 배열', () => {
    expect(validateProblemHolds([h('H1', 'start'), h('H2', 'hand'), h('H3', 'top')], 's1')).toEqual([]);
  });

  it('어긴 규칙을 모두 문장으로', () => {
    const errs = validateProblemHolds([h('H1', 'hand'), h('H2', 'top'), h('H3', 'top')]);
    expect(errs).toContain('시작 홀드는 1~2개여야 해요 (지금 0개)');
    expect(errs).toContain('완등 홀드는 정확히 1개여야 해요 (지금 2개)');
  });

  it('시작 3개, 홀드 41개, 다른 섹션·세트', () => {
    expect(validateProblemHolds([h('a', 'start'), h('b', 'start'), h('c', 'start'), h('d', 'top')])[0]).toMatch(/시작/);
    const many = [h('s', 'start'), h('t', 'top'), ...Array.from({ length: 39 }, (_, i) => h(`f${i}`, 'foot'))];
    expect(validateProblemHolds(many)).toContain('홀드는 40개까지 고를 수 있어요 (지금 41개)');
    expect(validateProblemHolds([h('a', 'start'), h('b', 'hand', { sectionId: 'comp-2' }), h('c', 'top')])).toContain(
      '한 섹션 안의 홀드만 고를 수 있어요',
    );
    expect(validateProblemHolds([h('a', 'start'), h('b', 'hand'), h('c', 'top', { setId: 'old' })], 's1')).toContain(
      '지금 세트의 홀드만 고를 수 있어요',
    );
  });

  it('시작+손+완등이 3개 미만', () => {
    expect(validateProblemHolds([h('a', 'start'), h('b', 'top'), h('c', 'foot')])).toContain(
      '시작·손·완등 홀드를 합쳐 3개 이상 골라 주세요',
    );
  });
});

import { describe, expect, it } from 'vitest';
import {
  REPORT_RULES,
  hiddenReasonText,
  mainReason,
  reasonCounts,
  reasonsFor,
  reportInputError,
  shouldAutoHide,
  type ReportInput,
} from './report.ts';

const input = (extra: Partial<ReportInput> = {}): ReportInput => ({
  targetType: 'video',
  targetId: 'v1',
  reason: 'spam',
  detail: '',
  ...extra,
});

describe('신고 입력 검사 (US-016)', () => {
  it('정상 입력은 통과', () => {
    expect(reportInputError(input())).toBeNull();
    expect(reportInputError(input({ targetType: 'profile', reason: 'abuse' }))).toBeNull();
  });

  it("'기타'는 설명이 있어야 함", () => {
    expect(reportInputError(input({ reason: 'other' }))).toMatch('기타');
    expect(reportInputError(input({ reason: 'other', detail: '   ' }))).toMatch('기타');
    expect(reportInputError(input({ reason: 'other', detail: '광고 링크가 있어요' }))).toBeNull();
  });

  it('설명은 300자까지', () => {
    expect(reportInputError(input({ detail: '가'.repeat(REPORT_RULES.detailMax) }))).toBeNull();
    expect(reportInputError(input({ detail: '가'.repeat(REPORT_RULES.detailMax + 1) }))).toMatch('300자');
  });

  it('잘못된 문제 연결은 영상에만', () => {
    expect(reasonsFor('video')).toContain('wrong_problem');
    expect(reasonsFor('problem')).not.toContain('wrong_problem');
    expect(reportInputError(input({ targetType: 'problem', reason: 'wrong_problem' }))).toMatch('사유');
  });

  it('모르는 대상·사유는 거부', () => {
    expect(reportInputError(input({ targetType: 'comment' }))).toMatch('대상');
    expect(reportInputError(input({ reason: 'false_record' }))).toMatch('사유');
    expect(reportInputError(input({ targetId: '' }))).toMatch('대상');
  });
});

describe('자동 임시 숨김 (FR-61)', () => {
  it('초상권·사생활은 1건이면 숨김', () => {
    expect(shouldAutoHide(['privacy'])).toBe(true);
  });

  it('그 밖의 사유는 합쳐 3건이면 숨김', () => {
    expect(shouldAutoHide(['spam'])).toBe(false);
    expect(shouldAutoHide(['spam', 'abuse'])).toBe(false);
    expect(shouldAutoHide(['spam', 'abuse', 'other'])).toBe(true);
    expect(shouldAutoHide([])).toBe(false);
  });
});

describe('숨김 사유 문구', () => {
  it('사유별 건수와 대표 사유', () => {
    expect(reasonCounts(['spam', 'abuse', 'spam'])).toEqual([
      { reason: 'spam', count: 2 },
      { reason: 'abuse', count: 1 },
    ]);
    expect(mainReason(['spam', 'abuse', 'abuse'])).toBe('abuse');
    expect(mainReason(['spam', 'abuse'])).toBe('spam');
    expect(mainReason(['spam', 'spam', 'privacy'])).toBe('privacy');
  });

  it('임시 숨김과 관리자 확인을 구분', () => {
    expect(hiddenReasonText(['privacy'], false)).toBe('초상권·사생활 신고 (관리자 확인 전 임시 숨김)');
    expect(hiddenReasonText(['spam', 'spam', 'abuse'], true)).toBe('스팸 신고 (관리자 확인)');
  });
});

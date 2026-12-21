// ⚠ src/domain/report.ts 복사본. 고칠 때는 원본을 고치고 여기에 그대로 옮길 것 (supabase/tests/shared-rules.test.ts가 확인)
// 신고 규칙 (PRD US-016, FR-61). 서버 함수(supabase/functions/_shared/report.ts)도 같은 규칙을 씀
// 다른 파일을 불러오지 않음: 서버 함수 쪽 복사본과 글자 그대로 같아야 함 (supabase/tests/shared-rules.test.ts)

/** 이번 단계에서 신고할 수 있는 대상 (영상 댓글 US-031, 대화 글 US-032, 기록 US-043은 나중에) */
export type ReportTarget = 'video' | 'problem' | 'profile';
export type ReportReason = 'privacy' | 'spam' | 'abuse' | 'wrong_problem' | 'other';

export const REPORT_TARGETS: readonly ReportTarget[] = ['video', 'problem', 'profile'];
export const REPORT_REASONS: readonly ReportReason[] = ['privacy', 'spam', 'abuse', 'wrong_problem', 'other'];

export const REPORT_TARGET_LABEL: Record<ReportTarget, string> = { video: '영상', problem: '유저 문제', profile: '프로필' };
export const REPORT_REASON_LABEL: Record<ReportReason, string> = {
  privacy: '초상권·사생활',
  spam: '스팸',
  abuse: '욕설·혐오',
  wrong_problem: '잘못된 문제 연결',
  other: '기타',
};

export const REPORT_RULES = {
  detailMax: 300,
  /** 이만큼 쌓이면 관리자 확인 전까지 자동 임시 숨김: 초상권·사생활은 1건, 그 밖은 사유를 합쳐 3건 */
  hidePrivacyAt: 1,
  hideOthersAt: 3,
} as const;

/** 대상마다 고를 수 있는 사유. "잘못된 문제 연결"은 영상에만 */
export function reasonsFor(target: ReportTarget): ReportReason[] {
  return REPORT_REASONS.filter((r) => r !== 'wrong_problem' || target === 'video');
}

export interface ReportInput {
  targetType: string;
  targetId: string;
  reason: string;
  detail: string;
}

/** 신고 입력 검사. 문제가 있으면 문장, 없으면 null */
export function reportInputError(input: ReportInput): string | null {
  if (!(REPORT_TARGETS as readonly string[]).includes(input.targetType)) return '신고할 수 없는 대상이에요';
  if (!input.targetId) return '신고할 대상을 찾을 수 없어요';
  if (!reasonsFor(input.targetType as ReportTarget).includes(input.reason as ReportReason)) return '신고 사유를 골라 주세요';
  const detail = input.detail.trim();
  if (input.reason === 'other' && !detail) return "'기타'를 고르면 무슨 일인지 적어 주세요";
  const n = [...detail].length;
  if (n > REPORT_RULES.detailMax) return `설명은 ${REPORT_RULES.detailMax}자까지 쓸 수 있어요 (지금 ${n}자)`;
  return null;
}

/** 아직 처리하지 않은 신고들의 사유로, 자동 임시 숨김할지 (FR-61) */
export function shouldAutoHide(openReasons: readonly ReportReason[]): boolean {
  const privacy = openReasons.filter((r) => r === 'privacy').length;
  return privacy >= REPORT_RULES.hidePrivacyAt || openReasons.length >= REPORT_RULES.hideOthersAt;
}

/** 사유별 건수 (REPORT_REASONS 순서, 0건은 뺌) */
export function reasonCounts(reasons: readonly ReportReason[]): { reason: ReportReason; count: number }[] {
  return REPORT_REASONS.map((reason) => ({ reason, count: reasons.filter((r) => r === reason).length })).filter((c) => c.count > 0);
}

/** 대표 사유: 초상권·사생활이 있으면 그것, 아니면 가장 많은 사유 (같으면 REPORT_REASONS 순서) */
export function mainReason(reasons: readonly ReportReason[]): ReportReason {
  if (reasons.includes('privacy')) return 'privacy';
  let best: ReportReason = 'other';
  let bestN = 0;
  for (const c of reasonCounts(reasons)) {
    if (c.count > bestN) {
      best = c.reason;
      bestN = c.count;
    }
  }
  return best;
}

/**
 * 올린 사람에게 보이는 숨김 사유 ("숨김됨: …" 뒤에 붙음).
 * confirmed = 관리자가 "숨김"을 눌렀으면 true, 자동 임시 숨김이면 false
 */
export function hiddenReasonText(reasons: readonly ReportReason[], confirmed: boolean): string {
  const label = REPORT_REASON_LABEL[mainReason(reasons)];
  return confirmed ? `${label} 신고 (관리자 확인)` : `${label} 신고 (관리자 확인 전 임시 숨김)`;
}

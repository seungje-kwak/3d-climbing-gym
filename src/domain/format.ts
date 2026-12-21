// 날짜 표시 (PRD 6절: 2026.12.11)
export function formatDate(ymd: string | null | undefined): string {
  if (!ymd) return '';
  const [y, m, d] = ymd.slice(0, 10).split('-');
  return `${y}.${m}.${d}`;
}

/** 날짜와 시각 (현지 시간): 2026.12.11 14:03 */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}.${p(d.getMonth() + 1)}.${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** 오늘(현지 날짜) YYYY-MM-DD */
export function todayYmd(now = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** 두 날짜 차이 (b − a, 일) */
export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
}

/** 철거 예정이 7일 이내면 "철거 D-n" (당일은 D-day), 아니면 null */
export function removalBadge(plannedRemovalAt: string | null, today: string): string | null {
  if (!plannedRemovalAt) return null;
  const d = daysBetween(today, plannedRemovalAt);
  if (d < 0 || d > 7) return null;
  return d === 0 ? '철거 D-day' : `철거 D-${d}`;
}

/** 프로필로 이어지지 않는 이름 (탈퇴·신고로 숨긴 프로필) */
export const MASKED_NAMES: readonly string[] = ['탈퇴한 사용자', '숨김된 사용자', '알 수 없음'];
export const isMaskedName = (name: string | null | undefined) => !name || MASKED_NAMES.includes(name);

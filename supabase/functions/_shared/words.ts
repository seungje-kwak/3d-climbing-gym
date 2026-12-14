// ⚠ src/domain/words.ts의 복사본. 고칠 때는 두 파일을 함께 고치세요
// 금칙어 검사 (PRD US-032, 가입 단계에서는 아이디·닉네임에 씀)
// 띄어쓰기·특수문자·숫자를 끼워 넣은 변형도 잡도록, 비교 전에 정규화함

const LEET: Record<string, string> = { '0': 'o', '1': 'i', '3': 'e', '4': 'a', '5': 's', '7': 't', '@': 'a', $: 's' };

// 영문 소문자, 한글 음절, 한글 자모
const LETTER = /[a-z가-힣ㄱ-ㆎ]/;

/**
 * 비교용 정규화: 소문자, 호환 문자 정리(NFKC), 글자(한글·영문) 말고는 모두 지움.
 * leet = true면 흔한 숫자·기호 치환(0→o, 1→i, @→a …)을 한 뒤 지움
 */
export function normalizeForBan(text: string, leet = true): string {
  const lowered = text.normalize('NFKC').toLowerCase();
  let out = '';
  for (const ch of lowered) {
    const c = leet ? (LEET[ch] ?? ch) : ch;
    if (LETTER.test(c)) out += c;
  }
  return out;
}

/**
 * 금칙어가 들어 있으면 그 금칙어(원래 표기), 없으면 null.
 * 한 글자 금칙어는 정상 단어를 너무 많이 막으므로 글 전체가 그 글자일 때만 막음
 */
export function findBannedWord(text: string, banned: readonly string[]): string | null {
  // 숫자를 글자로 바꿔 읽은 것(b4dw0rd)과 숫자를 그냥 지운 것(나쁜1말) 둘 다 비교
  const variants = [...new Set([normalizeForBan(text, true), normalizeForBan(text, false)])].filter(Boolean);
  if (!variants.length) return null;
  for (const word of banned) {
    const w = normalizeForBan(word, false);
    if (!w) continue;
    if (variants.some((v) => (w.length === 1 ? v === w : v.includes(w)))) return word;
  }
  return null;
}

// ⚠ src/domain/instagram.ts 복사본. 고칠 때는 원본을 고치고 여기에 그대로 옮길 것 (supabase/tests/shared-rules.test.ts가 확인)
// 인스타그램 링크 (PRD US-012). 서버 함수(supabase/functions/_shared/instagram.ts)도 같은 규칙을 씀
// 다른 모듈을 불러오지 않음: 서버 함수 쪽 복사본과 글자 그대로 같아야 함

export type InstagramKind = 'reel' | 'p';

export interface InstagramLink {
  kind: InstagramKind;
  /** 게시물 코드 (주소의 /reel/{코드}/) */
  code: string;
  /** 저장·임베드에 쓰는 표준 주소 */
  url: string;
}

const CODE_RE = /^[A-Za-z0-9_-]{5,64}$/;

/**
 * `instagram.com/reel/{코드}/`, `instagram.com/p/{코드}/`만 받음.
 * http(s)·www·m. 은 있어도 되고, `?igsh=` 같은 뒷부분과 #은 뗌. 그 밖은 null
 */
export function parseInstagramUrl(input: string): InstagramLink | null {
  let text = input.trim();
  if (!text) return null;
  if (!/^https?:\/\//i.test(text)) text = `https://${text}`;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(u.protocol)) return null;
  const host = u.hostname.toLowerCase();
  if (host !== 'instagram.com' && host !== 'www.instagram.com' && host !== 'm.instagram.com') return null;
  if (u.username || u.password || (u.port && u.port !== '443' && u.port !== '80')) return null;
  const parts = u.pathname.split('/').filter(Boolean);
  if (parts.length !== 2) return null;
  const [kind, code] = parts;
  if (kind !== 'reel' && kind !== 'p') return null;
  if (!CODE_RE.test(code)) return null;
  return { kind, code, url: instagramUrl(kind, code) };
}

export function instagramUrl(kind: InstagramKind, code: string): string {
  return `https://www.instagram.com/${kind}/${code}/`;
}

export const INSTAGRAM_MESSAGES = {
  unsupported: '지원하지 않는 링크예요. 인스타그램 게시물(instagram.com/p/…)이나 릴스(instagram.com/reel/…) 주소를 넣어 주세요',
  notPublic: '공개 게시물만 공유할 수 있어요',
  limits: '인스타그램 영상은 느리게 보기, 베타 메모, 영상 시점 칩을 쓸 수 없어요. 필요하면 직접 올려 주세요',
  gone: '볼 수 없는 영상이에요 (원본이 지워졌거나 비공개로 바뀌었어요)',
} as const;

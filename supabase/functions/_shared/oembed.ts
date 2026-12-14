// Meta oEmbed로 인스타그램 게시물 확인 (PRD US-012, 7.4절)
// 2026년 6월부터 공개 게시물은 앱 검수·토큰 없이 조회 가능. 토큰(INSTAGRAM_OEMBED_TOKEN)이 있으면 함께 보냄
// 한도: 시간당 약 1,000회

export type InstagramCheck =
  | { status: 'ok'; author: string | null; thumbnailUrl: string | null }
  | { status: 'gone' }
  | { status: 'error' };

export async function checkInstagram(url: string): Promise<InstagramCheck> {
  const q = new URL('https://graph.facebook.com/v25.0/instagram_oembed');
  q.searchParams.set('url', url);
  q.searchParams.set('omitscript', 'true');
  const token = Deno.env.get('INSTAGRAM_OEMBED_TOKEN');
  if (token) q.searchParams.set('access_token', token);
  try {
    const res = await fetch(q, { signal: AbortSignal.timeout(8000) });
    // 없거나 비공개면 4xx. 한도 초과(429)·서버 오류는 "확인 못 함"
    if (res.status === 429 || res.status >= 500) return { status: 'error' };
    if (!res.ok) return { status: 'gone' };
    const data = (await res.json()) as { author_name?: string; thumbnail_url?: string };
    // 썸네일은 https 주소일 때만 씀 (화면에 그대로 넣으므로)
    const thumb = typeof data.thumbnail_url === 'string' && data.thumbnail_url.startsWith('https://') ? data.thumbnail_url : null;
    return { status: 'ok', author: typeof data.author_name === 'string' ? data.author_name.slice(0, 60) : null, thumbnailUrl: thumb };
  } catch {
    return { status: 'error' };
  }
}

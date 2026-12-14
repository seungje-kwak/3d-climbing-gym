// 인스타그램 링크 상태 확인 (PRD US-012). 예약 작업이 서비스 키로 한 시간에 한 번 부름:
// 가장 오래전에 확인한 링크부터 40개씩 → 하루 960개, oEmbed 한도(시간당 약 1,000회) 안.
// 원본이 지워졌거나 비공개로 바뀌면 instagram_gone = true ("볼 수 없는 영상")
import { admin, json } from '../_shared/http.ts';
import { checkInstagram } from '../_shared/oembed.ts';

const BATCH = 40;

Deno.serve(async (req) => {
  // 서비스 키로만 (예약 작업). 사용자 토큰은 거부
  const key = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '');
  if (!key || key !== Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')) return json({ ok: false }, 401);
  const db = admin();
  const { data } = await db
    .from('videos')
    .select('id, instagram_code, instagram_kind')
    .eq('provider', 'instagram')
    .order('instagram_checked_at', { ascending: true, nullsFirst: true })
    .limit(BATCH);
  let gone = 0;
  for (const v of data ?? []) {
    const r = await checkInstagram(`https://www.instagram.com/${v.instagram_kind ?? 'p'}/${v.instagram_code}/`);
    if (r.status === 'error') continue; // 다음 차례에 다시
    if (r.status === 'gone') gone++;
    await db
      .from('videos')
      .update({
        instagram_gone: r.status === 'gone',
        instagram_checked_at: new Date().toISOString(),
        ...(r.status === 'ok' ? { instagram_author: r.author, instagram_thumb_url: r.thumbnailUrl } : {}),
      })
      .eq('id', v.id);
    // 한꺼번에 몰리지 않게
    await new Promise((done) => setTimeout(done, 250));
  }
  return json({ ok: true, checked: data?.length ?? 0, gone });
});

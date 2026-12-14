// 아이디 중복 확인 (가입 화면). 시도 제한 포함
import { loginIdError } from '../_shared/account.ts';
import { admin, cors, json, takeAttempt } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const { loginId } = (await req.json().catch(() => ({}))) as { loginId?: string };
  const db = admin();
  if (!(await takeAttempt(db, req, 'check_id'))) return json({ status: 'rate_limited' }, 429);
  if (!loginId || loginIdError(loginId)) return json({ status: 'invalid' }, 400);
  const { count } = await db.from('accounts').select('user_id', { count: 'exact', head: true }).eq('login_id', loginId);
  return json({ status: count ? 'taken' : 'available' });
});

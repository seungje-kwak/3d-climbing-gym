// 로그인 (PRD US-005, 7.1절)
//  - 아이디만: 비밀번호를 걸지 않은 계정이면 일회용 링크 토큰으로 바로 세션 (JWT amr = otp)
//  - 아이디 + 비밀번호: 내부 주소 + 비밀번호로 로그인 (JWT amr = password). 관리 기능은 이 세션에서만
// 세션 토큰은 응답으로 돌려주고, 브라우저는 setSession으로 받음 (내부 주소는 브라우저에 보내지 않음)
import { admin, anon, cors, json, recordDevice, takeAttempt } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const { loginId, password, deviceId } = (await req.json().catch(() => ({}))) as {
    loginId?: string;
    password?: string;
    deviceId?: string;
  };
  const db = admin();
  if (!(await takeAttempt(db, req, 'login'))) return json({ ok: false, reason: 'rate_limited' }, 429);
  const { data: acc } = await db
    .from('accounts')
    .select('user_id, internal_email, has_password')
    .eq('login_id', loginId ?? '')
    .maybeSingle();
  if (!acc) return json({ ok: false, reason: 'not_found' }, 404);
  const { data: profile } = await db.from('profiles').select('deleted_at').eq('id', acc.user_id).single();
  if (profile?.deleted_at) return json({ ok: false, reason: 'not_found' }, 404);

  let tokens: { access_token: string; refresh_token: string } | null = null;
  if (password) {
    const { data, error } = await anon().auth.signInWithPassword({ email: acc.internal_email, password });
    if (error || !data.session) return json({ ok: false, reason: 'wrong_password' }, 401);
    tokens = data.session;
  } else {
    if (acc.has_password) return json({ ok: false, reason: 'password_required' }, 401);
    const { data: link, error } = await db.auth.admin.generateLink({ type: 'magiclink', email: acc.internal_email });
    if (error) return json({ ok: false, reason: 'invalid', message: error.message }, 500);
    const { data, error: otpErr } = await anon().auth.verifyOtp({ token_hash: link.properties.hashed_token, type: 'magiclink' });
    if (otpErr || !data.session) return json({ ok: false, reason: 'invalid', message: otpErr?.message }, 500);
    tokens = data.session;
  }
  if (deviceId) await recordDevice(db, acc.user_id, deviceId);
  return json({ ok: true, access_token: tokens.access_token, refresh_token: tokens.refresh_token });
});

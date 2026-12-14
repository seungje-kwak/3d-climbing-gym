// 가입: 아이디 + 닉네임만 (PRD US-005, 7.1절). 비밀번호·이메일·휴대폰 번호는 받지 않음
// 계정의 이메일 칸에는 아이디와 상관없는 무작위 내부 주소를 넣고 확인된 상태로 만듦
import { loginIdError, nicknameError } from '../_shared/account.ts';
import { admin, anon, bannedWords, cors, gymBySlug, json, recordDevice, takeAttempt } from '../_shared/http.ts';

const INTERNAL_DOMAIN = Deno.env.get('INTERNAL_EMAIL_DOMAIN') ?? 'users.fixboulder.invalid';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const body = (await req.json().catch(() => ({}))) as {
    loginId?: string;
    nickname?: string;
    ageConfirmed?: boolean;
    termsAgreed?: boolean;
    joinCode?: string;
    deviceId?: string;
  };
  const db = admin();
  if (!(await takeAttempt(db, req, 'signup'))) return json({ ok: false, reason: 'rate_limited' }, 429);

  const gym = await gymBySlug(db);
  if (!gym) return json({ ok: false, reason: 'invalid', message: '암장 정보가 없어요' }, 500);
  const banned = await bannedWords(db, gym.id);
  const loginId = body.loginId ?? '';
  const nickname = body.nickname ?? '';
  const err = loginIdError(loginId, banned) ?? nicknameError(nickname, banned);
  if (err) return json({ ok: false, reason: 'invalid', message: err }, 400);
  if (!body.ageConfirmed || !body.termsAgreed) {
    return json({ ok: false, reason: 'invalid', message: '만 14세 이상 확인과 약관 동의가 필요해요' }, 400);
  }
  if (gym.joinCodeEnabled && (!gym.joinCode || body.joinCode?.trim() !== gym.joinCode)) {
    return json({ ok: false, reason: 'join_code' }, 400);
  }
  const { count: idTaken } = await db.from('accounts').select('user_id', { count: 'exact', head: true }).eq('login_id', loginId);
  if (idTaken) return json({ ok: false, reason: 'id_taken' }, 409);
  const { count: nickTaken } = await db
    .from('profiles')
    .select('id', { count: 'exact', head: true })
    .eq('nickname', nickname)
    .is('deleted_at', null);
  if (nickTaken) return json({ ok: false, reason: 'nickname_taken' }, 409);

  const email = `${crypto.randomUUID()}@${INTERNAL_DOMAIN}`;
  const { data: created, error } = await db.auth.admin.createUser({ email, email_confirm: true });
  if (error || !created.user) return json({ ok: false, reason: 'invalid', message: error?.message }, 500);
  const userId = created.user.id;
  const { error: accErr } = await db.from('accounts').insert({ user_id: userId, login_id: loginId, internal_email: email });
  if (accErr) {
    // 동시에 같은 아이디로 가입한 경우 등: 만든 계정을 되돌림
    await db.auth.admin.deleteUser(userId);
    return json({ ok: false, reason: 'id_taken' }, 409);
  }
  await db.from('profiles').insert({ id: userId, nickname });

  // 바로 로그인: 일회용 링크 토큰 → 세션
  const { data: link } = await db.auth.admin.generateLink({ type: 'magiclink', email });
  const { data: session, error: otpErr } = await anon().auth.verifyOtp({
    token_hash: link.properties!.hashed_token,
    type: 'magiclink',
  });
  if (otpErr || !session.session) return json({ ok: false, reason: 'invalid', message: otpErr?.message }, 500);
  if (body.deviceId) await recordDevice(db, userId, body.deviceId);
  return json({ ok: true, access_token: session.session.access_token, refresh_token: session.session.refresh_token });
});

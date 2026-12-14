// 로그인한 사용자 본인의 계정 작업
//  - set-password: 비밀번호 걸기 (선택. 관리 역할은 필수). 건 뒤에는 아이디만으로 로그인되지 않음.
//    새 비밀번호로 다시 로그인한 세션을 돌려줘서 이 기기는 바로 비밀번호 세션이 됨
//  - delete: 탈퇴. 콘텐츠 즉시 비공개(deleted_at), 30일 뒤 삭제(daily_cleanup), 모든 세션 끊기
import { passwordError } from '../_shared/account.ts';
import { admin, anon, cors, json, requestUser } from '../_shared/http.ts';

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response(null, { headers: cors });
  const who = await requestUser(req);
  if (!who) return json({ ok: false, message: '로그인이 필요해요' }, 401);
  const body = (await req.json().catch(() => ({}))) as { action?: string; password?: string };
  const db = admin();
  const userId = who.user.id;

  if (body.action === 'set-password') {
    const err = passwordError(body.password ?? '');
    if (err) return json({ ok: false, message: err }, 400);
    const { error } = await db.auth.admin.updateUserById(userId, { password: body.password });
    if (error) return json({ ok: false, message: error.message }, 500);
    await db.from('accounts').update({ has_password: true }).eq('user_id', userId);
    const { data } = await anon().auth.signInWithPassword({ email: who.user.email!, password: body.password! });
    return json({ ok: true, access_token: data.session?.access_token, refresh_token: data.session?.refresh_token });
  }

  if (body.action === 'delete') {
    await db.from('profiles').update({ deleted_at: new Date().toISOString() }).eq('id', userId);
    // 2단계부터: body_profiles 즉시 삭제, 영상·글 비공개 처리도 여기서
    await db.auth.admin.signOut(who.token, 'global');
    return json({ ok: true });
  }

  return json({ ok: false, message: '모르는 작업이에요' }, 400);
});

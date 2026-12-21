// 내 정보 (US-005): 프로필 수정, 비밀번호 걸기(선택), 다른 기기 모두 로그아웃, 로그아웃, 탈퇴
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router';
import { useApi } from '../ApiContext.tsx';
import { LoginPrompt } from '../RequireLogin.tsx';
import { nicknameError, passwordError } from '../../domain/account.ts';
import { formatDate } from '../../domain/format.ts';
import { ROLE_LABEL } from '../roles.ts';

export function MePage() {
  const { api, session, refreshSession } = useApi();
  const [nick, setNick] = useState('');
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);

  if (!session) {
    return (
      <div className="page narrow">
        <h1>내 정보</h1>
        <LoginPrompt action="내 정보를 보려면" />
        <p className="center">
          <Link to="/about">앱 정보</Link>
        </p>
      </div>
    );
  }

  const say = (kind: 'ok' | 'error', text: string) => setMsg({ kind, text });
  const roleNeedsPassword = session.roles.length > 0 && !session.hasPassword;

  async function saveNick(e: FormEvent) {
    e.preventDefault();
    const err = nicknameError(nick);
    if (err) return say('error', err);
    try {
      await api.updateNickname(nick);
      await refreshSession();
      setNick('');
      say('ok', '닉네임을 바꿨어요');
    } catch (e) {
      say('error', (e as Error).message);
    }
  }

  async function savePassword(e: FormEvent) {
    e.preventDefault();
    const err = passwordError(pw);
    if (err) return say('error', err);
    if (pw !== pw2) return say('error', '두 비밀번호가 달라요');
    try {
      await api.setPassword(pw);
      await refreshSession();
      setPw('');
      setPw2('');
      say('ok', '비밀번호를 걸었어요. 이제 아이디만으로는 로그인되지 않아요');
    } catch (e) {
      say('error', (e as Error).message);
    }
  }

  return (
    <div className="page narrow">
      <h1>내 정보</h1>
      {session.profileHiddenReason && (
        <p className="callout warn" role="status">
          숨김됨: {session.profileHiddenReason}. 관리자가 확인할 때까지 다른 사람에게 내 프로필과 닉네임이 가려져요.
        </p>
      )}
      <div className="card profile-card">
        <strong className="big">{session.nickname}</strong>
        <span className="muted small">{formatDate(session.createdAt)} 가입</span>
        {session.roles.length > 0 && (
          <span className="row wrap">
            {session.roles.map((r) => (
              <span key={r} className="badge">
                {ROLE_LABEL[r]}
              </span>
            ))}
          </span>
        )}
        <Link to={`/u/${encodeURIComponent(session.nickname)}`} className="small">
          내 프로필 보기
        </Link>
      </div>

      {msg && (
        <p className={msg.kind === 'ok' ? 'ok' : 'error'} role={msg.kind === 'ok' ? 'status' : 'alert'}>
          {msg.text}
        </p>
      )}

      {roleNeedsPassword && (
        <div className="callout warn" role="alert">
          관리 역할을 받았어요. 관리 기능을 쓰려면 아래에서 <strong>비밀번호를 정해야</strong> 해요.
        </div>
      )}
      {session.roles.length > 0 && session.method === 'password' && (
        <Link to="/admin" className="btn btn-block">
          관리 화면
        </Link>
      )}

      <section className="card">
        <h2 className="section-title">닉네임 바꾸기</h2>
        <form onSubmit={saveNick} className="form inline-form">
          <input
            value={nick}
            onChange={(e) => setNick(e.target.value)}
            placeholder={session.nickname}
            maxLength={20}
            aria-label="새 닉네임"
          />
          <button type="submit" className="btn" disabled={!nick}>
            저장
          </button>
        </form>
      </section>

      <section className="card" id="security">
        <h2 className="section-title">보안</h2>
        {session.hasPassword ? (
          <p className="muted">비밀번호를 걸었어요. 아이디만으로는 로그인되지 않아요. 잊으면 사장님이 관리 화면에서 풀어 줘요.</p>
        ) : (
          <form onSubmit={savePassword} className="form">
            <p className="muted small">
              아이디만 알면 누구나 내 계정으로 들어올 수 있어요. 걱정되면 비밀번호를 걸어 주세요 (선택
              {session.roles.length ? ', 관리 역할은 필수' : ''}).
            </p>
            <label>
              <span>비밀번호 (8자 이상)</span>
              <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} autoComplete="new-password" />
            </label>
            <label>
              <span>한 번 더</span>
              <input type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} autoComplete="new-password" />
            </label>
            <button type="submit" className="btn" disabled={!pw}>
              비밀번호 걸기
            </button>
          </form>
        )}
        <button
          type="button"
          className="btn btn-ghost btn-block"
          onClick={async () => {
            await api.logoutOtherDevices();
            say('ok', '다른 기기에서 모두 로그아웃했어요');
          }}
        >
          다른 기기 모두 로그아웃
        </button>
      </section>

      {api.mode === 'mock' && (
        <section className="card subtle">
          <h2 className="section-title">개발용 (시연 모드에서만)</h2>
          <p className="muted small">실제로는 관리자가 /admin/members에서 역할을 줘요.</p>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={async () => {
              const m = await import('../../api/mock.ts');
              m.mockGrantRole('admin');
              await refreshSession();
            }}
          >
            내 계정에 관리자 역할 주기
          </button>
        </section>
      )}

      <div className="stack">
        <button type="button" className="btn btn-ghost btn-block" onClick={() => api.logout()}>
          로그아웃
        </button>
        {confirmDelete ? (
          <div className="callout warn">
            <p>탈퇴하면 내 콘텐츠가 바로 비공개가 되고 30일 뒤 지워져요. 그 안에는 사장님께 말해 되살릴 수 있어요.</p>
            <div className="row">
              <button type="button" className="btn btn-danger" onClick={() => api.deleteAccount()}>
                탈퇴하기
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setConfirmDelete(false)}>
                취소
              </button>
            </div>
          </div>
        ) : (
          <button type="button" className="link-btn danger" onClick={() => setConfirmDelete(true)}>
            탈퇴
          </button>
        )}
      </div>
      <p className="center">
        <Link to="/about">앱 정보 · 약관</Link>
      </p>
    </div>
  );
}

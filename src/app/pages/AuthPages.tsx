// 가입·로그인 (US-005): 아이디만으로. 비밀번호·이메일·휴대폰 번호는 받지 않음
import { useEffect, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { useApi } from '../ApiContext.tsx';
import { AUTH_MESSAGES, type AuthResult } from '../../api/types.ts';
import { loginIdError, nicknameError } from '../../domain/account.ts';

function useReturnTo() {
  const loc = useLocation();
  const from = (loc.state as { from?: string } | null)?.from;
  return from && from.startsWith('/') && !from.startsWith('/login') && !from.startsWith('/signup') ? from : '/';
}

const failMessage = (r: AuthResult) => (r.ok ? '' : (r.message ?? AUTH_MESSAGES[r.reason]));

export function SignupPage() {
  const { api, session } = useApi();
  const navigate = useNavigate();
  const returnTo = useReturnTo();
  const [loginId, setLoginId] = useState('');
  const [nickname, setNickname] = useState('');
  const [joinCode, setJoinCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [age, setAge] = useState(false);
  const [terms, setTerms] = useState(false);
  const [idStatus, setIdStatus] = useState<string>('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void api.joinCodeRequired().then(setNeedCode);
  }, [api]);
  useEffect(() => {
    if (session) navigate(returnTo, { replace: true });
  }, [session, navigate, returnTo]);

  const idErr = loginId ? loginIdError(loginId) : null;
  const nickErr = nickname ? nicknameError(nickname) : null;

  async function checkId() {
    if (!loginId || idErr) return;
    const r = await api.checkLoginId(loginId);
    setIdStatus(r === 'available' ? '쓸 수 있는 아이디예요' : r === 'taken' ? AUTH_MESSAGES.id_taken : AUTH_MESSAGES.rate_limited);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (idErr || nickErr || !loginId || !nickname) return setError(idErr ?? nickErr ?? '아이디와 닉네임을 넣어 주세요');
    if (!age || !terms) return setError('만 14세 이상 확인과 약관 동의가 필요해요');
    setBusy(true);
    const r = await api.signup({ loginId, nickname, ageConfirmed: age, termsAgreed: terms, joinCode: needCode ? joinCode : undefined });
    setBusy(false);
    if (!r.ok) return setError(failMessage(r));
    navigate(returnTo, { replace: true });
  }

  return (
    <div className="page narrow">
      <h1>시작하기</h1>
      <div className="callout">
        <strong>아이디가 곧 열쇠예요.</strong> 남이 짐작하기 어렵게 정하고, 다른 사람에게 알려 주지 마세요. 다른 사람에게는 닉네임만 보여요.
      </div>
      <form onSubmit={submit} className="form" noValidate>
        <label>
          <span>아이디</span>
          <input
            name="loginId"
            value={loginId}
            onChange={(e) => {
              setLoginId(e.target.value.trim().toLowerCase());
              setIdStatus('');
            }}
            onBlur={checkId}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            inputMode="text"
            maxLength={20}
            aria-invalid={!!idErr}
            aria-describedby="id-help"
            required
          />
          <small id="id-help" className={idErr ? 'error' : 'muted'}>
            {idErr ?? (idStatus || '영문 소문자·숫자·밑줄(_) 4~20자')}
          </small>
        </label>
        <label>
          <span>닉네임 (공개)</span>
          <input name="nickname" value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={20} aria-invalid={!!nickErr} required />
          <small className={nickErr ? 'error' : 'muted'}>{nickErr ?? '1~20자, 한글 가능. 다른 사람에게 보이는 이름이에요'}</small>
        </label>
        {needCode && (
          <label>
            <span>가입 코드</span>
            <input name="joinCode" value={joinCode} onChange={(e) => setJoinCode(e.target.value)} />
            <small className="muted">암장에 붙여 둔 코드를 넣어 주세요</small>
          </label>
        )}
        <label className="check">
          <input type="checkbox" checked={age} onChange={(e) => setAge(e.target.checked)} />
          <span>만 14세 이상입니다</span>
        </label>
        <label className="check">
          <input type="checkbox" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
          <span>
            <Link to="/about#terms">이용약관</Link>과 <Link to="/about#privacy">개인정보처리방침</Link>에 동의해요
          </span>
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-block" disabled={busy}>
          {busy ? '가입하는 중…' : '가입하고 시작하기'}
        </button>
      </form>
      <p className="muted center">
        이미 아이디가 있나요? <Link to="/login">로그인</Link>
      </p>
    </div>
  );
}

export function LoginPage() {
  const { api, session } = useApi();
  const navigate = useNavigate();
  const returnTo = useReturnTo();
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [withPassword, setWithPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (session) navigate(returnTo, { replace: true });
  }, [session, navigate, returnTo]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!loginId) return setError('아이디를 넣어 주세요');
    setBusy(true);
    const r = await api.login(loginId, withPassword ? password : undefined);
    setBusy(false);
    if (!r.ok) {
      if (r.reason === 'password_required') setWithPassword(true);
      return setError(failMessage(r));
    }
    navigate(returnTo, { replace: true });
  }

  return (
    <div className="page narrow">
      <h1>로그인</h1>
      <form onSubmit={submit} className="form" noValidate>
        <label>
          <span>아이디</span>
          <input
            name="loginId"
            value={loginId}
            onChange={(e) => setLoginId(e.target.value.trim().toLowerCase())}
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
          />
        </label>
        {withPassword ? (
          <label>
            <span>비밀번호</span>
            <input name="password" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
          </label>
        ) : (
          <button type="button" className="link-btn" onClick={() => setWithPassword(true)}>
            비밀번호를 걸었어요
          </button>
        )}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-block" disabled={busy}>
          {busy ? '들어가는 중…' : '로그인'}
        </button>
      </form>
      <p className="muted small center">아이디를 잊었나요? 암장에서 사장님께 말해 주세요.</p>
      <p className="muted center">
        처음인가요? <Link to="/signup">시작하기</Link>
      </p>
    </div>
  );
}

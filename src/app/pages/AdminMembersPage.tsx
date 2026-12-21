// 회원·역할 /admin/members (US-017): 관리자가 세터·관리자·코치 역할을 주거나 뺌.
// 관리자 + 비밀번호 세션만 (RLS gym_roles_admin이 다시 확인). 마지막 관리자 역할은 뺄 수 없음
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { AdminGate } from './AdminPage.tsx';
import { Empty, ErrorState, Skeleton } from '../components/States.tsx';
import { IconBack } from '../components/Icons.tsx';
import { ROLE_LABEL, ROLE_ORDER } from '../roles.ts';
import { formatDate } from '../../domain/format.ts';
import type { GymRole } from '../../domain/account.ts';
import type { Member } from '../../api/types.ts';

function Members() {
  const { api, session, refreshSession } = useApi();
  const queryClient = useQueryClient();
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const q = useQuery({ queryKey: ['admin-members', session?.userId], queryFn: () => api.listMembers() });
  const shown = useMemo(() => {
    const k = query.trim().toLowerCase();
    return (q.data ?? []).filter((m) => !k || m.nickname.toLowerCase().includes(k));
  }, [q.data, query]);

  async function toggle(m: Member, role: GymRole) {
    const on = !m.roles.includes(role);
    setBusy(`${m.userId}:${role}`);
    setMsg(null);
    try {
      await api.setMemberRole(m.userId, role, on);
      setMsg({ kind: 'ok', text: `${m.nickname}님에게 ${ROLE_LABEL[role]} 역할을 ${on ? '줬어요' : '뺐어요'}` });
      await queryClient.invalidateQueries({ queryKey: ['admin-members'] });
      if (m.userId === session?.userId) await refreshSession();
    } catch (e) {
      setMsg({ kind: 'error', text: (e as Error).message });
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="page narrow">
      <header className="page-head">
        <Link to="/admin" className="back">
          <IconBack /> 관리
        </Link>
        <h1>회원·역할</h1>
        <p className="muted small">
          세터는 공식 문제 관리, 관리자는 신고 확인과 역할 관리까지, 코치는 트레이닝 프로그램 쓰기(2단계)용이에요. 역할을 받은 사람은
          비밀번호를 정하고 비밀번호로 로그인해야 관리 화면을 쓸 수 있어요.
        </p>
      </header>
      <label className="field search-field">
        <span className="field-label">닉네임으로 찾기</span>
        <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="닉네임" />
      </label>
      {msg && (
        <p className={msg.kind === 'ok' ? 'callout ok-callout' : 'callout warn'} role={msg.kind === 'ok' ? 'status' : 'alert'}>
          {msg.text}
        </p>
      )}
      {q.isError ? (
        <ErrorState onRetry={() => q.refetch()} />
      ) : q.isLoading ? (
        <Skeleton height={160} />
      ) : !shown.length ? (
        <Empty>{query ? '그런 닉네임이 없어요' : '아직 회원이 없어요'}</Empty>
      ) : (
        <ul className="member-list">
          {shown.map((m) => (
            <li key={m.userId} className="member-row" data-testid="member-row">
              <span className="member-main">
                <strong>
                  {m.nickname}
                  {m.userId === session?.userId && <span className="muted small"> (나)</span>}
                </strong>
                <span className="muted small">
                  {formatDate(m.createdAt)} 가입{m.hidden ? ' · 신고로 숨김됨' : ''}
                </span>
              </span>
              <span className="member-roles" role="group" aria-label={`${m.nickname} 역할`}>
                {ROLE_ORDER.map((r) => (
                  <button
                    key={r}
                    type="button"
                    className="chip"
                    aria-pressed={m.roles.includes(r)}
                    disabled={busy === `${m.userId}:${r}`}
                    onClick={() => toggle(m, r)}
                  >
                    {ROLE_LABEL[r]}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function AdminMembersPage() {
  return (
    <AdminGate need={['admin']} title="회원·역할">
      <Members />
    </AdminGate>
  );
}

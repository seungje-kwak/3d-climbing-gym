// 관리 화면 입구 (/admin): 역할(setter·admin·coach) + 비밀번호로 로그인한 세션만 (US-005, US-017, 7.5절)
// 실제 권한은 서버가 확인함(RLS·서버 함수). 이 화면은 역할이 없거나 아이디 세션이면 안내만 보여 줌
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { LoginPrompt } from '../RequireLogin.tsx';
import { hasRole } from '../roles.ts';
import type { GymRole } from '../../domain/account.ts';

const TOOLS: { to: string; title: string; desc: string; roles: GymRole[]; ready: boolean }[] = [
  {
    to: '/admin/problems',
    title: '공식 문제 관리',
    desc: '이름·테이프 색·세터·세팅일·철거 예정일·상태·스타일 태그·홀드, 변경 이력',
    roles: ['setter', 'admin'],
    ready: true,
  },
  { to: '/admin/reports', title: '신고 확인', desc: '대상 미리보기, 사유, 신고 수 → 숨김 / 문제없음', roles: ['admin'], ready: true },
  { to: '/admin/members', title: '회원·역할', desc: '세터·관리자·코치 역할 주기와 빼기', roles: ['admin'], ready: true },
  {
    to: '/admin/sets/new',
    title: '사진 세팅 등록',
    desc: '세팅 사진 → 벽 맞추기 → 홀드 찾기 → 확인 → 문제 묶기 → 공개, 24시간 안 되돌리기',
    roles: ['setter', 'admin'],
    ready: true,
  },
  { to: '', title: '아이디 찾기·비밀번호 풀기', desc: '암장에서 본인을 확인한 뒤 (US-005)', roles: ['admin'], ready: false },
];

/**
 * 관리 화면 문: 로그인 → 역할 → 비밀번호 세션 순서로 확인.
 * need 중 하나라도 있으면 통과 (일반 사용자는 "권한이 없어요")
 */
export function AdminGate({ need, title, children }: { need: GymRole[]; title: string; children: ReactNode }) {
  const { session } = useApi();
  if (!session) {
    return (
      <div className="page narrow">
        <h1>{title}</h1>
        <LoginPrompt action="관리 화면을 쓰려면" />
      </div>
    );
  }
  if (!hasRole(session, need)) {
    return (
      <div className="page narrow state-page" data-testid="admin-forbidden">
        <h1>권한이 없어요</h1>
        <p className="muted">
          {need.includes('setter') ? '이 화면은 세터·관리자만 쓸 수 있어요.' : '이 화면은 관리자만 쓸 수 있어요.'} 역할이 필요하면 사장님께
          말해 주세요.
        </p>
        <Link to="/" className="btn">
          홈으로
        </Link>
      </div>
    );
  }
  if (session.method !== 'password') {
    return (
      <div className="page narrow state-page">
        <h1>비밀번호로 다시 로그인해 주세요</h1>
        <p className="muted">
          아이디만으로 들어온 세션에서는 관리 기능이 막혀 있어요. {session.hasPassword ? '' : '먼저 내 정보에서 비밀번호를 정해 주세요.'}
        </p>
        <Link to="/me#security" className="btn">
          내 정보로
        </Link>
      </div>
    );
  }
  return <>{children}</>;
}

/** 관리자 알림: 저장 사용량 80% 등 (7.4절) */
function AdminAlerts() {
  const { api, session } = useApi();
  const q = useQuery({ queryKey: ['admin-alerts', session?.userId], queryFn: () => api.getAdminAlerts() });
  if (!q.data?.length) return null;
  return (
    <ul className="notices" aria-label="관리자 알림">
      {q.data.map((a) => (
        <li key={a.id} className="callout warn" role="status">
          {a.message}
        </li>
      ))}
    </ul>
  );
}

function AdminHome() {
  const { session } = useApi();
  const tools = TOOLS.filter((t) => hasRole(session, t.roles));
  return (
    <div className="page narrow">
      <h1>관리</h1>
      <AdminAlerts />
      <ul className="admin-tools">
        {tools.map((t) =>
          t.ready ? (
            <li key={t.title}>
              <Link to={t.to} className="admin-tool">
                <strong>{t.title}</strong>
                <span>{t.desc}</span>
              </Link>
            </li>
          ) : (
            <li key={t.title} className="admin-tool soon">
              <strong>{t.title}</strong>
              <span>{t.desc} · 다음 작업에서 열려요</span>
            </li>
          ),
        )}
        {!tools.length && (
          <li className="admin-tool soon">
            <strong>코치 도구</strong>
            <span>트레이닝 프로그램 쓰기는 2단계(US-051)에서 열려요</span>
          </li>
        )}
      </ul>
    </div>
  );
}

export function AdminPage() {
  return (
    <AdminGate need={['setter', 'admin', 'coach']} title="관리">
      <AdminHome />
    </AdminGate>
  );
}

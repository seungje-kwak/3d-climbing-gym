// 관리 화면 입구 (/admin): 역할(setter·admin·coach) + 비밀번호로 로그인한 세션만 (US-005, US-017)
import { Link } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { LoginPrompt } from '../RequireLogin.tsx';

const TOOLS = [
  ['/admin/sets/new', '사진 세팅 등록', '세팅 사진 → 벽 맞추기 → 홀드 찾기 → 문제 묶기 → 공개 (US-019~023)'],
  ['/admin/problems', '공식 문제 관리', '이름·테이프 색·철거 예정일·스타일 태그 (US-017)'],
  ['/admin/reports', '신고 확인', '숨김 / 문제없음 (US-016)'],
  ['/admin/members', '회원·역할', '세터·관리자·코치 역할, 아이디 찾기, 비밀번호 풀기'],
] as const;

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

export function AdminPage() {
  const { session } = useApi();
  if (!session) {
    return (
      <div className="page narrow">
        <h1>관리</h1>
        <LoginPrompt action="관리 화면을 쓰려면" />
      </div>
    );
  }
  if (!session.roles.length) {
    return (
      <div className="page narrow state-page">
        <h1>권한이 없어요</h1>
        <p className="muted">관리 화면은 세터·관리자만 쓸 수 있어요.</p>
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
  return (
    <div className="page narrow">
      <h1>관리</h1>
      <AdminAlerts />
      <ul className="coming">
        {TOOLS.map(([, title, desc]) => (
          <li key={title}>
            <strong>{title}</strong>
            <span>{desc} · 다음 작업에서 열려요</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

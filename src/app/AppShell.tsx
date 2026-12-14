// 공통 틀: 위 제목 줄 + 내용 + 아래 탭 5개 (홈 / 문제 / 기록(+) / 트레이닝 / 내 정보)
// 3D 월드는 탭이 아니라 "3D로 보기" 버튼으로만 들어감 (US-001)
import { NavLink, Outlet, useLocation } from 'react-router';
import { useEffect } from 'react';
import { IconHome, IconPlus, IconTraining, IconUser, IconWall } from './components/Icons.tsx';
import { useApi } from './ApiContext.tsx';
import { LoginNotices } from './LoginNotices.tsx';
import { storage } from '../api/storage.ts';

const TABS = [
  { to: '/', label: '홈', icon: IconHome, end: true },
  { to: '/gym/ara', label: '문제', icon: IconWall, end: false },
  { to: '/record', label: '기록', icon: IconPlus, end: false, plus: true },
  { to: '/training', label: '트레이닝', icon: IconTraining, end: false },
  { to: '/me', label: '내 정보', icon: IconUser, end: false },
];

export function AppShell() {
  const { api } = useApi();
  const loc = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [loc.pathname]);
  return (
    <div className="shell">
      {api.mode === 'mock' && (
        <div className="mock-banner" role="note">
          시연 모드 · 데이터는 {storage.persistent ? '이 브라우저에만 저장돼요' : '저장되지 않고 새로고침하면 사라져요'} · 홀드와 문제는 개발용 가상 데이터
        </div>
      )}
      <LoginNotices />
      <main className="content">
        <Outlet />
      </main>
      <nav className="tabs" aria-label="주요 메뉴">
        {TABS.map((t) => (
          <NavLink key={t.to} to={t.to} end={t.end} className={({ isActive }) => `tab${isActive ? ' active' : ''}${t.plus ? ' plus' : ''}`}>
            <span className="tab-icon">
              <t.icon size={22} />
            </span>
            <span className="tab-label">{t.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

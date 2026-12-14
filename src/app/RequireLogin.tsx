// 쓰기 동작에 쓰는 로그인 안내 (FR-3: 비로그인도 둘러보기는 가능)
import { Link, useLocation } from 'react-router';

export function LoginPrompt({ action }: { action: string }) {
  const loc = useLocation();
  const from = loc.pathname + loc.search;
  return (
    <div className="card login-prompt">
      <p>{action}하려면 로그인이 필요해요. 아이디 하나로 바로 시작할 수 있어요.</p>
      <div className="row">
        <Link to="/login" state={{ from }} className="btn">
          로그인
        </Link>
        <Link to="/signup" state={{ from }} className="btn btn-ghost">
          시작하기
        </Link>
      </div>
    </div>
  );
}

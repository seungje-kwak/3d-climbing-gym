import { Link } from 'react-router';

export function NotFoundPage({ what = '페이지' }: { what?: string }) {
  return (
    <div className="page state-page">
      <h1>찾을 수 없는 {what}</h1>
      <p className="muted">지워졌거나 숨겨졌을 수 있어요.</p>
      <Link to="/gym/ara" className="btn">
        문제 목록으로
      </Link>
    </div>
  );
}

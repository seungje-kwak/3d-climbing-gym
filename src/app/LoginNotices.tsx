// 새 기기 로그인 알림 (US-005): 원래 기기에 띄움
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router';
import { useApi } from './ApiContext.tsx';
import { formatDate } from '../domain/format.ts';

export function LoginNotices() {
  const { api, session } = useApi();
  const qc = useQueryClient();
  const { data } = useQuery({
    queryKey: ['login-notices', session?.userId],
    queryFn: () => api.getLoginNotices(),
    enabled: !!session,
  });
  if (!session || !data?.length) return null;
  return (
    <div className="notices">
      {data.map((n) => (
        <div key={n.id} className="notice" role="alert">
          <p>
            <strong>{formatDate(n.at)}</strong> {n.message}
          </p>
          <div className="notice-actions">
            <Link to="/me#security" className="btn btn-small">
              보안 설정
            </Link>
            <button
              type="button"
              className="btn btn-small btn-ghost"
              onClick={async () => {
                await api.dismissLoginNotice(n.id);
                await qc.invalidateQueries({ queryKey: ['login-notices'] });
              }}
            >
              나였어요
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

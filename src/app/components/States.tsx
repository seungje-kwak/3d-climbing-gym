// 빈 화면·로딩·오류 상태 (PRD 6절: 모든 목록에 정의)
import type { ReactNode } from 'react';

export const Empty = ({ children }: { children: ReactNode }) => <div className="state empty">{children}</div>;
export const Loading = ({ label = '불러오는 중…' }: { label?: string }) => (
  <div className="state loading" role="status">
    <span className="spinner" aria-hidden />
    {label}
  </div>
);
export const ErrorState = ({ onRetry, children }: { onRetry?: () => void; children?: ReactNode }) => (
  <div className="state error" role="alert">
    {children ?? '불러오지 못했어요.'}
    {onRetry && (
      <button type="button" className="btn btn-small" onClick={onRetry}>
        다시 시도
      </button>
    )}
  </div>
);
export const Skeleton = ({ height = 160 }: { height?: number }) => <div className="skeleton" style={{ height }} aria-hidden />;

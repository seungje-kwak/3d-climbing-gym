// 프로필 /u/:닉네임 (공개 이름은 닉네임, 아이디는 보이지 않음). 로그북·통계는 2단계(US-025)
// 신고로 숨긴 프로필은 본인에게만 "숨김됨: 사유"와 함께 보이고, 남에게는 찾을 수 없는 프로필 (US-016)
import { useNavigate, useParams } from 'react-router';
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { ReportButton } from '../components/ReportButton.tsx';
import { formatDate } from '../../domain/format.ts';

export function ProfilePage() {
  const { nickname = '' } = useParams();
  const { api, session } = useApi();
  const navigate = useNavigate();
  const q = useQuery({ queryKey: ['profile', nickname, session?.userId ?? null], queryFn: () => api.getProfile(nickname) });

  if (q.isError) return <ErrorState onRetry={() => q.refetch()} />;
  if (q.isLoading) {
    return (
      <div className="page narrow">
        <Skeleton height={120} />
      </div>
    );
  }
  const p = q.data;
  if (!p) {
    return (
      <div className="page narrow state-page">
        <h1>프로필을 찾을 수 없어요</h1>
        <p className="muted">닉네임이 바뀌었거나, 탈퇴했거나, 신고로 가려진 프로필일 수 있어요.</p>
      </div>
    );
  }
  const mine = session?.userId === p.userId;
  return (
    <div className="page narrow">
      <div className="title-row">
        <h1>{p.nickname}</h1>
        {!mine && (
          <ReportButton targetType="profile" targetId={p.userId} ownerId={p.userId} onHidden={() => navigate('/', { replace: true })} />
        )}
      </div>
      {mine && p.hidden && (
        <p className="callout warn" role="status">
          숨김됨: {p.hiddenReason ?? '신고'}. 관리자가 확인할 때까지 다른 사람에게는 이 프로필이 보이지 않아요.
        </p>
      )}
      <p className="muted">
        {mine ? '내 프로필이에요.' : '클라이머 프로필'} · {formatDate(p.createdAt)} 가입
      </p>
      <p className="muted small">로그북과 통계는 2단계에서 열려요.</p>
    </div>
  );
}

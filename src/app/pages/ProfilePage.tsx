// 프로필 /u/:닉네임 (공개 이름은 닉네임, 아이디는 보이지 않음). 로그북·통계는 2단계(US-025)
import { useParams } from 'react-router';
import { useApi } from '../ApiContext.tsx';

export function ProfilePage() {
  const { nickname = '' } = useParams();
  const { session } = useApi();
  const mine = session?.nickname === nickname;
  return (
    <div className="page narrow">
      <h1>{nickname}</h1>
      <p className="muted">{mine ? '내 프로필이에요.' : '클라이머 프로필'} 로그북과 통계는 2단계에서 열려요.</p>
    </div>
  );
}

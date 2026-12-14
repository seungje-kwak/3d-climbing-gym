// 아직 열리지 않은 탭: 무엇이 언제 열리는지 알려 줌 (출시 단계: PRD 2절)
import { Link, useSearchParams } from 'react-router';
import { useApi } from '../ApiContext.tsx';
import { LoginPrompt } from '../RequireLogin.tsx';
import { useGym } from '../gymView.ts';

export function RecordPage() {
  const { session } = useApi();
  const [params] = useSearchParams();
  const { view } = useGym();
  const p = view?.problemBySlug.get(params.get('problem') ?? '');
  return (
    <div className="page narrow">
      <h1>기록</h1>
      {!session && <LoginPrompt action="영상을 올리거나 기록을 남기려면" />}
      {p && (
        <p className="muted">
          고른 문제: <Link to={`/gym/ara/problems/${p.slug}`}>{p.name}</Link>
        </p>
      )}
      <ul className="coming">
        <li>
          <strong>영상 올리기</strong>
          <span>폰으로 찍은 완등 영상을 브라우저에서 줄여 올리거나, 인스타그램 릴스 링크로 공유해요. 곧 열려요.</span>
        </li>
        <li>
          <strong>완등·시도 기록</strong>
          <span>플래시 / 완등 / 시도를 한 번에 눌러 남겨요. 2단계에서 열려요.</span>
        </li>
        <li>
          <strong>유저 문제 만들기</strong>
          <span>벽의 홀드를 골라 나만의 문제를 내요. 곧 열려요.</span>
        </li>
      </ul>
    </div>
  );
}

export function TrainingPage() {
  return (
    <div className="page narrow">
      <h1>트레이닝</h1>
      <p className="muted">내 기록에서 약점을 찾아 운동과 이 암장의 연습 문제를 추천해요. 4단계에서 열려요.</p>
      <ul className="coming">
        <li>
          <strong>운동 라이브러리</strong>
          <span>사장님이 쓰고 검수한 운동 카드</span>
        </li>
        <li>
          <strong>약점 분석과 맞춤 추천</strong>
          <span>기록이 20개 이상 쌓이면</span>
        </li>
        <li>
          <strong>루틴·타이머</strong>
          <span>오프라인에서도 동작</span>
        </li>
      </ul>
      <p className="muted small">통증이 있으면 바로 멈추고 전문가와 상담하세요. 이 내용은 의학적 조언이 아닙니다.</p>
    </div>
  );
}

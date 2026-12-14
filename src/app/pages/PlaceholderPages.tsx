// 아직 열리지 않은 탭: 무엇이 언제 열리는지 알려 줌 (출시 단계: PRD 2절)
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

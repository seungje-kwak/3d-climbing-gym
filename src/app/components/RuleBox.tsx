// 홀드 규칙 상자 (US-013·017): 어긴 규칙을 문장으로, 다 맞으면 확인 표시. 유저 문제 만들기와 공식 문제 관리가 함께 씀
export function RuleBox({
  errors,
  empty,
  okText = '✓ 규칙에 맞아요. 공개할 수 있어요.',
}: {
  errors: string[];
  empty: boolean;
  okText?: string;
}) {
  return (
    <div className={`rule-box${!empty && !errors.length ? ' ok' : ''}`} aria-live="polite" data-testid="rule-box">
      {empty ? (
        <p>역할을 고르고 홀드를 눌러 보세요. 시작 1~2개, 완등 1개, 시작·손·완등 합쳐 3개 이상이면 돼요. 같은 역할로 다시 누르면 빠져요.</p>
      ) : errors.length ? (
        <ul>
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : (
        <p>{okText}</p>
      )}
    </div>
  );
}

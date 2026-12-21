// 앱 정보: 비공식 안내, 데이터 출처, 약관·개인정보처리방침 초안 (출시 전에 법률 검토 필요, PRD 7.8절)
// 홀드 인식 모델(US-018): 학습 데이터셋 출처(CC BY 4.0 조건)와, AGPL-3.0 모델을 쓰므로 소스 코드 위치
import holdModel from '../../data/holdModel.json';

interface ModelCredits {
  model: { name: string; license: string; imgsz: number; exportedAt: string } | null;
  datasets: { name: string; url: string | null; license: string | null; credit: string }[];
}

const SOURCE_URL = (import.meta.env.VITE_SOURCE_URL as string | undefined) || 'https://github.com/seungje-kwak/3d-climbing-gym';

export function AboutPage() {
  const credits = holdModel as ModelCredits;
  const modelOn = !!import.meta.env.VITE_HOLD_MODEL_URL && !!credits.model;
  return (
    <div className="page narrow prose">
      <h1>앱 정보</h1>
      <p>
        픽스볼더 아라점 회원들이 만든 <strong>비공식</strong> 커뮤니티예요. 암장의 공식 서비스가 아니에요. 벽 3D 모양은 참고 이미지에서 잰
        추정값이에요.
      </p>
      <p>지금 보이는 홀드와 문제는 화면을 만들기 위한 개발용 가상 데이터예요. 실제 문제는 사장님이 세팅 사진을 올리면 바뀌어요.</p>

      <h2 id="hold-model">세팅 사진의 홀드 찾기</h2>
      {modelOn ? (
        <>
          <p>
            세팅 사진에서 홀드를 찾을 때 <strong>{credits.model!.name}</strong> 모델({credits.model!.license})을 세터의 브라우저 안에서
            돌려요.
          </p>
          {credits.datasets.length > 0 && (
            <>
              <p>학습에 쓴 공개 데이터셋 (출처 표시):</p>
              <ul data-testid="dataset-credits">
                {credits.datasets.map((d) => (
                  <li key={d.name}>
                    {d.url ? <a href={d.url}>{d.credit}</a> : d.credit}
                    {d.license && !d.credit.includes(d.license) ? ` · ${d.license}` : ''}
                  </li>
                ))}
              </ul>
            </>
          )}
        </>
      ) : (
        <p>지금은 사진의 색으로 홀드를 찾아요. 홀드 인식 모델을 쓰게 되면 학습에 쓴 데이터셋의 출처를 여기에 적어요.</p>
      )}

      <h2 id="source">소스 코드</h2>
      <p>
        이 앱의 소스 코드는 AGPL-3.0 라이선스로 공개돼 있어요 (홀드 인식에 AGPL-3.0 모델을 쓰기 때문):{' '}
        <a href={SOURCE_URL} data-testid="source-link">
          {SOURCE_URL.replace(/^https?:\/\//, '')}
        </a>
      </p>

      <h2 id="terms">이용약관 (초안)</h2>
      <ul>
        <li>만 14세 이상만 가입할 수 있어요.</li>
        <li>
          <strong>아이디가 곧 열쇠예요.</strong> 아이디를 아는 사람은 내 계정으로 들어올 수 있으므로, 아이디 관리 책임은 본인에게 있어요.
          걱정되면 비밀번호를 걸어 주세요.
        </li>
        <li>다른 사람이 알아볼 수 있게 나오는 영상은 그 사람의 동의를 받고 올려 주세요.</li>
        <li>욕설·혐오·스팸은 신고되면 숨겨져요.</li>
      </ul>

      <h2 id="privacy">개인정보처리방침 (초안)</h2>
      <ul>
        <li>받는 것: 아이디, 닉네임. 비밀번호(건 경우만, 암호화 저장). 이메일·휴대폰 번호는 받지 않아요.</li>
        <li>새 기기 로그인 알림을 위해 기기마다 무작위 기기 번호를 저장해요. 시도 제한을 위해 접속 IP를 해시로 바꿔 하루 동안 보관해요.</li>
        <li>체형 정보(키·리치)는 2단계에서 따로 동의를 받아요. 정확한 값은 내 기기에만 저장해요.</li>
        <li>탈퇴하면 콘텐츠는 바로 비공개가 되고 30일 뒤 지워져요.</li>
        <li>인스타그램 영상은 카드를 누르기 전에는 불러오지 않아, 누르지 않으면 방문 정보가 Meta로 가지 않아요.</li>
      </ul>
    </div>
  );
}

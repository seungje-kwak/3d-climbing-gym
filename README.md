# 픽스볼더 아라점 커뮤니티 (비공식)

제주 **픽스볼더 아라점**의 문제·영상·기록을 한곳에서 보는 **비공식 팬 메이드** 웹앱입니다. 암장 측의 공식 자료가 아닙니다.
요구사항은 [`tasks/prd-climbing-community.md`](tasks/prd-climbing-community.md)(PRD v0.6)에 있고, 지금은 **0단계(US-001~005), 1단계의 보기 흐름(US-006~008), 영상(US-009~012), 유저 문제(US-013~015), 신고와 관리(US-016~017)**까지 만들었습니다.

- 홈: 최근 뉴셋, 철거 예정(D-7부터) 배지
- 문제 탭: 섹션 목록 → 섹션 화면(2D 정면도, 홀드를 누르면 그 홀드를 쓰는 문제 시트) → 문제 상세(문제 홀드만 또렷하게 + S/H/F/T 역할 글자)
- 전체 문제 목록: 공식/유저 문제, 난이도 칩 거르기, 정렬 (거르기 상태는 주소에 남음)
- **3D로 보기**: 3D 벽(three.js)은 이 버튼을 눌렀을 때만 따로 내려받습니다. 홈·문제 탭·문제 상세는 3D 묶음을 받지 않습니다
- 아이디만으로 가입·로그인, 새 기기 로그인 알림, 선택 비밀번호, 다른 기기 모두 로그아웃, 탈퇴. 관리 화면은 비밀번호로 로그인한 세터·관리자만
- **영상 올리기** (기록 탭 또는 문제 상세의 `영상 올리기`): 영상 파일을 고르면 브라우저에서 720p·H.264·약 2Mbps MP4로 줄여(WebCodecs) 30MB 이하로 만든 뒤, 서버 함수가 발급한 짧게 유효한 서명 주소로 저장소(Cloudflare R2)에 바로 올립니다. 10MB가 넘으면 8MB 조각으로 나눠 올리고, 끊기면 `다시 시도`로 남은 조각부터 이어 올립니다. 상태는 `줄이는 중 → 올리는 중 → 게시됨 / 실패`, 진행률과 취소가 있습니다. 썸네일은 고른 장면(기본 1초)을 WebP로 만듭니다
- WebCodecs를 못 쓰는 브라우저에서는 원본이 30MB 이하면 그대로 올리고, 넘으면 이유와 함께 인스타그램 링크 공유를 안내합니다. 2분 넘는 영상, mp4·mov·webm이 아닌 파일은 막습니다. 하루 10개까지
- **인스타그램 링크 공유**: `instagram.com/reel/{코드}/`·`/p/{코드}/`만 받고 뒷부분(`?igsh=`)은 뗍니다. 저장할 때 서버가 Meta oEmbed로 공개 게시물인지 확인하고, 그 뒤 한 시간에 40개씩 링크 상태를 다시 확인합니다
- 문제 연결(섹션 → 문제 목록, 또는 정면도에서 홀드 누르기), 결과(완등 / 시도·부분 베타), 촬영일, 설명 300자, 공개 범위(전체 / 나만 보기), 동의 체크. 올린 사람은 나중에 고치거나 지울 수 있고, 지우면 저장소 파일도 지웁니다
- **영상 보기** (문제 상세): 완등 먼저·좋아요 순 카드, 직접 올린 영상은 1×·0.5×·0.25× 느리게 보기와 전체 화면, 인스타그램 영상은 카드를 누른 뒤에만 embed.js를 받아 공식 임베드로 재생. 좋아요는 로그인 사용자만, 영상 하나에 한 번
- 영상 줄이기 라이브러리(mediabunny)는 영상 파일을 고를 때만 따로 내려받습니다 (gzip 약 155KB)
- **유저 문제** (US-013~015): 정면도(또는 3D)에서 홀드를 골라 직접 문제를 만들고, 임시 저장하거나 공유 링크로 공개합니다
- **신고** (US-016): 남의 영상·유저 문제·프로필에 `신고`. 사유는 초상권·사생활 / 스팸 / 욕설·혐오 / 잘못된 문제 연결(영상만) / 기타(내용 필수). 같은 대상은 한 사람이 한 번만. 초상권·사생활은 1건, 그 밖의 사유는 합쳐 3건이 모이면 관리자 확인 전에 **자동으로 임시 숨김**. 숨김된 것은 목록·검색·문제 화면·프로필에서 빠지고, 올린 사람에게만 `숨김됨: 사유`가 보입니다
- **관리** (`/admin`, 비밀번호로 로그인한 세터·관리자만): 신고 확인(대상 미리보기·사유·신고 수 → `숨김` 확정 / `문제없음`으로 다시 보이기), 회원·역할(세터·관리자·코치 주기와 빼기, 마지막 관리자는 못 뺌), 공식 문제 관리(이름·테이프 색·세터 표시 이름·세팅일·철거 예정일·활성/숨김·스타일 태그·홀드 묶음, 영상이 달린 문제의 홀드를 바꾸면 경고, 변경 이력). 일반 사용자가 열면 "권한이 없어요"
- **사진 세팅 등록** (US-018~023, `/admin/sets/new`, 세터·관리자 + 비밀번호):
  - 섹션 고르기 → 세팅 사진 1~3장(카메라 또는 파일, 긴 변 2048px WebP로 줄이고 촬영 정보는 지움)
  - **벽 맞추기**: 섹션 모서리 점을 사진 속 모서리로 끌어 놓으면 카메라를 풀어 벽 선과 20cm 격자를 겹쳐 보여 줌. 섹션의 모든 면이 맞춰져야 다음으로
  - **홀드 찾기**: 위치(면 + 3D, 볼륨 위 홀드는 볼륨 앞면)·크기(cm)·색·종류 제안·회전·점수. 여러 사진에서 같은 홀드는 하나로 합치고 사진마다 윤곽을 남김
  - **확인·고치기**: 점수 0.5 미만은 점선 + "확인 필요"와 필터. 종류·색 바꾸기, 지우기, 홀드 ↔ 볼륨, 둘 합치기, `홀드 추가`(누른 자리 둘레를 다시 찾고 못 찾으면 원), 되돌리기·다시 하기, 정면도·3D 미리 보기
  - **문제 묶기**: 테이프 색 → `S`·`H`·`T`(`F` 선택). 이름 기본값 "{섹션} {테이프 색} {n}", 스타일 태그·세터·철거 예정일
  - **비교·공개**: 사진과 같은 자리에서 본 3D를 나란히 보고, 공개 요약을 확인한 뒤 한 번에 공개
    - 지난 세트·공식 문제·지난 홀드로 만든 유저 문제는 보관하고, 영상·기록은 그대로 남음
    - 24시간 안에는 새 세트에 영상·유저 문제가 없으면 `되돌리기`
  - 만들던 초안은 이 브라우저에 남아 다시 열면 이어집니다. 시연 모드에는 `시연용 합성 사진`과 `모서리 점 자동 맞추기 (시연)`이 있어 실제 사진 없이 끝까지 해 볼 수 있습니다
- 완등 기록, 트레이닝 탭은 아직 열리지 않았고 화면에 "곧 열려요"로 표시됩니다

홀드와 문제는 **개발용 가상 데이터**(절차 생성, 세트 3개·홀드 332개·문제 19개)입니다. 실제 세팅은 관리 → 사진 세팅 등록으로 들어갑니다.

![전체 보기](docs/overview.jpg)

## 실행

```bash
npm install
```

```bash
npm run dev
```

`.env`가 없거나 `VITE_SUPABASE_URL`이 비어 있으면 **시연 모드**로 돕니다. 데이터는 브라우저(localStorage)에만 저장되고, 화면 맨 위에 그렇다고 표시됩니다. 시연 모드에서 올린 영상은 이 브라우저의 IndexedDB에 저장되고, 인스타그램 링크는 Meta에 묻지 않습니다 (코드가 `private`로 시작하면 비공개 게시물로 흉내). 끊김·이어 올리기를 보려면 콘솔에서 `localStorage.setItem('fb-mock-fail-next-part', '3')`(다음 세 번의 조각 올리기를 끊음). localStorage를 못 쓰는 곳(사생활 보호 모드, 샌드박스 프레임)에서는 메모리에만 두고 새로고침하면 사라진다고 표시합니다. 시연 모드에서는 `내 정보`에서 내 계정에 관리자 역할을 줄 수 있습니다. 시연 모드의 금칙어는 `금칙어` 하나입니다 (유저 문제 이름 검사를 볼 수 있게).

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (`http://localhost:5173`) |
| `npm run build` | 배포용 빌드 → `dist/` (`dist/404.html`, `_redirects`로 깊은 주소도 열림) |
| `npm run build:artifact` | claude.ai 아티팩트로 올리는 시연판 → `dist-artifact/` (상대 경로, 주소 대신 메모리 안에서 화면 이동, 언제나 시연 모드) |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript 검사 |
| `npm test` | Vitest: 도메인 계산(영상 줄이기 설정·크기 검사·조각 계획·인스타그램 주소, 유저 문제 규칙·홀드 고르기 포함) + 올리기(이어 올리기) + 목 유저 문제 + 목 신고·관리(자동 숨김·중복·역할·공식 문제 이력) + 신고·공식 문제 규칙 + RLS(PGlite) + 서버 함수 공유 규칙 |
| `npm run e2e` | Playwright: 390px·1440px에서 둘러보기·3D 지연 로딩·로그인·영상(`e2e/fixtures`의 실제 영상 파일로 줄이기·올리기·끊김 뒤 이어 올리기·인스타그램·고치기·지우기)·유저 문제(고르기·규칙·임시 저장 복원·공개·3D로 고르기·잠금·보관)·신고와 관리(영상·유저 문제·프로필 신고 → 자동 숨김 → 숨김/문제없음, 역할 주기·빼기, 공식 문제 고치기·홀드 경고·이력, 권한 없음) |
| `npm run import:procedural` | 개발용 가상 세트 → `supabase/seed/procedural.snapshot.json` (같은 시드면 같은 결과) |
| `npm run seed [-- --dev]` | Supabase DB에 암장·벽·섹션 (`--dev`면 가상 세트도). 운영 DB에는 `--dev`를 쓰지 마세요 |

### Supabase에 붙이기

1. Supabase 프로젝트를 만들거나 로컬에서 `supabase start`
2. `supabase/migrations/`를 적용 (`supabase db push` 또는 `supabase db reset`)
3. 서버 함수 비밀값: `supabase/functions/.env.example`을 `supabase/functions/.env`로 복사해 R2 키·버킷 이름·공개 주소를 채우고 `supabase secrets set --env-file supabase/functions/.env`
4. 서버 함수 배포: `supabase functions deploy check-id signup-by-id login-by-id account videos instagram-check user-problems reports official-problems`
5. `.env.example`을 `.env`로 복사하고 `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY`·`VITE_FILES_BASE_URL`·`SUPABASE_SERVICE_ROLE_KEY`를 채움
6. `npm run seed -- --dev`
7. 예약 작업 (대시보드 Integrations → Cron, 또는 `pg_cron`·`pg_net`):
   - 하루 한 번 `select public.daily_cleanup();` — 시도 기록·탈퇴 계정 정리(탈퇴 30일 뒤: 영상 없는 유저 문제는 지우고, 남의 영상이 달린 문제는 보관), 하루 넘게 "올리는 중"인 영상 행 정리, 저장 사용량 80% 알림
   - 한 시간에 한 번 `instagram-check` 서버 함수를 서비스 키로 호출 — 인스타그램 링크 40개씩 상태 확인 (oEmbed 한도 안)

서비스 키(`SUPABASE_SERVICE_ROLE_KEY`)와 R2 키는 시드 스크립트와 서버 함수에서만 씁니다. 브라우저 코드에는 들어가지 않습니다.
가입 코드는 누구나 읽는 `gyms`가 아니라 서버 함수만 읽는 `gym_secrets`에 둡니다.

#### Cloudflare R2 설정

- 버킷 두 개: 공개(영상·썸네일·세팅 사진, 연결한 도메인 또는 `r2.dev`로 공개)와 비공개(나만 보기 영상, 숨김된 영상)
- 두 버킷 모두 CORS: 허용 출처는 앱 주소, 메서드 `PUT`·`GET`·`HEAD`, 허용 헤더 `content-type`, **노출 헤더 `ETag`** (나눠 올리기에 필요)
- 두 버킷 모두 수명 규칙: **완료되지 않은 멀티파트 업로드는 1일 뒤 중단** (끊기고 다시 오지 않은 조각 정리)
- 영상 행과 파일은 `videos` 서버 함수만 만들고 고치고 지웁니다 (`create`·`resume`·`complete`·`cancel`·`update`·`delete`·`urls`·`instagram`). 브라우저는 영상 행을 직접 쓸 수 없고(RLS), 좋아요만 직접 씁니다

#### 유저 문제 (US-013~015)

- 유저 문제와 그 홀드는 `user-problems` 서버 함수만 만들고 고치고 지웁니다 (`save`·`delete`). 브라우저는 직접 쓸 수 없습니다(RLS). 서버가 홀드를 DB에서 다시 읽어 **같은 섹션의 활성 세트**인지, 시작·완등 개수 같은 규칙, 이름 금칙어, 영상이 달렸는지(홀드 잠금)를 확인합니다
- 규칙은 `src/domain/userProblem.ts` 한 곳에 있고 서버 함수는 그 복사본(`supabase/functions/_shared/userProblem.ts`)을 씁니다 (`shared-rules.test.ts`가 같은지 확인)
- 임시 저장(`draft`)은 만든 사람만 보고, 공개하면 `u-` + 6글자 slug와 공유 링크가 생깁니다. 영상이 하나라도 달리면(남의 나만 보기 영상 포함) 이름·설명만 고칠 수 있고, 지우기는 보관(`archived`)이 됩니다
- 탈퇴한 사람의 유저 문제는 바로 안 보입니다 (세터·관리자는 봄)

#### 신고와 숨김, 관리 (US-016~017)

- 신고는 `reports` 서버 함수만 씁니다 (`report`·`list`·`resolve`). 브라우저는 `reports`에 직접 넣거나 지울 수 없고(RLS), 자기 신고만 읽습니다. 서버가 대상이 보이는지·내 것이 아닌지·이미 신고했는지(`reports`의 유일 제약)를 확인하고, 열린 신고를 세어 `shouldAutoHide`(초상권·사생활 1건, 합쳐 3건)면 바로 숨깁니다
- 숨김: 영상은 `status = 'hidden'`과 함께 **파일을 공개 버킷에서 비공개 버킷으로 옮깁니다**(PRD 7.4). 올린 사람은 `videos` 서버 함수의 `urls`로, 관리자는 신고 확인 화면(`reports`의 `list`)에서 짧게 유효한 서명 주소를 받아 봅니다. `문제없음`이면 다시 공개 버킷으로 옮깁니다. 유저 문제는 `status = 'hidden'`(숨기기 전 상태는 `status_before_hidden`에 두었다가 되돌림), 프로필은 `profiles.hidden_at`. 사유 글은 `hidden_reason`에 "스팸 신고 (관리자 확인 전 임시 숨김)"처럼 남습니다
- 숨김된 프로필은 다른 사람에게 없는 프로필로 보이고, 그 사람이 올린 영상·문제의 이름은 "숨김된 사용자"로 가립니다. 이름은 새 보기 `profile_names`(탈퇴 → "탈퇴한 사용자", 숨김 → "숨김된 사용자", 내 이름은 그대로)로 읽습니다
- 신고로 숨겨진 유저 문제에 영상이 달려 있으면 관리자가 확인할 때까지 보관(지우기)할 수 없습니다 (증거 보존)
- 역할은 관리자가 `gym_roles`에 직접 쓰고(RLS: 관리자 + 비밀번호 세션), 마지막 관리자 역할은 트리거(`gym_roles_keep_last_admin`)가 막습니다. 처음 관리자는 서비스 키로 넣습니다:

  ```sql
  insert into gym_roles (gym_id, user_id, role) select id, '<사용자 uuid>', 'admin' from gyms where slug = 'ara';
  ```

- 공식 문제 고치기는 `official-problems` 서버 함수(`save`)가 세터·관리자 + 비밀번호 세션(JWT `amr`의 `password`)을 다시 확인하고, 규칙(`src/domain/officialProblem.ts`, 서버는 복사본)을 따진 뒤 바뀐 것만 `problem_changes`에 남깁니다. 홀드를 바꾸면 같은 섹션의 그 세트 홀드인지 DB에서 다시 읽어 확인하고, 영상이 달렸는데 `알고 바꿀게요`를 체크하지 않았으면 409로 막습니다. 세팅일·철거 예정일을 세트 날짜와 같게 두면 비워서 세트를 따라갑니다. 대시보드나 SQL로 직접 고친 것도 트리거(`problems_log_official`)가 이력에 남깁니다

#### 사진 세팅 등록 (US-018~023)

- 사진 파일과 공개는 `photo-sets` 서버 함수만 합니다 (`upload`·`summary`·`publish`·`undo`·`history`). 세터·관리자 + 비밀번호 세션만.
  - `upload`: 비공개 버킷에 올릴 서명 주소(10분)를 줌. 7일 넘게 어느 세트에도 안 쓰인 사진은 그때 조금씩 지움
  - `publish`: 공개 내용을 규칙(`src/domain/photoSet.ts`, 서버는 복사본)으로 다시 따짐
    - 섹션·면 위치(면 목록은 `supabase/functions/_shared/wallFacets.json`, `npm run gen:wall-facets`로 만듦)
    - 사진이 그 사람이 올린 파일인지와 크기
  - 그 뒤 사진을 공개 버킷으로 옮기고, DB 함수 `publish_photo_set`을 **한 트랜잭션**으로 부름
    - 지난 세트 보관 + `removed_at` → 새 세트(`source='photo'`)·사진·홀드·공식 문제·검출 기록
    - → 지난 공식 문제 보관 → 지난 세트 홀드로 만든 유저 문제 보관
    - 그 사이 다른 사람이 같은 섹션을 공개했으면 `stale`로 거부하고 사진을 되돌림
  - `undo`: 24시간 안, 새 세트에 영상·유저 문제가 없고 그 뒤 다시 공개하지 않았을 때만. 새 세트를 지우고 보관한 것을 원래 상태로
- 홀드 찾기는 브라우저에서 합니다.
  - `VITE_HOLD_MODEL_URL`(학습한 YOLO 분할 ONNX, 15MB 이하)이 있으면 ONNX Runtime Web(WebGPU, 안 되면 WASM)으로 돌리고, 모델은 Cache API에 둡니다
  - 없으면 색으로 찾는 대체 검출기를 씁니다
  - 모델 학습·내보내기·평가는 [`ml/README.md`](ml/README.md), 평가 결과는 [`ml/REPORT.md`](ml/REPORT.md)
  - 세터가 고친 것은 `npm run ml:export-corrections`로 다음 학습 데이터로 내보냅니다
- 홀드 인식에 AGPL-3.0 모델(Ultralytics YOLO)을 쓰기로 해서(PRD 9.1절 17번) 저장소는 [AGPL-3.0](LICENSE)이고, 앱 정보 화면에 소스 코드 링크(`VITE_SOURCE_URL`, 비우면 GitHub 저장소)가 있습니다

## 주소

| 주소 | 화면 |
|---|---|
| `/` | 홈 |
| `/gym/ara` | 문제 탭 (섹션 목록) |
| `/gym/ara/sections/:sectionId` | 섹션 (예: `comp-1`) |
| `/gym/ara/problems` | 전체 문제 목록 (`?kind=user&grade=blue&sort=new`) |
| `/gym/ara/problems/:slug` | 문제 상세 (예: `comp-1-3`, 다음 세트부터 `comp-1-s2-3`) |
| `/gym/ara/problems/:slug?video=:id` | 문제 상세에서 그 영상 재생 창을 연 채로 |
| `/gym/ara/problems/new` | 유저 문제 만들기 (`?section=comp-2`면 그 섹션으로 시작) |
| `/gym/ara/problems/:slug/edit` | 내 유저 문제 고치기 (임시 저장 이어서 만들기 포함)·지우기 |
| `/record` | 기록 탭: 영상 올리기 · 인스타그램 링크 공유 · 유저 문제 만들기 · 내 영상 · 내 문제 |
| `/record/video` | 영상 올리기 (`?mode=file` 또는 `?mode=link`, `?problem=:slug`면 그 문제가 골라진 채로) |
| `/videos/:id/edit` | 내 영상 고치기·지우기 |
| `/gym/ara/3d` | 3D 월드 (`?problem=` `?section=` `?holds=` `?equipment=` `?floor=`, 유저 문제 홀드 고르기는 `?pick=new` 또는 `?pick=:문제id`) |
| `/login` · `/signup` · `/me` · `/u/:nickname` · `/admin` · `/about` | 로그인 · 가입 · 내 정보 · 프로필 · 관리 · 앱 정보 |
| `/admin/reports` | 신고 확인 (관리자) |
| `/admin/members` | 회원·역할 (관리자) |
| `/admin/problems` · `/admin/problems/:slug` | 공식 문제 목록 · 고치기와 변경 이력 (세터·관리자) |
| `/admin/sets/new` | 사진 세팅 등록과 최근 공개·되돌리기 (세터·관리자) |

예전 3D 페이지 주소(`/#comp-1`, `/?floor=1F&problem=…`)로 들어오면 `/gym/ara/3d`의 같은 화면으로 옮겨집니다.

3D 화면 조작: 아래 버튼 `전체 · 컴피 3 · 컴피 2 · 컴피 1`, 전체 보기의 초록 라벨, 키보드 `Esc`(전체)·`1` `2` `3`, 드래그로 돌려 보기, 휠·핀치로 확대, 더블클릭으로 처음 시점, 홀드를 누르면 그 홀드의 문제 시트. 왼쪽 위 `닫기`로 원래 화면에 돌아갑니다.

유저 문제 만들기: 섹션을 고르고, 역할(`S` 시작 · `H` 손 · `F` 발 · `T` 완등)을 고른 뒤 정면도(또는 세팅 사진)의 홀드를 누릅니다. 같은 역할로 다시 누르면 빠지고, 다른 역할로 누르면 역할만 바뀝니다. 키보드로는 홀드에 Tab으로 가서 Enter. 하던 작업은 이 브라우저에 저절로 남아 다시 열면 이어집니다. `3D로 고르기`를 누르면 3D 월드가 pick 모드로 열려 같은 방식으로 고르고, `다 골랐어요`로 돌아오면 그대로 이어집니다.

## PRD와 다르게 만든 점

- PRD는 예전 3D 코드(`gym.js`의 벽 단면 `profile`, 홀드 위치 `(u, s)`, `src/build/*`)를 전제로 쓰였지만, 지금 벽 모델은 **면(facet) 목록**(`src/data/walls.js`)입니다. 그래서 홀드 위치는 `(u, s)` 대신 **면 id + 3D 좌표(m)**로 저장합니다 (`holds.facet`, `pos_x/y/z`).
- 2D 정면도는 정면을 보는 면은 그대로 투영하고, 양 끝 옆벽(컴피 3 왼쪽, 컴피 1 오른쪽)은 높이를 지키며 경첩처럼 펼쳐 붙입니다. 꺾이는 곳은 점선, 면마다 각도 글자.
- 같은 색 난이도 짝(보라 A·B, 회색 A·B)은 색만 보고는 구분되지 않으므로 칩에 `보A`·`회B`처럼 글자를 넣었습니다.
- 지금 3D 모델에는 1층 컴피 벽만 있습니다. `?floor=2F`, `?equipment=`로 들어오면 "아직 없어요" 안내를 띄웁니다.
- Docker가 없는 환경에서도 돌도록 RLS 테스트는 PGlite(브라우저·Node용 Postgres)에 Supabase `auth` 흉내를 얹어 돌립니다 (`supabase/tests/`).
- 영상 줄이기는 PRD의 "WebCodecs + MP4 묶기 라이브러리"를 [mediabunny](https://mediabunny.dev)(디코드·크기 조절·인코드·MP4 묶기를 한 번에)로 했습니다. 소리는 AAC로 담고, 브라우저가 AAC를 못 만들면 Opus, 그것도 안 되면 소리 없이 올리고 그렇다고 알립니다.
- "완등 기록도 남길까요?" 체크(US-010)는 기록 기능이 열리는 2단계에서 붙입니다.
- 유저 문제는 "홀드 정보가 있는 활성 세트"에서만 만들 수 있습니다(US-013). 사진 세팅 등록·세팅 도구 파일로 들어온 세트가 아직 없어서, 지금은 개발용 가상 세트(`procedural`)도 홀드 정보가 있는 세트로 봅니다. 실제 세트가 들어오면 그대로 그 세트에서 만들게 됩니다.
- 유저 문제의 "기록이 생기면 홀드 잠금"(US-014)은 기록 기능(2단계)이 없어서 지금은 영상만 셉니다. 기록이 생기면 `my_problem_video_counts`와 서버 함수의 잠금 검사에 더합니다.
- 임시 저장(`draft`)에서는 시작·완등 개수 규칙을 따지지 않습니다 (만드는 중에도 저장할 수 있게). 섹션·세트·중복·40개 규칙과 이름·제안 난이도는 임시 저장에도 따집니다.
- 신고 수는 "열린 신고"(아직 관리자가 처리하지 않은 것)만 셉니다. `문제없음`으로 처리한 뒤 새로 들어온 신고부터 다시 셉니다.
- 공식 문제 관리의 상태는 PRD대로 활성/숨김 두 가지만 고릅니다. 지난 세트의 문제(`archived`)는 고칠 수 있지만 상태는 그대로 둡니다.
- 공식 문제에 `set_on`(문제별 세팅일) 칸을 더했습니다. 비어 있으면 세트의 세팅일을 씁니다 (철거 예정일 `planned_removal_at`도 같음).
- 공식 문제의 홀드를 바꿀 때 영상 수는 "나만 보기"를 포함해 셉니다 (`staff_problem_video_count`, 세터·관리자만).
- **벽 맞추기**(US-019)는 PRD 7.3절의 "면마다 네 점 + 호모그래피" 대신 **사진마다 카메라 하나**를 풉니다.
  - 섹션 모서리 점(4개 이상)에서 위치·방향·초점거리를 Levenberg–Marquardt(여러 출발점)로 풉니다 (`src/domain/photoAlign.ts`).
  - 지금 벽 모델은 면이 22개이고 삼각형·오각형 면도 있어서 면마다 네 점을 맞추게 하면 점이 수십 개가 됩니다. 이웃 면이 모서리 점을 같이 쓰므로 섹션 모서리 몇 개만 맞추면 모든 면이 한 번에 맞습니다.
  - 평평한 면 하나 안에서는 호모그래피와 같은 결과이고, 맞춘 점의 어긋남(cm)을 보여 줍니다.
- **홀드 인식 모델**(US-018)은 아직 학습하지 않았습니다. 아라점 사진 라벨링과 GPU 학습이 필요해서예요.
  - 학습·내보내기·평가 도구와 앱 쪽 연결은 다 되어 있고, 모델이 없는 동안은 **색으로 찾는 대체 검출기**를 씁니다.
  - 대체 검출기는 합성 사진에서 홀드 재현율 92.9%·정밀도 99.6%(IoU 0.5)예요. 벽과 색이 비슷한 홀드는 놓치므로 세터 확인이 꼭 필요합니다.
  - PRD 기준(실제 아라점 사진 5장 이상에서 재현율 90%·정밀도 85%)은 모델을 학습한 뒤 `npm run ml:eval`로 판정합니다.
  - 데이터셋 후보의 라이선스·라벨 모양은 이 환경에서 Roboflow 페이지를 열 수 없어 [`ml/DATASETS.md`](ml/DATASETS.md)에 "확인 필요"로 남겼습니다.
- ONNX Runtime Web은 앱 묶음에 넣지 않고 모델이 설정됐을 때만 `VITE_ORT_URL`(기본 jsDelivr)에서 받습니다.
- 공개 내용에 `종류 확인 필요`(크기만으로 종류가 애매해 저그로 둔 것)를 "확인 필요" 필터와 따로 셉니다. PRD의 "확인 필요"는 점수 0.5 미만이라, 둘을 섞으면 홀드 절반이 "확인 필요"가 됩니다.
- 여러 사진에 찍힌 홀드는 정면에 가까운 사진의 결과를 남기되, 다른 사진의 윤곽도 `holds.photo_outlines`에 남겨 어느 사진에서 보든 윤곽이 보이게 했습니다.
- **되돌리기**(US-023)는 새 세트에 영상이 있을 때만이 아니라 새 세트 홀드로 만든 유저 문제가 있을 때도 막습니다. 되돌리면 그 유저 문제가 기댈 세트가 사라지기 때문입니다.
- 공개할 때 지난 세트 홀드로 만든 유저 문제 중 임시 저장(`draft`)은 그대로 둡니다 (만든 사람만 봄. 지난 세트 홀드라 그대로는 공개할 수 없고, 서버의 같은 섹션·활성 세트 검사에 걸림). 숨김된 유저 문제는 숨김 그대로 두고 숨김을 풀면 보관 상태가 되게 합니다.
- 세팅 설계 도구 파일 가져오기(PRD 7.3절 7, 선택)와 새 세트 알림(US-044)은 이번에 하지 않았습니다.
- 3D 모양은 세팅 도구 카탈로그가 아직 없어서 모두 종류별 기본 모양(`HOLD_TYPES`)을 잰 크기로 늘린 것입니다. 볼륨은 잰 직사각형을 바닥으로 한 잘린 피라미드입니다.
- 유저 문제 표시(US-015): 고른 홀드 말고 나머지는 공식 문제보다 더 어둡게 합니다 (정면도 불투명도 20% → 10%, 세팅 사진 가림 55% → 72%, 3D 어둡게 0.9 → 0.96). 고르는 중에는 나머지도 눌러야 하므로 덜 어둡게 합니다 (45%).

## 벽 모양 고치기 (`src/data/walls.js`)

벽 모양은 이 파일 하나에 모두 들어 있습니다. 실측값을 받으면 여기 숫자만 바꾸면 됩니다.

- **좌표계 (m)**: `x` 정면에서 왼쪽 → 오른쪽 (`x = 0`은 뒤 벽 왼쪽 바닥 모서리), `y` 위쪽 (`y = 0`은 매트 윗면), `z` 관람자 쪽 (`z = 0`은 뒤 벽이 바닥에 닿는 선)
- **정점** `vertices`: `id → [x, y, z]`. 다른 면의 모서리 위에 있어야 하는 점은 `onEdge('B_BR', 'B_TR', 2.1)`처럼 모서리와 높이로 적습니다.
- **면** `sections[].facets`: `{ id, v: ['K1', 'A_TR', 'Q'], color: 'plywood' }`. 정점 3~5개, 볼록 다각형. 정점 순서는 상관없습니다.
- 평평하지 않은 4각 면은 콘솔에 경고가 나옵니다. 삼각형 두 개로 나눠 적어 주세요.
- **색** `colors` (벽은 실제 암장 사진 기준: 베이지 합판 `plywood` + 검정 패널 `panel`·`panelDark`·`panelLight`), **바닥·지붕·배경** `stage`, **카메라** `cameras`도 같은 파일에 있습니다. 섹션 보기에서 양옆으로 더 보여 줄 폭은 `cameras.section.sideRoom`(기본 2m), 처음 화면에 담을 벽 범위는 `sections[].view.frame`(`{ left, right }`, x 좌표, 비우면 구조물 끝까지)입니다. 컴피 1 오른쪽 옆벽은 직벽이고, 파일 위쪽 `SIDE_LEAN_DEG`(기본 0°) 하나만 바꾸면 슬랩으로 기울일 수 있습니다 (옆벽·검정 패널·앞 프레임·바깥 마감이 함께 바뀜).

정점 이름이 이미지의 어디에 해당하는지는 [`tasks/assets/ref-1f-comp-walls-annotated.png`](tasks/assets/ref-1f-comp-walls-annotated.png)에 표시해 두었습니다.
튀어나온 정도(`z`)를 바꾸면 전체 보기가 참고 이미지와 어긋날 수 있습니다. 그때는 파일 맨 위 주석의 식으로 `x`·`y`를 다시 계산하세요.

## 성능

측정 환경: 헤드리스 Chromium, 소프트웨어 렌더링(SwiftShader), 1280×720. 실제 GPU가 있는 기기에서는 이보다 빠릅니다.

| 항목 | 결과 | 목표 |
|---|---|---|
| 아무 조작 없을 때 렌더 | 5초 동안 0회 | 0회 |
| draw call (전체 보기) | 24 | 40 이하 |
| draw call (섹션 보기) | 15~24 (이웃 벽 포함) | 30 이하 |
| 삼각형 수 (전체 보기) | 234 | 3,000 이하 |
| 렌더 1회 시간 (섹션 보기 드래그) | 평균 0.4ms, CPU 4배 감속 시 1.5ms | 16.7ms (60fps) 안 |
| 3D 묶음 크기 | gzip 약 160KB (three.js 포함, 누를 때만 받음) | 250KB 이하 |
| 홀드 찾기, 색 대체 검출기 (`npm run ml:eval`, 1280×960 사진 1장, Node) | 약 0.4~0.5초 | 화면이 멈추지 않게 단계마다 쉼 |
| 홀드 30개 유저 문제 3D 표시 (US-015, 1440×900 드래그 3초) | 역할 글자 30개를 띄워도 프레임 시간이 같음 (중간값 66.6ms vs 홀드 없음 66.7ms). 소프트웨어 렌더링이라 절대 fps(약 15)는 실제 기기와 다름 | 데스크톱 60fps, 중급 모바일 30fps — **실제 기기에서 확인 필요** |

## 파일 구조

```
index.html
src/
  main.tsx, legacyBoot.ts   앱 시작, 예전 주소 옮기기
  app/                      React 화면 (App.tsx 경로, AppShell 아래 탭, pages/, components/, styles.css)
  app/setNew/               사진 세팅 등록 단계 화면 (사진·벽 맞추기·홀드 찾기·확인·문제 묶기·비교·공개), 초안 저장, 시연용 합성 사진
  api/                      백엔드: types.ts(공통 모양), mock.ts·mockVideos.ts·mockUserProblems.ts·mockAdmin.ts·mockPhotoSets.ts(시연 모드), supabase.ts, uploader.ts(조각 올리기·이어 올리기), fromSnapshot.ts
  media/                    video.ts(영상 줄이기·썸네일, mediabunny), photoPrep.ts(세팅 사진 줄이기), holdModel.ts·holdModelRun.ts(홀드 인식 모델)
  domain/                   three.js 없는 순수 계산 (난이도, 벽 면·각도, 2D 정면도, 문제 검사·유저 문제 규칙(userProblem.ts)·홀드 고르기(pick.ts), 신고 규칙(report.ts)·공식 문제 고치기(officialProblem.ts), 사진 세팅 등록(photoAlign·holdDetect·holdMeasure·setDraft·photoSet·mlData), 가상 세트, 계정 규칙, 영상 규칙, 인스타그램 주소)
  world/                    3D 월드 (지연 로딩): createWorld.ts(API), holdMeshes.ts, views.js, scene/*
  data/walls.js             벽 데이터 (정점·면·색·바닥·지붕·카메라) ← 치수는 여기만 고침
scripts/                    import-procedural.ts, seed.ts, gen-wall-facets.ts, ml-eval.ts, ml-export-corrections.ts
ml/                         홀드 인식 모델: 데이터셋 조사(DATASETS.md), 학습·내보내기(Python), 평가 보고서(REPORT.md)
supabase/
  migrations/               테이블·RLS·정리 함수
  functions/                서버 함수 (check-id, signup-by-id, login-by-id, account, videos, instagram-check, user-problems, reports, official-problems, photo-sets, _shared)
  seed/                     개발용 가상 세트 스냅샷
  tests/                    RLS·공유 규칙 테스트
e2e/                        Playwright (fixtures/: 시험용 영상 파일)
tasks/
  prd-climbing-community.md 커뮤니티 요구사항 (지금 기준)
  prd-climbing-wall-base.md 3D 벽 요구사항 (치수 추정 근거)
  prd-setting-planner.md    세팅 도구 요구사항
  assets/                   참고 이미지, 케이브 사진, 비교 이미지
```

## 참고 자료

- 참고 렌더 이미지: [`tasks/assets/ref-1f-comp-walls.jpg`](tasks/assets/ref-1f-comp-walls.jpg) (사용자 제공)
- 컴피 1 케이브 사진: [`tasks/assets/ref-comp1-cave-photo.jpg`](tasks/assets/ref-comp1-cave-photo.jpg) (사용자 제공)
- 참고 이미지와 앱 전체 보기 비교: [`tasks/assets/ref-vs-app-overview.png`](tasks/assets/ref-vs-app-overview.png)

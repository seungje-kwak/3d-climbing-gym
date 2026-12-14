# 픽스볼더 아라점 커뮤니티 (비공식)

제주 **픽스볼더 아라점**의 문제·영상·기록을 한곳에서 보는 **비공식 팬 메이드** 웹앱입니다. 암장 측의 공식 자료가 아닙니다.
요구사항은 [`tasks/prd-climbing-community.md`](tasks/prd-climbing-community.md)(PRD v0.6)에 있고, 지금은 **0단계(US-001~005)와 1단계의 보기 흐름(US-006~008)**까지 만들었습니다.

- 홈: 최근 뉴셋, 철거 예정(D-7부터) 배지
- 문제 탭: 섹션 목록 → 섹션 화면(2D 정면도, 홀드를 누르면 그 홀드를 쓰는 문제 시트) → 문제 상세(문제 홀드만 또렷하게 + S/H/F/T 역할 글자)
- 전체 문제 목록: 공식/유저 문제, 난이도 칩 거르기, 정렬 (거르기 상태는 주소에 남음)
- **3D로 보기**: 3D 벽(three.js)은 이 버튼을 눌렀을 때만 따로 내려받습니다. 홈·문제 탭·문제 상세는 3D 묶음을 받지 않습니다
- 아이디만으로 가입·로그인, 새 기기 로그인 알림, 선택 비밀번호, 다른 기기 모두 로그아웃, 탈퇴. 관리 화면은 비밀번호로 로그인한 세터·관리자만
- 영상 올리기(US-009~), 사진 세팅 등록(US-018~), 기록·트레이닝 탭은 아직 열리지 않았고 화면에 "곧 열려요"로 표시됩니다

홀드와 문제는 **개발용 가상 데이터**(절차 생성, 세트 3개·홀드 332개·문제 19개)입니다. 실제 세팅은 사진 세팅 등록(US-018~)이 열리면 들어갑니다.

![전체 보기](docs/overview.jpg)

## 실행

```bash
npm install
```

```bash
npm run dev
```

`.env`가 없거나 `VITE_SUPABASE_URL`이 비어 있으면 **시연 모드**로 돕니다. 데이터는 브라우저(localStorage)에만 저장되고, 화면 맨 위에 그렇다고 표시됩니다. localStorage를 못 쓰는 곳(사생활 보호 모드, 샌드박스 프레임)에서는 메모리에만 두고 새로고침하면 사라진다고 표시합니다. 시연 모드에서는 `내 정보`에서 내 계정에 관리자 역할을 줄 수 있습니다.

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (`http://localhost:5173`) |
| `npm run build` | 배포용 빌드 → `dist/` (`dist/404.html`, `_redirects`로 깊은 주소도 열림) |
| `npm run build:artifact` | claude.ai 아티팩트로 올리는 시연판 → `dist-artifact/` (상대 경로, 주소 대신 메모리 안에서 화면 이동, 언제나 시연 모드) |
| `npm run lint` · `npm run typecheck` | ESLint · TypeScript 검사 |
| `npm test` | Vitest: 도메인 계산 + RLS(PGlite) + 서버 함수 공유 규칙 |
| `npm run e2e` | Playwright: 390px·1440px에서 둘러보기·3D 지연 로딩·로그인 흐름 |
| `npm run import:procedural` | 개발용 가상 세트 → `supabase/seed/procedural.snapshot.json` (같은 시드면 같은 결과) |
| `npm run seed [-- --dev]` | Supabase DB에 암장·벽·섹션 (`--dev`면 가상 세트도). 운영 DB에는 `--dev`를 쓰지 마세요 |

### Supabase에 붙이기

1. Supabase 프로젝트를 만들거나 로컬에서 `supabase start`
2. `supabase/migrations/`를 적용 (`supabase db push` 또는 `supabase db reset`)
3. 서버 함수 배포: `supabase functions deploy check-id signup-by-id login-by-id account`
4. `.env.example`을 `.env`로 복사하고 `VITE_SUPABASE_URL`·`VITE_SUPABASE_ANON_KEY`·`SUPABASE_SERVICE_ROLE_KEY`를 채움
5. `npm run seed -- --dev`

서비스 키(`SUPABASE_SERVICE_ROLE_KEY`)는 시드 스크립트와 서버 함수에서만 씁니다. 브라우저 코드에는 들어가지 않습니다.
가입 코드는 누구나 읽는 `gyms`가 아니라 서버 함수만 읽는 `gym_secrets`에 둡니다.

## 주소

| 주소 | 화면 |
|---|---|
| `/` | 홈 |
| `/gym/ara` | 문제 탭 (섹션 목록) |
| `/gym/ara/sections/:sectionId` | 섹션 (예: `comp-1`) |
| `/gym/ara/problems` | 전체 문제 목록 (`?kind=user&grade=blue&sort=new`) |
| `/gym/ara/problems/:slug` | 문제 상세 (예: `comp-1-3`, 다음 세트부터 `comp-1-s2-3`) |
| `/gym/ara/3d` | 3D 월드 (`?problem=` `?section=` `?holds=` `?equipment=` `?floor=`) |
| `/login` · `/signup` · `/me` · `/u/:nickname` · `/admin` · `/about` | 로그인 · 가입 · 내 정보 · 프로필 · 관리 · 앱 정보 |

예전 3D 페이지 주소(`/#comp-1`, `/?floor=1F&problem=…`)로 들어오면 `/gym/ara/3d`의 같은 화면으로 옮겨집니다.

3D 화면 조작: 아래 버튼 `전체 · 컴피 3 · 컴피 2 · 컴피 1`, 전체 보기의 초록 라벨, 키보드 `Esc`(전체)·`1` `2` `3`, 드래그로 돌려 보기, 휠·핀치로 확대, 더블클릭으로 처음 시점, 홀드를 누르면 그 홀드의 문제 시트. 왼쪽 위 `닫기`로 원래 화면에 돌아갑니다.

## PRD와 다르게 만든 점

- PRD는 예전 3D 코드(`gym.js`의 벽 단면 `profile`, 홀드 위치 `(u, s)`, `src/build/*`)를 전제로 쓰였지만, 지금 벽 모델은 **면(facet) 목록**(`src/data/walls.js`)입니다. 그래서 홀드 위치는 `(u, s)` 대신 **면 id + 3D 좌표(m)**로 저장합니다 (`holds.facet`, `pos_x/y/z`).
- 2D 정면도는 정면을 보는 면은 그대로 투영하고, 양 끝 옆벽(컴피 3 왼쪽, 컴피 1 오른쪽)은 높이를 지키며 경첩처럼 펼쳐 붙입니다. 꺾이는 곳은 점선, 면마다 각도 글자.
- 같은 색 난이도 짝(보라 A·B, 회색 A·B)은 색만 보고는 구분되지 않으므로 칩에 `보A`·`회B`처럼 글자를 넣었습니다.
- 지금 3D 모델에는 1층 컴피 벽만 있습니다. `?floor=2F`, `?equipment=`로 들어오면 "아직 없어요" 안내를 띄웁니다.
- Docker가 없는 환경에서도 돌도록 RLS 테스트는 PGlite(브라우저·Node용 Postgres)에 Supabase `auth` 흉내를 얹어 돌립니다 (`supabase/tests/`).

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

## 파일 구조

```
index.html
src/
  main.tsx, legacyBoot.ts   앱 시작, 예전 주소 옮기기
  app/                      React 화면 (App.tsx 경로, AppShell 아래 탭, pages/, components/, styles.css)
  api/                      백엔드: types.ts(공통 모양), mock.ts(시연 모드), supabase.ts, fromSnapshot.ts
  domain/                   three.js 없는 순수 계산 (난이도, 벽 면·각도, 2D 정면도, 문제 검사, 가상 세트, 계정 규칙)
  world/                    3D 월드 (지연 로딩): createWorld.ts(API), holdMeshes.ts, views.js, scene/*
  data/walls.js             벽 데이터 (정점·면·색·바닥·지붕·카메라) ← 치수는 여기만 고침
scripts/                    import-procedural.ts, seed.ts
supabase/
  migrations/               테이블·RLS·정리 함수
  functions/                서버 함수 (check-id, signup-by-id, login-by-id, account, _shared)
  seed/                     개발용 가상 세트 스냅샷
  tests/                    RLS·공유 규칙 테스트
e2e/                        Playwright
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

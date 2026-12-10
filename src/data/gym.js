// 픽스볼더 아라점 3D 재현용 데이터
// ─────────────────────────────────────────────────────────────
// 이 파일 하나만 고치면 3D 암장이 바뀝니다.
//  - status: '확인' = 공개 자료로 확인된 정보, '추정' = 실측/사진 확인이 필요한 가정값
//  - 좌표계(평면도, 단위 m): z = 정면(0, 도로·출입구 쪽) → 안쪽(11.5), x = 0 ~ 21.5
//    밖에서 출입구를 바라보면 x=0 벽이 오른쪽, x=21.5(계단 쪽)가 왼쪽입니다.
//  - 벽(wall)은 start 지점에서 dir 방향으로 섹션들을 이어 붙입니다.
//    진행 방향의 "왼쪽"이 실내 쪽입니다. (예: 뒷벽은 +x 방향으로 진행 → 실내는 -z 쪽)
//  - profile: [길이(m), 각도(도)] 목록. 각도 0 = 수직, + = 오버행, - = 슬랩

export const gym = {
  meta: {
    name: '픽스볼더 아라점',
    subtitle: '비공식 팬 메이드 3D 재현',
    instagram: 'https://www.instagram.com/fixboulder_ara/',
    facts: [
      { label: '주소', value: '제주특별자치도 제주시 중앙로 758, 1·2층', status: '확인', note: '일부 자료는 중앙로 768로 표기', source: 'climbingtv' },
      { label: '규모', value: '2층 포함 사용면적 약 150평 (약 496㎡)', status: '확인', source: 'climbingtv' },
      { label: '입문자 벽', value: '처음 오는 분을 위한 1~3단계 체험 벽', status: '확인', source: 'climbingtv' },
      { label: '1층 구성', value: '파워랙 · 그립/턱걸이 · 웨이트 장비 존, 대회 문제용 메인 벽', status: '확인', source: 'climbingtv' },
      { label: '동선', value: '계단으로 올라가면 2층 전에 1.5층이 있음, 2층은 큰 창 뷰', status: '확인', source: 'blog' },
      { label: '세팅 성향', value: '다이내믹한 무브, 더클라임과 비슷한 문제 스타일이라는 후기', status: '확인', note: '개인 후기', source: 'climbingtv' },
      { label: '오픈 시기', value: '2025년 7월경 (2026-07-25 1주년 볼더파티)', status: '추정', note: '검색 요약에서만 확인, 원문 미확인' },
      { label: '건물 치수', value: '21.5m × 11.5m × 2개 층 (150평을 두 층으로 나눈 가정)', status: '추정' },
      { label: '벽 배치·각도·색', value: '일반적인 볼더링장 구성을 바탕으로 한 가정', status: '추정' },
      { label: '난이도 색', value: '국내 암장에서 흔한 순서(흰→노→주→초→파→빨→보→회→갈→검)', status: '추정' },
      { label: '문제·홀드', value: '절차적으로 생성한 가상의 문제 (실제 세팅 아님)', status: '추정' },
    ],
    sources: {
      instagram: { title: 'Instagram @fixboulder_ara (이 작업 환경에서는 접속 차단)', url: 'https://www.instagram.com/fixboulder_ara/' },
      climbingtv: { title: '전국클라이밍TV · 픽스볼더 아라점', url: 'http://climbingtv.co.kr/sub06/11' },
      blog: { title: '블로그 후기 · 제주 신상 클라이밍장 투어 픽스볼더 아라점', url: 'https://www.keyzard.cc/hj_guriming/nb/223948878303' },
      triple: { title: '트리플 · 픽스 볼더', url: 'https://triple.guide/attractions/b5fa19f9-9a62-4e25-80df-280208ab8944' },
    },
  },

  // 난이도 체계 (추정) — 실제 암장 난이도표 사진을 보고 순서/색을 바꾸세요.
  grades: [
    { id: 'white', label: '흰색', color: '#f2f1ec', v: 'VB' },
    { id: 'yellow', label: '노랑', color: '#f3c623', v: 'V0' },
    { id: 'orange', label: '주황', color: '#f07a1a', v: 'V1' },
    { id: 'green', label: '초록', color: '#2f9e4f', v: 'V2' },
    { id: 'blue', label: '파랑', color: '#2563c9', v: 'V3' },
    { id: 'red', label: '빨강', color: '#d3263a', v: 'V4' },
    { id: 'purple', label: '보라', color: '#7a3cc0', v: 'V5' },
    { id: 'gray', label: '회색', color: '#8b9099', v: 'V6' },
    { id: 'brown', label: '갈색', color: '#7b4a2b', v: 'V7' },
    { id: 'black', label: '검정', color: '#1c1c1f', v: 'V8+' },
  ],
  // 체험 벽 단계 (확인: 1~3단계 존재 / 색은 추정)
  beginnerGrades: [
    { id: 'b1', label: '체험 1단계', color: '#ff7eb0', v: '입문' },
    { id: 'b2', label: '체험 2단계', color: '#47c7e8', v: '입문' },
    { id: 'b3', label: '체험 3단계', color: '#9ad63b', v: '입문' },
  ],

  building: {
    width: 21.5,
    depth: 11.5,
    slab: 0.2,
    floors: [
      {
        id: '1F', y: 0, height: 4.8,
        wallColor: '#e9e7e2', ceilingColor: '#2b2d31', floorType: 'concrete',
        // 정면(z=0) 개구부: 출입문과 통창
        frontOpenings: [
          { type: 'door', x0: 1.5, x1: 3.3, y0: 0, y1: 2.6 },
          { type: 'window', x0: 5.0, x1: 18.6, y0: 0.45, y1: 3.4 },
        ],
        lights: { rows: [3.6, 8.2], xs: [3.5, 9.5, 15.5], length: 4.2 },
      },
      {
        id: '2F', y: 5.0, height: 4.6,
        wallColor: '#ecebe7', ceilingColor: '#26282c', floorType: 'concrete',
        // 확인: 2층은 큰 창 뷰 → 정면 전체 통창으로 가정
        frontOpenings: [
          { type: 'window', x0: 0.6, x1: 18.8, y0: 0.5, y1: 3.9 },
        ],
        lights: { rows: [3.2, 8.4], xs: [3.5, 9.5, 15.5], length: 4.2 },
        ducts: true,
      },
    ],
    // 1층 → 1.5층(참) → 2층 U자 계단 (확인: 1.5층 존재 / 형태는 추정)
    stairs: { x0: 19.3, x1: 21.5, z0: 0.6, zLanding: 4.6, z1: 6.1, landingY: 2.5 },
  },

  walls: [
    // ── 1층 ─────────────────────────────────────
    {
      id: 'b1', floor: '1F', name: '체험 벽 (1~3단계)', short: '체험', gradeSet: 'beginner',
      start: [0, 3.4], dir: [0, 1], color: '#f0eee9',
      sections: [
        { name: '1단계 · 수직', width: 1.7, profile: [[4.0, 0]], problems: 3, grade: [0, 0] },
        { name: '2단계 · 5°', width: 1.7, profile: [[4.0, 5]], problems: 3, grade: [1, 1] },
        { name: '3단계 · 12°', width: 1.6, profile: [[0.5, 0], [3.5, 12]], problems: 3, grade: [2, 2] },
      ],
    },
    {
      id: 'm1', floor: '1F', name: '메인 벽 (대회 문제)', short: '메인', gradeSet: 'main',
      start: [2.6, 11.5], dir: [1, 0], color: '#dedcd6',
      sections: [
        { name: '슬랩 -12°', width: 3.0, profile: [[4.4, -12]], problems: 4, grade: [0, 6], volumes: 1 },
        { name: '수직', width: 2.8, profile: [[4.4, 0]], problems: 4, grade: [0, 7] },
        { name: '20° 오버행', width: 3.2, profile: [[0.6, 0], [4.0, 20]], problems: 4, grade: [1, 8], volumes: 1, color: '#6b6e74' },
        { name: '40° 벌지', width: 3.2, profile: [[0.7, 0], [3.0, 40], [1.3, 10]], problems: 4, grade: [3, 9], volumes: 2, color: '#6b6e74' },
        { name: '30° 오버행', width: 2.8, profile: [[0.5, 0], [4.3, 30]], problems: 4, grade: [2, 9], volumes: 1 },
      ],
    },
    {
      id: 'r1', floor: '1F', name: '사이드 벽', short: '사이드', gradeSet: 'main',
      start: [21.5, 11.2], dir: [0, -1], color: '#dedcd6',
      sections: [
        { name: '25° 오버행', width: 2.2, profile: [[0.6, 0], [3.9, 25]], problems: 3, grade: [1, 8] },
        { name: '10°', width: 2.0, profile: [[4.3, 10]], problems: 3, grade: [0, 6] },
      ],
    },

    // ── 2층 ─────────────────────────────────────
    {
      id: 'l2', floor: '2F', name: '창가 벽', short: '창가', gradeSet: 'main',
      start: [0, 1.6], dir: [0, 1], color: '#e4e2dc',
      sections: [
        { name: '15° 오버행', width: 2.9, profile: [[0.5, 0], [4.0, 15]], problems: 4, grade: [0, 7] },
        { name: '수직', width: 2.9, profile: [[4.3, 0]], problems: 4, grade: [0, 6], volumes: 1 },
      ],
    },
    {
      id: 'k2', floor: '2F', name: '2층 메인 벽', short: '2F메인', gradeSet: 'main',
      start: [0.4, 11.5], dir: [1, 0], color: '#e4e2dc',
      sections: [
        { name: '5° 페이스', width: 3.0, profile: [[4.2, 5]], problems: 4, grade: [0, 6] },
        { name: '35° 오버행', width: 3.2, profile: [[0.6, 0], [4.3, 35]], problems: 4, grade: [2, 9], volumes: 1, color: '#676a71' },
        { name: '케이브 (루프)', width: 3.6, profile: [[0.6, 0], [1.5, 45], [1.9, 75], [0.9, 20]], problems: 4, grade: [4, 9], volumes: 1, color: '#676a71' },
        { name: '25° 오버행', width: 3.2, profile: [[0.5, 0], [4.2, 25]], problems: 4, grade: [1, 8], volumes: 1 },
        { name: '슬랩 -15°', width: 2.8, profile: [[4.3, -15]], problems: 4, grade: [0, 6] },
      ],
    },
    {
      id: 'r2', floor: '2F', name: '계단 옆 벽', short: '계단옆', gradeSet: 'main',
      start: [21.5, 11.2], dir: [0, -1], color: '#e4e2dc',
      sections: [
        { name: '15°', width: 2.3, profile: [[0.4, 0], [4.0, 15]], problems: 3, grade: [0, 7] },
        { name: '수직', width: 2.3, profile: [[4.3, 0]], problems: 3, grade: [0, 5] },
      ],
    },
  ],

  // 매트 (겹치지 않게 사각형으로 지정)
  mats: [
    { floor: '1F', x0: 0, x1: 3.0, z0: 3.4, z1: 7.2 },
    { floor: '1F', x0: 0, x1: 17.6, z0: 7.2, z1: 11.5 },
    { floor: '1F', x0: 17.6, x1: 21.5, z0: 6.6, z1: 11.5 },
    { floor: '2F', x0: 0, x1: 3.4, z0: 1.4, z1: 7.0 },
    { floor: '2F', x0: 0, x1: 16.2, z0: 7.0, z1: 11.5 },
    { floor: '2F', x0: 16.2, x1: 21.5, z0: 6.4, z1: 11.5 },
  ],
  matHeight: 0.3,
  matColor: '#2c3a52',

  // 시설/장비 (확인: 1층에 파워랙·그립/턱걸이·웨이트 / 위치는 추정)
  equipment: [
    { floor: '1F', type: 'rubberFloor', x0: 12.3, x1: 19.0, z0: 0.2, z1: 5.4 },
    { floor: '1F', type: 'powerRack', x: 17.4, z: 2.9 },
    { floor: '1F', type: 'weightBench', x: 15.7, z: 2.9 },
    { floor: '1F', type: 'dumbbellRack', x: 14.6, z: 0.55, w: 2.4 },
    { floor: '1F', type: 'pullupStation', x: 13.4, z: 4.7, w: 2.2 },
    { floor: '1F', type: 'counter', x: 6.6, z: 2.4, w: 3.2 },
    { floor: '1F', type: 'lockers', x: 0.3, z: 1.75, w: 2.4, rot: 90 },
    { floor: '1F', type: 'shoeRack', x: 4.1, z: 0.3, w: 1.4 },
    { floor: '1F', type: 'bench', x: 6.5, z: 6.4, w: 2.2 },
    { floor: '1F', type: 'bench', x: 10.5, z: 6.4, w: 2.2 },
    { floor: '1F', type: 'plant', x: 11.6, z: 0.6 },
    { floor: '2F', type: 'bench', x: 6.0, z: 1.2, w: 2.4 },
    { floor: '2F', type: 'bench', x: 10.5, z: 1.2, w: 2.4 },
    { floor: '2F', type: 'bench', x: 9.5, z: 6.2, w: 2.2 },
    { floor: '2F', type: 'plant', x: 14.0, z: 0.6 },
    { floor: '2F', type: 'plant', x: 3.8, z: 0.6 },
  ],

  // 실측 스캔(GLB)을 얻으면 여기에 추가하세요. (README 참고)
  // 예: { floor: '1F', url: 'models/main-wall.glb', position: [2.6, 0, 11.5], rotationY: 0, scale: 1, replaces: ['m1'] }
  scans: [],
};

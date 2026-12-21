// 신고와 숨김 (US-016) + 관리자 역할과 공식 문제 관리 (US-017). 시연 모드(목 백엔드)에서:
// 영상·유저 문제·프로필 신고 → 사유별 자동 임시 숨김 → 관리자 확인(숨김 / 문제없음) → 올린 사람에게 "숨김됨: 사유"
// 일반 사용자는 "권한이 없어요" → 관리자가 역할을 주고 빼기 → 공식 문제 고치기(영상이 있으면 홀드 경고) → 변경 이력
import { expect, test, type Page } from '@playwright/test';

const newId = () => `e2e_${Math.random().toString(36).slice(2, 10)}`;

async function signup(page: Page, prefix: string) {
  const id = newId();
  const nickname = `${prefix}${id.slice(-5)}`;
  await page.goto('/signup');
  await page.getByLabel('아이디').fill(id);
  await page.getByLabel('닉네임 (공개)').fill(nickname);
  await page.getByLabel('만 14세 이상입니다').check();
  await page.getByRole('checkbox', { name: /이용약관/ }).check();
  await page.getByRole('button', { name: '가입하고 시작하기' }).click();
  await expect(page).toHaveURL(/\/$/);
  return { id, nickname };
}

async function logout(page: Page) {
  await page.goto('/me');
  await page.getByRole('button', { name: '로그아웃', exact: true }).click();
  await expect(page.getByRole('link', { name: '시작하기' }).first()).toBeVisible();
}

async function loginById(page: Page, loginId: string) {
  await page.goto('/login');
  await page.getByLabel('아이디').fill(loginId);
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** 시연 모드: 내 계정에 관리자 역할 + 비밀번호 (관리 기능은 비밀번호 세션에서만) */
async function becomeAdmin(page: Page) {
  await page.goto('/me');
  await page.getByRole('button', { name: '내 계정에 관리자 역할 주기' }).click();
  await expect(page.getByText('관리 역할을 받았어요')).toBeVisible();
  await page.getByLabel('비밀번호 (8자 이상)').fill('admin-pass-26');
  await page.getByLabel('한 번 더').fill('admin-pass-26');
  await page.getByRole('button', { name: '비밀번호 걸기' }).click();
  await expect(page.getByRole('status').filter({ hasText: '비밀번호를 걸었어요' })).toBeVisible();
}

/** 첫 문제에 인스타그램 링크 영상을 올리고 그 문제 주소를 돌려줌 */
async function shareInstagram(page: Page, code: string): Promise<string> {
  await page.route('**://*.instagram.com/**', (r) => r.abort());
  await page.goto('/gym/ara/problems');
  const href = (await page.getByTestId('problem-row').first().getAttribute('href'))!;
  await page.goto(href);
  await page.getByRole('link', { name: '영상 올리기' }).click();
  await page.getByRole('button', { name: '인스타그램 링크' }).click();
  await page.getByLabel('릴스·게시물 링크').fill(`https://www.instagram.com/reel/${code}/`);
  await page.getByRole('radio', { name: '완등' }).click();
  await page.getByRole('checkbox', { name: /동의를 받았어요/ }).check();
  await page.getByRole('button', { name: '링크 공유하기' }).click();
  await expect(page.getByRole('heading', { name: '게시됐어요' })).toBeVisible();
  return href;
}

async function report(page: Page, reason: string, detail = '') {
  await page.getByTestId('report-open').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('radio', { name: reason }).check();
  if (detail) await dialog.getByRole('textbox').fill(detail);
  await dialog.getByRole('button', { name: '신고하기' }).click();
}

test('일반 사용자는 관리 화면에서 "권한이 없어요"', async ({ page }) => {
  await signup(page, '보통');
  for (const path of ['/admin', '/admin/reports', '/admin/members', '/admin/problems']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: '권한이 없어요' })).toBeVisible();
  }
});

test('영상 신고: 초상권·사생활 1건이면 바로 숨기고, 관리자가 숨김을 확정하면 올린 사람에게 사유가 보인다', async ({ page }) => {
  const uploader = await signup(page, '올림');
  const problem = await shareInstagram(page, 'Privacy123');
  await logout(page);

  await signup(page, '신고');
  await page.goto(problem);
  await page.getByTestId('video-card').click();
  await report(page, '초상권·사생활');
  await expect(page.getByTestId('report-done')).toContainText('관리자가 확인할 때까지 숨겨 둘게요');
  await page.getByTestId('report-close').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  // 목록·영상 수에서 빠짐
  await expect(page.getByTestId('video-card')).toHaveCount(0);

  await becomeAdmin(page);
  await page.goto('/admin');
  await page.getByRole('link', { name: /신고 확인/ }).click();
  const item = page.getByTestId('report-item');
  await expect(item).toHaveCount(1);
  await expect(item).toContainText('신고 1건');
  await expect(item).toContainText('임시 숨김 중');
  await expect(item).toContainText('초상권·사생활 1');
  await expect(item).toContainText(`${uploader.nickname}의 영상`);
  await item.getByRole('button', { name: '숨김' }).click();
  await expect(page.getByText('확인할 신고가 없어요')).toBeVisible();

  await logout(page);
  await loginById(page, uploader.id);
  await page.goto('/record');
  await expect(page.getByTestId('my-video')).toContainText('숨김됨: 초상권·사생활 신고 (관리자 확인)');
});

test('유저 문제 신고: 같은 사람은 두 번 못 하고, 그 밖의 사유는 3건째에 숨기고, 문제없음이면 다시 보인다', async ({ page }) => {
  const demo = '/gym/ara/problems/u-demo-1';
  await signup(page, '하나');
  await page.goto(demo);
  // 기타는 설명이 있어야 함
  await page.getByTestId('report-open').click();
  await page.getByRole('dialog').getByRole('radio', { name: '기타' }).check();
  await page.getByRole('dialog').getByRole('button', { name: '신고하기' }).click();
  await expect(page.getByRole('dialog').getByRole('alert')).toContainText("'기타'를 고르면");
  await page.getByRole('dialog').getByRole('textbox').fill('광고 링크가 있어요');
  await page.getByRole('dialog').getByRole('button', { name: '신고하기' }).click();
  await expect(page.getByTestId('report-done')).toHaveText('신고했어요. 관리자가 확인할게요.');
  await page.keyboard.press('Escape');
  await report(page, '스팸');
  await expect(page.getByTestId('report-done')).toContainText('이미 신고했어요');
  await page.keyboard.press('Escape');
  await logout(page);

  await signup(page, '둘');
  await page.goto(demo);
  await report(page, '욕설·혐오');
  await expect(page.getByTestId('report-done')).toHaveText('신고했어요. 관리자가 확인할게요.');
  await page.keyboard.press('Escape');
  await logout(page);

  await signup(page, '셋');
  await page.goto(demo);
  await report(page, '스팸');
  await expect(page.getByTestId('report-done')).toContainText('숨겨 둘게요');
  await page.keyboard.press('Escape');
  // 숨긴 문제는 섹션 목록과 상세에서 빠짐
  await expect(page).toHaveURL(/\/gym\/ara\/sections\/comp-2$/);
  await expect(page.getByText('데모 · 왼쪽 길')).toHaveCount(0);
  await page.goto(demo);
  await expect(page.getByRole('heading', { name: '찾을 수 없는 문제' })).toBeVisible();

  await becomeAdmin(page);
  await page.goto('/admin/reports');
  const item = page.getByTestId('report-item');
  await expect(item).toContainText('유저 문제');
  await expect(item).toContainText('신고 3건');
  await expect(item).toContainText('광고 링크가 있어요');
  await item.getByRole('button', { name: /문제없음/ }).click();
  await expect(page.getByText('확인할 신고가 없어요')).toBeVisible();
  await page.goto(demo);
  await expect(page.getByRole('heading', { name: '데모 · 왼쪽 길' })).toBeVisible();
});

test('프로필 신고: 숨긴 프로필은 남에게 안 보이고, 본인에게는 "숨김됨: 사유"', async ({ page }) => {
  const a = await signup(page, '프로필');
  await logout(page);
  await signup(page, '본사람');
  await page.goto(`/u/${encodeURIComponent(a.nickname)}`);
  await expect(page.getByRole('heading', { name: a.nickname })).toBeVisible();
  await report(page, '초상권·사생활');
  await expect(page.getByTestId('report-done')).toContainText('숨겨 둘게요');
  await page.keyboard.press('Escape');
  await page.goto(`/u/${encodeURIComponent(a.nickname)}`);
  await expect(page.getByRole('heading', { name: '프로필을 찾을 수 없어요' })).toBeVisible();

  await logout(page);
  await loginById(page, a.id);
  await page.goto(`/u/${encodeURIComponent(a.nickname)}`);
  await expect(page.getByText('숨김됨: 초상권·사생활 신고 (관리자 확인 전 임시 숨김)')).toBeVisible();
  await page.goto('/me');
  await expect(page.getByText(/숨김됨: 초상권·사생활/)).toBeVisible();
});

test('관리자는 역할을 주고 빼고, 마지막 관리자 역할은 뺄 수 없다', async ({ page }) => {
  const a = await signup(page, '세터될');
  await logout(page);
  const boss = await signup(page, '사장');
  await becomeAdmin(page);
  await page.goto('/admin/members');
  await page.getByLabel('닉네임으로 찾기').fill(a.nickname);
  const row = page.getByTestId('member-row');
  await expect(row).toHaveCount(1);
  await row.getByRole('button', { name: '세터' }).click();
  await expect(page.getByRole('status')).toContainText(`${a.nickname}님에게 세터 역할을 줬어요`);
  await expect(row.getByRole('button', { name: '세터' })).toHaveAttribute('aria-pressed', 'true');

  await page.getByLabel('닉네임으로 찾기').fill(boss.nickname);
  await page.getByTestId('member-row').getByRole('button', { name: '관리자' }).click();
  await expect(page.getByRole('alert')).toContainText('마지막 관리자 역할은 뺄 수 없어요');

  // 세터가 된 사람도 아이디만으로 들어오면 관리 화면은 막힘
  await logout(page);
  await loginById(page, a.id);
  await page.goto('/admin/problems');
  await expect(page.getByRole('heading', { name: '비밀번호로 다시 로그인해 주세요' })).toBeVisible();
});

test('공식 문제 고치기: 정보·상태·태그·홀드, 영상이 있으면 홀드 경고, 변경 이력', async ({ page }) => {
  await signup(page, '관리');
  const href = await shareInstagram(page, 'HoldWarn12');
  const name = (await page.goto(href), await page.getByRole('heading', { level: 1 }).textContent())!;
  await becomeAdmin(page);
  await page.goto('/admin/problems');
  await page.getByPlaceholder('문제 이름').fill(name);
  await page.getByTestId('admin-problem-row').filter({ hasText: name }).first().click();
  await expect(page.getByRole('heading', { name })).toBeVisible();
  await expect(page.getByTestId('holds-warning')).toContainText('영상이 1개 달린 문제예요');

  await page.getByLabel('문제 이름').fill('E2E 고친 이름');
  await page.getByRole('radio', { name: '숨김' }).click();
  await page.getByRole('button', { name: '파워' }).click();
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('status').filter({ hasText: '저장했어요' })).toContainText('이름, 상태, 스타일 태그');
  const first = page.getByTestId('change-row').first();
  await expect(first).toContainText('E2E 고친 이름');
  await expect(first).toContainText('활성 → 숨김');

  // 홀드 바꾸기: 영상이 있으면 확인이 필요함
  await page.getByTestId('edit-holds').click();
  await page.getByRole('radio', { name: /^발/ }).click();
  const free = page.locator('.admin-holds .elevation .hold[role=button]:not(.on)').first();
  await free.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('alert')).toContainText("'알고 바꿀게요'에 체크해 주세요");
  await page.getByRole('checkbox', { name: '알고 바꿀게요' }).check();
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('status').filter({ hasText: '저장했어요' })).toContainText('홀드');
  await expect(page.getByTestId('change-row').first()).toContainText('더함 1');

  // 숨긴 문제는 보통 화면에서 빠짐
  await page.goto(href);
  await expect(page.getByRole('heading', { name: '찾을 수 없는 문제' })).toBeVisible();
});

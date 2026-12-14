// 아이디 로그인 흐름 (US-005, 시연 모드 = 브라우저 안 목 백엔드)
import { expect, test, type Page } from '@playwright/test';

const newId = () => `e2e_${Math.random().toString(36).slice(2, 10)}`;

async function signup(page: Page, loginId: string, nickname: string) {
  await page.goto('/signup');
  await page.getByLabel('아이디').fill(loginId);
  await page.getByLabel('닉네임 (공개)').fill(nickname);
  await page.getByLabel('만 14세 이상입니다').check();
  await page.getByRole('checkbox', { name: /이용약관/ }).check();
  await page.getByRole('button', { name: '가입하고 시작하기' }).click();
  await expect(page).toHaveURL(/\/$/);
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
}

test('가입 → 로그아웃 → 아이디로 다시 로그인', async ({ page }) => {
  const id = newId();
  const nick = `클라이머${id.slice(-4)}`;
  await signup(page, id, nick);
  await page.goto('/me');
  await expect(page.getByText(nick)).toBeVisible();
  await logout(page);
  await loginById(page, id);
  await expect(page).toHaveURL(/\/$/);
  await page.goto('/me');
  await expect(page.getByText(nick)).toBeVisible();
});

test('없는 아이디·규칙에 안 맞는 아이디는 이유를 보여 준다', async ({ page }) => {
  await loginById(page, 'nobody_here_e2e');
  await expect(page.getByRole('alert')).toContainText('그런 아이디가 없어요');
  await page.goto('/signup');
  await page.getByLabel('아이디').fill('AB');
  await expect(page.locator('#id-help')).toHaveClass(/error/);
});

test('새 기기에서 로그인하면 원래 기기에 알림이 뜬다', async ({ page }) => {
  const id = newId();
  await signup(page, id, `알림${id.slice(-4)}`);
  const home = await page.evaluate(() => localStorage.getItem('fb-device-id'));
  await logout(page);
  // 다른 기기인 척: 기기 id만 바꿔서 로그인
  await page.evaluate(() => localStorage.setItem('fb-device-id', 'e2e-other-device'));
  await loginById(page, id);
  await expect(page).toHaveURL(/\/$/);
  await logout(page);
  await page.evaluate((d) => localStorage.setItem('fb-device-id', d!), home);
  await loginById(page, id);
  const notice = page.locator('.notice');
  await expect(notice).toContainText('새 기기에서 로그인했어요');
  await notice.getByRole('button', { name: '나였어요' }).click();
  await expect(notice).toBeHidden();
});

test('비밀번호를 걸면 아이디만으로는 로그인되지 않는다', async ({ page }) => {
  const id = newId();
  await signup(page, id, `잠금${id.slice(-4)}`);
  await page.goto('/me');
  await page.getByLabel('비밀번호 (8자 이상)').fill('climb-hard-2026');
  await page.getByLabel('한 번 더').fill('climb-hard-2026');
  await page.getByRole('button', { name: '비밀번호 걸기' }).click();
  await expect(page.getByText('비밀번호를 걸었어요. 아이디만으로는')).toBeVisible();
  await logout(page);
  await loginById(page, id);
  await expect(page.getByRole('alert')).toContainText('비밀번호를 건 계정이에요');
  await page.getByLabel('비밀번호').fill('climb-hard-2026');
  await page.getByRole('button', { name: '로그인', exact: true }).click();
  await expect(page).toHaveURL(/\/$/);
});

test('관리 역할은 비밀번호 세션에서만 관리 화면을 쓴다', async ({ page }) => {
  const id = newId();
  await signup(page, id, `관리${id.slice(-4)}`);
  await page.goto('/me');
  await page.getByRole('button', { name: '내 계정에 관리자 역할 주기' }).click();
  await expect(page.getByText('관리 역할을 받았어요')).toBeVisible();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: '비밀번호로 다시 로그인해 주세요' })).toBeVisible();
  await page.goto('/me');
  await page.getByLabel('비밀번호 (8자 이상)').fill('setter-pass-26');
  await page.getByLabel('한 번 더').fill('setter-pass-26');
  await page.getByRole('button', { name: '비밀번호 걸기' }).click();
  await page.goto('/admin');
  await expect(page.getByRole('heading', { name: '관리', exact: true })).toBeVisible();
});

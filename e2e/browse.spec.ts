// 둘러보기 흐름 (US-001·002·006·007·008): 첫 화면들은 3D 묶음을 받지 않고, "3D로 보기"를 누를 때만 받는다
import { expect, test, type Page } from '@playwright/test';

/** 3D 묶음(three.js가 든 World3DView 조각) 요청을 센다 */
function watch3d(page: Page) {
  const urls: string[] = [];
  page.on('request', (r) => {
    if (/World3DView|three/i.test(r.url())) urls.push(r.url());
  });
  return urls;
}

test('홈·문제 탭·섹션·문제 상세는 3D 묶음을 내려받지 않는다', async ({ page }) => {
  const world = watch3d(page);
  await page.goto('/');
  await expect(page.getByRole('heading', { name: '픽스볼더 아라점' })).toBeVisible();
  await page.getByRole('link', { name: '문제', exact: true }).click();
  await expect(page).toHaveURL(/\/gym\/ara$/);
  await page.getByRole('link', { name: /컴피 1/ }).first().click();
  await expect(page).toHaveURL(/\/gym\/ara\/sections\/comp-1$/);
  await page.getByRole('link', { name: /컴피 1 파랑 1/ }).click();
  await expect(page).toHaveURL(/\/gym\/ara\/problems\/comp-1-3$/);
  await expect(page.getByRole('heading', { name: '컴피 1 파랑 1' })).toBeVisible();
  expect(world).toEqual([]);
});

test('전체 문제 목록: 난이도로 거르고 문제를 연다', async ({ page }) => {
  await page.goto('/gym/ara/problems');
  await page.getByRole('button', { name: /파랑/ }).first().click();
  await expect(page).toHaveURL(/grade=blue/);
  const rows = page.locator('.problem-row');
  await expect(rows.first()).toBeVisible();
  for (const text of await rows.allInnerTexts()) expect(text).toContain('파랑');
  await rows.first().click();
  await expect(page).toHaveURL(/\/gym\/ara\/problems\/comp-\d-\d+$/);
  await expect(page.locator('.info-grid')).toContainText('벽·섹션');
});

test('정면도에서 홀드를 누르면 그 홀드의 문제 시트가 뜨고 Esc로 닫힌다', async ({ page }) => {
  await page.goto('/gym/ara/problems/comp-1-3');
  // 문제 홀드(역할 글자가 붙은 홀드)를 누름: 이 문제가 목록에 있어야 함
  const hold = page.locator('.elevation .hold.on').first();
  await hold.focus();
  await page.keyboard.press('Enter');
  const sheet = page.getByRole('dialog');
  await expect(sheet).toBeVisible();
  await expect(sheet).toContainText('컴피 1 파랑 1');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});

test('섹션 화면에서 홀드를 눌러 문제를 찾는다', async ({ page }) => {
  await page.goto('/gym/ara/sections/comp-2');
  const hold = page.locator('.elevation .hold[role=button]').first();
  await hold.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.getByRole('dialog')).toContainText(/공식 문제|이 홀드를 쓰는 문제가 아직 없어요/);
});

test('없는 문제는 "찾을 수 없는 문제" 화면', async ({ page }) => {
  await page.goto('/gym/ara/problems/comp-9-99');
  await expect(page.getByText('찾을 수 없는 문제')).toBeVisible();
});

test('"3D로 보기"를 누를 때만 3D를 받고, 열고 닫기를 10번 해도 WebGL 경고가 없다', async ({ page }) => {
  const world = watch3d(page);
  const warnings: string[] = [];
  page.on('console', (m) => {
    // 맥락을 너무 많이 열었거나 잃었다는 경고만 셈 (소프트웨어 GL의 성능 안내 메시지는 무시)
    if (/too many active webgl contexts|context lost|CONTEXT_LOST/i.test(m.text())) warnings.push(m.text());
  });
  page.on('pageerror', (e) => warnings.push(e.message));
  await page.goto('/gym/ara/problems/comp-1-3');
  expect(world).toEqual([]);
  for (let i = 0; i < 10; i++) {
    await page.getByRole('link', { name: '3D로 보기' }).click();
    await expect(page).toHaveURL(/\/gym\/ara\/3d\?problem=comp-1-3/);
    await expect(page.locator('.world-stage canvas')).toBeVisible();
    await expect(page.locator('.world-card')).toContainText('컴피 1 파랑 1');
    await page.getByRole('button', { name: '닫기' }).click();
    await expect(page).toHaveURL(/\/gym\/ara\/problems\/comp-1-3$/);
  }
  expect(world.length).toBeGreaterThan(0);
  expect(warnings).toEqual([]);
});

test('예전 3D 주소(/#comp-1)는 새 3D 주소로 옮겨진다', async ({ page }) => {
  await page.goto('/#comp-1');
  await expect(page).toHaveURL(/\/gym\/ara\/3d\?section=comp-1$/);
  await expect(page.getByRole('button', { name: '컴피 1', pressed: true })).toBeVisible();
});

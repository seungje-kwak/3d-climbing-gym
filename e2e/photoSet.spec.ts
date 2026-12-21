// 사진 세팅 등록 (US-019~023). 시연 모드(목 백엔드)에서:
// 사진 고르기(긴 변 2048px로 줄임) → 시연용 합성 사진 2장 → 모서리 점 맞추기 → 홀드 찾기(색 대체 검출기) → 확인·고치기
// → 문제 묶기(테이프 색 + S/H/T) → 사진과 3D 비교 → 공개(지난 세트 보관) → 24시간 안 되돌리기, 초안 이어 하기
import { expect, test, type Page } from '@playwright/test';

const newId = () => `e2e_${Math.random().toString(36).slice(2, 10)}`;

async function signup(page: Page, prefix: string) {
  const id = newId();
  await page.goto('/signup');
  await page.getByLabel('아이디').fill(id);
  await page.getByLabel('닉네임 (공개)').fill(`${prefix}${id.slice(-5)}`);
  await page.getByLabel('만 14세 이상입니다').check();
  await page.getByRole('checkbox', { name: /이용약관/ }).check();
  await page.getByRole('button', { name: '가입하고 시작하기' }).click();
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

/** 섹션 고르고 시연용 합성 사진 n장 → 벽 맞추기까지 */
async function photosAndAlign(page: Page, section: string, n = 2) {
  await page.goto('/admin/sets/new');
  await page.getByTestId('set-section').selectOption(section);
  for (let i = 0; i < n; i++) {
    await page.getByTestId('demo-photo').click();
    await expect(page.locator('.set-photo-thumbs li')).toHaveCount(i + 1);
  }
  await page.getByTestId('step-next').click();
  await expect(page.getByTestId('align-status')).toContainText('지금 0개');
  await expect(page.getByTestId('step-next')).toBeDisabled();
  const tabs = page.getByRole('tablist', { name: '사진 고르기' }).getByRole('tab');
  for (let i = 0; i < n; i++) {
    if (n > 1) await tabs.nth(i).click();
    await page.getByTestId('demo-pins').click();
    await expect(page.getByTestId('align-status')).toContainText('맞췄어요');
  }
  await expect(page.getByTestId('align-missing')).toHaveCount(0);
  await page.getByTestId('step-next').click();
}

test('일반 사용자는 사진 세팅 등록에서 "권한이 없어요"', async ({ page }) => {
  await signup(page, '보통');
  await page.goto('/admin/sets/new');
  await expect(page.getByText('권한이 없어요')).toBeVisible();
  await expect(page.getByTestId('set-new')).toHaveCount(0);
});

test('고른 사진은 긴 변 2048px로 줄이고, 뺄 수 있다', async ({ page }) => {
  await signup(page, '세터');
  await becomeAdmin(page);
  await page.goto('/admin/sets/new');
  await expect(page.getByText(/광각\(0\.5배\)은 쓰지 말고/)).toBeVisible();
  // 3000×2000 사진 (브라우저에서 만듦)
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 3000;
    c.height = 2000;
    const g = c.getContext('2d')!;
    g.fillStyle = '#d8cfc0';
    g.fillRect(0, 0, 3000, 2000);
    g.fillStyle = '#c8302a';
    g.fillRect(1200, 800, 120, 90);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.getByTestId('set-photo-input').setInputFiles({ name: 'wall.png', mimeType: 'image/png', buffer: Buffer.from(b64, 'base64') });
  await expect(page.locator('.set-photo-thumbs li')).toContainText('2048×1365');
  await expect(page.getByTestId('set-section')).toBeDisabled();
  await page.locator('.set-photo-thumbs li').getByRole('button').click();
  await expect(page.locator('.set-photo-thumbs li')).toHaveCount(0);
  await expect(page.getByTestId('set-section')).toBeEnabled();
});

test('사진 → 맞추기 → 홀드 찾기 → 고치기 → 문제 묶기 → 공개 → 되돌리기', async ({ page }) => {
  test.setTimeout(120_000);
  await signup(page, '세터');
  await becomeAdmin(page);

  // 지금 컴피 2의 공식 문제 수
  await page.goto('/gym/ara/problems');
  const before = await page.getByTestId('problem-row').count();

  await photosAndAlign(page, 'comp-2');

  // 홀드 찾기 (인식 모델이 없으면 색 대체 검출기)
  await expect(page.getByTestId('detector-note')).toBeVisible();
  await page.getByTestId('detect-run').click();
  await expect(page.getByTestId('detect-result')).toContainText(/홀드 \d+개/, { timeout: 60_000 });
  await page.getByTestId('step-next').click();

  // 확인·고치기
  const total = page.getByTestId('hold-total');
  const count = async () => Number((await total.innerText()).match(/홀드 (\d+)/)![1]);
  const n0 = await count();
  expect(n0).toBeGreaterThan(30);
  await expect(page.getByTestId('only-check')).toContainText('확인 필요만 보기');
  await expect(page.getByTestId('only-type')).toContainText('종류 확인');
  // 홀드 하나 열어 종류 바꾸기 → 되돌리기 → 다시 하기
  await page.locator('.review-hold.hold').first().dispatchEvent('click');
  const editor = page.getByTestId('hold-editor');
  await expect(editor).toBeVisible();
  await editor.getByRole('radio', { name: '슬로퍼' }).click();
  await expect(editor.getByRole('radio', { name: '슬로퍼' })).toHaveAttribute('aria-checked', 'true');
  await editor.getByRole('button', { name: '지우기' }).click();
  await expect(editor).toHaveCount(0);
  expect(await count()).toBe(n0 - 1);
  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  expect(await count()).toBe(n0);
  await page.getByRole('button', { name: '다시 하기', exact: true }).click();
  expect(await count()).toBe(n0 - 1);
  await page.getByRole('button', { name: '되돌리기', exact: true }).click();
  // 홀드 추가: 홀드가 없는 벽 자리를 누르면 둘레를 다시 찾거나 원을 그림
  await page.getByTestId('add-hold').click();
  const canvas = page.getByTestId('review-canvas');
  const box = (await canvas.boundingBox())!;
  const hits = await page.locator('.review-hold .hit, .review-elsewhere').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return [r.x + r.width / 2, r.y + r.height / 2];
    }),
  );
  // 가운데 근처에서 가장 가까운 홀드와 가장 먼 자리
  let spot = [box.x + box.width / 2, box.y + box.height / 2];
  let best = 0;
  for (let gx = 0.35; gx <= 0.65; gx += 0.02)
    for (let gy = 0.35; gy <= 0.65; gy += 0.02) {
      const q = [box.x + box.width * gx, box.y + box.height * gy];
      const d = Math.min(...hits.map(([x, y]) => Math.hypot(x - q[0], y - q[1])));
      if (d > best) [best, spot] = [d, q];
    }
  await page.mouse.click(spot[0], spot[1]);
  await expect(page.getByRole('status').filter({ hasText: /더했어요/ })).toBeVisible();
  expect(await count()).toBe(n0 + 1);
  await page.keyboard.press('Escape');
  await page.getByTestId('step-next').click();

  // 문제 묶기: 테이프 색 → S·H·T
  await page.getByRole('button', { name: '초록 문제 추가' }).click();
  const pe = page.getByTestId('problem-editor');
  await expect(pe).toBeVisible();
  const holds = page.locator('.pick-hold[data-hold]');
  await page.locator('[data-role="start"]').click();
  await holds.nth(0).dispatchEvent('click');
  await page.locator('[data-role="hand"]').click();
  await holds.nth(1).dispatchEvent('click');
  await page.locator('[data-role="top"]').click();
  await holds.nth(2).dispatchEvent('click');
  await expect(page.getByTestId('problem-errors')).toHaveCount(0);
  await expect(pe.getByRole('textbox', { name: /^이름/ })).toHaveAttribute('placeholder', '컴피 2 초록 1');
  await page.getByTestId('problem-done').click();
  await expect(page.getByTestId('set-tally')).toContainText('문제 1개');
  await page.getByTestId('step-next').click();

  // 사진과 3D 비교 + 공개 요약
  await expect(page.getByTestId('compare')).toBeVisible();
  const summary = page.getByTestId('publish-summary');
  await expect(summary).toContainText('새 문제 1개');
  await page.getByTestId('publish').click();
  const done = page.getByTestId('published');
  await expect(done).toContainText('컴피 2 세트 2를 공개했어요', { timeout: 30_000 });

  // 새 문제: 사진 2장, 두 사진 모두 홀드 윤곽
  await done.getByRole('link', { name: '첫 문제 보기' }).click();
  await expect(page.getByRole('heading', { name: '컴피 2 초록 1' })).toBeVisible();
  await expect(page.locator('.photo-hold')).toHaveCount(3);
  await page.getByRole('button', { name: '사진 2' }).click();
  await expect(page.locator('.photo-hold').first()).toBeVisible();

  // 되돌리기 → 새 문제는 사라지고 지난 세트가 돌아옴
  await page.goto('/admin/sets/new');
  const history = page.getByTestId('publish-history');
  await expect(history).toContainText('컴피 2 세트 2');
  await history.getByTestId('undo').click();
  await history.getByTestId('undo-confirm').click();
  await expect(history.getByText('되돌림')).toBeVisible();
  await page.goto('/gym/ara/problems');
  await expect(page.getByTestId('problem-row')).toHaveCount(before);
  await expect(page.getByText('컴피 2 초록 1')).toHaveCount(0);
});

test('만들던 초안은 다시 열면 이어서 한다', async ({ page }) => {
  await signup(page, '세터');
  await becomeAdmin(page);
  await photosAndAlign(page, 'comp-1', 1);
  await expect(page.getByTestId('detect-run')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('draft-resumed')).toBeVisible();
  await expect(page.getByTestId('detect-run')).toBeVisible();
  await page.getByTestId('draft-resumed').getByRole('button', { name: '처음부터' }).click();
  await expect(page.getByTestId('demo-photo')).toBeVisible();
  await expect(page.locator('.set-photo-thumbs li')).toHaveCount(0);
});

// 유저 문제 만들기·검사·저장·표시 (US-013~015). 시연 모드(목 백엔드)에서:
// 역할 팔레트로 홀드 고르기 → 규칙 문장 → 되돌리기·다시 하기 → 로컬 임시 저장 복원 → 공개·공유 링크 → 문제 상세 표시
// 임시 저장(나만) → 3D로 고르기(pick 모드)와 이어짐 → 영상이 생기면 이름·설명만 → 지우기는 보관
import { expect, test, type Page } from '@playwright/test';

async function signup(page: Page) {
  const id = `e2e_${Math.random().toString(36).slice(2, 10)}`;
  const nickname = `문제${id.slice(-5)}`;
  await page.goto('/signup');
  await page.getByLabel('아이디').fill(id);
  await page.getByLabel('닉네임 (공개)').fill(nickname);
  await page.getByLabel('만 14세 이상입니다').check();
  await page.getByRole('checkbox', { name: /이용약관/ }).check();
  await page.getByRole('button', { name: '가입하고 시작하기' }).click();
  await expect(page).toHaveURL(/\/$/);
  return nickname;
}

const holds = (page: Page) => page.locator('.editor-wall .elevation .hold[role=button]');
const ruleBox = (page: Page) => page.getByTestId('rule-box');
const total = (page: Page) => page.locator('.editor-tools .hold-total');

/** 역할을 고르고 n번째 홀드(홀드 이름순, 고른 홀드는 위에 다시 그려져 그림 순서가 바뀌므로)를 키보드로 누름 */
async function pickHold(page: Page, role: '시작' | '손' | '발' | '완등', n: number) {
  await page.getByRole('radio', { name: new RegExp(`^${role}`) }).click();
  const keys = (await holds(page).evaluateAll((els) => els.map((e) => e.getAttribute('data-hold')!))).sort();
  await page.locator(`.editor-wall .elevation .hold[data-hold="${keys[n]}"]`).focus();
  await page.keyboard.press('Enter');
}

async function pickValid(page: Page) {
  await pickHold(page, '시작', 0);
  await pickHold(page, '손', 5);
  await pickHold(page, '손', 10);
  await pickHold(page, '완등', 15);
  await expect(ruleBox(page)).toContainText('규칙에 맞아요');
}

test('홀드를 골라 규칙을 확인하고 공개하면 공유 링크가 생기고, 상세에 유저 문제로 보인다', async ({ page }) => {
  const nickname = await signup(page);
  await page.goto('/record');
  await page.getByRole('link', { name: /유저 문제 만들기/ }).click();
  await expect(page).toHaveURL(/\/gym\/ara\/problems\/new$/);
  await page.getByRole('radio', { name: '컴피 2' }).click();

  // 아무것도 안 고르고 공개하면 어긴 규칙을 문장으로
  await page.getByRole('button', { name: '공개하기' }).click();
  const alert = page.getByTestId('save-errors');
  await expect(alert).toContainText('시작 홀드는 1~2개여야 해요 (지금 0개)');
  await expect(alert).toContainText('문제 이름을 적어 주세요');

  // 역할 지정 → 같은 역할로 다시 누르면 해제
  await pickHold(page, '시작', 0);
  await expect(ruleBox(page)).toContainText('완등 홀드는 정확히 1개여야 해요 (지금 0개)');
  await expect(page.getByRole('radio', { name: /^시작/ })).toContainText('1');
  await pickHold(page, '시작', 0);
  await expect(total(page)).toHaveText('모두 0/40');
  await pickValid(page);
  await expect(total(page)).toHaveText('모두 4/40');
  // 고른 홀드는 역할 글자, 나머지는 흐리게
  await expect(page.locator('.editor-wall .hold.on')).toHaveCount(4);
  await expect(page.locator('.editor-wall .elevation.dim-pick')).toBeVisible();

  // 되돌리기·다시 하기
  await page.getByRole('button', { name: '되돌리기' }).click();
  await expect(ruleBox(page)).toContainText('완등 홀드는 정확히 1개여야 해요');
  await page.getByRole('button', { name: '다시 하기' }).click();
  await expect(ruleBox(page)).toContainText('규칙에 맞아요');

  // 새로 고쳐도 이 브라우저에 남겨 둔 작업을 이어서
  await page.getByRole('textbox', { name: /문제 이름/ }).fill('  초록 트래버스  ');
  await page.reload();
  await expect(page.getByTestId('draft-restored')).toBeVisible();
  await expect(total(page)).toHaveText('모두 4/40');
  await expect(page.getByRole('textbox', { name: /문제 이름/ })).toHaveValue('  초록 트래버스  ');

  await page.getByRole('radio', { name: '초록' }).click();
  await page.getByRole('radio', { name: '발 자유' }).click();
  await page.getByRole('button', { name: '다이나믹' }).click();
  await page.getByRole('button', { name: '공개하기' }).click();

  const done = page.getByTestId('problem-published');
  await expect(done).toContainText('공개했어요');
  const link = await page.getByLabel('공유 링크').inputValue();
  expect(link).toMatch(/\/gym\/ara\/problems\/u-[a-z2-9]{6}$/);

  await page.getByRole('link', { name: '문제 보기' }).click();
  await expect(page.getByRole('heading', { name: '초록 트래버스' })).toBeVisible();
  await expect(page.locator('.badge', { hasText: '유저 문제' })).toBeVisible();
  await expect(page.getByText('제안', { exact: true })).toBeVisible();
  await expect(page.locator('.info-grid')).toContainText(nickname);
  await expect(page.locator('.info-grid')).toContainText('발 자유');
  await expect(page.locator('.info-grid')).toContainText('다이나믹');
  // 유저 문제는 나머지 홀드를 공식 문제보다 더 어둡게
  await expect(page.locator('.problem-wall .elevation.dim-user .hold.on')).toHaveCount(4);
  await expect(page.getByRole('link', { name: '고치기' })).toBeVisible();

  // 문제 목록(유저 문제)과 공유 링크로 바로 열기
  await page.goto('/gym/ara/problems?kind=user');
  await expect(page.locator('.problem-row', { hasText: '초록 트래버스' })).toBeVisible();
  await page.goto(new URL(link).pathname);
  await expect(page.getByRole('heading', { name: '초록 트래버스' })).toBeVisible();
});

test('임시 저장은 나만 보고, 3D로 고르기와 이어지며, 영상이 생기면 이름·설명만 고치고 지우면 보관한다', async ({ page }) => {
  await signup(page);
  await page.goto('/gym/ara/problems/new?section=comp-1');
  await expect(page.getByRole('radio', { name: '컴피 1' })).toHaveAttribute('aria-checked', 'true');
  await pickHold(page, '시작', 2);
  await page.getByRole('textbox', { name: /문제 이름/ }).fill('만드는 중');
  await page.getByRole('radio', { name: '빨강' }).click();
  await page.getByRole('button', { name: '임시 저장' }).click();
  await expect(page).toHaveURL(/\/gym\/ara\/problems\/u-[a-z2-9]{6}\/edit$/);
  await expect(page.getByRole('status').filter({ hasText: '임시 저장했어요' })).toBeVisible();
  const editUrl = new URL(page.url()).pathname;

  // 임시 저장은 문제 목록에 없고, 기록 탭 "내 문제"에만
  await page.goto('/gym/ara/problems?kind=user');
  await expect(page.locator('.problem-row', { hasText: '만드는 중' })).toHaveCount(0);
  await page.goto('/record');
  const mine = page.getByTestId('my-problem').filter({ hasText: '만드는 중' });
  await expect(mine).toContainText('임시 저장');
  await mine.getByRole('link', { name: '이어서 만들기' }).click();
  await expect(page).toHaveURL(editUrl);
  await expect(total(page)).toHaveText('모두 1/40');

  // 3D로 고르기: 같은 상태로 열리고, 3D에서 바꾼 것이 만들기 화면으로 돌아옴
  await page.getByTestId('pick-3d').click();
  await expect(page).toHaveURL(/\/gym\/ara\/3d\?pick=/);
  await expect(page.locator('.world-stage canvas')).toBeVisible();
  await expect(page.getByTestId('pick-summary')).toContainText('완등 홀드는 정확히 1개여야 해요');
  await expect(page.locator('.pick-panel .hold-total')).toHaveText('모두 1/40');
  await page.locator('.pick-panel').getByRole('button', { name: '전체 지우기' }).click();
  await expect(page.getByTestId('pick-summary')).toContainText('역할을 고르고 홀드를 눌러 보세요');
  await page.locator('.pick-panel').getByRole('button', { name: '되돌리기' }).click();
  await expect(page.locator('.pick-panel .hold-total')).toHaveText('모두 1/40');
  await page.locator('.pick-panel').getByRole('button', { name: '전체 지우기' }).click();
  await page.getByTestId('pick-done').click();
  await expect(page).toHaveURL(editUrl);
  await expect(total(page)).toHaveText('모두 0/40');
  // 3D에서 돌아오면 "이어서 해요" 안내는 띄우지 않음
  await expect(page.getByTestId('draft-restored')).toHaveCount(0);

  await pickValid(page);
  await page.getByRole('button', { name: '공개하기' }).click();
  await expect(page.getByTestId('problem-published')).toBeVisible();

  // 영상(인스타그램 링크)을 하나 달면 홀드는 잠김
  await page.route('**://*.instagram.com/**', (r) => r.abort());
  await page.getByRole('link', { name: '영상 올리기' }).click();
  await page.getByRole('button', { name: '인스타그램 링크' }).click();
  await page.getByLabel('릴스·게시물 링크').fill('https://www.instagram.com/reel/UserProb12/');
  await page.getByRole('radio', { name: '완등' }).click();
  await page.getByRole('checkbox', { name: /동의를 받았어요/ }).check();
  await page.getByRole('button', { name: '링크 공유하기' }).click();
  await expect(page.getByRole('heading', { name: '게시됐어요' })).toBeVisible();

  await page.goto(editUrl);
  await expect(page.getByText(/영상이 1개 달린 문제라 홀드는 바꿀 수 없어요/)).toBeVisible();
  await expect(holds(page)).toHaveCount(0);
  await expect(page.getByRole('radiogroup', { name: '홀드 역할' })).toHaveCount(0);
  await expect(page.getByRole('radio', { name: '빨강' })).toBeDisabled();
  await page.getByRole('textbox', { name: /문제 이름/ }).fill('영상 달린 문제');
  await page.getByLabel('설명').fill('왼발 힐훅으로 시작');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByRole('heading', { name: '영상 달린 문제' })).toBeVisible();
  await expect(page.locator('.description')).toHaveText('왼발 힐훅으로 시작');

  // 지우기 → 영상이 있으니 보관: 목록에서 빠지고 상세는 남음
  await page.getByRole('link', { name: '고치기' }).click();
  await page.getByRole('button', { name: '문제 지우기' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('지우지 않고 보관해요');
  await page.getByRole('button', { name: '보관하기' }).click();
  await expect(page).toHaveURL(/\/record$/);
  await expect(page.getByText('영상이 달려 있어서 문제를 지우지 않고 보관했어요')).toBeVisible();
  await expect(page.getByTestId('my-problem').filter({ hasText: '영상 달린 문제' })).toContainText('보관');
  await page.goto('/gym/ara/problems?kind=user');
  await expect(page.locator('.problem-row', { hasText: '영상 달린 문제' })).toHaveCount(0);
  await page.goto(editUrl.replace(/\/edit$/, ''));
  await expect(page.locator('.badge', { hasText: '보관된 문제' })).toBeVisible();
  await expect(page.getByRole('link', { name: '영상 올리기' })).toHaveCount(0);
});

test('영상이 없는 문제는 지우면 사라지고, 금칙어 이름은 막는다', async ({ page }) => {
  await signup(page);
  await page.goto('/gym/ara/problems/new?section=comp-3');
  await pickValid(page);
  await page.getByRole('textbox', { name: /문제 이름/ }).fill('금 칙 어 문제');
  await page.getByRole('radio', { name: '노랑' }).click();
  await page.getByRole('button', { name: '공개하기' }).click();
  await expect(page.getByTestId('save-errors')).toContainText('이름에 쓸 수 없는 말이 있어요');
  await page.getByRole('textbox', { name: /문제 이름/ }).fill('노랑 슬랩');
  await page.getByRole('button', { name: '임시 저장' }).click();
  await expect(page).toHaveURL(/\/edit$/);
  await page.getByRole('button', { name: '문제 지우기' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '지우기' }).click();
  await expect(page.getByText('문제를 지웠어요')).toBeVisible();
  await expect(page.getByTestId('my-problem')).toHaveCount(0);
});

test('로그인하지 않으면 만들기 대신 로그인 안내', async ({ page }) => {
  await page.goto('/gym/ara/problems/new');
  await expect(page.getByText('유저 문제를 만들려면 로그인이 필요해요')).toBeVisible();
  await page.goto('/gym/ara/sections/comp-2');
  await expect(page.getByRole('link', { name: '이 섹션에 유저 문제 만들기' })).toHaveAttribute(
    'href',
    '/gym/ara/problems/new?section=comp-2',
  );
});

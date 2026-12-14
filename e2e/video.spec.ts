// 영상 올리기·보기 (US-009~012). 시연 모드(목 백엔드)에서 실제 영상 파일로:
// 브라우저에서 줄이기(WebCodecs) → 서명 주소로 올리기 → 게시 → 재생·느리게·좋아요 → 고치기·지우기
import { expect, test, type Page } from '@playwright/test';

const CLIP = 'e2e/fixtures/climb-1080p.mp4'; // 4초, 1920×1080, H.264 + AAC
const TOO_LONG = 'e2e/fixtures/too-long.mp4'; // 2분 5초
const NOT_VIDEO = 'e2e/fixtures/notes.txt';

async function signup(page: Page) {
  const id = `e2e_${Math.random().toString(36).slice(2, 10)}`;
  await page.goto('/signup');
  await page.getByLabel('아이디').fill(id);
  await page.getByLabel('닉네임 (공개)').fill(`영상${id.slice(-5)}`);
  await page.getByLabel('만 14세 이상입니다').check();
  await page.getByRole('checkbox', { name: /이용약관/ }).check();
  await page.getByRole('button', { name: '가입하고 시작하기' }).click();
  await expect(page).toHaveURL(/\/$/);
}

/** 첫 문제 상세로 가서 그 문제 주소를 돌려줌 */
async function openFirstProblem(page: Page): Promise<string> {
  await page.goto('/gym/ara/problems');
  const href = (await page.getByTestId('problem-row').first().getAttribute('href'))!;
  await page.goto(href);
  return href;
}

async function fillInfo(page: Page) {
  await page.getByRole('radio', { name: '완등' }).click();
  await page.getByRole('checkbox', { name: /동의를 받았어요/ }).check();
}

test('영상 파일: 브라우저에서 줄여 올리고 문제 상세에서 본다', async ({ page }) => {
  const videoChunks: string[] = [];
  page.on('request', (r) => /\/assets\/video-[\w-]+\.js$/.test(r.url()) && videoChunks.push(r.url()));
  await signup(page);
  const problem = await openFirstProblem(page);
  await expect(page.getByText('아직 영상이 없어요')).toBeVisible();
  // 문제 상세는 영상 줄이기 묶음(mediabunny)을 받지 않음
  expect(videoChunks).toHaveLength(0);

  await page.getByRole('link', { name: '영상 올리기' }).click();
  await expect(page.getByRole('heading', { name: '영상 올리기' })).toBeVisible();
  // 문제 상세에서 시작했으니 문제가 미리 골라져 있음
  await expect(page.getByRole('button', { name: '다른 문제 고르기' })).toBeVisible();

  await page.getByTestId('video-file').setInputFiles(CLIP);
  await expect(page.getByTestId('plan')).toContainText('줄여서 올려요');
  expect(videoChunks.length).toBeGreaterThan(0);
  await expect(page.getByText('0:04 · 1920×1080')).toBeVisible();

  // 필수 항목을 빼면 이유를 보여 줌
  await page.getByRole('button', { name: '올리기' }).click();
  await expect(page.getByRole('alert')).toContainText('결과');
  await fillInfo(page);
  await page.getByLabel('설명').fill('오른손 언더 뒤 왼발 힐훅');
  await expect(page.getByText('14/300')).toBeVisible();
  await page.getByRole('button', { name: '올리기' }).click();

  await expect(page.getByTestId('progress-text')).toContainText(/줄이는 중|올리는 중/);
  await expect(page.getByRole('heading', { name: '게시됐어요' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: '영상 보기' }).click();

  // 재생 창: 720p로 줄어 있고, 느리게 보기
  const player = page.getByTestId('player');
  await expect(player).toBeVisible();
  await expect.poll(() => player.evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(1280);
  expect(await player.evaluate((v: HTMLVideoElement) => v.videoHeight)).toBe(720);
  await page.getByRole('button', { name: '0.5×' }).click();
  expect(await player.evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(0.5);
  await page.getByRole('button', { name: '0.25×' }).click();
  expect(await player.evaluate((v: HTMLVideoElement) => v.playbackRate)).toBe(0.25);
  await expect(page.getByText('오른손 언더 뒤 왼발 힐훅')).toBeVisible();

  // 좋아요 (한 번)
  await page.getByRole('button', { name: /좋아요 0/ }).click();
  await expect(page.getByRole('button', { name: /좋아요 1/ })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: '닫기' }).click();

  // 카드: 길이·결과·출처·좋아요
  const card = page.getByTestId('video-card');
  await expect(card).toHaveCount(1);
  await expect(card).toContainText('0:04');
  await expect(card).toContainText('완등');
  await expect(card).toContainText('직접 올림');
  await expect(card).toContainText('♥ 1');
  await expect(card.locator('img')).toHaveJSProperty('complete', true);

  // 문제 목록의 영상 수도 바뀜
  await page.goto('/gym/ara/problems');
  await expect(page.locator(`a[href="${problem}"]`).getByLabel('영상 1개')).toBeVisible();
});

test('2분 넘는 영상과 영상이 아닌 파일은 이유를 보여 주고 막는다', async ({ page }) => {
  await signup(page);
  await page.goto('/record/video');
  await page.getByTestId('video-file').setInputFiles(TOO_LONG);
  await expect(page.getByRole('alert')).toContainText('2분');
  await expect(page.getByRole('button', { name: '올리기' })).toBeDisabled();
  await page.getByTestId('video-file').setInputFiles(NOT_VIDEO);
  await expect(page.getByRole('alert')).toContainText(/mp4|mov|webm/);
  await expect(page.getByRole('button', { name: '올리기' })).toBeDisabled();
});

test('올리다 끊기면 실패를 보여 주고, 다시 시도하면 이어 올린다', async ({ page }) => {
  await signup(page);
  await openFirstProblem(page);
  await page.getByRole('link', { name: '영상 올리기' }).click();
  await page.getByTestId('video-file').setInputFiles(CLIP);
  await expect(page.getByTestId('plan')).toBeVisible();
  await fillInfo(page);
  // 다음 세 번의 조각 올리기를 중간에 끊음 (자동 재시도 3번을 넘김)
  await page.evaluate(() => localStorage.setItem('fb-mock-fail-next-part', '3'));
  await page.getByRole('button', { name: '올리기' }).click();
  await expect(page.getByTestId('upload-status')).toContainText('연결이 끊겼어요', { timeout: 20_000 });
  await page.getByRole('button', { name: '다시 시도' }).click();
  await expect(page.getByRole('heading', { name: '게시됐어요' })).toBeVisible({ timeout: 20_000 });
});

test('WebCodecs가 없는 브라우저: 30MB 이하 원본은 그대로 올린다', async ({ page }) => {
  await page.addInitScript(() => {
    // @ts-expect-error 시험용으로 WebCodecs를 없앰
    delete window.VideoEncoder;
  });
  await signup(page);
  await openFirstProblem(page);
  await page.getByRole('link', { name: '영상 올리기' }).click();
  await page.getByTestId('video-file').setInputFiles(CLIP);
  await expect(page.getByTestId('plan')).toContainText('원본(805KB)을 그대로 올려요');
  await fillInfo(page);
  await page.getByRole('button', { name: '올리기' }).click();
  await expect(page.getByRole('heading', { name: '게시됐어요' })).toBeVisible({ timeout: 20_000 });
  await page.getByRole('link', { name: '영상 보기' }).click();
  await expect.poll(() => page.getByTestId('player').evaluate((v: HTMLVideoElement) => v.videoWidth)).toBe(1920);
});

test('인스타그램 링크: 형식 확인, 공유, 누르기 전에는 embed.js를 받지 않음', async ({ page }) => {
  const igRequests: string[] = [];
  await page.route('**://*.instagram.com/**', (r) => {
    igRequests.push(r.request().url());
    return r.abort();
  });
  await signup(page);
  await openFirstProblem(page);
  await page.getByRole('link', { name: '영상 올리기' }).click();
  await page.getByRole('button', { name: '인스타그램 링크' }).click();
  await expect(page.getByText('느리게 보기, 베타 메모')).toBeVisible();

  const link = page.getByLabel('릴스·게시물 링크');
  await link.fill('https://www.youtube.com/watch?v=abc');
  await expect(page.getByRole('alert')).toContainText('지원하지 않는 링크예요');
  await link.fill('https://www.instagram.com/reel/privateAbc12/');
  await fillInfo(page);
  await page.getByRole('button', { name: '링크 공유하기' }).click();
  await expect(page.getByRole('alert')).toContainText('공개 게시물만 공유할 수 있어요');

  await link.fill('https://www.instagram.com/reel/C9abcDEF12/?igsh=xyz123');
  await expect(page.getByText('릴스 · C9abcDEF12')).toBeVisible();
  await page.getByRole('button', { name: '링크 공유하기' }).click();
  await expect(page.getByRole('heading', { name: '게시됐어요' })).toBeVisible();

  // 문제 상세를 새로 열면 카드만 보이고 embed.js는 받지 않음
  await page.getByRole('link', { name: '영상 보기' }).click();
  await page.getByRole('button', { name: '닫기' }).click();
  igRequests.length = 0;
  await page.reload();
  const card = page.getByTestId('video-card');
  await expect(card).toContainText('인스타그램');
  await page.waitForLoadState('networkidle');
  expect(igRequests).toHaveLength(0);
  await card.click();
  await expect(page.getByRole('link', { name: /인스타그램에서 보기/ })).toHaveAttribute(
    'href',
    'https://www.instagram.com/reel/C9abcDEF12/',
  );
  await expect.poll(() => igRequests.some((u) => u.includes('embed.js'))).toBe(true);
});

test('올린 사람은 정보를 고치고 영상을 지울 수 있다', async ({ page }) => {
  await signup(page);
  await openFirstProblem(page);
  await page.getByRole('link', { name: '영상 올리기' }).click();
  await page.getByRole('button', { name: '인스타그램 링크' }).click();
  await page.getByLabel('릴스·게시물 링크').fill('https://instagram.com/p/EditMe123/');
  await fillInfo(page);
  await page.getByRole('button', { name: '링크 공유하기' }).click();
  await expect(page.getByRole('heading', { name: '게시됐어요' })).toBeVisible();

  await page.goto('/record');
  await expect(page.getByTestId('my-video')).toContainText('게시됨');
  await page.getByRole('link', { name: '고치기' }).click();
  await page.getByRole('radio', { name: '시도·부분 베타' }).click();
  await page.getByRole('radio', { name: '나만 보기' }).click();
  await page.getByLabel('설명').fill('크럭스 부분만');
  await page.getByRole('button', { name: '저장' }).click();
  await expect(page.getByText('크럭스 부분만')).toBeVisible();
  await expect(page.getByRole('dialog').getByText('나만 보기')).toBeVisible();
  await page.getByRole('link', { name: '고치기·지우기' }).click();
  await page.getByRole('button', { name: '영상 지우기' }).click();
  await page.getByRole('button', { name: '지우기', exact: true }).click();
  await expect(page).toHaveURL(/\/record$/);
  await expect(page.getByText('아직 올린 영상이 없어요')).toBeVisible();
});

test('로그인하지 않으면 올리기 대신 로그인 안내', async ({ page }) => {
  await page.goto('/record/video');
  await expect(page.getByText('영상을 올리려면 로그인이 필요해요')).toBeVisible();
});

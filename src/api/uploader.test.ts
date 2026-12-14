import { describe, expect, it } from 'vitest';
import { HttpError, UploadError, VideoUploader } from './uploader.ts';
import { uploadParts, VIDEO_RULES } from '../domain/video.ts';
import type { CreateUploadInput, UploadTarget, UploadTicket, VideoResultOf, VideoRow } from './types.ts';

const MB = 1024 * 1024;

const input: CreateUploadInput = {
  problemId: 'p1',
  result: 'send',
  shotOn: null,
  description: '',
  visibility: 'public',
  consent: true,
  bytes: 0,
  thumbBytes: 0,
  durationMs: 30_000,
  width: 1280,
  height: 720,
  contentType: 'video/mp4',
  thumbType: 'image/webp',
};

/** 서버·저장소 흉내: 조각을 받아 두고, 지정한 조각에서 한 번 끊김 */
function fakeServer(opts: { failPart?: number; failTimes?: number; expireOnce?: number } = {}) {
  const log: string[] = [];
  const stored = new Map<string, Blob>();
  let fails = opts.failTimes ?? 0;
  let expire = opts.expireOnce;
  let tickets = 0;
  const ticketFor = (id: string, bytes: number): UploadTicket => {
    tickets++;
    const plan = uploadParts(bytes);
    return {
      videoId: id,
      multipart: plan.multipart,
      partBytes: VIDEO_RULES.partBytes,
      parts: plan.parts.map((p) => ({ url: `put://${id}/${p.partNumber}?t=${tickets}`, partNumber: p.partNumber })),
      thumb: { url: `put://${id}/thumb?t=${tickets}`, partNumber: 0 },
    };
  };
  let size = 0;
  const api = {
    async createVideoUpload(i: CreateUploadInput): Promise<VideoResultOf<UploadTicket>> {
      log.push('create');
      size = i.bytes;
      return { ok: true, value: ticketFor('v1', i.bytes) };
    },
    async resumeVideoUpload(id: string): Promise<VideoResultOf<UploadTicket>> {
      log.push('resume');
      return { ok: true, value: ticketFor(id, size) };
    },
    async putUploadPart(target: UploadTarget, body: Blob, onProgress: (n: number) => void, signal: AbortSignal) {
      if (signal.aborted) throw new DOMException('멈춤', 'AbortError');
      if (expire === target.partNumber && target.url.endsWith('t=1')) {
        expire = undefined;
        log.push(`expired ${target.partNumber}`);
        throw new HttpError(403);
      }
      onProgress(Math.floor(body.size / 2));
      if (opts.failPart === target.partNumber && fails > 0) {
        fails--;
        log.push(`fail ${target.partNumber}`);
        throw new TypeError('Failed to fetch');
      }
      onProgress(body.size);
      log.push(`put ${target.partNumber}`);
      stored.set(String(target.partNumber), body);
      return `"etag-${target.partNumber}"`;
    },
    async completeVideoUpload(id: string, parts: { partNumber: number; etag: string }[]): Promise<VideoResultOf<VideoRow>> {
      log.push(`complete ${parts.map((p) => p.partNumber).join(',')}`);
      return { ok: true, value: { id } as VideoRow };
    },
    async cancelVideoUpload(id: string) {
      log.push(`cancel ${id}`);
    },
  };
  return { api, log, stored };
}

const blob = (bytes: number) => new Blob([new Uint8Array(bytes)]);
const noSleep = async () => {};

describe('영상 올리기', () => {
  it('10MB 이하는 한 번에 올리고, 썸네일을 먼저', async () => {
    const { api, log } = fakeServer();
    const progress: number[] = [];
    const up = new VideoUploader(api, { ...input, bytes: 3 * MB }, blob(3 * MB), blob(30_000), {
      onProgress: (s, t) => progress.push(s / t),
      sleep: noSleep,
    });
    const row = await up.run(new AbortController().signal);
    expect(row.id).toBe('v1');
    expect(log).toEqual(['create', 'put 0', 'put 1', 'complete 1']);
    expect(progress.at(-1)).toBe(1);
    // 진행률은 줄지 않음
    for (let i = 1; i < progress.length; i++) expect(progress[i]).toBeGreaterThanOrEqual(progress[i - 1]);
  });

  it('25MB는 8MB 조각 4개로 나눠 올리고, 조각이 원본을 정확히 나눔', async () => {
    const { api, log, stored } = fakeServer();
    const size = 25 * MB + 7;
    const up = new VideoUploader(api, { ...input, bytes: size }, blob(size), blob(10), { sleep: noSleep });
    await up.run(new AbortController().signal);
    expect(log.at(-1)).toBe('complete 1,2,3,4');
    expect([1, 2, 3, 4].reduce((s, n) => s + stored.get(String(n))!.size, 0)).toBe(size);
  });

  it('잠깐 끊기면 그 조각만 다시 보냄', async () => {
    const { api, log } = fakeServer({ failPart: 2, failTimes: 1 });
    const up = new VideoUploader(api, { ...input, bytes: 20 * MB }, blob(20 * MB), blob(10), { sleep: noSleep });
    await up.run(new AbortController().signal);
    expect(log).toEqual(['create', 'put 0', 'put 1', 'fail 2', 'put 2', 'put 3', 'complete 1,2,3']);
  });

  it('계속 끊기면 실패, 다시 시도하면 남은 조각부터 이어 올림', async () => {
    const { api, log } = fakeServer({ failPart: 2, failTimes: 3 });
    const up = new VideoUploader(api, { ...input, bytes: 20 * MB }, blob(20 * MB), blob(10), { sleep: noSleep, tries: 3 });
    const err = await up.run(new AbortController().signal).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(UploadError);
    expect((err as UploadError).retryable).toBe(true);
    expect([...up.done.keys()]).toEqual([1]);
    log.length = 0;
    await up.run(new AbortController().signal);
    // 썸네일과 1번 조각은 다시 보내지 않음
    expect(log).toEqual(['resume', 'put 2', 'put 3', 'complete 1,2,3']);
  });

  it('서명 주소가 만료되면 새로 받아 이어 감', async () => {
    const { api, log } = fakeServer({ expireOnce: 1 });
    const up = new VideoUploader(api, { ...input, bytes: 20 * MB }, blob(20 * MB), blob(10), { sleep: noSleep });
    await up.run(new AbortController().signal);
    expect(log).toEqual(['create', 'put 0', 'expired 1', 'resume', 'put 1', 'put 2', 'put 3', 'complete 1,2,3']);
  });

  it('취소하면 멈추고 서버의 행을 지움', async () => {
    const { api, log } = fakeServer();
    const ctrl = new AbortController();
    const up = new VideoUploader(api, { ...input, bytes: 3 * MB }, blob(3 * MB), blob(10), { sleep: noSleep });
    ctrl.abort();
    const err = await up.run(ctrl.signal).catch((e: unknown) => e);
    expect((err as UploadError).reason).toBe('canceled');
    await up.cancel();
    expect(log).toEqual(['create', 'cancel v1']);
    expect(up.videoId).toBeNull();
  });

  it('서버가 거절하면 (하루 한도) 다시 시도할 수 없는 실패', async () => {
    const { api } = fakeServer();
    api.createVideoUpload = async () => ({ ok: false, reason: 'daily_limit', message: '오늘은 10개까지' });
    const up = new VideoUploader(api, input, blob(10), blob(10), { sleep: noSleep });
    const err = (await up.run(new AbortController().signal).catch((e: unknown) => e)) as UploadError;
    expect(err.reason).toBe('daily_limit');
    expect(err.retryable).toBe(false);
  });
});

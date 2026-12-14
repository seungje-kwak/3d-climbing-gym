// 영상 올리기 (US-009): 서명 주소로 저장소에 바로 올림. 10MB가 넘으면 조각으로 나눠 올리고,
// 끊기면 다시 시도할 때 남은 조각부터 이어 올림. 백엔드(목·Supabase)와 상관없이 같은 흐름
import type { Api, CompletedPart, CreateUploadInput, UploadTicket, VideoFailure, VideoRow } from './types.ts';

type UploadApi = Pick<Api, 'createVideoUpload' | 'resumeVideoUpload' | 'putUploadPart' | 'completeVideoUpload' | 'cancelVideoUpload'>;

export class UploadError extends Error {
  constructor(
    message: string,
    readonly reason: VideoFailure | 'network' | 'canceled',
    /** "다시 시도"로 이어 올릴 수 있는지 */
    readonly retryable: boolean,
  ) {
    super(message);
    this.name = 'UploadError';
  }
}

/** 서명 주소가 거절한 경우 (만료 등): 주소를 새로 받아 다시 */
export class HttpError extends Error {
  constructor(readonly status: number) {
    super(`HTTP ${status}`);
    this.name = 'HttpError';
  }
}

export interface UploaderOptions {
  /** 보낸 바이트 / 전체 바이트 (썸네일 포함) */
  onProgress?: (sent: number, total: number) => void;
  /** 조각 하나를 몇 번까지 다시 보낼지 (끊김 대비) */
  tries?: number;
  sleep?: (ms: number) => Promise<void>;
}

const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError';
const defaultSleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export class VideoUploader {
  videoId: string | null = null;
  /** 다 올린 조각: 조각 번호 → ETag */
  readonly done = new Map<number, string>();
  private thumbDone = false;
  private inFlight = new Map<number, number>();
  private readonly tries: number;
  private readonly sleep: (ms: number) => Promise<void>;

  constructor(
    private readonly api: UploadApi,
    private readonly input: CreateUploadInput,
    private readonly video: Blob,
    private readonly thumb: Blob,
    private readonly opts: UploaderOptions = {},
  ) {
    this.tries = opts.tries ?? 3;
    this.sleep = opts.sleep ?? defaultSleep;
  }

  get total(): number {
    return this.video.size + this.thumb.size;
  }

  private report(ticket: UploadTicket) {
    let sent = this.thumbDone ? this.thumb.size : 0;
    for (const n of this.done.keys()) sent += this.partBlob(ticket, n).size;
    for (const b of this.inFlight.values()) sent += b;
    this.opts.onProgress?.(Math.min(sent, this.total), this.total);
  }

  private partBlob(ticket: UploadTicket, partNumber: number): Blob {
    if (!ticket.multipart) return this.video;
    const start = (partNumber - 1) * ticket.partBytes;
    return this.video.slice(start, Math.min(this.video.size, start + ticket.partBytes));
  }

  private async ticket(): Promise<UploadTicket> {
    const r = this.videoId ? await this.api.resumeVideoUpload(this.videoId) : await this.api.createVideoUpload(this.input);
    if (!r.ok) throw new UploadError(r.message, r.reason, r.reason === 'server');
    this.videoId = r.value.videoId;
    return r.value;
  }

  /** 처음이면 시작하고, 실패한 뒤 다시 부르면 남은 조각부터 이어 올림 */
  async run(signal: AbortSignal): Promise<VideoRow> {
    let ticket = await this.ticket();
    this.report(ticket);

    const send = async (target: () => UploadTicket['thumb'], body: Blob, key: number): Promise<string> => {
      for (let attempt = 1; ; attempt++) {
        try {
          const etag = await this.api.putUploadPart(
            target(),
            body,
            (b) => {
              this.inFlight.set(key, b);
              this.report(ticket);
            },
            signal,
          );
          return etag;
        } catch (e) {
          this.inFlight.delete(key);
          if (isAbort(e) || signal.aborted) throw new UploadError('올리기를 멈췄어요', 'canceled', false);
          if (attempt >= this.tries) throw new UploadError('연결이 끊겼어요. 다시 시도하면 남은 부분부터 이어 올려요', 'network', true);
          // 서명 주소가 만료됐으면 새로 받음
          if (e instanceof HttpError && (e.status === 403 || e.status === 400)) ticket = await this.ticket();
          await this.sleep(1000 * 2 ** (attempt - 1));
        } finally {
          this.inFlight.delete(key);
        }
      }
    };

    if (!this.thumbDone) {
      await send(() => ticket.thumb, this.thumb, 0);
      this.thumbDone = true;
      this.report(ticket);
    }
    for (const part of ticket.parts) {
      if (this.done.has(part.partNumber)) continue;
      const n = part.partNumber;
      const etag = await send(() => ticket.parts.find((p) => p.partNumber === n)!, this.partBlob(ticket, n), n);
      this.done.set(n, etag);
      this.report(ticket);
    }

    const parts: CompletedPart[] = [...this.done]
      .map(([partNumber, etag]) => ({ partNumber, etag }))
      .sort((a, b) => a.partNumber - b.partNumber);
    const r = await this.api.completeVideoUpload(this.videoId!, parts);
    if (!r.ok) throw new UploadError(r.message, r.reason, r.reason === 'server');
    return r.value;
  }

  /** 그만두기: 서버의 영상 행과 올라간 조각을 지움 */
  async cancel(): Promise<void> {
    if (this.videoId) await this.api.cancelVideoUpload(this.videoId);
    this.videoId = null;
    this.done.clear();
    this.thumbDone = false;
  }
}

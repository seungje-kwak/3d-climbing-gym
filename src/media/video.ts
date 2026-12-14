// 브라우저에서 영상 줄이기와 썸네일 (US-009). 영상 올리기 화면에서만 불러옴 (mediabunny는 이 묶음에만)
//  - 줄이기: WebCodecs로 H.264 MP4, 긴 변 1280px, 2Mbps (2분이면 30MB 안에 들도록 낮춤)
//  - 소리: AAC → 안 되면 Opus → 둘 다 안 되면 소리 없이
//  - WebCodecs가 없거나 원본을 풀 수 없으면 원본이 30MB 이하일 때만 그대로 올림
import {
  ALL_FORMATS,
  BlobSource,
  BufferTarget,
  Conversion,
  ConversionCanceledError,
  Input,
  Mp4OutputFormat,
  Output,
  Quality,
  canEncodeAudio,
  canEncodeVideo,
  type AudioCodec,
} from 'mediabunny';
import { VIDEO_RULES, compressionPlan, thumbSize, type CompressionPlan } from '../domain/video.ts';

export interface VideoProbe {
  durationSec: number;
  /** 화면에 보이는 방향의 가로·세로 (회전 반영) */
  width: number;
  height: number;
  /** 이 브라우저가 영상 트랙을 풀 수 있는지 (WebCodecs) */
  decodable: boolean;
  hasAudio: boolean;
}

export class MediaError extends Error {
  constructor(
    message: string,
    readonly kind: 'unreadable' | 'canceled' | 'failed',
  ) {
    super(message);
    this.name = 'MediaError';
  }
}

const hasWebCodecs = () => typeof VideoEncoder !== 'undefined' && typeof VideoDecoder !== 'undefined';

/** 영상 요소로 길이·크기 읽기 (mediabunny가 못 읽는 형식일 때) */
function probeWithElement(file: Blob): Promise<VideoProbe> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    const done = () => {
      URL.revokeObjectURL(url);
      v.removeAttribute('src');
      v.load();
    };
    v.onloadedmetadata = () => {
      const r = { durationSec: v.duration, width: v.videoWidth, height: v.videoHeight, decodable: false, hasAudio: true };
      done();
      if (!Number.isFinite(r.durationSec) || !r.width) reject(new MediaError('영상 정보를 읽을 수 없어요', 'unreadable'));
      else resolve(r);
    };
    v.onerror = () => {
      done();
      reject(new MediaError('이 브라우저에서 열 수 없는 영상이에요', 'unreadable'));
    };
    v.src = url;
  });
}

/** 길이·크기·풀 수 있는지 */
export async function probeVideo(file: Blob): Promise<VideoProbe> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    if (!(await input.canRead())) return await probeWithElement(file);
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new MediaError('영상 트랙이 없는 파일이에요', 'unreadable');
    const [durationSec, decodable, audio] = await Promise.all([
      input.computeDuration(),
      hasWebCodecs() ? track.canDecode() : Promise.resolve(false),
      input.getPrimaryAudioTrack(),
    ]);
    return { durationSec, width: track.displayWidth, height: track.displayHeight, decodable, hasAudio: !!audio };
  } catch (e) {
    if (e instanceof MediaError) throw e;
    return probeWithElement(file);
  } finally {
    input.dispose();
  }
}

/** 이 브라우저에서 줄일 수 있는지 (WebCodecs + H.264 인코더) */
export async function canCompress(probe: VideoProbe): Promise<boolean> {
  if (!hasWebCodecs() || !probe.decodable) return false;
  const plan = compressionPlan(probe);
  return canEncodeVideo('avc', { width: plan.width, height: plan.height, quality: new Quality({ bitrate: plan.videoBitrate }) }).catch(
    () => false,
  );
}

async function audioCodec(bitrate: number): Promise<AudioCodec | null> {
  const opts = { numberOfChannels: 2, sampleRate: 48000, quality: new Quality({ bitrate }) };
  for (const codec of ['aac', 'opus'] as const) if (await canEncodeAudio(codec, opts).catch(() => false)) return codec;
  return null;
}

export interface Compressed {
  blob: Blob;
  plan: CompressionPlan;
  /** 소리를 뺐는지 (브라우저가 소리를 만들 수 없을 때) */
  audioDropped: boolean;
}

/** 줄이기. onProgress는 0~1. signal로 멈춤 */
export async function compressVideo(
  file: Blob,
  probe: VideoProbe,
  opts: { onProgress?: (p: number) => void; signal?: AbortSignal } = {},
): Promise<Compressed> {
  const plan = compressionPlan(probe);
  // 원본이 이미 가벼우면 그보다 높게 잡지 않음 (줄였는데 커지지 않게)
  const sourceBps = (file.size * 8) / Math.max(probe.durationSec, 1);
  const videoBitrate = Math.round(Math.max(300_000, Math.min(plan.videoBitrate, sourceBps * 0.9)));
  const codec = probe.hasAudio ? await audioCodec(plan.audioBitrate) : null;

  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  try {
    const conversion = await Conversion.init({
      input,
      output,
      tracks: 'primary',
      showWarnings: false,
      video: {
        codec: 'avc',
        width: plan.width,
        height: plan.height,
        fit: 'contain',
        quality: new Quality({ bitrate: videoBitrate }),
        forceTranscode: true,
      },
      audio: codec
        ? { codec, numberOfChannels: 2, sampleRate: 48000, quality: new Quality({ bitrate: plan.audioBitrate }) }
        : { discard: true },
    });
    if (!conversion.isValid) throw new MediaError('이 브라우저에서 줄일 수 없는 영상이에요', 'unreadable');
    const audioDropped = probe.hasAudio && (!codec || conversion.discardedTracks.some((d) => d.track.type === 'audio'));
    conversion.onProgress = (p) => opts.onProgress?.(Math.min(1, p));
    const onAbort = () => void conversion.cancel();
    opts.signal?.addEventListener('abort', onAbort, { once: true });
    try {
      await conversion.execute();
    } finally {
      opts.signal?.removeEventListener('abort', onAbort);
    }
    const buffer = output.target.buffer;
    if (!buffer) throw new MediaError('줄인 영상이 비었어요', 'failed');
    return { blob: new Blob([buffer], { type: 'video/mp4' }), plan: { ...plan, videoBitrate }, audioDropped };
  } catch (e) {
    if (e instanceof ConversionCanceledError || opts.signal?.aborted) throw new MediaError('줄이기를 멈췄어요', 'canceled');
    if (e instanceof MediaError) throw e;
    throw new MediaError('영상을 줄이다 문제가 생겼어요', 'failed');
  } finally {
    input.dispose();
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((r) => canvas.toBlob(r, type, quality));
}

/** 캔버스 → WebP (안 되면 JPEG), 1MB 이하 */
export async function canvasToThumb(canvas: HTMLCanvasElement): Promise<Blob> {
  for (const q of [0.8, 0.6, 0.4]) {
    let blob = await toBlob(canvas, 'image/webp', q);
    if (!blob || blob.type !== 'image/webp') blob = await toBlob(canvas, 'image/jpeg', q);
    if (blob && blob.size <= VIDEO_RULES.thumbMaxBytes) return blob;
  }
  throw new MediaError('썸네일을 만들지 못했어요', 'failed');
}

/** 영상 요소의 지금 화면을 썸네일로 (긴 변 480px) */
export async function thumbFromElement(video: HTMLVideoElement): Promise<Blob> {
  const size = thumbSize(video.videoWidth, video.videoHeight);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new MediaError('썸네일을 만들지 못했어요', 'failed');
  ctx.drawImage(video, 0, 0, size.width, size.height);
  return canvasToThumb(canvas);
}

/** 화면을 그릴 수 없는 영상(브라우저가 재생 못 하는 형식)의 대신 썸네일 */
export async function placeholderThumb(width = 480, height = 270): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = '#1f2933';
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = '#ffffff';
  const r = Math.min(width, height) / 6;
  ctx.beginPath();
  ctx.moveTo(width / 2 - r * 0.6, height / 2 - r);
  ctx.lineTo(width / 2 + r, height / 2);
  ctx.lineTo(width / 2 - r * 0.6, height / 2 + r);
  ctx.closePath();
  ctx.fill();
  return canvasToThumb(canvas);
}

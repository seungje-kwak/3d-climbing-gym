// ⚠ src/domain/video.ts 복사본. 고칠 때는 원본을 고치고 여기에 그대로 옮길 것 (supabase/tests/shared-rules.test.ts가 확인)
// 영상 올리기 규칙 (PRD US-009·010, 7.4절). 서버 함수(supabase/functions/_shared/video.ts)도 같은 규칙을 씀
// 다른 모듈을 불러오지 않음: 서버 함수 쪽 복사본과 글자 그대로 같아야 함 (supabase/tests/shared-rules.test.ts)

const MB = 1024 * 1024;

export const VIDEO_RULES = {
  /** 길이 2분까지 (재생 정보의 반올림 오차 0.5초는 봐 줌) */
  maxDurationSec: 120,
  durationToleranceSec: 0.5,
  /** 줄인 결과(또는 그대로 올리는 원본) 30MB 이하 */
  maxBytes: 30 * MB,
  /** 720p: 긴 변 1280px */
  longSide: 1280,
  videoBitrate: 2_000_000,
  audioBitrate: 96_000,
  /** 썸네일: 긴 변 480px, 기본 1초 장면 */
  thumbLongSide: 480,
  thumbDefaultSec: 1,
  thumbMaxBytes: 1 * MB,
  /** 10MB가 넘으면 나눠 올림. 조각 크기 8MB (저장소의 최소 조각 5MB보다 크게) */
  multipartOverBytes: 10 * MB,
  partBytes: 8 * MB,
  /** 사용자당 하루(한국 시간) 직접 올린 영상 수 */
  dailyLimit: 10,
  descriptionMax: 300,
  /** 서명 주소 유효 시간 */
  signedUrlSec: 600,
} as const;

export const VIDEO_EXTENSIONS = ['mp4', 'mov', 'webm'] as const;
export const VIDEO_MIME_TYPES = ['video/mp4', 'video/quicktime', 'video/webm'] as const;
/** <input accept> 값 */
export const VIDEO_ACCEPT = [...VIDEO_MIME_TYPES, ...VIDEO_EXTENSIONS.map((e) => `.${e}`)].join(',');

export type VideoResult = 'send' | 'attempt';
export type VideoVisibility = 'public' | 'private';

export const RESULT_LABEL: Record<VideoResult, string> = { send: '완등', attempt: '시도·부분 베타' };
export const VISIBILITY_LABEL: Record<VideoVisibility, string> = { public: '전체 공개', private: '나만 보기' };

/** 파일 종류 검사: mp4·mov·webm만. 문제가 있으면 문장, 없으면 null */
export function videoFileError(file: { name: string; type: string; size: number }): string | null {
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  const typeOk = (VIDEO_MIME_TYPES as readonly string[]).includes(file.type);
  const extOk = (VIDEO_EXTENSIONS as readonly string[]).includes(ext);
  if (!typeOk && !extOk) return 'mp4·mov·webm 영상만 올릴 수 있어요';
  if (file.size <= 0) return '빈 파일이에요';
  return null;
}

/** 길이 검사: 2분 이하 */
export function durationError(sec: number): string | null {
  if (!Number.isFinite(sec) || sec <= 0) return '영상 길이를 읽을 수 없어요';
  if (sec > VIDEO_RULES.maxDurationSec + VIDEO_RULES.durationToleranceSec) {
    return `영상은 2분까지 올릴 수 있어요 (이 영상은 ${formatDuration(sec * 1000)}). 필요한 부분만 잘라서 올려 주세요`;
  }
  return null;
}

/** 결과 크기 검사: 30MB 이하 */
export function sizeError(bytes: number): string | null {
  if (bytes > VIDEO_RULES.maxBytes) return `영상이 ${formatBytes(bytes)}예요. 30MB까지 올릴 수 있어요`;
  return null;
}

/** 긴 변을 longSide 이하로 줄인 크기. 키우지는 않고, 가로세로는 짝수 (H.264 요구) */
export function targetSize(width: number, height: number, longSide: number = VIDEO_RULES.longSide): { width: number; height: number } {
  const scale = Math.min(1, longSide / Math.max(width, height));
  const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
  return { width: even(width), height: even(height) };
}

/** 길이에 맞춘 영상 비트레이트: 기본 2Mbps, 2분짜리도 30MB 안에 들도록 (여유 5%) */
export function videoBitrateFor(durationSec: number): number {
  const budget = (VIDEO_RULES.maxBytes * 0.95 * 8) / Math.max(durationSec, 1) - VIDEO_RULES.audioBitrate;
  return Math.max(500_000, Math.min(VIDEO_RULES.videoBitrate, Math.floor(budget / 1000) * 1000));
}

/** 예상 크기 (바이트): (영상 + 소리) × 길이 + 묶음 정보 3% */
export function estimateBytes(
  durationSec: number,
  videoBitrate = videoBitrateFor(durationSec),
  audioBitrate: number = VIDEO_RULES.audioBitrate,
): number {
  return Math.round(((videoBitrate + audioBitrate) / 8) * durationSec * 1.03);
}

export interface CompressionPlan {
  width: number;
  height: number;
  videoBitrate: number;
  audioBitrate: number;
  estimatedBytes: number;
}

/** 줄이기 설정 (화면에 보이는 방향의 가로·세로 기준) */
export function compressionPlan(meta: { width: number; height: number; durationSec: number }): CompressionPlan {
  const size = targetSize(meta.width, meta.height);
  const videoBitrate = videoBitrateFor(meta.durationSec);
  return { ...size, videoBitrate, audioBitrate: VIDEO_RULES.audioBitrate, estimatedBytes: estimateBytes(meta.durationSec, videoBitrate) };
}

/**
 * WebCodecs로 줄일 수 없을 때: 원본이 30MB 이하면 그대로 올리고, 넘으면 막음 (US-009)
 * 'upload-original' | 'blocked'
 */
export function fallbackDecision(originalBytes: number): 'upload-original' | 'blocked' {
  return originalBytes <= VIDEO_RULES.maxBytes ? 'upload-original' : 'blocked';
}

export interface UploadPart {
  partNumber: number;
  start: number;
  end: number;
}

/** 올리기 계획: 10MB 이하면 한 번에, 넘으면 8MB 조각 (마지막 조각은 남은 만큼) */
export function uploadParts(bytes: number): { multipart: boolean; parts: UploadPart[] } {
  if (bytes <= VIDEO_RULES.multipartOverBytes) return { multipart: false, parts: [{ partNumber: 1, start: 0, end: bytes }] };
  const parts: UploadPart[] = [];
  for (let start = 0, n = 1; start < bytes; start += VIDEO_RULES.partBytes, n++) {
    parts.push({ partNumber: n, start, end: Math.min(bytes, start + VIDEO_RULES.partBytes) });
  }
  return { multipart: true, parts };
}

/** 한국 시간 날짜 (YYYY-MM-DD) */
export function kstDay(iso: string | number | Date): string {
  const t = new Date(iso).getTime() + 9 * 3600_000;
  return new Date(t).toISOString().slice(0, 10);
}

/** 오늘(한국 시간) 더 올릴 수 있는 개수 */
export function uploadsLeftToday(uploadedAt: readonly string[], now: number | Date = Date.now()): number {
  const today = kstDay(now);
  const used = uploadedAt.filter((t) => kstDay(t) === today).length;
  return Math.max(0, VIDEO_RULES.dailyLimit - used);
}

/** 촬영일 검사: 미래 불가 */
export function shotDateError(ymd: string | null | undefined, todayYmd: string): string | null {
  if (!ymd) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(ymd)) return '날짜 형식이 아니에요';
  if (ymd > todayYmd) return '촬영일은 오늘보다 뒤일 수 없어요';
  return null;
}

export function descriptionError(text: string): string | null {
  if ([...text].length > VIDEO_RULES.descriptionMax) return `설명은 ${VIDEO_RULES.descriptionMax}자까지예요`;
  return null;
}

/** 썸네일 크기: 긴 변 480px */
export function thumbSize(width: number, height: number): { width: number; height: number } {
  const scale = Math.min(1, VIDEO_RULES.thumbLongSide / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/** 기본 썸네일 시점: 1초 (영상이 그보다 짧으면 가운데) */
export function defaultThumbSec(durationSec: number): number {
  return durationSec > VIDEO_RULES.thumbDefaultSec * 2 ? VIDEO_RULES.thumbDefaultSec : Math.max(0, durationSec / 2);
}

/** 기본 정렬 (US-011): 완등 영상 먼저, 그 안에서 좋아요 많은 순, 같으면 최근 순 */
export function sortVideos<T extends { result: VideoResult; likeCount: number; createdAt: string }>(videos: readonly T[]): T[] {
  return [...videos].sort(
    (a, b) =>
      Number(b.result === 'send') - Number(a.result === 'send') || b.likeCount - a.likeCount || b.createdAt.localeCompare(a.createdAt),
  );
}

/** 0:32, 1:05 */
export function formatDuration(ms: number): string {
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

/** 850KB, 12.4MB */
export function formatBytes(bytes: number): string {
  if (bytes < MB) return `${Math.max(1, Math.round(bytes / 1024))}KB`;
  return `${(bytes / MB).toFixed(bytes < 10 * MB ? 1 : 0)}MB`;
}

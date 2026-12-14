import { describe, expect, it } from 'vitest';
import {
  VIDEO_RULES,
  compressionPlan,
  defaultThumbSec,
  descriptionError,
  durationError,
  estimateBytes,
  fallbackDecision,
  formatBytes,
  formatDuration,
  kstDay,
  shotDateError,
  sizeError,
  sortVideos,
  targetSize,
  thumbSize,
  uploadParts,
  uploadsLeftToday,
  videoBitrateFor,
  videoFileError,
} from './video.ts';
import { parseInstagramUrl } from './instagram.ts';

const MB = 1024 * 1024;

describe('파일 검사', () => {
  it('mp4·mov·webm만 받는다 (확장자나 형식 중 하나로)', () => {
    expect(videoFileError({ name: 'a.mp4', type: 'video/mp4', size: 10 })).toBeNull();
    expect(videoFileError({ name: 'IMG_0001.MOV', type: '', size: 10 })).toBeNull();
    expect(videoFileError({ name: 'clip', type: 'video/webm', size: 10 })).toBeNull();
    expect(videoFileError({ name: 'a.avi', type: 'video/x-msvideo', size: 10 })).toMatch(/mp4·mov·webm/);
    expect(videoFileError({ name: 'photo.jpg', type: 'image/jpeg', size: 10 })).toMatch(/mp4·mov·webm/);
    expect(videoFileError({ name: 'a.mp4', type: 'video/mp4', size: 0 })).toMatch(/빈 파일/);
  });

  it('길이는 2분까지 (0.5초 오차는 봐 줌)', () => {
    expect(durationError(30)).toBeNull();
    expect(durationError(120)).toBeNull();
    expect(durationError(120.4)).toBeNull();
    expect(durationError(121)).toMatch(/2분까지.*2:01/);
    expect(durationError(Number.NaN)).toMatch(/읽을 수 없어요/);
    expect(durationError(0)).toMatch(/읽을 수 없어요/);
  });

  it('크기는 30MB까지', () => {
    expect(sizeError(30 * MB)).toBeNull();
    expect(sizeError(30 * MB + 1)).toMatch(/30MB까지/);
  });
});

describe('줄이기 설정', () => {
  it('긴 변을 1280px로, 비율 유지, 짝수, 키우지 않음', () => {
    expect(targetSize(1920, 1080)).toEqual({ width: 1280, height: 720 });
    expect(targetSize(1080, 1920)).toEqual({ width: 720, height: 1280 });
    expect(targetSize(3840, 2160)).toEqual({ width: 1280, height: 720 });
    expect(targetSize(640, 360)).toEqual({ width: 640, height: 360 });
    // 홀수가 나오면 짝수로
    const s = targetSize(1919, 1079);
    expect(s.width % 2).toBe(0);
    expect(s.height % 2).toBe(0);
    expect(targetSize(1440, 1080)).toEqual({ width: 1280, height: 960 });
  });

  it('짧은 영상은 2Mbps, 2분짜리도 30MB 안에 든다', () => {
    expect(videoBitrateFor(30)).toBe(2_000_000);
    expect(videoBitrateFor(120)).toBeLessThan(2_000_000);
    for (const sec of [1, 10, 30, 60, 90, 119, 120]) {
      expect(estimateBytes(sec)).toBeLessThanOrEqual(VIDEO_RULES.maxBytes);
    }
    // 30초 ≈ 8MB (PRD 7.4절)
    expect(estimateBytes(30) / MB).toBeGreaterThan(7);
    expect(estimateBytes(30) / MB).toBeLessThan(8.5);
  });

  it('설정 묶음', () => {
    const plan = compressionPlan({ width: 1920, height: 1080, durationSec: 45 });
    expect(plan).toMatchObject({ width: 1280, height: 720, videoBitrate: 2_000_000, audioBitrate: 96_000 });
    expect(plan.estimatedBytes).toBe(estimateBytes(45));
  });

  it('WebCodecs가 없으면 30MB 이하 원본만 그대로', () => {
    expect(fallbackDecision(29 * MB)).toBe('upload-original');
    expect(fallbackDecision(30 * MB)).toBe('upload-original');
    expect(fallbackDecision(31 * MB)).toBe('blocked');
  });
});

describe('올리기 계획', () => {
  it('10MB 이하는 한 번에', () => {
    expect(uploadParts(3 * MB)).toEqual({ multipart: false, parts: [{ partNumber: 1, start: 0, end: 3 * MB }] });
    expect(uploadParts(10 * MB).multipart).toBe(false);
  });

  it('넘으면 8MB 조각, 빈틈·겹침 없이', () => {
    const bytes = 25 * MB + 123;
    const { multipart, parts } = uploadParts(bytes);
    expect(multipart).toBe(true);
    expect(parts.map((p) => p.partNumber)).toEqual([1, 2, 3, 4]);
    expect(parts[0]).toEqual({ partNumber: 1, start: 0, end: 8 * MB });
    for (let i = 1; i < parts.length; i++) expect(parts[i].start).toBe(parts[i - 1].end);
    expect(parts.at(-1)!.end).toBe(bytes);
    // 마지막 조각 말고는 모두 저장소 최소 조각(5MB) 이상
    for (const p of parts.slice(0, -1)) expect(p.end - p.start).toBeGreaterThanOrEqual(5 * MB);
  });
});

describe('하루 한도', () => {
  it('한국 시간 날짜 기준으로 센다', () => {
    expect(kstDay('2026-12-14T14:59:59Z')).toBe('2026-12-14');
    expect(kstDay('2026-12-14T15:00:00Z')).toBe('2026-12-15');
    const now = Date.parse('2026-12-14T03:00:00Z'); // 한국 12:00
    const today = Array.from({ length: 4 }, (_, i) => `2026-12-14T0${i}:00:00Z`);
    const yesterday = ['2026-12-13T14:00:00Z']; // 한국 23:00 전날
    expect(uploadsLeftToday([...today, ...yesterday], now)).toBe(6);
    expect(uploadsLeftToday(Array(12).fill('2026-12-14T01:00:00Z'), now)).toBe(0);
  });
});

describe('정보 입력', () => {
  it('촬영일은 미래 불가', () => {
    expect(shotDateError('2026-12-14', '2026-12-14')).toBeNull();
    expect(shotDateError(null, '2026-12-14')).toBeNull();
    expect(shotDateError('2026-12-15', '2026-12-14')).toMatch(/오늘보다 뒤/);
    expect(shotDateError('12/14', '2026-12-14')).toMatch(/형식/);
  });

  it('설명은 300자까지 (한글도 한 글자)', () => {
    expect(descriptionError('가'.repeat(300))).toBeNull();
    expect(descriptionError('가'.repeat(301))).toMatch(/300자/);
  });
});

describe('썸네일', () => {
  it('긴 변 480px, 기본 1초 (짧으면 가운데)', () => {
    expect(thumbSize(1280, 720)).toEqual({ width: 480, height: 270 });
    expect(thumbSize(720, 1280)).toEqual({ width: 270, height: 480 });
    expect(thumbSize(320, 240)).toEqual({ width: 320, height: 240 });
    expect(defaultThumbSec(30)).toBe(1);
    expect(defaultThumbSec(1.5)).toBe(0.75);
  });
});

describe('영상 정렬과 표시', () => {
  it('완등 먼저, 그 안에서 좋아요 순, 같으면 최근', () => {
    const v = (id: string, result: 'send' | 'attempt', likeCount: number, createdAt: string) => ({ id, result, likeCount, createdAt });
    const sorted = sortVideos([
      v('a', 'attempt', 50, '2026-12-01'),
      v('b', 'send', 2, '2026-12-01'),
      v('c', 'send', 9, '2026-12-01'),
      v('d', 'send', 2, '2026-12-05'),
    ]);
    expect(sorted.map((x) => x.id)).toEqual(['c', 'd', 'b', 'a']);
  });

  it('길이·크기 글자', () => {
    expect(formatDuration(32_400)).toBe('0:32');
    expect(formatDuration(65_000)).toBe('1:05');
    expect(formatDuration(120_000)).toBe('2:00');
    expect(formatBytes(850 * 1024)).toBe('850KB');
    expect(formatBytes(8.25 * MB)).toBe('8.3MB');
    expect(formatBytes(24 * MB)).toBe('24MB');
  });
});

describe('인스타그램 링크', () => {
  it('릴스·게시물 주소에서 코드만 뽑는다', () => {
    expect(parseInstagramUrl('https://www.instagram.com/reel/C9xYz_12-ab/?igsh=MWQ1ZGUxMzBkMA==')).toEqual({
      kind: 'reel',
      code: 'C9xYz_12-ab',
      url: 'https://www.instagram.com/reel/C9xYz_12-ab/',
    });
    expect(parseInstagramUrl('instagram.com/p/DAbc123xyz')?.url).toBe('https://www.instagram.com/p/DAbc123xyz/');
    expect(parseInstagramUrl('  http://m.instagram.com/reel/AbCdE12345/#comments ')?.code).toBe('AbCdE12345');
  });

  it('그 밖은 받지 않는다', () => {
    for (const bad of [
      '',
      'hello',
      'https://www.instagram.com/someuser/',
      'https://www.instagram.com/stories/someuser/123/',
      'https://www.instagram.com/reel/',
      'https://www.instagram.com/reel/abc/',
      'https://www.instagram.com/tv/AbCdE12345/',
      'https://instagram.com.evil.example/reel/AbCdE12345/',
      'https://evil.example/instagram.com/reel/AbCdE12345/',
      'https://user:pw@www.instagram.com/reel/AbCdE12345/',
      'https://www.instagram.com/reel/AbCdE12345/extra',
      'javascript:alert(1)//instagram.com/reel/AbCdE12345/',
      'ftp://www.instagram.com/reel/AbCdE12345/',
    ]) {
      expect(parseInstagramUrl(bad), bad).toBeNull();
    }
  });
});

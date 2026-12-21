// 세팅 사진 준비 (PRD US-019): 긴 변 2048px로 줄여 WebP로 다시 저장. 캔버스로 다시 그리므로 EXIF(촬영 위치·기기)는 남지 않음.
// 홀드 찾기에는 긴 변 1280px 픽셀(RasterImage)을 씀
import type { RasterImage } from '../domain/holdMeasure.ts';
import { PHOTO_SET_RULES } from '../domain/photoSet.ts';

type Source = ImageBitmap | HTMLImageElement;

const sizeOf = (s: Source) => ('naturalWidth' in s ? { w: s.naturalWidth, h: s.naturalHeight } : { w: s.width, h: s.height });

/** 사진 읽기: 휴대폰 사진의 회전(EXIF 방향)을 반영해서 */
async function decode(blob: Blob): Promise<Source> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(blob, { imageOrientation: 'from-image' });
    } catch {
      /* 아래 img로 */
    }
  }
  const url = URL.createObjectURL(blob);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function draw(src: Source, width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const g = canvas.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(src, 0, 0, width, height);
  return canvas;
}

const toBlob = (canvas: HTMLCanvasElement, type: string, quality: number) =>
  new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('사진을 저장하지 못했어요'))), type, quality),
  );

/** 캔버스 → WebP (못 만드는 브라우저는 JPEG) */
export async function canvasToPhoto(canvas: HTMLCanvasElement): Promise<Blob> {
  const webp = await toBlob(canvas, 'image/webp', 0.86);
  return webp.type === 'image/webp' ? webp : toBlob(canvas, 'image/jpeg', 0.88);
}

/** 고른 사진 → 긴 변 2048px WebP (메타데이터 없음) */
export async function preparePhoto(file: Blob): Promise<{ blob: Blob; width: number; height: number }> {
  const src = await decode(file);
  try {
    const { w, h } = sizeOf(src);
    if (!w || !h) throw new Error('사진을 읽지 못했어요');
    const k = Math.min(1, PHOTO_SET_RULES.photoLongSide / Math.max(w, h));
    const width = Math.round(w * k);
    const height = Math.round(h * k);
    const blob = await canvasToPhoto(draw(src, width, height));
    return { blob, width, height };
  } finally {
    if ('close' in src) src.close();
  }
}

/** 홀드 찾기용 픽셀: 긴 변 maxLong px. scale = 픽셀 크기 / 사진 크기 */
export async function rasterOf(blob: Blob, maxLong: number = PHOTO_SET_RULES.detectLongSide): Promise<{ img: RasterImage; scale: number }> {
  const src = await decode(blob);
  try {
    const { w, h } = sizeOf(src);
    const scale = Math.min(1, maxLong / Math.max(w, h));
    const width = Math.round(w * scale);
    const height = Math.round(h * scale);
    const g = draw(src, width, height).getContext('2d')!;
    const data = g.getImageData(0, 0, width, height).data;
    return { img: { data, width, height }, scale };
  } finally {
    if ('close' in src) src.close();
  }
}

/** 픽셀 → 캔버스 (시연용 합성 사진) */
export function rasterToCanvas(img: RasterImage): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = img.width;
  canvas.height = img.height;
  const g = canvas.getContext('2d')!;
  const data = new ImageData(img.width, img.height);
  data.data.set(img.data);
  g.putImageData(data, 0, 0);
  return canvas;
}

// 홀드 찾기 실행 (PRD US-020): 사진마다 긴 변 1280px로 줄여 인식 모델(있으면) 또는 색 대체 검출기로 찾고,
// 위치·크기·색·종류를 잰 뒤 여러 사진을 합침. 화면이 멈추지 않게 단계 사이에 한 번씩 쉼
import type { WallSection } from '../../domain/geometry.ts';
import { detectAround, detectByColor, facetMapFor, pxPerCm, scaleCamera } from '../../domain/holdDetect.ts';
import type { Detection, RasterImage } from '../../domain/holdMeasure.ts';
import type { PhotoCamera } from '../../domain/photoAlign.ts';
import {
  holdsFromDetections,
  mergeDraftHolds,
  type DraftDetection,
  type DraftHold,
  type PhotoContext,
  type SetDraft,
} from '../../domain/setDraft.ts';
import type { Vec2 } from '../../domain/vec.ts';
import { blobStore } from '../../api/blobStore.ts';
import { loadHoldModel } from '../../media/holdModel.ts';
import { rasterOf } from '../../media/photoPrep.ts';

const rest = () => new Promise((r) => setTimeout(r, 0));

/** 사진 한 장의 찾기용 픽셀과 면 지도 (다시 찾기·홀드 추가에 다시 씀) */
export interface PhotoPixels {
  img: RasterImage;
  scale: number;
  camera: PhotoCamera;
  map: Uint8Array;
  ppc: number;
}

const cache = new Map<string, PhotoPixels>();

export async function photoPixels(photo: SetDraft['photos'][number], section: WallSection): Promise<PhotoPixels> {
  const key = `${photo.blobKey}|${JSON.stringify(photo.camera)}`;
  const hit = cache.get(key);
  if (hit) return hit;
  const blob = await blobStore.get(photo.blobKey);
  if (!blob) throw new Error('사진을 찾지 못했어요. 사진 단계에서 다시 올려 주세요');
  const { img, scale } = await rasterOf(blob);
  const camera = scaleCamera(photo.camera!, scale);
  const map = facetMapFor(camera, section.facets, img.width, img.height);
  const px = { img, scale, camera, map, ppc: pxPerCm(camera, section.facets) };
  cache.clear();
  cache.set(key, px);
  return px;
}

export const photoContext = (photo: SetDraft['photos'][number], section: WallSection, px: PhotoPixels): PhotoContext => ({
  photoId: photo.id,
  camera: photo.camera!,
  facets: section.facets,
  img: px.img,
  scale: px.scale,
});

export interface DetectResult {
  holds: DraftHold[];
  detections: DraftDetection[];
  detector: 'model' | 'color';
}

export async function runDetection(
  draft: SetDraft,
  section: WallSection,
  onProgress: (ratio: number, label: string) => void,
): Promise<DetectResult> {
  onProgress(0.02, '준비하는 중');
  const model = await loadHoldModel((r) => onProgress(0.02 + r * 0.1, '인식 모델 받는 중'));
  const detections: DraftDetection[] = [];
  const holds: DraftHold[] = [];
  const n = draft.photos.length;
  for (let i = 0; i < n; i++) {
    const photo = draft.photos[i];
    const base = 0.12 + (i / n) * 0.84;
    const step = 0.84 / n;
    onProgress(base, `사진 ${i + 1}/${n} 읽는 중`);
    await rest();
    // 모델·색 찾기 모두 1280px 픽셀에서. 윤곽은 사진(2048px) 좌표로 바꿔 저장
    const px = await photoPixels(photo, section);
    onProgress(base + step * 0.25, `사진 ${i + 1}/${n} 홀드 찾는 중`);
    await rest();
    const found: Detection[] = model ? await model.detect(px.img) : detectByColor(px.img, px.map, section.facets.length, px.ppc);
    const inPhoto = found.map((d) => ({ ...d, polygon: d.polygon.map(([x, y]) => [x / px.scale, y / px.scale] as Vec2) }));
    onProgress(base + step * 0.7, `사진 ${i + 1}/${n} 크기·색 재는 중`);
    await rest();
    holds.push(...holdsFromDetections(photoContext(photo, section, px), inPhoto, detections.length));
    detections.push(...inPhoto.map((d) => ({ ...d, photoId: photo.id })));
  }
  onProgress(0.98, '여러 사진 합치는 중');
  await rest();
  const merged = mergeDraftHolds(holds);
  onProgress(1, '다 찾았어요');
  return { holds: merged, detections, detector: model ? 'model' : 'color' };
}

/** "홀드 추가": 누른 자리 둘레를 다시 찾음 (사진 좌표). 못 찾으면 null */
export function findAround(px: PhotoPixels, nFacets: number, point: Vec2, radiusPx: number): Detection | null {
  const d = detectAround(px.img, px.map, nFacets, px.ppc, [point[0] * px.scale, point[1] * px.scale], radiusPx * px.scale);
  return d && { ...d, polygon: d.polygon.map(([x, y]) => [x / px.scale, y / px.scale] as Vec2) };
}

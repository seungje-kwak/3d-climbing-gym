// 홀드 인식 모델 (PRD US-018·020): ONNX Runtime Web으로 브라우저에서 돌림 (WebGPU, 없으면 WASM).
//  - VITE_HOLD_MODEL_URL(학습한 YOLO 분할 모델 .onnx, 15MB 이하)이 있을 때만 씀. 없으면 화면이 색으로 찾는 대체 검출기를 씀
//  - VITE_HOLD_MODEL_SIZE: 모델 입력 한 변 (기본 1024, ml/scripts/export_onnx.py의 --imgsz와 같게)
//  - ONNX Runtime은 앱 묶음에 넣지 않고 VITE_ORT_URL(기본: jsDelivr의 onnxruntime-web)에서 필요할 때만 받음
//  - 모델 파일은 Cache API에 저장해서 두 번째부터는 내려받지 않음 (주소가 바뀌면 새로 받음)
import type { Detection, RasterImage } from '../domain/holdMeasure.ts';
import { DEFAULT_MODEL_SIZE, detectWithSession, type OrtModule, type OrtSession } from './holdModelRun.ts';

const MODEL_URL = (import.meta.env.VITE_HOLD_MODEL_URL as string | undefined) || '';
const ORT_URL =
  (import.meta.env.VITE_ORT_URL as string | undefined) || 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.webgpu.min.mjs';
const MODEL_SIZE = Number(import.meta.env.VITE_HOLD_MODEL_SIZE) || DEFAULT_MODEL_SIZE;
const MAX_MODEL_BYTES = 15 * 1024 * 1024;
const CACHE = 'fb-hold-model-v1';

export interface HoldModel {
  backend: 'webgpu' | 'wasm';
  detect(img: RasterImage): Promise<Detection[]>;
}

export const holdModelConfigured = () => MODEL_URL.length > 0;

async function modelBytes(onProgress?: (ratio: number) => void): Promise<Uint8Array> {
  const cache = typeof caches !== 'undefined' ? await caches.open(CACHE).catch(() => null) : null;
  const hit = await cache?.match(MODEL_URL);
  if (hit) return new Uint8Array(await hit.arrayBuffer());
  const res = await fetch(MODEL_URL);
  if (!res.ok || !res.body) throw new Error(`모델을 받지 못했어요 (${res.status})`);
  const total = Number(res.headers.get('content-length')) || 0;
  if (total > MAX_MODEL_BYTES) throw new Error('모델 파일이 15MB를 넘어요');
  const reader = res.body.getReader();
  const parts: Uint8Array[] = [];
  let got = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (got > MAX_MODEL_BYTES) throw new Error('모델 파일이 15MB를 넘어요');
    if (total) onProgress?.(got / total);
  }
  const bytes = new Uint8Array(got);
  let o = 0;
  for (const p of parts) {
    bytes.set(p, o);
    o += p.length;
  }
  await cache?.put(MODEL_URL, new Response(bytes, { headers: { 'Content-Type': 'application/octet-stream' } })).catch(() => {});
  return bytes;
}

let loading: Promise<HoldModel | null> | null = null;

/** 모델 열기. 설정이 없거나 실패하면 null (화면은 대체 검출기로) */
export function loadHoldModel(onProgress?: (ratio: number) => void): Promise<HoldModel | null> {
  if (!holdModelConfigured()) return Promise.resolve(null);
  loading ??= (async () => {
    try {
      const ort = (await import(/* @vite-ignore */ ORT_URL)) as OrtModule;
      const bytes = await modelBytes(onProgress);
      const gpu = typeof navigator !== 'undefined' && 'gpu' in navigator;
      let session: OrtSession;
      let backend: HoldModel['backend'] = gpu ? 'webgpu' : 'wasm';
      try {
        session = await ort.InferenceSession.create(bytes, { executionProviders: gpu ? ['webgpu', 'wasm'] : ['wasm'] });
      } catch {
        backend = 'wasm';
        session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
      }
      return {
        backend,
        detect: (img) => detectWithSession(ort, session, img, MODEL_SIZE),
      };
    } catch (e) {
      console.warn('홀드 인식 모델을 열지 못해 색으로 찾아요', e);
      loading = null;
      return null;
    }
  })();
  return loading;
}

// 홀드 인식 모델 한 번 돌리기: 브라우저(holdModel.ts)와 평가 스크립트(npm run ml:eval)가 같은 코드로 돌려 결과가 같게
// ONNX Runtime 모듈은 부르는 쪽이 넘김 (브라우저는 VITE_ORT_URL에서, Node는 onnxruntime-web 패키지에서)
import { letterboxFor, toModelInput, yoloSegToDetections } from '../domain/holdDetect.ts';
import type { Detection, RasterImage } from '../domain/holdMeasure.ts';

/** 쓰는 ONNX Runtime 기능만 */
export interface OrtTensor {
  data: Float32Array;
  dims: readonly number[];
}
export interface OrtSession {
  inputNames: readonly string[];
  outputNames: readonly string[];
  run(feeds: Record<string, unknown>): Promise<Record<string, OrtTensor>>;
}
export interface OrtModule {
  Tensor: new (type: 'float32', data: Float32Array, dims: number[]) => unknown;
  InferenceSession: { create(model: Uint8Array, opts: { executionProviders: string[] }): Promise<OrtSession> };
}

/** 모델 입력 한 변 (px). ml/scripts/train.py·export_onnx.py의 --imgsz와 같아야 함 */
export const DEFAULT_MODEL_SIZE = 1024;

/** 사진(긴 변 1280px) → 모델 → 윤곽 (사진 좌표) */
export async function detectWithSession(
  ort: OrtModule,
  session: OrtSession,
  img: RasterImage,
  size = DEFAULT_MODEL_SIZE,
): Promise<Detection[]> {
  const lb = letterboxFor(img.width, img.height, size);
  const input = new ort.Tensor('float32', toModelInput(img, lb), [1, 3, lb.size, lb.size]);
  const out = await session.run({ [session.inputNames[0]]: input });
  // YOLO 분할: 출력 0 = 상자·점수·마스크 계수, 출력 1 = 마스크 원형
  const [boxes, protos] = session.outputNames.map((n) => out[n]);
  return yoloSegToDetections({ boxes: boxes.data, boxesDims: boxes.dims, protos: protos.data, protosDims: protos.dims }, lb);
}

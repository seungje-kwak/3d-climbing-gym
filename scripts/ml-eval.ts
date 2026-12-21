// npm run ml:eval [-- --model ml/runs/hold-seg/best.onnx] [-- --data ml/data/ara-test] [-- --out ml/REPORT.md]
// 홀드 찾기 평가 (PRD US-018): 웹에서 돌리는 코드 그대로(src/domain/holdDetect.ts, src/media/holdModelRun.ts) 돌려
// 윤곽 IoU 0.5 기준 재현율·정밀도를 재고 ml/REPORT.md에 적음
//  - --data 없이: 시연용 합성 사진(섹션 3곳 × 2장)에서 색 대체 검출기(+ --model이 있으면 모델)를 잼
//  - --data 폴더: 학습에 쓰지 않은 실제 사진(images/*.jpg 등)과 YOLO 분할 라벨(labels/*.txt). 실제 사진은 벽 맞추기 정보가 없어
//    색 대체 검출기는 못 돌리므로 --model이 필요함. 사진은 브라우저(Playwright Chromium)로 열어 앱처럼 긴 변 1280px로 줄임
//  - --model: onnxruntime-web 패키지가 있어야 함 (npm i -D onnxruntime-web). 앱 묶음에는 넣지 않음
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, extname, join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { demoCamera, demoHolds, DEMO_SIZE } from '../src/app/setNew/demoPhoto.ts';
import { wallModel, type WallSection } from '../src/domain/geometry.ts';
import { detectByColor, facetMapFor, pxPerCm } from '../src/domain/holdDetect.ts';
import type { Detection, RasterImage } from '../src/domain/holdMeasure.ts';
import {
  meetsTarget,
  ML_CLASSES,
  ML_TARGET,
  parseYoloLabels,
  scoreImage,
  sumScores,
  type ClassScore,
  type ImageScore,
  type LabeledShape,
} from '../src/domain/mlData.ts';
import { project } from '../src/domain/photoAlign.ts';
import { holdOutline3D, renderSyntheticPhoto } from '../src/domain/syntheticPhoto.ts';
import type { Vec2 } from '../src/domain/vec.ts';
import { DEFAULT_MODEL_SIZE, detectWithSession, type OrtModule, type OrtSession } from '../src/media/holdModelRun.ts';

const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const modelPath = opt('model');
const dataDir = opt('data');
const outPath = opt('out') ?? 'ml/REPORT.md';
const modelSize = Number(opt('imgsz')) || DEFAULT_MODEL_SIZE;
const LONG_SIDE = 1280;

interface Case {
  name: string;
  img: RasterImage;
  truth: LabeledShape[];
  /** 합성 사진만: 색 대체 검출기용 면 지도 */
  color?: { map: Uint8Array; nFacets: number; ppc: number };
}

/** 합성 사진: 그린 홀드의 윤곽을 사진에 투영한 것이 정답 */
function syntheticCases(): Case[] {
  const out: Case[] = [];
  for (const section of wallModel().sections as WallSection[]) {
    const holds = demoHolds(section);
    for (const variant of [0, 1]) {
      const cam = demoCamera(section, variant);
      const img = renderSyntheticPhoto(cam, DEMO_SIZE, section.facets, holds, { noise: 4, seed: 11 + variant });
      const truth: LabeledShape[] = [];
      for (const h of holds) {
        const f = section.facets.find((x) => x.id === h.facet)!;
        const pts = holdOutline3D(f, h).map((p) => project(cam, p));
        if (pts.some((p) => !p || p[0] < 0 || p[1] < 0 || p[0] > DEMO_SIZE.width || p[1] > DEMO_SIZE.height)) continue;
        truth.push({ cls: h.kind, polygon: pts as Vec2[] });
      }
      out.push({
        name: `합성 ${section.label} 사진 ${variant + 1}`,
        img,
        truth,
        color: {
          map: facetMapFor(cam, section.facets, img.width, img.height),
          nFacets: section.facets.length,
          ppc: pxPerCm(cam, section.facets),
        },
      });
    }
  }
  return out;
}

/** 실제 사진 폴더: 브라우저로 열어 긴 변 1280px RGBA로 */
async function realCases(dir: string): Promise<Case[]> {
  const imgDir = join(dir, 'images');
  const labelDir = join(dir, 'labels');
  if (!existsSync(imgDir) || !existsSync(labelDir)) throw new Error(`${dir} 아래에 images/와 labels/가 있어야 해요 (YOLO 분할 형식)`);
  const files = readdirSync(imgDir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f));
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  const page = await browser.newPage();
  const out: Case[] = [];
  try {
    for (const f of files) {
      const labelFile = join(labelDir, `${basename(f, extname(f))}.txt`);
      if (!existsSync(labelFile)) {
        console.warn(`라벨 없음, 건너뜀: ${f}`);
        continue;
      }
      const b64 = readFileSync(join(imgDir, f)).toString('base64');
      const type = /png$/i.test(f) ? 'image/png' : /webp$/i.test(f) ? 'image/webp' : 'image/jpeg';
      const r = await page.evaluate(
        async ({ b64, type, long }) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
          const bmp = await createImageBitmap(new Blob([bytes], { type }), { imageOrientation: 'from-image' });
          const k = Math.min(1, long / Math.max(bmp.width, bmp.height));
          const w = Math.round(bmp.width * k);
          const h = Math.round(bmp.height * k);
          const c = new OffscreenCanvas(w, h);
          const g = c.getContext('2d')!;
          g.drawImage(bmp, 0, 0, w, h);
          const data = g.getImageData(0, 0, w, h).data;
          let s = '';
          for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
          return { w, h, rgba: btoa(s) };
        },
        { b64, type, long: LONG_SIDE },
      );
      const img: RasterImage = { width: r.w, height: r.h, data: new Uint8ClampedArray(Buffer.from(r.rgba, 'base64')) };
      out.push({ name: f, img, truth: parseYoloLabels(readFileSync(labelFile, 'utf8'), r.w, r.h) });
    }
  } finally {
    await browser.close();
  }
  return out;
}

async function openModel(path: string): Promise<{ ort: OrtModule; session: OrtSession; bytes: number }> {
  const name = 'onnxruntime-web';
  let ort: OrtModule;
  try {
    ort = (await import(name)) as OrtModule;
  } catch {
    throw new Error('--model을 쓰려면 onnxruntime-web 패키지가 필요해요: npm i -D onnxruntime-web');
  }
  const buf = readFileSync(path);
  const session = await ort.InferenceSession.create(new Uint8Array(buf), { executionProviders: ['wasm'] });
  return { ort, session, bytes: buf.length };
}

interface Run {
  detector: string;
  images: { name: string; score: ImageScore; ms: number }[];
  total: Record<string, ClassScore>;
}

async function evaluate(cases: Case[], detector: string, detect: (c: Case) => Promise<Detection[]> | Detection[]): Promise<Run> {
  const images: Run['images'] = [];
  for (const c of cases) {
    const t0 = performance.now();
    const found = await detect(c);
    const ms = performance.now() - t0;
    images.push({ name: c.name, score: scoreImage(c.truth, found, ML_TARGET.iou), ms });
    console.log(`  ${c.name}: 정답 ${c.truth.length} · 찾음 ${found.length} · ${Math.round(ms)}ms`);
  }
  return { detector, images, total: sumScores(images.map((i) => i.score)) };
}

const pct = (v: number) => `${(v * 100).toFixed(1)}%`;

function report(runs: Run[], data: string, modelInfo: string | null): string {
  const date = new Date().toISOString().slice(0, 10);
  const lines = [
    '# 홀드 찾기 평가 보고서',
    '',
    `> \`npm run ml:eval\`이 만든 파일이에요 (${date}). 손으로 고치지 말고 다시 돌려 주세요.`,
    '',
    `- 데이터: ${data}`,
    `- 기준 (PRD US-018): 학습에 쓰지 않은 아라점 사진 ${ML_TARGET.minTestImages}장 이상에서 **홀드 재현율 ${pct(ML_TARGET.recall)} 이상, 정밀도 ${pct(ML_TARGET.precision)} 이상** (윤곽 IoU ${ML_TARGET.iou})`,
    `- 모델: ${modelInfo ?? '없음 (학습한 모델이 아직 없어 색 대체 검출기만 잼)'}`,
    '',
  ];
  for (const run of runs) {
    lines.push(
      `## ${run.detector}`,
      '',
      '| 클래스 | 정답 | 찾음 | 맞힘 | 재현율 | 정밀도 | 평균 IoU |',
      '|---|---:|---:|---:|---:|---:|---:|',
    );
    for (const cls of ML_CLASSES) {
      const s = run.total[cls];
      lines.push(
        `| ${cls === 'hold' ? '홀드' : '볼륨'} | ${s.truth} | ${s.found} | ${s.matched} | ${pct(s.recall)} | ${pct(s.precision)} | ${s.meanIoU.toFixed(2)} |`,
      );
    }
    const ok = meetsTarget(run.total.hold) && run.images.length >= ML_TARGET.minTestImages;
    lines.push(
      '',
      `홀드 기준: **${ok ? '통과' : '미달'}**${run.images.length < ML_TARGET.minTestImages ? ` (사진 ${run.images.length}장, ${ML_TARGET.minTestImages}장 이상 필요)` : ''}`,
      '',
    );
    lines.push('| 사진 | 홀드 정답 | 재현율 | 정밀도 | 놓침 | 잘못 찾음 | 시간 |', '|---|---:|---:|---:|---:|---:|---:|');
    for (const im of run.images) {
      const s = im.score.byClass.hold;
      lines.push(
        `| ${im.name} | ${s.truth} | ${pct(s.recall)} | ${pct(s.precision)} | ${im.score.missed.length} | ${im.score.extra.length} | ${Math.round(im.ms)}ms |`,
      );
    }
    lines.push('');
  }
  if (data.startsWith('합성')) {
    lines.push(
      '## 읽는 법',
      '',
      '- 합성 사진은 단색 타원 홀드를 균일한 벽에 그린 것이라 실제 사진보다 훨씬 쉬워요. 이 숫자는 **계산 경로가 맞는지** 보는 것이지 PRD 기준 판정이 아니에요.',
      '- 실제 판정은 아라점 사진에 라벨을 달아 `ml/data/ara-test/`에 넣고 `npm run ml:eval -- --data ml/data/ara-test --model <모델.onnx>`로 다시 돌려요 (ml/README.md).',
      '',
    );
  }
  return lines.join('\n');
}

async function main() {
  const cases = dataDir ? await realCases(dataDir) : syntheticCases();
  if (!cases.length) throw new Error('평가할 사진이 없어요');
  const data = dataDir
    ? `${dataDir} (사진 ${cases.length}장, 긴 변 ${LONG_SIDE}px로 줄여 평가)`
    : `합성 사진 ${cases.length}장 (src/app/setNew/demoPhoto.ts, 1280×960)`;
  console.log(`평가: ${data}`);
  const runs: Run[] = [];
  if (!dataDir) {
    console.log('색 대체 검출기');
    runs.push(
      await evaluate(cases, '색 대체 검출기 (detectByColor)', (c) => detectByColor(c.img, c.color!.map, c.color!.nFacets, c.color!.ppc)),
    );
  } else if (!modelPath) {
    throw new Error('실제 사진 평가에는 --model이 필요해요 (색 대체 검출기는 벽 맞추기 정보가 있어야 돌아감)');
  }
  let modelInfo: string | null = null;
  if (modelPath) {
    const { ort, session, bytes } = await openModel(modelPath);
    modelInfo = `${modelPath} (${(bytes / 1024 / 1024).toFixed(1)}MB, 입력 ${modelSize}px, ONNX Runtime Web WASM)`;
    if (bytes > 15 * 1024 * 1024) console.warn('⚠ 모델 파일이 15MB를 넘어요 (PRD US-018)');
    console.log(`모델: ${modelInfo}`);
    runs.push(await evaluate(cases, '인식 모델', (c) => detectWithSession(ort, session, c.img, modelSize)));
  }
  writeFileSync(outPath, report(runs, data, modelInfo));
  for (const r of runs) {
    const s = r.total.hold;
    console.log(`${r.detector}: 홀드 재현율 ${pct(s.recall)} · 정밀도 ${pct(s.precision)} → ${outPath}`);
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

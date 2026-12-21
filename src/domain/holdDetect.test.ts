import { describe, expect, it } from 'vitest';
import { wallModel } from './geometry.ts';
import { cameraLookingAt, facetFrame, fromFrame, project, toFrame } from './photoAlign.ts';
import {
  circlePolygon,
  detectAround,
  detectByColor,
  facetMapFor,
  letterboxFor,
  pxPerCm,
  simplifyPolygon,
  toModelInput,
  traceOuter,
  yoloSegToDetections,
} from './holdDetect.ts';
import {
  holdColor,
  measureHold,
  mergeAcrossPhotos,
  minAreaRect,
  polygonCentroid,
  polygonMask,
  suggestType,
  volumeDepthM,
  volumeUnder,
  type Detection,
  type VolumeRef,
} from './holdMeasure.ts';
import { renderSyntheticPhoto, type SyntheticHold } from './syntheticPhoto.ts';
import { length, sub, type Vec2, type Vec3 } from './vec.ts';

const section = wallModel().sections.find((s) => s.id === 'comp-2')!;
const B = section.facets.find((f) => f.id === 'B')!;
const SIZE = { width: 1280, height: 960 };
const cam = cameraLookingAt([8.8, 1.5, 6.0], [8.7, 2.1, 0.5], 1000, SIZE);

/** 패널 B 가운데에서 (오른쪽, 위) m 만큼 */
const onB = (dx: number, dy: number, lift = 0): Vec3 => {
  const fr = facetFrame(B);
  const c = B.points.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4, s[2] + p[2] / 4] as Vec3, [0, 0, 0] as Vec3);
  const q = toFrame(fr, c);
  return fromFrame(fr, [q[0] + dx, q[1] + dy], lift);
};

const VOL_DEPTH = volumeDepthM(55);
const truth: (SyntheticHold & { name: string; colorName: string; expectType?: string })[] = [
  { name: 'red-jug', facet: 'B', pos: onB(-1.0, -1.0), wCm: 16, hCm: 11, rotDeg: 0, colorHex: '#d7322b', kind: 'hold', colorName: '빨강' },
  {
    name: 'blue-crimp',
    facet: 'B',
    pos: onB(0.6, -0.8),
    wCm: 11,
    hCm: 3.6,
    rotDeg: 20,
    colorHex: '#2d6fd2',
    kind: 'hold',
    colorName: '파랑',
    expectType: 'crimp',
  },
  {
    name: 'yellow-rail',
    facet: 'B',
    pos: onB(0.0, 0.3),
    wCm: 28,
    hCm: 5,
    rotDeg: -10,
    colorHex: '#f2c71b',
    kind: 'hold',
    colorName: '노랑',
    expectType: 'rail',
  },
  {
    name: 'green-foot',
    facet: 'B',
    pos: onB(-0.8, -1.7),
    wCm: 6.5,
    hCm: 3,
    rotDeg: 0,
    colorHex: '#3aa655',
    kind: 'hold',
    colorName: '초록',
    expectType: 'foot',
  },
  {
    name: 'purple-macro',
    facet: 'B',
    pos: onB(1.0, 1.0),
    wCm: 38,
    hCm: 28,
    rotDeg: 30,
    colorHex: '#8a4fd0',
    kind: 'hold',
    colorName: '보라',
    expectType: 'macro',
  },
  {
    name: 'orange-sloper',
    facet: 'B',
    pos: onB(-1.0, 0.8),
    wCm: 20,
    hCm: 17,
    rotDeg: 0,
    colorHex: '#ef7d22',
    kind: 'hold',
    colorName: '주황',
  },
  {
    name: 'gray-volume',
    facet: 'B',
    pos: onB(0.1, 1.75),
    wCm: 70,
    hCm: 55,
    rotDeg: 10,
    colorHex: '#6f6f74',
    kind: 'volume',
    colorName: '회색',
    expectType: 'volume',
  },
  {
    name: 'pink-on-volume',
    facet: 'B',
    pos: onB(0.05, 1.8, VOL_DEPTH),
    wCm: 12,
    hCm: 9,
    rotDeg: 0,
    colorHex: '#ef6aa6',
    kind: 'hold',
    lift: VOL_DEPTH,
    colorName: '분홍',
  },
];

describe('홀드 찾기와 계산 (US-020, 합성 사진)', () => {
  const img = renderSyntheticPhoto(cam, SIZE, section.facets, truth, { seed: 3 });
  const map = facetMapFor(cam, section.facets, SIZE.width, SIZE.height);
  const ppc = pxPerCm(cam, section.facets);
  const dets = detectByColor(img, map, section.facets.length, ppc);

  // 볼륨 먼저 재고, 그 안의 홀드는 볼륨 앞면에
  const volumes: VolumeRef[] = [];
  for (const d of dets.filter((x) => x.cls === 'volume')) {
    const m = measureHold(cam, section.facets, d.polygon)!;
    volumes.push({ key: `V${volumes.length}`, polygon: d.polygon, facet: m.facet, depthM: volumeDepthM(m.sizeHcm) });
  }
  const measured = dets.map((d) => {
    const vol = d.cls === 'hold' ? volumeUnder(d.polygon, volumes) : null;
    return { d, vol, m: measureHold(cam, section.facets, d.polygon, vol)! };
  });

  it('그린 홀드를 모두 찾고, 위치 오차는 2cm 안', () => {
    expect(ppc).toBeGreaterThan(1.5);
    for (const t of truth) {
      const near = measured
        .filter((x) => x.m && length(sub(x.m.pos, t.pos)) < 0.1)
        .sort((a, b) => length(sub(a.m.pos, t.pos)) - length(sub(b.m.pos, t.pos)))[0];
      expect(near, t.name).toBeTruthy();
      expect(length(sub(near.m.pos, t.pos)) * 100, t.name).toBeLessThan(2);
      expect(near.d.cls, t.name).toBe(t.kind);
    }
    // 그린 것 말고 엉뚱한 것은 없음
    expect(dets.length).toBe(truth.length);
  });

  it('실제 크기·방향·색·종류 제안', () => {
    for (const t of truth) {
      const x = measured.find((q) => length(sub(q.m.pos, t.pos)) < 0.03)!;
      expect(Math.abs(x.m.sizeWcm - t.wCm), `${t.name} 가로`).toBeLessThan(Math.max(2, t.wCm * 0.12));
      expect(Math.abs(x.m.sizeHcm - t.hCm), `${t.name} 세로`).toBeLessThan(Math.max(2, t.hCm * 0.15));
      if (t.wCm / t.hCm > 1.8) {
        const dRot = Math.abs(((x.m.rotDeg - t.rotDeg + 270) % 180) - 90);
        expect(dRot, `${t.name} 방향`).toBeLessThan(6);
      }
      expect(holdColor(img, x.d.polygon).name, `${t.name} 색`).toBe(t.colorName);
      if (t.expectType) expect(suggestType(x.d.cls, x.m.sizeWcm, x.m.sizeHcm).type, `${t.name} 종류`).toBe(t.expectType);
    }
  });

  it('볼륨 안의 홀드는 "볼륨 위"로 볼륨 앞면 높이에 붙는다', () => {
    const pink = measured.find((q) => length(sub(q.m.pos, truth[7].pos)) < 0.03)!;
    expect(pink.vol).not.toBeNull();
    const red = measured.find((q) => length(sub(q.m.pos, truth[0].pos)) < 0.03)!;
    expect(red.vol).toBeNull();
  });

  it('"홀드 추가": 누른 자리 둘레를 다시 찾는다', () => {
    const c = project(cam, truth[1].pos)!;
    const found = detectAround(img, map, section.facets.length, ppc, c, 25 * ppc)!;
    expect(found).toBeTruthy();
    const m = measureHold(cam, section.facets, found.polygon)!;
    expect(length(sub(m.pos, truth[1].pos)) * 100).toBeLessThan(2);
    // 빈 벽을 누르면 못 찾음
    expect(detectAround(img, map, section.facets.length, ppc, project(cam, onB(-1.4, -0.2))!, 6 * ppc)).toBeNull();
  });
});

describe('윤곽·크기 도구', () => {
  it('바깥 윤곽 추적과 단순화', () => {
    const w = 12;
    const h = 10;
    const m = new Uint8Array(w * h);
    for (let y = 2; y < 8; y++) for (let x = 3; x < 10; x++) m[y * w + x] = 1;
    const outline = traceOuter(m, w, h);
    expect(outline.length).toBe(2 * (7 - 1) + 2 * (6 - 1));
    const simple = simplifyPolygon(outline, 0.5);
    expect(simple.length).toBe(4);
    expect(traceOuter(new Uint8Array(4), 2, 2)).toEqual([]);
  });

  it('가장 작은 둘러싼 직사각형: 긴 변·짧은 변·긴 축 방향', () => {
    const rect = (w: number, h: number, deg: number): Vec2[] => {
      const a = (deg * Math.PI) / 180;
      return [
        [-w / 2, -h / 2],
        [w / 2, -h / 2],
        [w / 2, h / 2],
        [-w / 2, h / 2],
      ].map(([x, y]) => [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)] as Vec2);
    };
    const r = minAreaRect(rect(0.3, 0.1, 25));
    expect(r.w).toBeCloseTo(0.3, 6);
    expect(r.h).toBeCloseTo(0.1, 6);
    expect(r.angleDeg).toBeCloseTo(25, 6);
    expect(minAreaRect(rect(0.1, 0.3, 25)).angleDeg).toBeCloseTo(-65, 6);
    expect(polygonCentroid(rect(2, 1, 0))).toEqual([0, 0]);
  });

  it('종류 제안 규칙 (7.3절 3)', () => {
    expect(suggestType('volume', 60, 50)).toEqual({ type: 'volume', check: false });
    expect(suggestType('hold', 32, 20).type).toBe('macro');
    expect(suggestType('hold', 7, 3).type).toBe('foot');
    expect(suggestType('hold', 20, 6).type).toBe('rail');
    expect(suggestType('hold', 12, 4).type).toBe('crimp');
    expect(suggestType('hold', 14, 11)).toEqual({ type: 'jug', check: true });
    expect(volumeDepthM(200)).toBe(0.4);
  });

  it('여러 사진: 5cm·30% 안은 하나로, 정면에 가까운 사진 것을 남김', () => {
    const out = mergeAcrossPhotos([
      { id: 'a1', kind: 'hold', pos: [1, 1, 0], sizeWcm: 15, frontal: 0.8 },
      { id: 'b1', kind: 'hold', pos: [1.03, 1, 0], sizeWcm: 13, frontal: 0.95 },
      { id: 'b2', kind: 'hold', pos: [1.03, 1.02, 0], sizeWcm: 30, frontal: 0.95 },
      { id: 'a2', kind: 'hold', pos: [2, 1, 0], sizeWcm: 10, frontal: 0.7 },
    ]);
    expect([...out.keys()].sort()).toEqual(['a2', 'b1', 'b2']);
    expect(out.get('b1')).toEqual(['a1']);
  });

  it('다각형 마스크', () => {
    const m = polygonMask(circlePolygon([10, 10], 5, 32), 30, 30);
    const area = m.m.reduce((s, v) => s + v, 0);
    expect(Math.abs(area - Math.PI * 25)).toBeLessThan(8);
  });
});

describe('인식 모델 출력 (YOLO 분할)', () => {
  it('상자·점수·마스크 계수 → 사진 좌표 윤곽, 겹친 것은 정리', () => {
    const N = 3;
    const nc = 2;
    const nm = 2;
    const C = 4 + nc + nm;
    const boxes = new Float32Array(C * N);
    const set = (row: number, i: number, v: number) => (boxes[row * N + i] = v);
    // 0: 홀드 0.9, 1: 거의 같은 상자 0.6(겹쳐서 빠짐), 2: 0.2(점수 미달)
    [
      [320, 320, 170, 170, 0.9, 0.05],
      [322, 318, 168, 172, 0.6, 0.1],
      [100, 100, 40, 40, 0.2, 0.1],
    ].forEach((v, i) => {
      v.forEach((x, r) => set(r, i, x));
      set(6, i, 1);
      set(7, i, 0);
    });
    const mh = 160;
    const mw = 160;
    const protos = new Float32Array(nm * mh * mw);
    for (let y = 0; y < mh; y++) for (let x = 0; x < mw; x++) protos[y * mw + x] = Math.hypot(x + 0.5 - 80, y + 0.5 - 80) < 20 ? 8 : -8;
    const lb = letterboxFor(1280, 960);
    expect(lb).toEqual({ size: 640, scale: 0.5, padX: 0, padY: 80 });
    const dets: Detection[] = yoloSegToDetections({ boxes, boxesDims: [1, C, N], protos, protosDims: [1, nm, mh, mw] }, lb);
    expect(dets).toHaveLength(1);
    expect(dets[0].cls).toBe('hold');
    expect(dets[0].score).toBe(0.9);
    const c = polygonCentroid(dets[0].polygon);
    expect(Math.hypot(c[0] - 640, c[1] - 480)).toBeLessThan(4);
    const r = Math.max(...dets[0].polygon.map((p) => Math.hypot(p[0] - 640, p[1] - 480)));
    expect(Math.abs(r - 160)).toBeLessThan(12);
  });

  it('모델 입력: 가장자리는 회색, 사진은 0~1', () => {
    const data = new Uint8ClampedArray(4 * 4 * 2);
    for (let i = 0; i < data.length; i += 4) data.set([255, 0, 51, 255], i);
    const img = { data, width: 4, height: 2 };
    const lb = letterboxFor(4, 2, 8);
    const t = toModelInput(img, lb);
    expect(t.length).toBe(3 * 64);
    expect(t[0]).toBeCloseTo(114 / 255);
    // R·G·B 평면 (CHW)
    expect(t[3 * 8 + 3]).toBe(1);
    expect(t[64 + 3 * 8 + 3]).toBe(0);
    expect(t[128 + 3 * 8 + 3]).toBeCloseTo(0.2);
  });
});

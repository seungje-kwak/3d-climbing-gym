import { describe, expect, it } from 'vitest';
import { growPolygon } from './holdDetect.ts';
import { correctionCounts, meetsTarget, parseYoloLabels, photoLabels, polygonIoU, scoreImage, sumScores, toYoloLine } from './mlData.ts';
import type { Vec2 } from './vec.ts';

const rect = (x0: number, y0: number, x1: number, y1: number): Vec2[] => [
  [x0, y0],
  [x1, y0],
  [x1, y1],
  [x0, y1],
];

describe('YOLO 분할 라벨', () => {
  it('윤곽 ↔ 라벨 줄 (사진 크기로 나눈 0~1, 사진 밖은 자름)', () => {
    const line = toYoloLine({ cls: 'volume', polygon: [...rect(100, 50, 300, 150), [-20, 100]] }, 400, 200);
    expect(line).toBe('1 0.25 0.25 0.75 0.25 0.75 0.75 0.25 0.75 0 0.5');
    const back = parseYoloLabels(`${line}\n\n0 0.5 0.5 0.1 0.2\n9 0 0 1 0 1 1\n0 0.1 0.1 0.2`, 400, 200);
    expect(back).toHaveLength(2);
    expect(back[0]).toEqual({ cls: 'volume', polygon: [...rect(100, 50, 300, 150), [0, 100]] });
    // 상자만 있는 줄은 직사각형으로
    expect(back[1].cls).toBe('hold');
    expect(back[1].polygon.map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual(rect(180, 80, 220, 120));
  });
});

describe('평가 (IoU 0.5)', () => {
  it('마스크 IoU', () => {
    expect(polygonIoU(rect(0, 0, 10, 10), rect(0, 0, 10, 10))).toBe(1);
    expect(polygonIoU(rect(0, 0, 10, 10), rect(5, 0, 15, 10))).toBeCloseTo(1 / 3, 2);
    expect(polygonIoU(rect(0, 0, 10, 10), rect(20, 20, 30, 30))).toBe(0);
  });

  it('점수 높은 것부터 짝짓기: 재현율·정밀도, 놓친 것·잘못 찾은 것', () => {
    const truth = [
      { cls: 'hold' as const, polygon: rect(0, 0, 10, 10) },
      { cls: 'hold' as const, polygon: rect(50, 0, 60, 10) },
      { cls: 'volume' as const, polygon: rect(100, 100, 200, 200) },
    ];
    const found = [
      { cls: 'hold' as const, polygon: rect(1, 0, 11, 10), score: 0.9 },
      { cls: 'hold' as const, polygon: rect(0, 0, 10, 10), score: 0.4 }, // 같은 정답을 두 번 → 하나는 잘못 찾은 것
      { cls: 'hold' as const, polygon: rect(80, 80, 90, 90), score: 0.8 },
      { cls: 'hold' as const, polygon: rect(100, 100, 200, 200), score: 0.8 }, // 클래스가 다르면 못 맞힘
    ];
    const s = scoreImage(truth, found);
    expect(s.byClass.hold).toMatchObject({ truth: 2, found: 4, matched: 1, recall: 0.5, precision: 0.25 });
    expect(s.byClass.volume).toMatchObject({ truth: 1, found: 0, matched: 0, recall: 0 });
    expect(s.missed).toHaveLength(2);
    expect(s.extra).toHaveLength(3);
    const total = sumScores([s, scoreImage(truth.slice(0, 1), found.slice(0, 1))]);
    expect(total.hold).toMatchObject({ truth: 3, found: 5, matched: 2 });
    expect(meetsTarget(total.hold)).toBe(false);
    expect(meetsTarget({ ...total.hold, recall: 0.92, precision: 0.86 })).toBe(true);
  });

  it('픽셀 가운데를 이은 윤곽은 반 픽셀 넓혀 실제 덩어리와 맞춤', () => {
    // 3×2 픽셀 덩어리 (가운데 좌표 0.5~2.5, 0.5~1.5) → 가장자리 0~3, 0~2
    const grown = growPolygon(rect(0.5, 0.5, 2.5, 1.5), 0.5);
    expect(grown.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100])).toEqual(rect(0, 0, 3, 2));
    // 돌아가는 방향이 반대여도 바깥으로
    const ccw = growPolygon([...rect(0.5, 0.5, 2.5, 1.5)].reverse(), 0.5);
    expect(Math.min(...ccw.map((p) => p[0]))).toBeCloseTo(0, 6);
  });
});

describe('세터가 고친 것 내보내기 (US-021)', () => {
  it('사진마다 정답 라벨: 그 사진에 그린 윤곽 + 다른 사진에서 그렸지만 이 사진에도 찍힌 윤곽', () => {
    const p0 = { id: 'ph0', sort: 0, width: 100, height: 100 };
    const p1 = { id: 'ph1', sort: 1, width: 100, height: 100 };
    const holds = [
      {
        id: 'h1',
        kind: 'hold' as const,
        type: 'jug',
        photoId: 'ph0',
        polygon: rect(10, 10, 20, 20),
        outlines: [{ photo: 1, polygon: rect(30, 10, 40, 20) }],
      },
      { id: 'h2', kind: 'volume' as const, type: 'volume', photoId: 'ph1', polygon: rect(50, 50, 90, 90), outlines: [] },
      { id: 'h3', kind: 'hold' as const, type: 'crimp', photoId: null, polygon: null, outlines: [] }, // 정면도에서 더한 것
    ];
    expect(photoLabels(p0, holds)).toEqual(['0 0.1 0.1 0.2 0.1 0.2 0.2 0.1 0.2']);
    expect(photoLabels(p1, holds)).toEqual(['0 0.3 0.1 0.4 0.1 0.4 0.2 0.3 0.2', '1 0.5 0.5 0.9 0.5 0.9 0.9 0.5 0.9']);
    expect(
      correctionCounts([
        { photoId: 'ph0', cls: 'hold', action: 'kept' },
        { photoId: 'ph0', cls: 'hold', action: 'deleted' },
        { photoId: 'ph0', cls: 'hold', action: 'added' },
        { photoId: 'ph0', cls: 'hold', action: 'added' },
        { photoId: 'ph0', cls: 'hold', action: null },
      ]),
    ).toEqual({ kept: 1, edited: 0, deleted: 1, added: 2 });
  });
});

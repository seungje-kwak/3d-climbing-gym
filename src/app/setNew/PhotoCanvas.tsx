// 세팅 사진 위에 그리는 판 (벽 맞추기·확인·문제 묶기 공통): 확대·이동, 누른 자리를 사진 좌표로.
// 자식은 사진 좌표(px)로 그림. k = 화면 1px이 사진 몇 px인지 (점·글자 크기를 화면 기준으로 맞출 때)
import { useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { blobStore } from '../../api/blobStore.ts';
import type { Vec2 } from '../../domain/vec.ts';
import { usePanZoom } from '../components/usePanZoom.ts';

export interface CanvasTools {
  k: number;
  /** 화면 좌표 → 사진 좌표 */
  toPhoto(clientX: number, clientY: number): Vec2;
  /** 방금 끌기였는지 */
  wasDrag(): boolean;
}

/** IndexedDB에 둔 사진의 화면 주소 */
export function useBlobUrl(key: string | null | undefined): string | null {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    setUrl(null);
    if (key) void blobStore.url(key).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [key]);
  return url;
}

export function PhotoCanvas({
  blobKey,
  width,
  height,
  label,
  onTap,
  children,
  cursor,
  testId,
  className,
}: {
  blobKey: string;
  width: number;
  height: number;
  label: string;
  onTap?: (p: Vec2) => void;
  children?: (t: CanvasTools) => ReactNode;
  cursor?: 'crosshair';
  testId?: string;
  /** 'align': 점 끌기 중 화면이 밀리지 않게 터치 스크롤을 막음 */
  className?: string;
}) {
  const url = useBlobUrl(blobKey);
  const pz = usePanZoom(width, height, null);
  const [boxW, setBoxW] = useState(0);
  useLayoutEffect(() => {
    const el = pz.svgRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBoxW(el.getBoundingClientRect().width));
    ro.observe(el);
    setBoxW(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, [pz.svgRef]);
  const k = boxW ? Math.max(pz.vb.w / boxW, pz.vb.h / ((boxW * height) / width)) : width / 400;
  const toPhoto = (cx: number, cy: number): Vec2 => {
    const svg = pz.svgRef.current;
    const m = svg?.getScreenCTM();
    if (!svg || !m) return [0, 0];
    const p = new DOMPoint(cx, cy).matrixTransform(m.inverse());
    return [p.x, p.y];
  };
  const tools: CanvasTools = { k, toPhoto, wasDrag: pz.wasDrag };
  return (
    <div className={`photo-canvas${className ? ` ${className}` : ''}`} data-testid={testId}>
      <svg
        ref={pz.svgRef}
        viewBox={pz.viewBox}
        role="img"
        aria-label={label}
        style={{ aspectRatio: `${width} / ${height}`, cursor }}
        {...pz.handlers}
        onClick={(e) => {
          if (!onTap || pz.wasDrag()) return;
          onTap(toPhoto(e.clientX, e.clientY));
        }}
      >
        {url ? <image href={url} width={width} height={height} /> : <rect width={width} height={height} fill="#ddd" />}
        {children?.(tools)}
      </svg>
      <div className="zoom-buttons">
        <button type="button" className="icon-btn" onClick={pz.zoomIn} aria-label="확대">
          +
        </button>
        <button type="button" className="icon-btn" onClick={pz.zoomOut} aria-label="축소">
          −
        </button>
        {pz.zoomed && (
          <button type="button" className="icon-btn" onClick={pz.reset} aria-label="전체 보기">
            ⤢
          </button>
        )}
      </div>
    </div>
  );
}

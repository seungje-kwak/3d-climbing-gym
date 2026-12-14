// SVG 확대·이동 (정면도·세팅 사진 공통): 휠, 두 손가락 벌리기, 끌기, 두 번 탭, +/− 버튼
// viewBox를 바꾸는 방식이라 확대해도 선이 흐려지지 않음
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MAX_ZOOM = 8;

export function usePanZoom(width: number, height: number, focus: Box | null) {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const full: Box = { x: 0, y: 0, w: width, h: height };
  const fit = useCallback(
    (b: Box | null): Box => {
      if (!b) return { x: 0, y: 0, w: width, h: height };
      // 영역을 담되 원래 가로세로 비율을 지키고, 최대 확대를 넘지 않게
      const ratio = width / height;
      let w = Math.max(b.w, b.h * ratio, width / MAX_ZOOM);
      w = Math.min(w, width);
      const h = w / ratio;
      return clampBox({ x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h }, width, height);
    },
    [width, height],
  );
  const [vb, setVb] = useState<Box>(() => fit(focus));
  const focusKey = focus ? `${focus.x},${focus.y},${focus.w},${focus.h}` : '';
  useLayoutEffect(() => {
    setVb(fit(focus));
    // focus 객체가 매번 새로 만들어져도 값이 같으면 다시 맞추지 않음
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusKey, fit]);

  const vbRef = useRef(vb);
  vbRef.current = vb;
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const dragged = useRef(false);
  const start = useRef<{ x: number; y: number; dist: number; vb: Box } | null>(null);

  // 화면 1px이 viewBox 몇 단위인지 (preserveAspectRatio meet 기준)
  const unitsPerPx = useCallback(() => {
    const r = svgRef.current?.getBoundingClientRect();
    if (!r || !r.width) return 1;
    const b = vbRef.current;
    return Math.max(b.w / r.width, b.h / r.height);
  }, []);

  const zoomAt = useCallback(
    (factor: number, clientX?: number, clientY?: number) => {
      const b = vbRef.current;
      const r = svgRef.current?.getBoundingClientRect();
      const s = unitsPerPx();
      // 화면 위 기준점 → viewBox 좌표 (가운데 정렬 여백 고려)
      let px = b.x + b.w / 2;
      let py = b.y + b.h / 2;
      if (r && clientX != null && clientY != null) {
        const offX = (r.width * s - b.w) / 2;
        const offY = (r.height * s - b.h) / 2;
        px = b.x + (clientX - r.left) * s - offX;
        py = b.y + (clientY - r.top) * s - offY;
      }
      const w = Math.min(width, Math.max(width / MAX_ZOOM, b.w / factor));
      const k = w / b.w;
      const h = b.h * k;
      setVb(clampBox({ x: px - (px - b.x) * k, y: py - (py - b.y) * k, w, h }, width, height));
    },
    [width, height, unitsPerPx],
  );

  useEffect(() => {
    const el = svgRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && Math.abs(e.deltaY) < Math.abs(e.deltaX)) return;
      e.preventDefault();
      zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX, e.clientY);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const lastTap = useRef(0);
  const handlers = {
    onPointerDown(e: React.PointerEvent) {
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      dragged.current = false;
      const pts = [...pointers.current.values()];
      const dist = pts.length > 1 ? Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y) : 0;
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      start.current = { x: cx, y: cy, dist, vb: vbRef.current };
    },
    onPointerMove(e: React.PointerEvent) {
      if (!pointers.current.has(e.pointerId) || !start.current) return;
      pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const pts = [...pointers.current.values()];
      const cx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p.y, 0) / pts.length;
      const moved = Math.hypot(cx - start.current.x, cy - start.current.y);
      if (moved > 5 || pts.length > 1) dragged.current = true;
      if (!dragged.current) return;
      if ((e.target as Element).hasPointerCapture?.(e.pointerId) === false) {
        (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
      }
      const s0 = start.current.vb;
      const s = unitsPerPx();
      let b = { ...s0 };
      if (pts.length > 1 && start.current.dist > 0) {
        const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
        const k = Math.min(width / s0.w, Math.max(1 / (MAX_ZOOM * (s0.w / width)), start.current.dist / dist));
        const w = s0.w * k;
        b = { x: s0.x + (s0.w - w) / 2, y: s0.y + (s0.h - s0.h * k) / 2, w, h: s0.h * k };
      }
      b.x -= (cx - start.current.x) * s;
      b.y -= (cy - start.current.y) * s;
      setVb(clampBox(b, width, height));
    },
    onPointerUp(e: React.PointerEvent) {
      pointers.current.delete(e.pointerId);
      if (!pointers.current.size) {
        start.current = null;
        if (!dragged.current && e.pointerType === 'touch') {
          const now = performance.now();
          if (now - lastTap.current < 300) zoomAt(2, e.clientX, e.clientY);
          lastTap.current = now;
        }
      } else {
        const pts = [...pointers.current.values()];
        start.current = { x: pts[0].x, y: pts[0].y, dist: 0, vb: vbRef.current };
      }
    },
    onPointerCancel(e: React.PointerEvent) {
      pointers.current.delete(e.pointerId);
      start.current = null;
    },
    onDoubleClick(e: React.MouseEvent) {
      zoomAt(2, e.clientX, e.clientY);
    },
  };

  const zoomed = vb.w < width - 0.5;
  return {
    svgRef,
    viewBox: `${vb.x} ${vb.y} ${vb.w} ${vb.h}`,
    vb,
    full,
    zoomed,
    handlers,
    /** 방금 끌기였는지 (끌기 뒤에 홀드가 눌리지 않게) */
    wasDrag: () => dragged.current,
    zoomIn: () => zoomAt(1.6),
    zoomOut: () => zoomAt(1 / 1.6),
    reset: () => setVb(fit(null)),
    unitsPerPx,
  };
}

function clampBox(b: Box, W: number, H: number): Box {
  const w = Math.min(b.w, W);
  const h = Math.min(b.h, H);
  return { x: Math.min(Math.max(b.x, 0), W - w), y: Math.min(Math.max(b.y, 0), H - h), w, h };
}

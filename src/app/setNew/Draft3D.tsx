// 초안 3D 미리 보기 (PRD US-021 "3D로 미리 보기", US-023 "사진과 3D 비교"). three.js 묶음은 열 때만 받음
import { useEffect, useRef, useState } from 'react';
import type { HoldRow } from '../../api/types.ts';
import type { PhotoCamera } from '../../domain/photoAlign.ts';

export function Draft3D({
  holds,
  sectionId,
  photo,
  label,
}: {
  holds: HoldRow[];
  sectionId: string;
  /** 있으면 그 사진을 찍은 자리에서 봄 */
  photo?: { camera: PhotoCamera; width: number; height: number } | null;
  label: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'nogl'>('loading');
  useEffect(() => {
    let world: { dispose(): void } | null = null;
    let alive = true;
    void import('../../world/createWorld.ts').then(({ createWorld, hasWebGL }) => {
      if (!alive || !box.current) return;
      if (!hasWebGL()) {
        setState('nogl');
        return;
      }
      const w = createWorld({ container: box.current, holds, problems: [] });
      const cut = sectionId.lastIndexOf('-');
      w.focusSection(sectionId.slice(0, cut), Number(sectionId.slice(cut + 1)));
      if (photo)
        w.viewFromPhoto({ pos: photo.camera.pos, rot: photo.camera.rot, f: photo.camera.f, width: photo.width, height: photo.height });
      world = w;
      setState('ready');
    });
    return () => {
      alive = false;
      world?.dispose();
    };
  }, [holds, sectionId, photo]);
  return (
    <div
      className="draft-3d"
      ref={box}
      role="img"
      aria-label={label}
      style={photo ? { aspectRatio: `${photo.width} / ${photo.height}` } : undefined}
      data-testid="draft-3d"
      data-state={state}
    >
      {state === 'loading' && <span className="muted small draft-3d-note">3D 불러오는 중…</span>}
      {state === 'nogl' && <span className="muted small draft-3d-note">이 기기에서는 3D를 그릴 수 없어요 (WebGL 없음)</span>}
    </div>
  );
}

// 벽 그림 영역: 세팅 사진(있으면 기본) ↔ 정면도 전환 + "3D로 보기"
import { useState, type ReactNode } from 'react';
import type { SetRow } from '../../api/types.ts';
import type { HoldRole } from '../../domain/holds.ts';
import type { GymView } from '../gymView.ts';
import { SetPhoto } from './SetPhoto.tsx';
import { WallElevation, type DimLevel } from './WallElevation.tsx';
import { View3DButton } from './View3DButton.tsx';

export function WallView({
  view,
  set,
  emphasis,
  blink,
  selected,
  onHoldClick,
  problemSlug,
  fitTo,
  dim,
  view3d,
}: {
  view: GymView;
  set: SetRow;
  emphasis?: Map<string, HoldRole> | null;
  blink?: string[];
  selected?: string | null;
  onHoldClick?: (holdId: string) => void;
  problemSlug?: string;
  fitTo?: 'all' | 'emphasis';
  dim?: DimLevel;
  /** "3D로 보기" 자리를 바꿈 (만들기 화면은 "3D로 고르기") */
  view3d?: ReactNode;
}) {
  // 세트 사진이 여러 장이면 (사진 세팅 등록, 1~3장) 사진마다 고를 수 있게
  const photos = set.photos?.length ? set.photos : set.photo ? [set.photo] : [];
  const [mode, setMode] = useState<number | 'elevation'>(photos.length ? 0 : 'elevation');
  const shown = typeof mode === 'number' ? photos[mode] : undefined;
  const section = view.sectionById.get(set.sectionId)!;
  const holds = view.holdsBySet.get(set.id) ?? [];
  return (
    <div className="wall-view">
      {shown && typeof mode === 'number' ? (
        <SetPhoto
          key={mode}
          photo={shown}
          photoIndex={mode}
          holds={holds}
          emphasis={emphasis}
          onHoldClick={onHoldClick}
          dim={dim}
          label={`${section.label} 세팅 사진`}
        />
      ) : (
        <WallElevation
          elevation={view.elevation(set.sectionId)}
          holds={holds}
          emphasis={emphasis}
          blink={blink}
          selected={selected}
          onHoldClick={onHoldClick}
          fitTo={fitTo}
          dim={dim}
          label={`${section.label} 정면도`}
        />
      )}
      <div className="wall-view-bar">
        {photos.length ? (
          <div className="segmented" role="group" aria-label="벽 그림 고르기">
            {photos.map((_, i) => (
              <button key={i} type="button" aria-pressed={mode === i} onClick={() => setMode(i)}>
                {photos.length > 1 ? `사진 ${i + 1}` : '세팅 사진'}
              </button>
            ))}
            <button type="button" aria-pressed={mode === 'elevation'} onClick={() => setMode('elevation')}>
              정면도
            </button>
          </div>
        ) : (
          <span className="muted small">정면도 · 세팅 사진은 사진 등록 뒤에 보여요</span>
        )}
        {view3d ?? <View3DButton problem={problemSlug} section={problemSlug ? undefined : set.sectionId} small />}
      </div>
    </div>
  );
}

// 세팅 사진 (PRD US-002): 실제 벽 사진 위에 문제 홀드 윤곽을 그림. 나머지는 어둡게. 확대·이동, 홀드 누르기
// 사진 좌표 윤곽은 사진 세팅 등록(US-019~023)에서 만들어짐
import type { HoldRow, SetPhotoRow } from '../../api/types.ts';
import { ROLE_LETTER, type HoldRole } from '../../domain/holds.ts';
import type { DimLevel } from './WallElevation.tsx';
import { usePanZoom } from './usePanZoom.ts';

const MASK_OPACITY: Record<DimLevel, number> = { official: 0.55, user: 0.72, pick: 0.35 };

export function SetPhoto({
  photo,
  holds,
  emphasis,
  onHoldClick,
  dim = 'official',
  label,
  photoIndex = 0,
}: {
  photo: SetPhotoRow;
  /** 세트 사진 중 몇 번째인지: 이 사진 위에 그린 윤곽만 보여 줌 */
  photoIndex?: number;
  holds: HoldRow[];
  emphasis?: Map<string, HoldRole> | null;
  onHoldClick?: (holdId: string) => void;
  dim?: DimLevel;
  label: string;
}) {
  const pz = usePanZoom(photo.width, photo.height, null);
  // 이 사진 위 윤곽: 홀드를 그린 사진이면 그 윤곽, 다른 사진에서 그렸어도 이 사진에 찍혔으면 그 윤곽
  const withShape = holds.flatMap((h) => {
    const poly = (h.photoIndex ?? 0) === photoIndex ? h.photoPolygon : h.otherOutlines?.find((o) => o.photoIndex === photoIndex)?.polygon;
    return poly?.length ? [{ h, poly }] : [];
  });
  const on = withShape.filter(({ h }) => emphasis?.has(h.id));
  const pts = (poly: [number, number][]) => poly.map((p) => p.join(',')).join(' ');
  return (
    <div className="set-photo">
      <svg ref={pz.svgRef} viewBox={pz.viewBox} role="img" aria-label={label} {...pz.handlers}>
        <image href={photo.url} width={photo.width} height={photo.height} />
        {emphasis && emphasis.size > 0 && (
          <>
            <mask id="photo-mask">
              <rect width={photo.width} height={photo.height} fill="#fff" />
              {on.map(({ h, poly }) => (
                <polygon key={h.id} points={pts(poly)} fill="#000" />
              ))}
            </mask>
            <rect width={photo.width} height={photo.height} fill="#000" opacity={MASK_OPACITY[dim]} mask="url(#photo-mask)" />
          </>
        )}
        {withShape.map(({ h, poly }) => {
          const role = emphasis?.get(h.id);
          // 고르는 중에는 안 고른 홀드도 누를 수 있게 윤곽을 둠
          if (emphasis?.size && !role && dim !== 'pick') return null;
          const [cx, cy] = poly.reduce((s, p) => [s[0] + p[0], s[1] + p[1]], [0, 0]).map((v) => v / poly.length);
          return (
            <g
              key={h.id}
              className="photo-hold"
              role={onHoldClick ? 'button' : undefined}
              tabIndex={onHoldClick ? 0 : undefined}
              aria-label={onHoldClick ? `${h.key} ${h.colorName}${role ? ` · ${ROLE_LETTER[role]}` : ''}` : undefined}
              onClick={() => onHoldClick && !pz.wasDrag() && onHoldClick(h.id)}
            >
              <polygon points={pts(poly)} />
              {role && (
                <text x={cx} y={cy} className="role-letter" textAnchor="middle">
                  {ROLE_LETTER[role]}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    </div>
  );
}

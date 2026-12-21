// 2D 정면도 (PRD US-002): 섹션 하나를 정면에서 펼친 그림. three.js 없이 SVG로 그림
//  - 섹션 윤곽: 연한 회색 선, 꺾이는 선: 점선, 면마다 각도 글자 ("30°")
//  - 홀드: 벽 위 위치에 종류별 모양 + 실제 색. 문제 강조 때 나머지는 흐리게 (공식 20%, 유저 문제 10%, 고르는 중 45%), 역할 글자(S/H/F/T)
//  - 깜빡임 강조, 막힌 지점 주황 테두리
//  - 홀드 터치 영역은 화면에서 최소 32px
import { useEffect, useMemo, useState } from 'react';
import type { HoldRow } from '../../api/types.ts';
import { elevationViewport, holdTo2d, type Elevation } from '../../domain/elevation.ts';
import { HOLD_TYPES, ROLE_COLOR, ROLE_LETTER, ROLE_LABEL, type HoldRole } from '../../domain/holds.ts';
import { usePanZoom, type Box } from './usePanZoom.ts';

const FACET_FILL: Record<string, string> = {
  plywood: '#f0e5d3',
  panel: '#c9cacf',
  panelDark: '#bcbdc3',
  panelLight: '#d6d7db',
};
const PAD = 20;

/** 강조할 때 나머지 홀드를 얼마나 흐리게: 공식 문제 / 유저 문제(더 어둡게, US-015) / 홀드 고르는 중(흐려도 누를 수 있게, US-013) */
export type DimLevel = 'official' | 'user' | 'pick';

export interface WallElevationProps {
  elevation: Elevation;
  holds: HoldRow[];
  /** 문제 홀드와 역할. 있으면 나머지 홀드를 흐리게 */
  emphasis?: Map<string, HoldRole> | null;
  /** 깜빡이며 강조할 홀드 */
  blink?: string[];
  /** 막힌 지점: 홀드 id → 사람 수 */
  stuck?: Map<string, number>;
  /** 고른 홀드 (홀드로 문제 찾기) */
  selected?: string | null;
  onHoldClick?: (holdId: string) => void;
  /** 작은 미리보기: 확대·누르기·글자 없음 */
  compact?: boolean;
  /** 처음 화면에 담을 영역: 'emphasis'면 강조한 홀드 둘레 */
  fitTo?: 'all' | 'emphasis';
  dim?: DimLevel;
  label: string;
}

function holdShape(h: HoldRow, x: number, y: number) {
  const def = HOLD_TYPES[h.type];
  const w = h.sizeWcm;
  const hh = h.sizeHcm;
  const t = `rotate(${-h.rotDeg} ${x} ${y})`;
  switch (def.shape) {
    case 'bar':
      return <rect x={x - w / 2} y={y - hh / 2} width={w} height={hh} rx={Math.min(w, hh) / 2} transform={t} />;
    case 'circle':
      return <circle cx={x} cy={y} r={(w + hh) / 4} />;
    case 'ring':
      return <circle cx={x} cy={y} r={(w + hh) / 4} strokeWidth={Math.max(2, w / 5)} className="ring" />;
    case 'poly': {
      const pts = [
        [-w / 2, hh / 2],
        [w / 2, hh / 2],
        [w / 4, -hh / 2],
        [-w / 4, -hh / 2],
      ];
      return <polygon points={pts.map(([px, py]) => `${x + px},${y + py}`).join(' ')} transform={t} />;
    }
    case 'blob':
      return (
        <path
          d={`M${x - w / 2},${y} C${x - w / 2},${y - hh * 0.7} ${x + w * 0.3},${y - hh * 0.6} ${x + w / 2},${y - hh * 0.1} C${x + w * 0.6},${y + hh * 0.5} ${x - w * 0.2},${y + hh * 0.6} ${x - w / 2},${y} Z`}
          transform={t}
        />
      );
    default:
      return <ellipse cx={x} cy={y} rx={w / 2} ry={hh / 2} transform={t} />;
  }
}

export function WallElevation({
  elevation,
  holds,
  emphasis,
  blink,
  stuck,
  selected,
  onHoldClick,
  compact,
  fitTo = 'all',
  dim = 'official',
  label,
}: WallElevationProps) {
  const vp = useMemo(() => elevationViewport(elevation, PAD), [elevation]);
  const placed = useMemo(
    () =>
      holds.map((h) => {
        const [x, y] = vp.toSvg(holdTo2d(elevation, h.facet, h.pos));
        return { h, x, y, r: Math.max(h.sizeWcm, h.sizeHcm) / 2 };
      }),
    [holds, elevation, vp],
  );

  const focus = useMemo<Box | null>(() => {
    if (fitTo !== 'emphasis' || !emphasis?.size) return null;
    const pts = placed.filter((p) => emphasis.has(p.h.id));
    if (!pts.length) return null;
    const x0 = Math.min(...pts.map((p) => p.x)) - 60;
    const x1 = Math.max(...pts.map((p) => p.x)) + 60;
    const y0 = Math.min(...pts.map((p) => p.y)) - 60;
    const y1 = Math.max(...pts.map((p) => p.y)) + 60;
    return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
  }, [fitTo, emphasis, placed]);

  const pz = usePanZoom(vp.width, vp.height, compact ? null : focus);

  // 터치 영역 32px → viewBox 단위 (확대할 때마다 다시 계산)
  const [minHit, setMinHit] = useState(16);
  const unitsPerPx = pz.unitsPerPx;
  const vbW = pz.vb.w;
  useEffect(() => {
    if (!compact) setMinHit(16 * unitsPerPx());
  }, [unitsPerPx, compact, vbW]);

  const interactive = !!onHoldClick && !compact;
  const dimmed = !!emphasis && emphasis.size > 0;
  const blinkSet = new Set(blink ?? []);
  const unit = pz.vb.w / vp.width; // 확대할수록 글자·선을 화면 기준으로 일정하게
  const textScale = compact ? 1 : Math.max(0.35, unit);

  // 흐린 홀드 먼저, 강조 홀드는 위에
  const ordered = dimmed ? [...placed].sort((a, b) => Number(emphasis!.has(a.h.id)) - Number(emphasis!.has(b.h.id))) : placed;

  return (
    <div className={`elevation${compact ? ' compact' : ''}${pz.zoomed ? ' zoomed' : ''}${dim !== 'official' ? ` dim-${dim}` : ''}`}>
      <svg
        ref={pz.svgRef}
        viewBox={compact ? `0 0 ${vp.width} ${vp.height}` : pz.viewBox}
        role="img"
        aria-label={label}
        preserveAspectRatio="xMidYMid meet"
        {...(compact ? {} : pz.handlers)}
      >
        <g className="facets">
          {elevation.facets.map((ef) => (
            <polygon
              key={ef.facet.id}
              points={ef.points2d.map((p) => vp.toSvg(p).join(',')).join(' ')}
              fill={FACET_FILL[ef.facet.color] ?? '#dddddd'}
            />
          ))}
        </g>
        <g className="outline" strokeWidth={compact ? 3 : 2.5 * textScale}>
          {elevation.outline.map(([a, b], i) => {
            const [x1, y1] = vp.toSvg(a);
            const [x2, y2] = vp.toSvg(b);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </g>
        <g className="folds" strokeWidth={compact ? 2 : 2 * textScale} strokeDasharray={`${10 * textScale} ${8 * textScale}`}>
          {elevation.folds.map((f, i) => {
            const [x1, y1] = vp.toSvg(f.a);
            const [x2, y2] = vp.toSvg(f.b);
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
          })}
        </g>
        {!compact && (
          <g className="angles" fontSize={22 * textScale}>
            {elevation.facets
              .filter((ef) => ef.facet.area > 0.8)
              .map((ef) => {
                const [cx, cy] = vp.toSvg([
                  ef.points2d.reduce((s, p) => s + p[0], 0) / ef.points2d.length,
                  ef.points2d.reduce((s, p) => s + p[1], 0) / ef.points2d.length,
                ]);
                return (
                  <text key={ef.facet.id} x={cx} y={cy} textAnchor="middle">
                    {Math.round(ef.facet.angleDeg)}°
                  </text>
                );
              })}
          </g>
        )}
        <g className="holds">
          {ordered.map(({ h, x, y, r }) => {
            const role = emphasis?.get(h.id);
            const faded = dimmed && !role;
            const stuckN = stuck?.get(h.id);
            const name = `${h.key} ${HOLD_TYPES[h.type].label} ${h.colorName}${role ? ` · ${ROLE_LABEL[role]}` : ''}`;
            return (
              <g
                key={h.id}
                className={`hold${faded ? ' faded' : ''}${role ? ' on' : ''}${selected === h.id ? ' selected' : ''}`}
                data-hold={h.key}
                {...(interactive
                  ? {
                      role: 'button',
                      tabIndex: faded && dim !== 'pick' ? -1 : 0,
                      'aria-label': name,
                      onClick: () => !pz.wasDrag() && onHoldClick!(h.id),
                      onKeyDown: (e: React.KeyboardEvent) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          onHoldClick!(h.id);
                        }
                      },
                    }
                  : {})}
              >
                {interactive && <circle className="hit" cx={x} cy={y} r={Math.max(r, minHit)} />}
                <g fill={h.colorHex} stroke="#1d1d1f" strokeWidth={h.kind === 'volume' ? 2 : 1.4}>
                  {holdShape(h, x, y)}
                </g>
                {blinkSet.has(h.id) && <circle className="blink" cx={x} cy={y} r={r + 8} />}
                {selected === h.id && <circle className="sel" cx={x} cy={y} r={r + 7} strokeWidth={3 * textScale} />}
                {stuckN != null && (
                  <>
                    <circle className="stuck" cx={x} cy={y} r={r + 6} />
                    {!compact && (
                      <text className="stuck-label" x={x} y={y - r - 12} fontSize={16 * textScale} textAnchor="middle">
                        막힘 {stuckN}명
                      </text>
                    )}
                  </>
                )}
                {role && !compact && (
                  <g transform={`translate(${x + r * 0.75 + 7 * textScale} ${y - r * 0.75 - 7 * textScale}) scale(${textScale})`}>
                    <circle r={13} fill={ROLE_COLOR[role]} stroke="#fff" strokeWidth={2.5} />
                    <text y={5.5} textAnchor="middle" className="role-letter">
                      {ROLE_LETTER[role]}
                    </text>
                  </g>
                )}
              </g>
            );
          })}
        </g>
      </svg>
      {!compact && (
        <div className="zoom-buttons">
          <button type="button" onClick={pz.zoomIn} aria-label="확대">
            +
          </button>
          <button type="button" onClick={pz.zoomOut} aria-label="축소" disabled={!pz.zoomed}>
            −
          </button>
          <button type="button" onClick={pz.reset} aria-label="전체 보기" disabled={!pz.zoomed}>
            ⤢
          </button>
        </div>
      )}
    </div>
  );
}

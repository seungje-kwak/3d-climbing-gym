// 역할 팔레트 (US-013): 역할(시작 S · 손 H · 발 F · 완등 T)을 고르고 홀드를 누르면 지정. 2D 만들기 화면과 3D pick 모드가 함께 씀
import { ROLE_COLOR, ROLE_LABEL, ROLE_LETTER, type HoldRole } from '../../domain/holds.ts';

const ROLES: HoldRole[] = ['start', 'hand', 'foot', 'top'];

/** 역할 팔레트: 고른 역할로 홀드를 누르면 지정 (US-013) */
export function RolePalette({ role, onRole, counts }: { role: HoldRole; onRole: (r: HoldRole) => void; counts: Record<HoldRole, number> }) {
  return (
    <div className="palette" role="radiogroup" aria-label="홀드 역할">
      {ROLES.map((r) => (
        <button key={r} type="button" role="radio" aria-checked={role === r} onClick={() => onRole(r)} data-role={r}>
          <span className="palette-letter" style={{ background: ROLE_COLOR[r] }} aria-hidden>
            {ROLE_LETTER[r]}
          </span>
          <span className="palette-label">{ROLE_LABEL[r]}</span>
          <span className="palette-count" aria-label={`${counts[r]}개`}>
            {counts[r]}
          </span>
        </button>
      ))}
    </div>
  );
}

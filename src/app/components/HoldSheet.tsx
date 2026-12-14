// 홀드를 눌러 문제 찾기 (US-008): 그 홀드가 속한 공식 문제 + 그 홀드를 쓰는 활성 유저 문제 (최대 20개, "더 보기")
import { useState } from 'react';
import { HOLD_TYPES } from '../../domain/holds.ts';
import { isActive, type GymView } from '../gymView.ts';
import { Sheet } from './Sheet.tsx';
import { ProblemRow } from './ProblemRow.tsx';
import { Empty } from './States.tsx';
import { View3DButton } from './View3DButton.tsx';

const PAGE = 20;

export function HoldSheet({ view, holdId, onClose, in3d }: { view: GymView; holdId: string; onClose: () => void; in3d?: boolean }) {
  const [shown, setShown] = useState(PAGE);
  const hold = view.holdById.get(holdId);
  if (!hold) return null;
  const all = (view.problemsByHold.get(holdId) ?? []).filter((p) => p.status === 'active' && (p.kind === 'official' || isActive(p, view)));
  const official = all.filter((p) => p.kind === 'official');
  const user = all.filter((p) => p.kind === 'user').sort((a, b) => b.videoCount - a.videoCount);
  return (
    <Sheet
      title={
        <>
          <span className="hold-dot" style={{ background: hold.colorHex }} aria-hidden /> {hold.key} · {hold.colorName}{' '}
          {HOLD_TYPES[hold.type].label}
        </>
      }
      onClose={onClose}
    >
      {all.length === 0 && <Empty>이 홀드를 쓰는 문제가 아직 없어요</Empty>}
      {official.length > 0 && (
        <section>
          <h3 className="list-title">공식 문제</h3>
          <ul className="problem-list">
            {official.map((p) => (
              <ProblemRow key={p.id} p={p} view={view} />
            ))}
          </ul>
        </section>
      )}
      {user.length > 0 && (
        <section>
          <h3 className="list-title">이 홀드를 쓰는 유저 문제</h3>
          <ul className="problem-list">
            {user.slice(0, shown).map((p) => (
              <ProblemRow key={p.id} p={p} view={view} />
            ))}
          </ul>
          {user.length > shown && (
            <button type="button" className="btn btn-ghost" onClick={() => setShown((n) => n + PAGE)}>
              더 보기 ({user.length - shown}개)
            </button>
          )}
        </section>
      )}
      {!in3d && (
        <div className="sheet-actions">
          <View3DButton holds={[holdId]} label="이 홀드 3D로 보기" small />
        </div>
      )}
    </Sheet>
  );
}

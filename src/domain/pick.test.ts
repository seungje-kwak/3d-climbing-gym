import { describe, expect, it } from 'vitest';
import { emptyPick, isFull, pickEmphasis, pickReducer, roleCounts, startHistory, toggleHold, type PickHistory } from './pick.ts';

const run = (h: PickHistory, ...actions: Parameters<typeof pickReducer>[1][]) => actions.reduce(pickReducer, h);

describe('홀드 고르기 (US-013)', () => {
  it('역할 지정 → 같은 역할로 다시 누르면 해제 → 다른 역할이면 역할만 바꿈', () => {
    let s = toggleHold(emptyPick('comp-2'), 'H1', 'start');
    expect(s.holds).toEqual([{ holdId: 'H1', role: 'start' }]);
    s = toggleHold(s, 'H2', 'hand');
    s = toggleHold(s, 'H1', 'top');
    expect(s.holds).toEqual([
      { holdId: 'H1', role: 'top' },
      { holdId: 'H2', role: 'hand' },
    ]);
    s = toggleHold(s, 'H1', 'top');
    expect(s.holds).toEqual([{ holdId: 'H2', role: 'hand' }]);
  });

  it('40개가 차면 새 홀드는 더하지 않고, 이미 고른 홀드의 역할은 바꿀 수 있음', () => {
    let s = emptyPick('comp-1');
    for (let i = 0; i < 40; i++) s = toggleHold(s, `H${i}`, 'foot');
    expect(isFull(s)).toBe(true);
    expect(toggleHold(s, 'H99', 'hand')).toBe(s);
    expect(toggleHold(s, 'H0', 'start').holds[0]).toEqual({ holdId: 'H0', role: 'start' });
  });

  it('역할별 개수와 강조 지도', () => {
    const holds = [
      { holdId: 'a', role: 'start' as const },
      { holdId: 'b', role: 'start' as const },
      { holdId: 'c', role: 'foot' as const },
      { holdId: 'd', role: 'top' as const },
    ];
    expect(roleCounts(holds)).toEqual({ start: 2, hand: 0, foot: 1, top: 1 });
    expect(pickEmphasis(holds).get('c')).toBe('foot');
  });
});

describe('되돌리기·다시 하기·전체 지우기', () => {
  const t = (holdId: string, role: 'start' | 'hand' | 'foot' | 'top' = 'hand') => ({ type: 'toggle' as const, holdId, role });

  it('되돌리고 다시 하기, 새 동작을 하면 다시 하기 기록은 사라짐', () => {
    let h = run(startHistory(emptyPick('comp-2')), t('H1', 'start'), t('H2'), t('H3', 'top'));
    expect(h.present.holds).toHaveLength(3);
    h = run(h, { type: 'undo' }, { type: 'undo' });
    expect(h.present.holds.map((x) => x.holdId)).toEqual(['H1']);
    h = run(h, { type: 'redo' });
    expect(h.present.holds.map((x) => x.holdId)).toEqual(['H1', 'H2']);
    h = run(h, t('H9'));
    expect(h.future).toEqual([]);
    expect(run(h, { type: 'redo' })).toBe(h);
  });

  it('전체 지우기도 되돌릴 수 있음. 비어 있으면 기록을 남기지 않음', () => {
    let h = run(startHistory(emptyPick('comp-2')), t('H1'), t('H2'), { type: 'clear' });
    expect(h.present.holds).toEqual([]);
    expect(run(h, { type: 'clear' })).toBe(h);
    h = run(h, { type: 'undo' });
    expect(h.present.holds).toHaveLength(2);
  });

  it('섹션을 바꾸면 고른 홀드를 비우고, 되돌리면 섹션까지 돌아옴', () => {
    let h = run(startHistory(emptyPick('comp-2')), t('H1'), { type: 'section', sectionId: 'comp-1' });
    expect(h.present).toEqual({ sectionId: 'comp-1', holds: [] });
    expect(run(h, { type: 'section', sectionId: 'comp-1' })).toBe(h);
    h = run(h, { type: 'undo' });
    expect(h.present).toEqual({ sectionId: 'comp-2', holds: [{ holdId: 'H1', role: 'hand' }] });
  });

  it('바뀌지 않는 동작은 같은 객체, 불러오기는 기록을 비움', () => {
    const h0 = startHistory(emptyPick());
    expect(run(h0, { type: 'undo' })).toBe(h0);
    const h = run(h0, t('H1'), { type: 'load', state: { sectionId: 'comp-3', holds: [] } });
    expect(h).toEqual({ past: [], present: { sectionId: 'comp-3', holds: [] }, future: [] });
  });
});

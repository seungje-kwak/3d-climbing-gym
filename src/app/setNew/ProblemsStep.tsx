// 5단계: 문제 묶기 (PRD US-022). "문제 추가" → 테이프 색(10단계) → 홀드를 눌러 S(1~2)·H·T 지정, F는 골라도 되고 안 골라도 됨.
// 이름(비우면 "{섹션} {테이프 색} {n}")·스타일 태그·세터 이름·철거 예정일. 유저 문제와 같은 규칙으로 검사.
// 섹션 요약: 문제 수, 색별 수, 안 쓴 홀드
import { useMemo, useState } from 'react';
import type { WallSection } from '../../domain/geometry.ts';
import { buildElevation } from '../../domain/elevation.ts';
import { GRADES, gradeBadgeText, gradeById, type GradeId } from '../../domain/grades.ts';
import { ROLE_LETTER, type HoldRole } from '../../domain/holds.ts';
import { project } from '../../domain/photoAlign.ts';
import { PHOTO_SET_RULES, problemNames, sortProblems, validatePublishProblem, type PublishProblem } from '../../domain/photoSet.ts';
import { pickEmphasis, roleCounts, toggleHold } from '../../domain/pick.ts';
import { draftId, outlineIn, sectionTally, type DraftHold, type DraftProblem, type SetDraft } from '../../domain/setDraft.ts';
import { PROPOSABLE_GRADE_IDS, STYLE_TAGS, charCount, type StyleTag } from '../../domain/userProblem.ts';
import type { Vec2 } from '../../domain/vec.ts';
import { GradeChip } from '../components/GradeChip.tsx';
import { RolePalette } from '../components/RolePalette.tsx';
import { WallElevation } from '../components/WallElevation.tsx';
import { centroid, draftHoldRows } from './draftRows.ts';
import { PhotoCanvas } from './PhotoCanvas.tsx';
import { holdTitle } from './ReviewStep.tsx';

const TAPES = GRADES.filter((g) => (PROPOSABLE_GRADE_IDS as readonly string[]).includes(g.id));

const toPublish = (p: DraftProblem): PublishProblem => ({
  name: p.name,
  gradeId: p.gradeId,
  setterName: p.setterName,
  styleTags: p.styleTags,
  footRule: p.holds.some((h) => h.role === 'foot') ? 'selected' : 'free',
  plannedRemovalAt: p.plannedRemovalAt,
  holds: p.holds.map((h) => ({ key: h.holdId, role: h.role })),
});

export function problemErrors(p: DraftProblem, holds: readonly DraftHold[], setAt: string): string[] {
  return validatePublishProblem(toPublish(p), new Set(holds.map((h) => h.id)), setAt);
}

export function ProblemsStep({
  draft,
  section,
  onChange,
  onBack,
  onNext,
}: {
  draft: SetDraft;
  section: WallSection;
  onChange: (fn: (d: SetDraft) => SetDraft) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  const [role, setRole] = useState<HoldRole>('start');
  const [surface, setSurface] = useState<'photo' | 'elevation'>('photo');
  const [index, setIndex] = useState(0);
  const photo = draft.photos[Math.min(index, draft.photos.length - 1)];
  const elevation = useMemo(() => buildElevation(section), [section]);
  const rows = useMemo(() => draftHoldRows(draft.holds, section.id), [draft.holds, section.id]);
  const names = useMemo(() => {
    const sorted = sortProblems(draft.problems);
    const n = problemNames(sorted, section.label);
    return new Map(sorted.map((p, i) => [p.id, n[i]]));
  }, [draft.problems, section.label]);
  const tally = sectionTally(draft.holds, draft.problems);
  const cur = draft.problems.find((p) => p.id === editing) ?? null;
  const allOk =
    draft.problems.length >= PHOTO_SET_RULES.minProblems && draft.problems.every((p) => !problemErrors(p, draft.holds, draft.setAt).length);
  const usedBy = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of draft.problems) for (const h of p.holds) m.set(h.holdId, (m.get(h.holdId) ?? 0) + 1);
    return m;
  }, [draft.problems]);

  const update = (id: string, fn: (p: DraftProblem) => DraftProblem) =>
    onChange((d) => ({ ...d, problems: d.problems.map((p) => (p.id === id ? fn(p) : p)) }));

  const addProblem = (gradeId: GradeId) => {
    const p: DraftProblem = { id: draftId('q'), gradeId, name: '', setterName: '', styleTags: [], plannedRemovalAt: null, holds: [] };
    onChange((d) => ({ ...d, problems: [...d.problems, p] }));
    setEditing(p.id);
    setRole('start');
  };

  const tapHold = (holdId: string) => {
    if (!cur) return;
    const h = draft.holds.find((x) => x.id === holdId);
    if (!h || h.kind === 'volume') return;
    update(cur.id, (p) => ({ ...p, holds: toggleHold({ sectionId: section.id, holds: p.holds }, holdId, role).holds }));
    // 시작을 둘 고르면 손으로, 완등을 고르면 손으로 넘어감 (유저 문제 만들기와 같음)
    if (role === 'top') setRole('hand');
  };

  const emphasis = cur ? pickEmphasis(cur.holds) : null;
  const here = draft.holds.flatMap((h) => {
    const poly = h.kind === 'hold' ? outlineIn(h, photo.id) : null;
    return poly ? [{ h, poly }] : [];
  });
  const elsewhere = draft.holds
    .filter((h) => h.kind === 'hold' && !outlineIn(h, photo.id) && photo.camera)
    .map((h) => ({ h, p: project(photo.camera!, h.pos) }))
    .filter((x): x is { h: DraftHold; p: Vec2 } => !!x.p && x.p[0] >= 0 && x.p[1] >= 0 && x.p[0] <= photo.width && x.p[1] <= photo.height);

  return (
    <div className="editor-grid">
      <section className="editor-wall" aria-label="홀드 고르기">
        <div className="row wrap between">
          <div className="segmented" role="group" aria-label="벽 그림 고르기">
            <button type="button" aria-pressed={surface === 'photo'} onClick={() => setSurface('photo')}>
              사진
            </button>
            <button type="button" aria-pressed={surface === 'elevation'} onClick={() => setSurface('elevation')}>
              정면도
            </button>
          </div>
          {surface === 'photo' && draft.photos.length > 1 && (
            <div className="segmented" role="group" aria-label="사진 고르기">
              {draft.photos.map((p, i) => (
                <button key={p.id} type="button" aria-pressed={p.id === photo.id} onClick={() => setIndex(i)}>
                  {i + 1}
                </button>
              ))}
            </div>
          )}
        </div>
        {surface === 'photo' ? (
          <PhotoCanvas blobKey={photo.blobKey} width={photo.width} height={photo.height} label="문제 홀드 고르기" testId="problem-canvas">
            {(t) => (
              <g className={cur ? 'picking' : undefined}>
                {here.map(({ h, poly }) => {
                  const r = emphasis?.get(h.id);
                  const c = centroid(poly);
                  return (
                    <g
                      key={h.id}
                      className={`pick-hold${r ? ` on role-${r}` : ''}`}
                      role="button"
                      aria-label={`${holdTitle(h)}${r ? ` · ${ROLE_LETTER[r]}` : ''}`}
                      data-hold={h.id}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!t.wasDrag()) tapHold(h.id);
                      }}
                    >
                      <polygon points={poly.map((p) => p.join(',')).join(' ')} vectorEffect="non-scaling-stroke" />
                      <circle cx={c[0]} cy={c[1]} r={14 * t.k} className="hit" />
                      {r && (
                        <text x={c[0]} y={c[1] + 6 * t.k} fontSize={18 * t.k} textAnchor="middle" className="role-letter">
                          {ROLE_LETTER[r]}
                        </text>
                      )}
                    </g>
                  );
                })}
                {elsewhere.map(({ h, p }) => {
                  const r = emphasis?.get(h.id);
                  return (
                    <g
                      key={h.id}
                      className={`pick-hold elsewhere${r ? ` on role-${r}` : ''}`}
                      role="button"
                      aria-label={`${holdTitle(h)} (다른 사진)${r ? ` · ${ROLE_LETTER[r]}` : ''}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!t.wasDrag()) tapHold(h.id);
                      }}
                    >
                      <circle cx={p[0]} cy={p[1]} r={9 * t.k} vectorEffect="non-scaling-stroke" />
                      {r && (
                        <text x={p[0]} y={p[1] + 6 * t.k} fontSize={18 * t.k} textAnchor="middle" className="role-letter">
                          {ROLE_LETTER[r]}
                        </text>
                      )}
                    </g>
                  );
                })}
              </g>
            )}
          </PhotoCanvas>
        ) : (
          <WallElevation
            elevation={elevation}
            holds={rows}
            emphasis={emphasis}
            dim={cur ? 'pick' : 'official'}
            onHoldClick={cur ? tapHold : undefined}
            label={`${section.label} 초안 정면도`}
          />
        )}
        {cur ? (
          <RolePalette role={role} onRole={setRole} counts={roleCounts(cur.holds)} />
        ) : (
          <p className="muted small">문제를 추가하거나 고르면 홀드를 눌러 묶을 수 있어요.</p>
        )}
      </section>

      <section className="stack" aria-label="문제">
        {cur ? (
          <ProblemEditor
            p={cur}
            defaultName={names.get(cur.id) ?? ''}
            setAt={draft.setAt}
            errors={problemErrors(cur, draft.holds, draft.setAt)}
            onChange={(fn) => update(cur.id, fn)}
            onDelete={() => {
              onChange((d) => ({ ...d, problems: d.problems.filter((p) => p.id !== cur.id) }));
              setEditing(null);
            }}
            onDone={() => setEditing(null)}
          />
        ) : (
          <>
            <div className="newset-summary" data-testid="set-tally">
              <strong>문제 {tally.problems}개</strong>
              {tally.byGrade.length > 0 && (
                <span className="row wrap">
                  {tally.byGrade.map((g) => (
                    <span key={g.gradeId} className="row">
                      <GradeChip gradeId={g.gradeId} showLabel={false} /> {g.count}
                    </span>
                  ))}
                </span>
              )}
              <span className="muted small">안 쓴 홀드 {tally.unusedHolds}개</span>
            </div>
            {draft.problems.length > 0 && (
              <ul className="draft-problems">
                {sortProblems(draft.problems).map((p) => {
                  const errs = problemErrors(p, draft.holds, draft.setAt);
                  return (
                    <li key={p.id}>
                      <button type="button" className="draft-problem" onClick={() => setEditing(p.id)}>
                        <GradeChip gradeId={p.gradeId} showLabel={false} />
                        <span className="draft-problem-name">{names.get(p.id)}</span>
                        <span className={errs.length ? 'danger-text small' : 'muted small'}>
                          {errs.length ? `고칠 것 ${errs.length}` : `홀드 ${p.holds.length}`}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            <fieldset className="field">
              <legend className="field-label" id="tape-add">
                문제 추가 · 테이프 색
              </legend>
              <div className="grade-pick" role="group" aria-labelledby="tape-add">
                {TAPES.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    className="chip"
                    onClick={() => addProblem(g.id)}
                    aria-label={`${g.label} 문제 추가`}
                    data-grade={g.id}
                  >
                    <span className="grade-swatch" style={{ background: g.hex, color: g.ink }} aria-hidden>
                      {gradeBadgeText(g)}
                    </span>
                    <span className="chip-text">{g.label}</span>
                  </button>
                ))}
              </div>
            </fieldset>
            {usedBy.size > 0 && <p className="muted small">한 홀드를 여러 문제에 써도 돼요.</p>}
            <div className="editor-actions">
              <button type="button" className="btn btn-outline" onClick={onBack}>
                확인·고치기로
              </button>
              <button type="button" className="btn" disabled={!allOk} onClick={onNext} data-testid="step-next">
                비교·공개로
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

function ProblemEditor({
  p,
  defaultName,
  setAt,
  errors,
  onChange,
  onDelete,
  onDone,
}: {
  p: DraftProblem;
  defaultName: string;
  setAt: string;
  errors: string[];
  onChange: (fn: (p: DraftProblem) => DraftProblem) => void;
  onDelete: () => void;
  onDone: () => void;
}) {
  return (
    <div className="form" data-testid="problem-editor">
      <fieldset className="field">
        <legend className="field-label" id="tape-edit">
          테이프 색
        </legend>
        <div className="grade-pick" role="radiogroup" aria-labelledby="tape-edit">
          {TAPES.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              className="chip"
              aria-checked={p.gradeId === g.id}
              aria-label={g.label}
              onClick={() => onChange((x) => ({ ...x, gradeId: g.id }))}
            >
              <span className="grade-swatch" style={{ background: g.hex, color: g.ink }} aria-hidden>
                {gradeBadgeText(g)}
              </span>
            </button>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span className="field-label">
          이름
          <span className="counter">
            {charCount(p.name.trim())}/{PHOTO_SET_RULES.nameMax}
          </span>
        </span>
        <input
          value={p.name}
          placeholder={defaultName}
          maxLength={PHOTO_SET_RULES.nameMax * 2}
          onChange={(e) => onChange((x) => ({ ...x, name: e.target.value }))}
        />
      </label>
      <label className="field">
        <span className="field-label">세터 표시 이름</span>
        <input
          value={p.setterName}
          maxLength={PHOTO_SET_RULES.setterMax * 2}
          placeholder="비우면 표시 안 함"
          onChange={(e) => onChange((x) => ({ ...x, setterName: e.target.value }))}
        />
      </label>
      <label className="field">
        <span className="field-label">철거 예정일</span>
        <input
          type="date"
          min={setAt}
          value={p.plannedRemovalAt ?? ''}
          onChange={(e) => onChange((x) => ({ ...x, plannedRemovalAt: e.target.value || null }))}
        />
        <span className="muted small field-note">비우면 세트의 철거 예정일</span>
      </label>
      <fieldset className="field">
        <legend className="field-label" id="style-edit">
          스타일 태그 <span className="muted small">여러 개 골라도 돼요</span>
        </legend>
        <div className="tag-pick" role="group" aria-labelledby="style-edit">
          {STYLE_TAGS.map((t: StyleTag) => {
            const on = p.styleTags.includes(t);
            return (
              <button
                key={t}
                type="button"
                className="chip"
                aria-pressed={on}
                onClick={() => onChange((x) => ({ ...x, styleTags: on ? x.styleTags.filter((s) => s !== t) : [...x.styleTags, t] }))}
              >
                {t}
              </button>
            );
          })}
        </div>
      </fieldset>
      <p className="muted small">
        {gradeById(p.gradeId).label} · 홀드 {p.holds.length}개 · 발 {p.holds.some((h) => h.role === 'foot') ? '고른 것만' : '자유'}
      </p>
      {errors.length > 0 && (
        <ul className="error small" data-testid="problem-errors">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}
      <div className="editor-actions">
        <button type="button" className="btn btn-danger btn-outline" onClick={onDelete}>
          문제 지우기
        </button>
        <button type="button" className="btn" onClick={onDone} data-testid="problem-done">
          목록으로
        </button>
      </div>
    </div>
  );
}

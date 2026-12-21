// 유저 문제 만들기·고치기 (PRD US-013·014)
//  - 섹션을 고르고, 정면도(또는 세팅 사진)에서 역할 팔레트(S/H/F/T)를 고른 뒤 홀드를 눌러 지정. 같은 역할로 다시 누르면 해제
//  - 되돌리기·다시 하기·전체 지우기, 역할별 개수, 어긴 규칙을 문장으로, "3D로 고르기"(3D 월드 pick 모드)
//  - 이름·제안 난이도·발 규칙·설명·스타일 태그 → 임시 저장(나만) / 공개(공유 링크)
//  - 영상이 생긴 문제는 이름·설명만 고침. 지우기 (영상이 있으면 보관)
//  - 작업은 이 브라우저에 저절로 임시 저장되어 다시 열면 이어서 함 (problemDraft.ts)
import { useEffect, useReducer, useRef, useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { LoginPrompt } from '../RequireLogin.tsx';
import { useGym, type GymView } from '../gymView.ts';
import { IN_FRAME_DEMO } from '../buildMode.ts';
import { storage } from '../../api/storage.ts';
import { ErrorState, Skeleton } from '../components/States.tsx';
import { WallView } from '../components/WallView.tsx';
import { IconBack, IconCube } from '../components/Icons.tsx';
import { NotFoundPage } from './NotFoundPage.tsx';
import { GRADES, gradeBadgeText, type GradeId } from '../../domain/grades.ts';
import type { HoldRole } from '../../domain/holds.ts';
import { RolePalette } from '../components/RolePalette.tsx';
import {
  STYLE_TAGS,
  USER_PROBLEM_RULES,
  charCount,
  validateProblemHolds,
  validateProblemInfo,
  validateUserProblem,
  type CandidateHold,
} from '../../domain/userProblem.ts';
import {
  emptyPick,
  isFull,
  pickEmphasis,
  pickReducer,
  roleCounts,
  startHistory,
  type PickAction,
  type PickState,
} from '../../domain/pick.ts';
import {
  PICK_3D_FLAG,
  clearDraft,
  emptyInfo,
  loadDraft,
  pickParam,
  saveDraft,
  type ProblemDraft,
  type ProblemInfoDraft,
} from '../problemDraft.ts';
import type { MyProblem } from '../../api/types.ts';

const FOOT_LABEL = { selected: '고른 발만', free: '발 자유' } as const;

/** 홀드 정보가 있는 활성 세트가 있는 섹션 (US-013: 그런 세트에서만 만들 수 있음) */
export function pickableSections(view: GymView) {
  return view.sections.filter((s) => {
    const set = view.activeSet.get(s.id);
    return !!set && (view.holdsBySet.get(set.id)?.length ?? 0) > 0;
  });
}

/** 지금 벽에 없는 홀드(세트가 바뀜)나 다른 섹션 홀드는 임시 저장에서 뺌 */
function cleanPick(view: GymView, pick: PickState): PickState {
  const set = pick.sectionId ? view.activeSet.get(pick.sectionId) : undefined;
  if (!set) return { sectionId: pick.sectionId, holds: [] };
  return { ...pick, holds: pick.holds.filter((h) => view.holdById.get(h.holdId)?.setId === set.id) };
}

function holdLocked(view: GymView, p: MyProblem | null): string | null {
  if (!p) return null;
  if (p.lockVideos > 0) return `영상이 ${p.lockVideos}개 달린 문제라 홀드는 바꿀 수 없어요. 이름과 설명만 고칠 수 있어요.`;
  if (p.status === 'archived') return '보관한 문제예요. 이름과 설명만 고칠 수 있어요.';
  if (view.setById.get(p.setId)?.status !== 'active')
    return '벽이 새로 세팅되어 이 문제의 홀드는 이제 벽에 없어요. 이름과 설명만 고칠 수 있어요.';
  return null;
}

export default function ProblemEditorPage() {
  const { slug } = useParams();
  const { api, session } = useApi();
  const { view, isError, refetch } = useGym();
  const mine = useQuery({
    queryKey: ['my-problems', session?.userId],
    queryFn: () => api.listMyProblems(),
    enabled: !!session && !!slug,
  });

  if (!session) {
    return (
      <div className="page narrow">
        <h1>유저 문제 만들기</h1>
        <LoginPrompt action="유저 문제를 만들려면" />
      </div>
    );
  }
  if (isError || mine.isError) return <ErrorState onRetry={() => (isError ? refetch() : mine.refetch())} />;
  if (!view || (slug && !mine.data)) {
    return (
      <div className="page">
        <Skeleton height={320} />
      </div>
    );
  }
  const existing = slug ? (mine.data!.find((p) => p.slug === slug) ?? null) : null;
  // 방금 임시 저장한 문제는 목록을 다시 받는 중일 수 있음
  if (slug && !existing && mine.isFetching) {
    return (
      <div className="page">
        <Skeleton height={320} />
      </div>
    );
  }
  if (slug && (!existing || existing.status === 'hidden')) return <NotFoundPage what="내 문제" />;
  return <Editor key={existing?.id ?? 'new'} view={view} existing={existing} />;
}

type Done = { slug: string; name: string };

function Editor({ view, existing }: { view: GymView; existing: MyProblem | null }) {
  const { api } = useApi();
  const navigate = useNavigate();
  const location = useLocation();
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const problemId = existing?.id ?? null;
  const sections = pickableSections(view);
  const lockReason = holdLocked(view, existing);
  const locked = !!lockReason;

  // 처음 상태: 이 브라우저의 임시 저장 > 고치는 문제 > 새 문제 (주소의 섹션 또는 첫 섹션)
  const [start] = useState(() => {
    const base: { pick: PickState; info: ProblemInfoDraft } = existing
      ? {
          pick: { sectionId: existing.sectionId, holds: existing.holds.map((h) => ({ ...h })) },
          info: {
            name: existing.name,
            proposedGradeId: existing.gradeId,
            footRule: existing.footRule,
            description: existing.description,
            styleTags: [...existing.styleTags],
          },
        }
      : {
          pick: emptyPick(sections.find((s) => s.id === params.get('section'))?.id ?? sections[0]?.id ?? null),
          info: emptyInfo(),
        };
    const draft = loadDraft(problemId);
    if (!draft) return { base, pick: base.pick, info: base.info, restored: null as ProblemDraft | null };
    // 홀드가 잠긴 문제는 임시 저장에서 이름·설명만 가져옴
    if (locked) {
      return { base, pick: base.pick, info: { ...base.info, name: draft.info.name, description: draft.info.description }, restored: draft };
    }
    return { base, pick: cleanPick(view, draft.pick), info: { ...emptyInfo(), ...draft.info }, restored: draft };
  });
  const [fromPick3d] = useState(() => storage.get(PICK_3D_FLAG) === '1');
  useEffect(() => storage.remove(PICK_3D_FLAG), []);

  const [hist, dispatch] = useReducer(pickReducer, start.pick, startHistory);
  const [info, setInfoState] = useState<ProblemInfoDraft>(start.info);
  const [role, setRole] = useState<HoldRole>('start');
  const [showRestored, setShowRestored] = useState(!!start.restored && !fromPick3d);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<Done | null>(null);
  const [confirm, setConfirm] = useState(false);
  const [copied, setCopied] = useState('');
  const errorsRef = useRef<HTMLDivElement>(null);
  const dirty = useRef(!!start.restored);
  const savedNotice = (location.state as { saved?: string } | null)?.saved ?? '';

  const pick = hist.present;
  const set = locked ? view.setById.get(existing!.setId) : pick.sectionId ? view.activeSet.get(pick.sectionId) : undefined;

  // 바뀔 때마다 이 브라우저에 임시 저장
  useEffect(() => {
    if (dirty.current && !done) saveDraft({ problemId, pick, info });
  }, [problemId, pick, info, done]);

  const act = (a: PickAction) => {
    dirty.current = true;
    setNote('');
    dispatch(a);
  };
  const setInfo = (patch: Partial<ProblemInfoDraft>) => {
    dirty.current = true;
    setInfoState((cur) => ({ ...cur, ...patch }));
  };

  function onHold(holdId: string) {
    const h = view.holdById.get(holdId);
    if (!h || !set || h.setId !== set.id) return;
    if (isFull(pick) && !pick.holds.some((x) => x.holdId === holdId)) {
      setNote(`홀드는 ${USER_PROBLEM_RULES.maxHolds}개까지 고를 수 있어요`);
      return;
    }
    act({ type: 'toggle', holdId, role });
  }

  function startOver() {
    clearDraft(problemId);
    dirty.current = false;
    dispatch({ type: 'load', state: start.base.pick });
    setInfoState(start.base.info);
    setShowRestored(false);
    setErrors([]);
  }

  const candidates: CandidateHold[] = pick.holds.map((h) => {
    const row = view.holdById.get(h.holdId);
    return { key: h.holdId, role: h.role, sectionId: row?.sectionId ?? '?', setId: row?.setId ?? '?' };
  });
  const counts = roleCounts(pick.holds);
  const input = { ...info, proposedGradeId: info.proposedGradeId ?? '' };
  const holdErrors = locked ? [] : validateProblemHolds(candidates, set?.id);

  const isActive = existing?.status === 'active' || existing?.status === 'archived';
  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: ['gym'] });
    void queryClient.invalidateQueries({ queryKey: ['my-problems'] });
  };
  const showErrors = (errs: string[]) => {
    setErrors(errs);
    requestAnimationFrame(() => errorsRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
  };

  async function save(status: 'draft' | 'active') {
    setErrors([]);
    setNote('');
    const errs = locked
      ? validateProblemInfo({ ...input, proposedGradeId: existing!.gradeId, footRule: existing!.footRule, styleTags: existing!.styleTags })
      : validateUserProblem({ ...input, holds: candidates, status }, { activeSetId: set?.id });
    if (errs.length) return showErrors(errs);
    setBusy(true);
    const r = await api.saveUserProblem({
      id: problemId ?? undefined,
      sectionId: locked ? existing!.sectionId : pick.sectionId!,
      name: info.name,
      proposedGradeId: (locked ? existing!.gradeId : info.proposedGradeId) as GradeId,
      footRule: info.footRule,
      description: info.description.trim(),
      styleTags: info.styleTags,
      status,
      holds: pick.holds,
    });
    setBusy(false);
    if (!r.ok) return showErrors(r.errors);
    clearDraft(problemId);
    dirty.current = false;
    refresh();
    if (status === 'draft') {
      navigate(`/gym/ara/problems/${r.value.slug}/edit`, { replace: true, state: { saved: '임시 저장했어요. 나만 볼 수 있어요' } });
    } else if (!isActive) {
      setDone({ slug: r.value.slug, name: info.name.trim() });
      scrollTo({ top: 0 });
    } else {
      navigate(`/gym/ara/problems/${r.value.slug}`, { replace: true });
    }
  }

  /** 공개한 뒤 같은 화면에서 새 문제 시작 (섹션은 그대로) */
  function another() {
    dirty.current = false;
    dispatch({ type: 'load', state: emptyPick(pick.sectionId) });
    setInfoState(emptyInfo());
    setErrors([]);
    setShowRestored(false);
    setDone(null);
  }

  async function remove() {
    if (!existing) return;
    setBusy(true);
    const r = await api.deleteUserProblem(existing.id);
    setBusy(false);
    if (!r.ok) return showErrors(r.errors);
    clearDraft(problemId);
    refresh();
    navigate('/record', {
      replace: true,
      state: { notice: r.value === 'archived' ? '영상이 달려 있어서 문제를 지우지 않고 보관했어요' : '문제를 지웠어요' },
    });
  }

  if (done) {
    const path = `/gym/ara/problems/${done.slug}`;
    const url = IN_FRAME_DEMO ? '' : `${window.location.origin}${path}`;
    return (
      <div className="page narrow">
        <div className="card upload-done" data-testid="problem-published">
          <h1>공개했어요</h1>
          <p>
            <strong>{done.name}</strong> 문제를 이제 누구나 보고, 영상을 올릴 수 있어요.
          </p>
          {url ? (
            <div className="share-link">
              <input readOnly value={url} aria-label="공유 링크" onFocus={(e) => e.currentTarget.select()} />
              <button
                type="button"
                className="btn btn-small"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(url);
                    setCopied('링크를 복사했어요');
                  } catch {
                    setCopied('복사하지 못했어요. 링크를 길게 눌러 복사해 주세요');
                  }
                }}
              >
                복사
              </button>
            </div>
          ) : (
            <p className="muted small">시연 페이지에서는 문제 링크를 따로 만들 수 없어요</p>
          )}
          {copied && (
            <p className="muted small" role="status">
              {copied}
            </p>
          )}
          <div className="row wrap">
            <Link to={path} className="btn">
              문제 보기
            </Link>
            <Link to={`/record/video?mode=file&problem=${done.slug}`} className="btn btn-ghost">
              영상 올리기
            </Link>
            {existing ? (
              <Link to="/gym/ara/problems/new" className="btn btn-ghost">
                하나 더 만들기
              </Link>
            ) : (
              <button type="button" className="btn btn-ghost" onClick={another}>
                하나 더 만들기
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }

  const nameLen = charCount(info.name.trim());
  const descLen = charCount(info.description);
  const backTo = existing && existing.status !== 'draft' ? `/gym/ara/problems/${existing.slug}` : '/record';

  return (
    <div className="page editor-page">
      <header className="page-head">
        <Link to={backTo} className="back">
          <IconBack /> {existing && existing.status !== 'draft' ? '문제' : '기록'}
        </Link>
        <h1>{existing ? '유저 문제 고치기' : '유저 문제 만들기'}</h1>
      </header>

      {savedNotice && !dirty.current && (
        <p className="callout ok-callout" role="status">
          {savedNotice}
        </p>
      )}
      {showRestored && start.restored && (
        <div className="callout" role="status" data-testid="draft-restored">
          <p>이 브라우저에 남겨 둔 작업을 이어서 해요.</p>
          <button type="button" className="btn btn-small btn-ghost" onClick={startOver}>
            {existing ? '저장된 상태로 되돌리기' : '새로 시작'}
          </button>
        </div>
      )}
      {lockReason && <p className="callout">{lockReason}</p>}
      {!sections.length && !existing && (
        <p className="callout warn">지금은 홀드 정보가 있는 세트가 없어요. 사진 세팅 등록 뒤에 만들 수 있어요.</p>
      )}

      <div className="editor-grid">
        <section className="editor-wall" aria-label="홀드 고르기">
          {!locked && sections.length > 0 && (
            <div className="chips" role="radiogroup" aria-label="섹션">
              {sections.map((s) => (
                <button
                  key={s.id}
                  type="button"
                  role="radio"
                  className="chip"
                  aria-checked={pick.sectionId === s.id}
                  onClick={() => {
                    if (pick.sectionId !== s.id && pick.holds.length)
                      setNote('섹션을 바꿔서 고른 홀드를 비웠어요. 되돌리기로 되살릴 수 있어요');
                    if (pick.sectionId !== s.id) act({ type: 'section', sectionId: s.id });
                  }}
                >
                  {s.label}
                </button>
              ))}
            </div>
          )}

          {set && (
            <WallView
              key={set.id}
              view={view}
              set={set}
              emphasis={pickEmphasis(pick.holds)}
              dim={locked ? 'user' : 'pick'}
              onHoldClick={locked ? undefined : onHold}
              view3d={
                locked ? (
                  <span />
                ) : (
                  <Link
                    to={`/gym/ara/3d?pick=${pickParam(problemId)}&section=${pick.sectionId}&from=${encodeURIComponent(location.pathname)}`}
                    className="btn btn-outline btn-small"
                    data-testid="pick-3d"
                    onClick={() => {
                      saveDraft({ problemId, pick, info });
                      storage.set(PICK_3D_FLAG, '1');
                    }}
                  >
                    <IconCube size={18} />
                    <span>3D로 고르기</span>
                  </Link>
                )
              }
            />
          )}

          {!locked && set && (
            <>
              <RolePalette role={role} onRole={setRole} counts={counts} />
              <div className="editor-tools">
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => act({ type: 'undo' })}
                  disabled={!hist.past.length}
                >
                  되돌리기
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => act({ type: 'redo' })}
                  disabled={!hist.future.length}
                >
                  다시 하기
                </button>
                <button
                  type="button"
                  className="btn btn-small btn-ghost"
                  onClick={() => act({ type: 'clear' })}
                  disabled={!pick.holds.length}
                >
                  전체 지우기
                </button>
                <span className="muted small hold-total">
                  모두 {pick.holds.length}/{USER_PROBLEM_RULES.maxHolds}
                </span>
              </div>
              {note && (
                <p className="muted small" role="status">
                  {note}
                </p>
              )}
              <RuleBox errors={holdErrors} empty={!pick.holds.length} />
            </>
          )}
        </section>

        <form
          className="form editor-form"
          noValidate
          onSubmit={(e: FormEvent) => {
            e.preventDefault();
            // 엔터로 실수로 공개하지 않게: 공개 전 문제는 임시 저장
            void save(isActive ? 'active' : 'draft');
          }}
        >
          <label className="field">
            <span className="field-label">
              문제 이름 <em className="req">필수</em>
              <span className={`counter${nameLen > USER_PROBLEM_RULES.nameMax ? ' error' : ''}`} aria-live="polite">
                {nameLen}/{USER_PROBLEM_RULES.nameMax}
              </span>
            </span>
            <input
              value={info.name}
              onChange={(e) => setInfo({ name: e.target.value })}
              maxLength={USER_PROBLEM_RULES.nameMax * 2}
              placeholder="예: 왼쪽 크림프 트래버스"
              autoComplete="off"
            />
          </label>

          <fieldset className="field" disabled={locked}>
            <legend className="field-label" id="grade-label">
              제안 난이도 <em className="req">필수</em>
            </legend>
            <div className="grade-pick" role="radiogroup" aria-labelledby="grade-label">
              {GRADES.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  role="radio"
                  className="chip"
                  aria-checked={info.proposedGradeId === g.id}
                  aria-label={g.label}
                  onClick={() => setInfo({ proposedGradeId: g.id })}
                >
                  <span className="grade-swatch" style={{ background: g.hex, color: g.ink }} aria-hidden>
                    {gradeBadgeText(g)}
                  </span>
                  <span className="chip-text">{g.label}</span>
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="field" disabled={locked}>
            <legend className="field-label" id="foot-label">
              발 규칙
            </legend>
            <div className="segmented" role="radiogroup" aria-labelledby="foot-label">
              {(Object.keys(FOOT_LABEL) as (keyof typeof FOOT_LABEL)[]).map((f) => (
                <button key={f} type="button" role="radio" aria-checked={info.footRule === f} onClick={() => setInfo({ footRule: f })}>
                  {FOOT_LABEL[f]}
                </button>
              ))}
            </div>
          </fieldset>

          <label className="field">
            <span className="field-label">
              설명
              <span className="counter" aria-live="polite">
                {descLen}/{USER_PROBLEM_RULES.descriptionMax}
              </span>
            </span>
            <textarea
              value={info.description}
              rows={3}
              maxLength={USER_PROBLEM_RULES.descriptionMax}
              placeholder="시작 자세, 금지 동작, 베타 힌트 등"
              onChange={(e) => setInfo({ description: e.target.value })}
            />
          </label>

          <fieldset className="field" disabled={locked}>
            <legend className="field-label" id="tags-label">
              스타일 태그 <span className="muted small">고르지 않아도 돼요</span>
            </legend>
            <div className="tag-pick" role="group" aria-labelledby="tags-label">
              {STYLE_TAGS.map((t) => {
                const on = info.styleTags.includes(t);
                return (
                  <button
                    key={t}
                    type="button"
                    className="chip"
                    aria-pressed={on}
                    onClick={() => setInfo({ styleTags: on ? info.styleTags.filter((x) => x !== t) : [...info.styleTags, t] })}
                  >
                    {t}
                  </button>
                );
              })}
            </div>
          </fieldset>

          {errors.length > 0 && (
            <div className="callout warn" role="alert" ref={errorsRef} data-testid="save-errors">
              <p>
                <strong>이것만 고치면 돼요</strong>
              </p>
              <ul>
                {errors.map((e) => (
                  <li key={e}>{e}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="editor-actions">
            {isActive || locked ? (
              <button type="submit" className="btn btn-block" disabled={busy}>
                {busy ? '저장하는 중…' : '저장'}
              </button>
            ) : (
              <>
                <button type="submit" className="btn btn-ghost" disabled={busy}>
                  임시 저장
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => save('active')}>
                  {busy ? '저장하는 중…' : '공개하기'}
                </button>
              </>
            )}
          </div>
          {!isActive && !locked && (
            <p className="muted small">임시 저장은 나만 볼 수 있어요. 공개하면 문제 목록에 나오고 공유 링크가 생겨요.</p>
          )}
        </form>
      </div>

      {existing && (
        <section className="danger-zone">
          {confirm ? (
            <div className="card" role="alertdialog" aria-label="문제 지우기 확인">
              <p>
                {existing.lockVideos > 0 ? (
                  <>
                    <strong>영상이 달린 문제라 지우지 않고 보관해요.</strong> 문제 목록에서는 빠지고, 영상과 문제 페이지는 남아요.
                  </>
                ) : (
                  <>
                    <strong>정말 지울까요?</strong> 지우면 되돌릴 수 없어요.
                  </>
                )}
              </p>
              <div className="row">
                <button type="button" className="btn btn-danger" onClick={remove} disabled={busy}>
                  {existing.lockVideos > 0 ? '보관하기' : '지우기'}
                </button>
                <button type="button" className="btn btn-ghost" onClick={() => setConfirm(false)} disabled={busy}>
                  그만두기
                </button>
              </div>
            </div>
          ) : (
            existing.status !== 'archived' && (
              <button type="button" className="btn btn-ghost danger-text" onClick={() => setConfirm(true)}>
                문제 지우기
              </button>
            )
          )}
        </section>
      )}
    </div>
  );
}

/** 규칙 검사 (US-014): 어긴 규칙을 문장으로 */
function RuleBox({ errors, empty }: { errors: string[]; empty: boolean }) {
  return (
    <div className={`rule-box${!empty && !errors.length ? ' ok' : ''}`} aria-live="polite" data-testid="rule-box">
      {empty ? (
        <p>역할을 고르고 홀드를 눌러 보세요. 시작 1~2개, 완등 1개, 시작·손·완등 합쳐 3개 이상이면 돼요. 같은 역할로 다시 누르면 빠져요.</p>
      ) : errors.length ? (
        <ul>
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      ) : (
        <p>✓ 규칙에 맞아요. 공개할 수 있어요.</p>
      )}
    </div>
  );
}

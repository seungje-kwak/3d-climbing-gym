// 공식 문제 관리 /admin/problems (US-017): 목록 → 고치기 (이름, 테이프 색, 세터 표시 이름, 세팅일, 철거 예정일,
// 상태(활성/숨김), 스타일 태그, 홀드 묶음) + 변경 이력. 세터·관리자 + 비밀번호 세션만 (서버 함수 official-problems가 다시 확인)
// 홀드 묶음은 유저 문제 만들기와 같은 고르기 화면(정면도 + 역할 팔레트)을 씀. 영상이 달린 문제는 홀드를 바꾸면 경고
import { useReducer, useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { AdminGate } from './AdminPage.tsx';
import { useGym, type GymView } from '../gymView.ts';
import { Empty, ErrorState, Skeleton } from '../components/States.tsx';
import { GradeChip } from '../components/GradeChip.tsx';
import { IconBack, IconVideo } from '../components/Icons.tsx';
import { WallView } from '../components/WallView.tsx';
import { RolePalette } from '../components/RolePalette.tsx';
import { RuleBox } from '../components/RuleBox.tsx';
import { NotFoundPage } from './NotFoundPage.tsx';
import { GRADES, gradeBadgeText, gradeById } from '../../domain/grades.ts';
import type { HoldRole } from '../../domain/holds.ts';
import { STYLE_TAGS, USER_PROBLEM_RULES, validateProblemHolds, type CandidateHold } from '../../domain/userProblem.ts';
import {
  OFFICIAL_RULES,
  CHANGE_LABEL,
  holdChangeSummary,
  validateOfficialInfo,
  type OfficialProblemInfo,
} from '../../domain/officialProblem.ts';
import { isFull, pickEmphasis, pickReducer, roleCounts, startHistory } from '../../domain/pick.ts';
import { formatDate, formatDateTime } from '../../domain/format.ts';
import type { ProblemChange, ProblemRow } from '../../api/types.ts';

const STATUS_LABEL: Record<string, string> = { active: '활성', hidden: '숨김', archived: '지난 세트', draft: '임시 저장' };

type Filter = 'current' | 'hidden' | 'past' | 'all';
const FILTERS: [Filter, string][] = [
  ['current', '지금 세트'],
  ['hidden', '숨김'],
  ['past', '지난 세트'],
  ['all', '전체'],
];

const isPast = (p: ProblemRow, view: GymView) => view.setById.get(p.setId)?.status !== 'active' || p.status === 'archived';

function useOfficialProblems() {
  const { api, session } = useApi();
  return useQuery({ queryKey: ['admin-problems', session?.userId], queryFn: () => api.listOfficialProblems() });
}

// ───────────── 목록 ─────────────

function ProblemList() {
  const q = useOfficialProblems();
  const { view, isError, refetch } = useGym();
  const [filter, setFilter] = useState<Filter>('current');
  const [section, setSection] = useState('');
  const [query, setQuery] = useState('');

  if (q.isError || isError) return <ErrorState onRetry={() => (q.isError ? q.refetch() : refetch())} />;
  if (!q.data || !view) return <Skeleton height={240} />;
  const k = query.trim().toLowerCase();
  const rows = q.data
    .filter((p) => {
      const past = isPast(p, view);
      if (filter === 'current' && past) return false;
      if (filter === 'hidden' && p.status !== 'hidden') return false;
      if (filter === 'past' && !past) return false;
      if (section && p.sectionId !== section) return false;
      return !k || p.name.toLowerCase().includes(k);
    })
    .sort(
      (a, b) =>
        (view.sectionById.get(a.sectionId)?.label ?? '').localeCompare(view.sectionById.get(b.sectionId)?.label ?? '', 'ko') ||
        gradeById(a.gradeId).level - gradeById(b.gradeId).level ||
        a.name.localeCompare(b.name, 'ko'),
    );

  return (
    <>
      <div className="admin-filters">
        <div className="segmented" role="radiogroup" aria-label="문제 상태">
          {FILTERS.map(([f, label]) => (
            <button key={f} type="button" role="radio" aria-checked={filter === f} onClick={() => setFilter(f)}>
              {label}
            </button>
          ))}
        </div>
        <div className="row wrap">
          <select value={section} onChange={(e) => setSection(e.target.value)} aria-label="섹션" className="select">
            <option value="">모든 섹션</option>
            {view.sections.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <input
            type="search"
            className="search-input"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="문제 이름"
            aria-label="문제 이름으로 찾기"
          />
        </div>
      </div>
      <p className="muted small">{rows.length}개</p>
      {!rows.length ? (
        <Empty>조건에 맞는 문제가 없어요</Empty>
      ) : (
        <ul className="problem-list admin-problem-list">
          {rows.map((p) => {
            const set = view.setById.get(p.setId);
            const past = isPast(p, view);
            return (
              <li key={p.id}>
                <Link to={`/admin/problems/${p.slug}`} className="problem-row" data-testid="admin-problem-row">
                  <GradeChip gradeId={p.gradeId} />
                  <span className="problem-row-main">
                    <span className="problem-name">{p.name}</span>
                    <span className="problem-meta">
                      <span>{view.sectionById.get(p.sectionId)?.label}</span>
                      <span>{formatDate(p.setOn ?? set?.setAt)} 세팅</span>
                      {p.status === 'hidden' && <span className="badge warn">숨김</span>}
                      {past && <span className="badge">지난 세트</span>}
                      {p.styleTags.length > 0 && <span>{p.styleTags.join(' · ')}</span>}
                    </span>
                  </span>
                  <span className="video-count" aria-label={`영상 ${p.videoCount}개`}>
                    <IconVideo size={16} />
                    {p.videoCount}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

export default function AdminProblemsPage() {
  return (
    <AdminGate need={['setter', 'admin']} title="공식 문제 관리">
      <div className="page narrow">
        <header className="page-head">
          <Link to="/admin" className="back">
            <IconBack /> 관리
          </Link>
          <h1>공식 문제 관리</h1>
        </header>
        <ProblemList />
      </div>
    </AdminGate>
  );
}

// ───────────── 고치기 ─────────────

function describe(field: string, from: unknown, to: unknown): string {
  const text = (v: unknown): string => {
    if (field === 'gradeId') return gradeById(String(v)).label;
    if (field === 'status') return STATUS_LABEL[String(v)] ?? String(v);
    if (field === 'setOn' || field === 'plannedRemovalAt') return v ? formatDate(String(v)) : '세트 날짜';
    if (field === 'styleTags') return (v as string[]).length ? (v as string[]).join(', ') : '없음';
    return v == null || v === '' ? '없음' : String(v);
  };
  if (field === 'holds') {
    const s = holdChangeSummary(from as string[], to as string[]);
    return (
      [s.added && `더함 ${s.added}`, s.removed && `뺌 ${s.removed}`, s.roleChanged && `역할 바꿈 ${s.roleChanged}`]
        .filter(Boolean)
        .join(' · ') || '바뀜'
    );
  }
  return `${text(from)} → ${text(to)}`;
}

function History({ problemId }: { problemId: string }) {
  const { api, session } = useApi();
  const q = useQuery({ queryKey: ['problem-changes', problemId, session?.userId], queryFn: () => api.listProblemChanges(problemId) });
  return (
    <section className="admin-history" aria-labelledby="history-title">
      <h2 id="history-title" className="section-title">
        변경 이력
      </h2>
      {q.isLoading ? (
        <Skeleton height={60} />
      ) : !q.data?.length ? (
        <p className="muted small">아직 바꾼 적이 없어요</p>
      ) : (
        <ol className="history-list">
          {q.data.map((c: ProblemChange) => (
            <li key={c.id} data-testid="change-row">
              <span className="muted small">
                {formatDateTime(c.at)} · {c.changedBy ?? '탈퇴한 사용자'}
              </span>
              <ul>
                {Object.entries(c.changes).map(([field, ch]) => (
                  <li key={field}>
                    <strong>{CHANGE_LABEL[field] ?? field}</strong> {describe(field, ch.from, ch.to)}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
}

const holdKey = (holds: { holdId: string; role: string }[]) =>
  holds
    .map((h) => `${h.holdId}:${h.role}`)
    .sort()
    .join(',');

function Editor({ p, view }: { p: ProblemRow; view: GymView }) {
  const { api, session } = useApi();
  const queryClient = useQueryClient();
  const set = view.setById.get(p.setId);
  const past = isPast(p, view);
  const [info, setInfo] = useState<OfficialProblemInfo>(() => ({
    name: p.name,
    gradeId: p.gradeId,
    setterName: p.setterName ?? '',
    setOn: p.setOn ?? set?.setAt ?? '',
    plannedRemovalAt: p.plannedRemovalAt ?? set?.plannedRemovalAt ?? '',
    status: p.status === 'hidden' ? 'hidden' : 'active',
    styleTags: [...p.styleTags],
  }));
  const [editHolds, setEditHolds] = useState(false);
  const [hist, dispatch] = useReducer(pickReducer, { sectionId: p.sectionId, holds: p.holds.map((h) => ({ ...h })) }, startHistory);
  const [role, setRole] = useState<HoldRole>('start');
  const [confirmed, setConfirmed] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState('');
  const videos = useQuery({ queryKey: ['problem-video-total', p.id, session?.userId], queryFn: () => api.problemVideoTotal(p.id) });
  const videoTotal = videos.data ?? 0;

  const pick = hist.present;
  const holdsChanged = holdKey(pick.holds) !== holdKey(p.holds);
  const candidates: CandidateHold[] = pick.holds.map((h) => {
    const row = view.holdById.get(h.holdId);
    return { key: h.holdId, role: h.role, sectionId: row?.sectionId ?? '?', setId: row?.setId ?? '?' };
  });
  const holdErrors = validateProblemHolds(candidates, p.setId).map((e) => e.replace('지금 세트', '이 문제의 세트'));
  const set1 = (patch: Partial<OfficialProblemInfo>) => setInfo((cur) => ({ ...cur, ...patch }));

  function onHold(holdId: string) {
    const h = view.holdById.get(holdId);
    if (!h || h.setId !== p.setId) return;
    if (isFull(pick) && !pick.holds.some((x) => x.holdId === holdId)) return;
    dispatch({ type: 'toggle', holdId, role });
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    const errs = [...validateOfficialInfo(info), ...(holdsChanged ? holdErrors : [])];
    if (holdsChanged && videoTotal > 0 && !confirmed)
      errs.push(`영상이 ${videoTotal}개 달린 문제예요. 홀드를 바꾸려면 '알고 바꿀게요'에 체크해 주세요`);
    setErrors(errs);
    if (errs.length) return;
    setBusy(true);
    const r = await api.saveOfficialProblem({
      problemId: p.id,
      info: { ...info, setterName: info.setterName || null, setOn: info.setOn || null, plannedRemovalAt: info.plannedRemovalAt || null },
      holds: holdsChanged ? pick.holds : null,
      confirmHolds: confirmed,
    });
    setBusy(false);
    if (!r.ok) return setErrors(r.errors);
    setToast(r.value.changed.length ? `저장했어요: ${r.value.changed.map((f) => CHANGE_LABEL[f] ?? f).join(', ')}` : '바뀐 것이 없어요');
    setTimeout(() => setToast(''), 2500);
    setConfirmed(false);
    for (const key of ['gym', 'admin-problems', 'problem-changes']) void queryClient.invalidateQueries({ queryKey: [key] });
  }

  return (
    <form className="form admin-problem-form" noValidate onSubmit={save}>
      {p.status === 'hidden' && <p className="callout">숨김 상태예요. 목록·검색·홀드로 찾기에서 빠져 있어요.</p>}
      {past && <p className="callout">지난 세트 문제예요. 정보는 고칠 수 있지만 상태와 홀드는 바꿀 수 없어요.</p>}

      <label className="field">
        <span className="field-label">
          문제 이름 <em className="req">필수</em>
          <span className="counter">
            {info.name.trim().length}/{OFFICIAL_RULES.nameMax}
          </span>
        </span>
        <input
          value={info.name}
          onChange={(e) => set1({ name: e.target.value })}
          maxLength={OFFICIAL_RULES.nameMax * 2}
          autoComplete="off"
        />
      </label>

      <fieldset className="field">
        <legend className="field-label" id="tape-label">
          테이프 색 (난이도)
        </legend>
        <div className="grade-pick" role="radiogroup" aria-labelledby="tape-label">
          {GRADES.map((g) => (
            <button
              key={g.id}
              type="button"
              role="radio"
              className="chip"
              aria-checked={info.gradeId === g.id}
              aria-label={g.label}
              onClick={() => set1({ gradeId: g.id })}
            >
              <span className="grade-swatch" style={{ background: g.hex, color: g.ink }} aria-hidden>
                {gradeBadgeText(g)}
              </span>
              <span className="chip-text">{g.label}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <label className="field">
        <span className="field-label">세터 표시 이름</span>
        <input
          value={info.setterName ?? ''}
          onChange={(e) => set1({ setterName: e.target.value })}
          maxLength={OFFICIAL_RULES.setterMax * 2}
          placeholder="비우면 '세터'"
        />
      </label>

      <div className="date-pair">
        <label className="field">
          <span className="field-label">세팅일</span>
          <input type="date" value={info.setOn ?? ''} onChange={(e) => set1({ setOn: e.target.value })} />
        </label>
        <label className="field">
          <span className="field-label">철거 예정일</span>
          <input type="date" value={info.plannedRemovalAt ?? ''} onChange={(e) => set1({ plannedRemovalAt: e.target.value })} />
        </label>
      </div>
      <p className="muted small field-note">세트 날짜와 같으면 세트를 따라가요. 비우면 세트 날짜를 써요.</p>

      <fieldset className="field" disabled={past}>
        <legend className="field-label" id="status-label">
          상태
        </legend>
        <div className="segmented" role="radiogroup" aria-labelledby="status-label">
          {(['active', 'hidden'] as const).map((s) => (
            <button key={s} type="button" role="radio" aria-checked={info.status === s} onClick={() => set1({ status: s })}>
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="field">
        <legend className="field-label" id="style-label">
          스타일 태그 <span className="muted small">여러 개 골라도 돼요</span>
        </legend>
        <div className="tag-pick" role="group" aria-labelledby="style-label">
          {STYLE_TAGS.map((t) => {
            const on = info.styleTags.includes(t);
            return (
              <button
                key={t}
                type="button"
                className="chip"
                aria-pressed={on}
                onClick={() => set1({ styleTags: on ? info.styleTags.filter((x) => x !== t) : [...info.styleTags, t] })}
              >
                {t}
              </button>
            );
          })}
        </div>
      </fieldset>

      <section className="field admin-holds" aria-label="홀드 묶음">
        <span className="field-label">
          홀드 묶음 <span className="muted small">{p.holds.length}개</span>
        </span>
        {videoTotal > 0 && (
          <p className="callout warn" data-testid="holds-warning">
            영상이 {videoTotal}개 달린 문제예요. 홀드를 바꾸면 영상 속 문제와 달라질 수 있어요.
          </p>
        )}
        {set && (
          <WallView
            view={view}
            set={set}
            emphasis={pickEmphasis(pick.holds)}
            dim={editHolds ? 'pick' : 'official'}
            onHoldClick={editHolds ? onHold : undefined}
            fitTo={editHolds ? undefined : 'emphasis'}
            view3d={<span />}
          />
        )}
        {!editHolds ? (
          !past && (
            <button type="button" className="btn btn-outline btn-small" onClick={() => setEditHolds(true)} data-testid="edit-holds">
              홀드 바꾸기
            </button>
          )
        ) : (
          <>
            <RolePalette role={role} onRole={setRole} counts={roleCounts(pick.holds)} />
            <div className="editor-tools">
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => dispatch({ type: 'undo' })}
                disabled={!hist.past.length}
              >
                되돌리기
              </button>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => dispatch({ type: 'redo' })}
                disabled={!hist.future.length}
              >
                다시 하기
              </button>
              <button
                type="button"
                className="btn btn-small btn-ghost"
                onClick={() => dispatch({ type: 'load', state: { sectionId: p.sectionId, holds: p.holds.map((h) => ({ ...h })) } })}
                disabled={!holdsChanged}
              >
                원래대로
              </button>
              <span className="muted small hold-total">
                모두 {pick.holds.length}/{USER_PROBLEM_RULES.maxHolds}
              </span>
            </div>
            <RuleBox errors={holdErrors} empty={!pick.holds.length} okText="✓ 규칙에 맞아요." />
            {holdsChanged && videoTotal > 0 && (
              <label className="check-line">
                <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />
                <span>알고 바꿀게요</span>
              </label>
            )}
          </>
        )}
      </section>

      {errors.length > 0 && (
        <div className="callout warn" role="alert">
          <ul>
            {errors.map((e) => (
              <li key={e}>{e}</li>
            ))}
          </ul>
        </div>
      )}
      <button type="submit" className="btn btn-block" disabled={busy}>
        {busy ? '저장하는 중…' : '저장'}
      </button>
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </form>
  );
}

function EditPage() {
  const { slug = '' } = useParams();
  const q = useOfficialProblems();
  const { view, isError, refetch } = useGym();
  if (q.isError || isError) return <ErrorState onRetry={() => (q.isError ? q.refetch() : refetch())} />;
  if (!q.data || !view) {
    return (
      <div className="page">
        <Skeleton height={320} />
      </div>
    );
  }
  const p = q.data.find((x) => x.slug === slug);
  if (!p) return <NotFoundPage what="공식 문제" />;
  const sec = view.sectionById.get(p.sectionId);
  return (
    <div className="page admin-edit-page">
      <header className="page-head">
        <Link to="/admin/problems" className="back">
          <IconBack /> 공식 문제 관리
        </Link>
        <h1>{p.name}</h1>
        <div className="row wrap">
          <GradeChip gradeId={p.gradeId} />
          <span className="muted small">{sec?.label}</span>
          {p.status === 'active' && view.setById.get(p.setId)?.status === 'active' && (
            <Link to={`/gym/ara/problems/${p.slug}`} className="small">
              문제 화면 보기
            </Link>
          )}
        </div>
      </header>
      <div className="admin-edit-grid">
        <Editor key={p.id} p={p} view={view} />
        <History problemId={p.id} />
      </div>
    </div>
  );
}

export function AdminProblemEditPage() {
  return (
    <AdminGate need={['setter', 'admin']} title="공식 문제 고치기">
      <EditPage />
    </AdminGate>
  );
}

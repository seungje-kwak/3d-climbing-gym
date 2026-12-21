// 3D 월드 화면 (지연 로딩 묶음). 전체 화면, 왼쪽 위 "닫기"로 돌아감 (PRD 6절)
// 주소 검색어로 시작 위치: ?problem=slug, ?section=comp-1, ?holds=id,id, ?equipment=pullupStation, ?floor=1F
// ?pick=new|문제id: 유저 문제 홀드 고르기 (pick 모드, World3DPick.tsx). &from=만들기 화면 주소
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router';
import { createWorld, type WorldApi } from '../../world/createWorld.ts';
import { useGym } from '../gymView.ts';
import { GradeChip } from '../components/GradeChip.tsx';
import { HoldSheet } from '../components/HoldSheet.tsx';
import { IconClose } from '../components/Icons.tsx';
import { Loading, ErrorState } from '../components/States.tsx';
import { parseSectionId } from '../../domain/geometry.ts';
import { World3DPick } from './World3DPick.tsx';

const ORDER = ['overview', 'comp-3', 'comp-2', 'comp-1'];

export default function World3DView() {
  const { view, isError, refetch } = useGym();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const location = useLocation();
  const containerRef = useRef<HTMLDivElement>(null);
  const topRef = useRef<HTMLDivElement>(null);
  const bottomRef = useRef<HTMLDivElement>(null);
  const [world, setWorld] = useState<WorldApi | null>(null);
  const [current, setCurrent] = useState('overview');
  const [labels, setLabels] = useState<ReturnType<WorldApi['labelRects']>>([]);
  const [hold, setHold] = useState<string | null>(null);
  const [notice, setNotice] = useState('');

  const problem = view?.problemBySlug.get(params.get('problem') ?? '') ?? null;
  const pickArg = params.get('pick');
  const picking = useRef(false);
  picking.current = pickArg !== null;
  // 3D에는 지금 세트(활성)의 홀드만
  const holds = useMemo(() => (view ? view.data.holds.filter((h) => view.setById.get(h.setId)?.status === 'active') : []), [view]);

  useLayoutEffect(() => {
    if (!view || !containerRef.current) return;
    const w = createWorld({
      container: containerRef.current,
      holds,
      problems: view.data.problems,
      getInsets: () => {
        const H = containerRef.current?.clientHeight ?? innerHeight;
        const top = topRef.current?.getBoundingClientRect().bottom ?? 0;
        const bottomEl = bottomRef.current?.getBoundingClientRect();
        return { top, bottom: bottomEl ? H - bottomEl.top : 0 };
      },
    });
    const sync = () => {
      setCurrent(w.current);
      setLabels(w.labelRects());
    };
    const offView = w.onViewChange(sync);
    // 고르는 중에는 홀드 시트 대신 World3DPick이 받음
    const offClick = w.on('holdClick', (id) => !picking.current && setHold(id));
    setWorld(w);
    sync();
    if (import.meta.env.DEV) (window as unknown as { __worldApi: WorldApi }).__worldApi = w;
    return () => {
      offView();
      offClick();
      w.dispose();
      setWorld(null);
    };
  }, [view, holds]);

  // 주소 검색어 → 3D 상태
  const key = params.toString();
  useEffect(() => {
    if (!world || !view) return;
    const msgs: string[] = [];
    const floor = params.get('floor');
    if (floor && !world.setFloor(floor)) msgs.push(`${floor}은 아직 3D에 없어요. 1층 컴피 벽만 있어요`);
    const slug = params.get('problem');
    const section = params.get('section');
    const holdIds = (params.get('holds') ?? '').split(',').filter((h) => view.holdById.has(h));
    if (!picking.current) world.clearHighlight();
    if (slug) {
      const p = view.problemBySlug.get(slug);
      if (p) world.selectProblem(p.id);
      else msgs.push('이 주소의 문제를 찾을 수 없어요 (예전 주소일 수 있어요)');
    }
    if (holdIds.length) world.highlightHolds(holdIds, 'blink');
    if (!slug && !holdIds.length) {
      if (section && ORDER.includes(section) && section !== 'overview') {
        const { wallKey, no } = parseSectionId(section);
        world.focusSection(wallKey, no);
      } else world.showOverview();
    }
    const equipment = params.get('equipment');
    if (equipment && !world.focusEquipment(equipment)) {
      msgs.push('지금 3D 모델에는 운동 장비가 아직 없어요 (1층 컴피 벽만 있음)');
    }
    setNotice(msgs.join(' · '));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [world, view, key]);

  // 위 카드가 바뀌면 섹션 보기 카메라를 다시 맞춤
  useEffect(() => {
    world?.refit();
  }, [world, problem?.id, notice]);

  const go = (id: string) => {
    // 3D 안의 이동은 기록을 남기지 않아 뒤로 가기 한 번에 원래 화면으로 돌아감
    const next = new URLSearchParams();
    // 고르는 중이면 pick 값을 그대로 둠
    for (const k of ['pick', 'from']) {
      const v = params.get(k);
      if (v !== null) next.set(k, v);
    }
    if (id !== 'overview') next.set('section', id);
    setParams(next, { replace: true });
  };
  // 키보드: Esc 전체 보기, 1·2·3 해당 컴피 (예전 3D 페이지와 같음). 시트가 열려 있으면 시트가 Esc를 받음
  const goRef = useRef(go);
  goRef.current = go;
  useEffect(() => {
    if (hold) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || (e.target as HTMLElement | null)?.closest('input, textarea, select')) return;
      if (e.key === 'Escape') goRef.current('overview');
      else if (['1', '2', '3'].includes(e.key)) goRef.current(`comp-${e.key}`);
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [hold]);
  const close = () => {
    // 앱 안에서 넘어왔으면 뒤로, 3D 주소로 바로 들어왔으면 문제·문제 탭 (고르는 중이면 만들기 화면)으로
    if (location.key !== 'default') navigate(-1);
    else if (pickArg !== null)
      navigate(params.get('from')?.startsWith('/gym/ara/problems/') ? params.get('from')! : '/gym/ara/problems/new');
    else navigate(problem ? `/gym/ara/problems/${problem.slug}` : '/gym/ara');
  };

  if (isError) return <ErrorState onRetry={() => refetch()} />;
  if (!view) return <Loading label="3D 벽 불러오는 중…" />;
  const sectionLabel = (id: string) => (id === 'overview' ? '전체' : (view.sectionById.get(id)?.label ?? id));

  return (
    <div className="world">
      <div className="world-stage" ref={containerRef} data-testid="world-stage" />
      {pickArg !== null && world && (
        <World3DPick
          world={world}
          view={view}
          pickArg={pickArg}
          section={params.get('section')}
          topRef={topRef}
          bottomRef={bottomRef}
          onDone={close}
        />
      )}
      {pickArg === null && (
        <div className="world-top" ref={topRef}>
          <button type="button" className="btn world-close" onClick={close}>
            <IconClose size={18} /> 닫기
          </button>
          {problem && (
            <div className="world-card">
              <GradeChip gradeId={problem.gradeId} proposed={problem.kind === 'user'} />
              <strong>{problem.name}</strong>
              <Link to={`/gym/ara/problems/${problem.slug}`} className="btn btn-small btn-ghost">
                문제 보기
              </Link>
            </div>
          )}
          {notice && (
            <p className="world-notice" role="status">
              {notice}
            </p>
          )}
        </div>
      )}
      {current === 'overview' && (
        <div className="world-labels">
          {labels.map((r) => (
            <button
              key={r.id}
              type="button"
              className="world-tag"
              style={{ left: r.left, top: r.top, width: r.width, height: r.height, fontSize: Math.max(11, Math.min(22, r.height * 0.42)) }}
              onClick={() => go(r.id)}
            >
              {sectionLabel(r.id)}
            </button>
          ))}
        </div>
      )}
      {pickArg === null && (
        <div className="world-bottom" ref={bottomRef}>
          <p className="world-hint muted small">
            {current === 'overview'
              ? '섹션을 누르면 크게 봐요'
              : '끌어서 돌려 보기 · 확대 · 두 번 누르면 처음 시점 · 홀드를 누르면 그 홀드의 문제'}
          </p>
          <nav className="world-views" aria-label="3D 화면 선택">
            {ORDER.map((id) => (
              <button key={id} type="button" aria-pressed={current === id} onClick={() => go(id)}>
                {sectionLabel(id)}
              </button>
            ))}
          </nav>
        </div>
      )}
      {hold && <HoldSheet view={view} holdId={hold} onClose={() => setHold(null)} in3d />}
    </div>
  );
}

// 사진 세팅 등록 (/admin/sets/new, PRD US-019~023). 세터·관리자 + 비밀번호 세션.
// 사진 → 벽 맞추기 → 홀드 찾기 → 확인·고치기 → 문제 묶기 → 비교·공개. 초안은 이 기기에 임시 저장되어 이어서 할 수 있음
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import type { PublishedSet } from '../../api/types.ts';
import { SECTION_ORDER, wallModel, type WallSection } from '../../domain/geometry.ts';
import { addDays } from '../../domain/procedural.ts';
import { todayYmd } from '../../domain/format.ts';
import {
  DRAFT_STEPS,
  holdReducer,
  newDraft,
  pruneProblems,
  startHoldHistory,
  type DraftStep,
  type HoldAction,
  type HoldHistory,
  type SetDraft,
} from '../../domain/setDraft.ts';
import { useApi } from '../ApiContext.tsx';
import { AdminGate } from './AdminPage.tsx';
import { clearSetDraft, loadSetDraft, saveSetDraft } from '../setNew/draftStore.ts';
import { PhotosStep } from '../setNew/PhotosStep.tsx';
import { AlignStep } from '../setNew/AlignStep.tsx';
import { DetectStep } from '../setNew/DetectStep.tsx';
import { ReviewStep } from '../setNew/ReviewStep.tsx';
import { ProblemsStep } from '../setNew/ProblemsStep.tsx';
import { PublishHistory, PublishStep, PublishedPanel } from '../setNew/PublishStep.tsx';

const freshDraft = (sectionId: string) => newDraft(sectionId, todayYmd(), addDays(todayYmd(), 28));

export default function AdminSetNewPage() {
  return (
    <AdminGate need={['setter', 'admin']} title="사진 세팅 등록">
      <SetNew />
    </AdminGate>
  );
}

function SetNew() {
  const { api } = useApi();
  const demo = api.mode === 'mock';
  const sections = useMemo<WallSection[]>(() => {
    const model = wallModel();
    return SECTION_ORDER.map((id) => model.sections.find((s) => s.id === id)!).filter(Boolean);
  }, []);
  const [stored] = useState(() => loadSetDraft());
  const [draft, setDraft] = useState<SetDraft>(() => stored ?? freshDraft(sections[0].id));
  const [resumed, setResumed] = useState(!!stored?.photos.length);
  const [published, setPublished] = useState<PublishedSet | null>(null);
  const [publishedSection, setPublishedSection] = useState<WallSection | null>(null);
  const section = sections.find((s) => s.id === draft.sectionId) ?? sections[0];

  const change = useCallback((fn: (d: SetDraft) => SetDraft) => {
    setDraft((d) => {
      const next = fn(d);
      saveSetDraft(next);
      return next;
    });
  }, []);

  // 확인·고치기 되돌리기 기록. 초안 홀드가 다른 데서 바뀌면(다시 찾기·사진 바꾸기) 기록을 새로 시작
  const historyRef = useRef<HoldHistory>(startHoldHistory(draft.holds));
  const [history, setHistory] = useState<HoldHistory>(historyRef.current);
  useEffect(() => {
    if (draft.holds !== historyRef.current.present) {
      historyRef.current = startHoldHistory(draft.holds);
      setHistory(historyRef.current);
    }
  }, [draft.holds]);
  const dispatch = useCallback(
    (a: HoldAction) => {
      const next = holdReducer(historyRef.current, a);
      if (next === historyRef.current) return;
      historyRef.current = next;
      setHistory(next);
      change((d) => ({ ...d, holds: next.present, problems: pruneProblems(d.problems, next.present) }));
    },
    [change],
  );

  const go = (step: DraftStep) => {
    change((d) => ({ ...d, step }));
    window.scrollTo({ top: 0 });
  };
  const stepIndex = DRAFT_STEPS.findIndex((s) => s.id === draft.step);

  const startOver = async () => {
    await clearSetDraft(draft);
    const d = freshDraft(draft.sectionId);
    historyRef.current = startHoldHistory([]);
    setHistory(historyRef.current);
    setDraft(d);
    setResumed(false);
  };

  if (published && publishedSection) {
    return (
      <div className="page editor-page">
        <Link to="/admin" className="back">
          ← 관리
        </Link>
        <h1>사진 세팅 등록</h1>
        <PublishedPanel
          result={published}
          section={publishedSection}
          onAnother={() => {
            setPublished(null);
            setPublishedSection(null);
          }}
        />
      </div>
    );
  }

  const wide = draft.step === 'review' || draft.step === 'problems' || draft.step === 'publish';
  return (
    <div className={`page editor-page${wide ? '' : ' set-new-narrow'}`} data-testid="set-new">
      <Link to="/admin" className="back">
        ← 관리
      </Link>
      <div className="title-row">
        <h1>사진 세팅 등록</h1>
        <span className="muted small">{section.label}</span>
      </div>
      <ol className="steps set-steps" aria-label="단계">
        {DRAFT_STEPS.map((s, i) => (
          <li
            key={s.id}
            className={i < stepIndex ? 'past' : i === stepIndex ? 'now' : undefined}
            aria-current={i === stepIndex ? 'step' : undefined}
          >
            {i < stepIndex ? (
              <button type="button" className="link-btn" onClick={() => go(s.id)}>
                {s.label}
              </button>
            ) : (
              s.label
            )}
          </li>
        ))}
      </ol>
      {resumed && (
        <p className="callout row wrap between" data-testid="draft-resumed">
          <span>이 기기에 임시 저장한 초안을 이어서 해요.</span>
          <button type="button" className="btn btn-small btn-ghost" onClick={() => void startOver()}>
            처음부터
          </button>
        </p>
      )}

      {draft.step === 'photos' && (
        <>
          <PhotosStep draft={draft} sections={sections} demo={demo} onChange={change} onNext={() => go('align')} />
          <PublishHistory />
        </>
      )}
      {draft.step === 'align' && draft.photos.length > 0 && (
        <AlignStep draft={draft} section={section} demo={demo} onChange={change} onBack={() => go('photos')} onNext={() => go('detect')} />
      )}
      {draft.step === 'detect' && (
        <DetectStep
          draft={draft}
          section={section}
          onDetected={(r) => change((d) => ({ ...d, ...r, problems: [] }))}
          onBack={() => go('align')}
          onNext={() => go('review')}
        />
      )}
      {draft.step === 'review' && (
        <ReviewStep
          draft={draft}
          section={section}
          history={history}
          dispatch={dispatch}
          onBack={() => go('detect')}
          onNext={() => go('problems')}
        />
      )}
      {draft.step === 'problems' && (
        <ProblemsStep draft={draft} section={section} onChange={change} onBack={() => go('review')} onNext={() => go('publish')} />
      )}
      {draft.step === 'publish' && (
        <PublishStep
          draft={draft}
          section={section}
          onBack={() => go('problems')}
          onPublished={(r) => {
            void clearSetDraft(draft);
            setPublished(r);
            setPublishedSection(section);
            historyRef.current = startHoldHistory([]);
            setHistory(historyRef.current);
            setDraft(freshDraft(draft.sectionId));
            setResumed(false);
          }}
        />
      )}
      {draft.step === 'align' && !draft.photos.length && (
        <p className="callout">
          사진이 없어요.{' '}
          <button type="button" className="link-btn" onClick={() => go('photos')}>
            사진 올리기
          </button>
        </p>
      )}
    </div>
  );
}

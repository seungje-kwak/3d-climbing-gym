// 3단계: 홀드 찾기 (PRD US-020). 진행률을 보여 주며 사진마다 찾고 합침. 결과는 공개 전까지 초안
import { useState } from 'react';
import type { WallSection } from '../../domain/geometry.ts';
import { needsCheck, type SetDraft } from '../../domain/setDraft.ts';
import { holdModelConfigured } from '../../media/holdModel.ts';
import { runDetection } from './detect.ts';

export function DetectStep({
  draft,
  section,
  onDetected,
  onBack,
  onNext,
}: {
  draft: SetDraft;
  section: WallSection;
  onDetected: (r: Pick<SetDraft, 'holds' | 'detections' | 'detector'>) => void;
  onBack: () => void;
  onNext: () => void;
}) {
  const [progress, setProgress] = useState<{ ratio: number; label: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const done = draft.detector !== null;
  const holds = draft.holds.filter((h) => h.kind === 'hold').length;
  const volumes = draft.holds.filter((h) => h.kind === 'volume').length;
  const check = draft.holds.filter(needsCheck).length;

  const run = async () => {
    setError(null);
    try {
      const r = await runDetection(draft, section, (ratio, label) => setProgress({ ratio, label }));
      onDetected(r);
    } catch (e) {
      setError(e instanceof Error ? e.message : '홀드를 찾지 못했어요');
    } finally {
      setProgress(null);
    }
  };

  return (
    <div className="stack">
      <p className="muted">
        사진 {draft.photos.length}장에서 홀드와 볼륨을 찾아 위치·크기(cm)·색·종류를 재요. 여러 사진에 같은 홀드가 나오면 하나로 합쳐요.
        공개하기 전까지는 초안이라 다른 사람에게 보이지 않아요.
      </p>
      {!holdModelConfigured() && (
        <p className="callout" data-testid="detector-note">
          홀드 인식 모델이 아직 준비되지 않아 <strong>색으로 찾는 대체 방법</strong>을 써요. 벽과 색이 비슷한 홀드는 놓칠 수 있으니 다음
          단계에서 꼭 확인해 주세요.
        </p>
      )}
      {progress ? (
        <div className="stack" role="status" aria-live="polite">
          <div className="progress" aria-hidden>
            <span style={{ width: `${Math.round(progress.ratio * 100)}%` }} />
          </div>
          <span className="muted small">
            {progress.label} · {Math.round(progress.ratio * 100)}%
          </span>
        </div>
      ) : (
        <button type="button" className={done ? 'btn btn-outline' : 'btn'} onClick={() => void run()} data-testid="detect-run">
          {done ? '다시 찾기 (고친 것은 사라져요)' : '홀드 찾기'}
        </button>
      )}
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {done && !progress && (
        <p className="callout ok" data-testid="detect-result">
          홀드 {holds}개, 볼륨 {volumes}개를 찾았어요{check ? ` · 확인이 필요한 것 ${check}개` : ''}. (
          {draft.detector === 'model' ? '인식 모델' : '색으로 찾기'})
        </p>
      )}
      <div className="editor-actions">
        <button type="button" className="btn btn-outline" onClick={onBack} disabled={!!progress}>
          벽 맞추기로
        </button>
        <button type="button" className="btn" disabled={!done || !!progress} onClick={onNext} data-testid="step-next">
          확인·고치기로
        </button>
      </div>
    </div>
  );
}

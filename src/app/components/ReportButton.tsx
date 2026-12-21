// 신고 버튼과 시트 (US-016): 영상·유저 문제·프로필. 사유 고르기 → (기타면 설명 필수) → 보내기
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { LoginPrompt } from '../RequireLogin.tsx';
import { Sheet } from './Sheet.tsx';
import {
  REPORT_REASON_LABEL,
  REPORT_RULES,
  REPORT_TARGET_LABEL,
  reasonsFor,
  reportInputError,
  type ReportReason,
  type ReportTarget,
} from '../../domain/report.ts';

interface Props {
  targetType: ReportTarget;
  targetId: string;
  /** 올린 사람·만든 사람 (내 것이면 버튼을 숨김) */
  ownerId: string | null;
  /** 신고로 바로 숨겨졌을 때, 시트를 닫은 뒤 (보던 화면을 닫는 등) */
  onHidden?: () => void;
  className?: string;
}

export function ReportButton({ targetType, targetId, ownerId, onHidden, className = 'btn btn-small btn-ghost' }: Props) {
  const { session } = useApi();
  const [open, setOpen] = useState(false);
  if (session && session.userId === ownerId) return null;
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(true)} data-testid="report-open">
        신고
      </button>
      {open && <ReportSheet targetType={targetType} targetId={targetId} onClose={() => setOpen(false)} onHidden={onHidden} />}
    </>
  );
}

function ReportSheet({
  targetType,
  targetId,
  onClose,
  onHidden,
}: {
  targetType: ReportTarget;
  targetId: string;
  onClose: () => void;
  onHidden?: () => void;
}) {
  const { api, session } = useApi();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [detail, setDetail] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ message: string; hidden: boolean } | null>(null);
  const title = `${REPORT_TARGET_LABEL[targetType]} 신고`;
  const count = [...detail.trim()].length;

  // 다시 읽기는 닫을 때: 신고한 영상이 목록에서 빠지면서 보던 창(영상 창)이 함께 닫혀 완료 안내가 사라지지 않게
  const close = () => {
    onClose();
    if (done) void queryClient.invalidateQueries();
    if (done?.hidden) onHidden?.();
  };

  async function submit() {
    if (!reason) return setError('신고 사유를 골라 주세요');
    const input = { targetType, targetId, reason, detail };
    const bad = reportInputError(input);
    if (bad) return setError(bad);
    setBusy(true);
    setError('');
    const r = await api.reportContent(input);
    setBusy(false);
    if (r.ok) {
      setDone({
        hidden: r.value.hidden,
        message: r.value.hidden ? '신고했어요. 관리자가 확인할 때까지 숨겨 둘게요.' : '신고했어요. 관리자가 확인할게요.',
      });
    } else if (r.reason === 'duplicate') {
      setDone({ hidden: false, message: r.message });
    } else {
      setError(r.message);
    }
  }

  if (!session) {
    return (
      <Sheet title={title} onClose={close}>
        <LoginPrompt action="신고하려면" />
      </Sheet>
    );
  }
  if (done) {
    return (
      <Sheet title={title} onClose={close}>
        <p className="callout ok-callout" role="status" data-testid="report-done">
          {done.message}
        </p>
        <button type="button" className="btn btn-block" onClick={close} data-testid="report-close">
          닫기
        </button>
      </Sheet>
    );
  }
  return (
    <Sheet title={title} onClose={close}>
      <form
        className="form report-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <fieldset>
          <legend>무엇이 문제인가요?</legend>
          <div className="report-reasons">
            {reasonsFor(targetType).map((r) => (
              <label key={r} className={reason === r ? 'report-reason on' : 'report-reason'}>
                <input type="radio" name="report-reason" value={r} checked={reason === r} onChange={() => setReason(r)} />
                {REPORT_REASON_LABEL[r]}
              </label>
            ))}
          </div>
        </fieldset>
        <label className="field">
          <span className="field-label">
            무슨 일인지 {reason === 'other' ? '(꼭 적어 주세요)' : '(선택)'}
            <span className="muted small counter">
              {count}/{REPORT_RULES.detailMax}
            </span>
          </span>
          <textarea
            value={detail}
            onChange={(e) => setDetail(e.target.value)}
            rows={3}
            aria-invalid={reason === 'other' && !detail.trim()}
          />
        </label>
        <p className="muted small">초상권·사생활 신고는 1건이면, 그 밖의 신고는 3건이 모이면 관리자가 확인할 때까지 바로 숨겨져요.</p>
        {error && (
          <p className="callout warn" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="btn btn-block" disabled={busy}>
          {busy ? '보내는 중…' : '신고하기'}
        </button>
      </form>
    </Sheet>
  );
}

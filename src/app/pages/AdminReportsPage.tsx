// 신고 확인 /admin/reports (US-016): 처리 안 한 신고를 대상별로 묶어 미리보기·사유·신고 수와 함께 → "숨김" / "문제없음"
// 관리자 + 비밀번호 세션만 (서버 함수 reports가 다시 확인)
import { useState } from 'react';
import { Link } from 'react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useApi } from '../ApiContext.tsx';
import { AdminGate } from './AdminPage.tsx';
import { Empty, ErrorState, Skeleton } from '../components/States.tsx';
import { GradeChip } from '../components/GradeChip.tsx';
import { IconBack } from '../components/Icons.tsx';
import { REPORT_REASON_LABEL, REPORT_TARGET_LABEL } from '../../domain/report.ts';
import { formatDate, formatDateTime } from '../../domain/format.ts';
import type { ReportItem } from '../../api/types.ts';

function Preview({ it }: { it: ReportItem }) {
  const [play, setPlay] = useState(false);
  const p = it.preview;
  if (p.kind === 'video') {
    return (
      <div className="report-preview">
        {play && p.videoUrl ? (
          <video src={p.videoUrl} controls autoPlay playsInline className="report-video" />
        ) : p.thumbUrl ? (
          <img src={p.thumbUrl} alt="영상 썸네일" className="report-thumb" />
        ) : (
          <div className="report-thumb placeholder" aria-hidden>
            ▶
          </div>
        )}
        <div className="report-preview-text">
          <strong>{p.uploader ?? '알 수 없음'}의 영상</strong>
          {p.problemName && (
            <span className="muted small">
              {p.problemSlug ? <Link to={`/gym/ara/problems/${p.problemSlug}`}>{p.problemName}</Link> : p.problemName} 문제
            </span>
          )}
          {p.description && <span className="small">{p.description}</span>}
          <span className="row wrap">
            {p.videoUrl && !play && (
              <button type="button" className="btn btn-small btn-outline" onClick={() => setPlay(true)}>
                영상 보기
              </button>
            )}
            {p.instagramUrl && (
              <a href={p.instagramUrl} target="_blank" rel="noopener noreferrer" className="btn btn-small btn-outline">
                인스타그램에서 보기
              </a>
            )}
          </span>
        </div>
      </div>
    );
  }
  if (p.kind === 'problem') {
    return (
      <div className="report-preview">
        <div className="report-preview-text">
          <span className="row wrap">
            <GradeChip gradeId={p.gradeId} proposed />
            <strong>{it.hidden ? p.name : <Link to={`/gym/ara/problems/${p.slug}`}>{p.name}</Link>}</strong>
          </span>
          <span className="muted small">
            {p.sectionName ?? ''} · 만든 사람 {p.creator ?? '알 수 없음'}
          </span>
          {p.description && <span className="small">{p.description}</span>}
        </div>
      </div>
    );
  }
  return (
    <div className="report-preview">
      <div className="report-preview-text">
        <strong>{it.hidden ? p.nickname : <Link to={`/u/${encodeURIComponent(p.nickname)}`}>{p.nickname}</Link>}</strong>
        <span className="muted small">{formatDate(p.joinedAt)} 가입</span>
      </div>
    </div>
  );
}

function ReportCard({ it, onDone }: { it: ReportItem; onDone: (msg: string) => void }) {
  const { api } = useApi();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function resolve(decision: 'hide' | 'dismiss') {
    setBusy(true);
    setError('');
    const r = await api.resolveReport(it.targetType, it.targetId, decision);
    setBusy(false);
    if (!r.ok) return setError(r.message);
    onDone(decision === 'hide' ? `${REPORT_TARGET_LABEL[it.targetType]}을(를) 숨겼어요` : '문제없음으로 처리했어요');
  }
  return (
    <li className="card report-item" data-testid="report-item">
      <div className="row wrap report-head">
        <span className="badge">{REPORT_TARGET_LABEL[it.targetType]}</span>
        <strong>신고 {it.count}건</strong>
        {it.hidden ? <span className="badge warn">임시 숨김 중</span> : <span className="badge">보이는 중</span>}
        <span className="muted small">
          {formatDateTime(it.firstAt)}
          {it.count > 1 ? ` ~ ${formatDateTime(it.lastAt)}` : ''}
        </span>
      </div>
      <Preview it={it} />
      <ul className="report-reasons-list" aria-label="사유">
        {it.reasons.map((r) => (
          <li key={r.reason} className="tag-chip">
            {REPORT_REASON_LABEL[r.reason]} {r.count}
          </li>
        ))}
      </ul>
      {it.details.length > 0 && (
        <ul className="report-details">
          {it.details.map((d, i) => (
            <li key={i} className="small">
              <span className="muted">{REPORT_REASON_LABEL[d.reason]}:</span> {d.detail}
            </li>
          ))}
        </ul>
      )}
      {error && (
        <p className="callout warn" role="alert">
          {error}
        </p>
      )}
      <div className="row wrap report-actions">
        <button type="button" className="btn btn-danger" disabled={busy} onClick={() => resolve('hide')}>
          숨김
        </button>
        <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => resolve('dismiss')}>
          문제없음{it.hidden ? ' (다시 보이기)' : ''}
        </button>
      </div>
    </li>
  );
}

function Reports() {
  const { api, session } = useApi();
  const queryClient = useQueryClient();
  const [toast, setToast] = useState('');
  const q = useQuery({ queryKey: ['admin-reports', session?.userId], queryFn: () => api.listReports() });
  const done = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2500);
    // 숨김을 풀었거나 확정했으니 목록·영상도 다시 읽음
    void queryClient.invalidateQueries();
  };
  return (
    <div className="page narrow">
      <header className="page-head">
        <Link to="/admin" className="back">
          <IconBack /> 관리
        </Link>
        <h1>신고 확인</h1>
        <p className="muted small">
          초상권·사생활은 1건, 그 밖의 사유는 3건이 모이면 자동으로 임시 숨김돼요. 숨김은 확정, 문제없음은 다시 보이게 해요.
        </p>
      </header>
      {q.isError ? (
        <ErrorState onRetry={() => q.refetch()} />
      ) : q.isLoading || !q.data ? (
        <Skeleton height={180} />
      ) : !q.data.ok ? (
        <p className="callout warn">{q.data.message}</p>
      ) : q.data.value.length === 0 ? (
        <Empty>확인할 신고가 없어요</Empty>
      ) : (
        <ul className="report-list">
          {q.data.value.map((it) => (
            <ReportCard key={`${it.targetType}:${it.targetId}`} it={it} onDone={done} />
          ))}
        </ul>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  );
}

export default function AdminReportsPage() {
  return (
    <AdminGate need={['admin']} title="신고 확인">
      <Reports />
    </AdminGate>
  );
}

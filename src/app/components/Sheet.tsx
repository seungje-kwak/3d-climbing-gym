// 아래에서 올라오는 시트 (모바일) / 가운데 창 (데스크톱). 빈 곳 클릭이나 Esc로 닫힘
import { useEffect, useRef, type ReactNode } from 'react';
import { IconClose } from './Icons.tsx';

export function Sheet({ title, onClose, children }: { title: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // 시트 안에 시트가 열려 있으면(영상 창 안의 신고 창) 맨 위 것만 닫음
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !ref.current?.querySelector('.sheet') && onClose();
    addEventListener('keydown', onKey);
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    return () => {
      removeEventListener('keydown', onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <div className="sheet-backdrop" onClick={onClose} data-testid="sheet-backdrop">
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={typeof title === 'string' ? title : undefined}
        tabIndex={-1}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="sheet-head">
          <h2>{title}</h2>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="닫기">
            <IconClose />
          </button>
        </div>
        <div className="sheet-body">{children}</div>
      </div>
    </div>
  );
}

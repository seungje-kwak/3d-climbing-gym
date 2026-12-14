// 난이도 칩: 색만으로 구분하지 않도록 항상 이름 글자를 함께 (FR-25). 보라 A·B처럼 같은 색은 글자로 구분
import { gradeBadgeText, gradeById } from '../../domain/grades.ts';

export function GradeChip({ gradeId, showLabel = true, proposed = false }: { gradeId: string; showLabel?: boolean; proposed?: boolean }) {
  const g = gradeById(gradeId);
  return (
    <span className="grade" title={`${proposed ? '제안 난이도 ' : ''}${g.label} (단계 ${g.level})`}>
      <span className="grade-swatch" style={{ background: g.hex, color: g.ink }} aria-hidden>
        {gradeBadgeText(g)}
      </span>
      {showLabel && (
        <span className="grade-label">
          {proposed && <span className="muted">제안 </span>}
          {g.label}
        </span>
      )}
      {!showLabel && <span className="sr-only">{g.label}</span>}
    </span>
  );
}

// 난이도 = 문제 시작 홀드에 붙이는 테이프 색 10단계 (PRD 9.1절 4번, US-003)
// 보라·회색은 a·b 두 단계가 같은 색이라 화면에서는 항상 글자("보라 A")를 함께 보여 줌 (9.1절 18번)

export type GradeId =
  | 'white'
  | 'yellow'
  | 'green'
  | 'blue'
  | 'pink'
  | 'red'
  | 'purple-a'
  | 'purple-b'
  | 'gray-a'
  | 'gray-b';

export interface Grade {
  id: GradeId;
  /** 표시 이름 (색 + a·b 글자) */
  label: string;
  /** 단계 번호 1~10 (쉬움 → 어려움) */
  level: number;
  /** 테이프 색 */
  hex: string;
  /** 칩 위 글자 색 (밝은 색이면 어둡게) */
  ink: string;
}

export const GRADES: readonly Grade[] = [
  { id: 'white', label: '흰색', level: 1, hex: '#f4f4f0', ink: '#222222' },
  { id: 'yellow', label: '노랑', level: 2, hex: '#f5c400', ink: '#222222' },
  { id: 'green', label: '초록', level: 3, hex: '#2f9e55', ink: '#ffffff' },
  { id: 'blue', label: '파랑', level: 4, hex: '#2c6bd8', ink: '#ffffff' },
  { id: 'pink', label: '핑크', level: 5, hex: '#f06aa8', ink: '#222222' },
  { id: 'red', label: '빨강', level: 6, hex: '#d8352c', ink: '#ffffff' },
  { id: 'purple-a', label: '보라 A', level: 7, hex: '#7a48c4', ink: '#ffffff' },
  { id: 'purple-b', label: '보라 B', level: 8, hex: '#7a48c4', ink: '#ffffff' },
  { id: 'gray-a', label: '회색 A', level: 9, hex: '#85858b', ink: '#ffffff' },
  { id: 'gray-b', label: '회색 B', level: 10, hex: '#85858b', ink: '#ffffff' },
];

const BY_ID = new Map(GRADES.map((g) => [g.id, g]));

export function gradeById(id: string): Grade {
  const g = BY_ID.get(id as GradeId);
  if (!g) throw new Error(`모르는 난이도 '${id}'`);
  return g;
}

export const isGradeId = (id: string): id is GradeId => BY_ID.has(id as GradeId);

/** 칩 안에 넣는 짧은 글자: 숫자 단계. a·b가 있는 색은 색 이름 첫 글자 + A/B ('보A', '회B')라서 색을 못 봐도 구분됨 */
export function gradeBadgeText(g: Grade): string {
  const ab = g.id.endsWith('-a') ? 'A' : g.id.endsWith('-b') ? 'B' : '';
  return ab ? `${g.label[0]}${ab}` : String(g.level);
}

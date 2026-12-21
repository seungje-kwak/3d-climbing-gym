// ⚠ src/domain/photoSet.ts 복사본. 고칠 때는 원본을 고치고 여기에 그대로 옮길 것 (supabase/tests/shared-rules.test.ts가 확인)
// 사진 세팅 등록의 공개 내용과 규칙 (PRD US-020~023). 서버 함수(supabase/functions/_shared/photoSet.ts)도 같은 규칙을 씀
// ./userProblem.ts 말고는 불러오지 않음: 서버 함수 쪽 복사본과 글자 그대로 같아야 함 (supabase/tests/shared-rules.test.ts)
import { PROPOSABLE_GRADE_IDS, STYLE_TAGS, charCount, cleanProblemName, mainHoldType, validateProblemHolds } from './userProblem.ts';

type Vec3 = [number, number, number];
type Vec2 = [number, number];
type Role = 'start' | 'hand' | 'foot' | 'top';
type HoldKind = 'jug' | 'crimp' | 'sloper' | 'pinch' | 'pocket' | 'rail' | 'macro' | 'foot' | 'volume';

export const PHOTO_SET_RULES = {
  minPhotos: 1,
  maxPhotos: 3,
  /** 세팅 사진 긴 변 (px, WebP) */
  photoLongSide: 2048,
  /** 줄인 사진 한 장 최대 크기 (WebP 2048px는 보통 1MB 안팎) */
  maxPhotoBytes: 6 * 1024 * 1024,
  /** 홀드 찾기에 쓰는 사진 긴 변 (px, 7.3절 2) */
  detectLongSide: 1280,
  maxHolds: 500,
  minProblems: 1,
  maxProblems: 60,
  nameMax: 60,
  setterMax: 20,
  minSizeCm: 1,
  maxSizeCm: 300,
  /** 볼륨 위 홀드가 벽에서 떨어질 수 있는 거리 (m) */
  maxLiftM: 0.45,
  /** 면 밖으로 이만큼(m)까지는 봐줌 (모서리에 걸친 홀드) */
  edgeMarginM: 0.08,
  maxPolygonPoints: 200,
  /** 공개 뒤 되돌릴 수 있는 시간 */
  undoHours: 24,
} as const;

/** 테이프 색 표시 이름 (grades.ts와 같음, 테스트가 확인) — 문제 이름 기본값에 씀 */
export const GRADE_LABEL: Record<string, string> = {
  white: '흰색',
  yellow: '노랑',
  green: '초록',
  blue: '파랑',
  pink: '핑크',
  red: '빨강',
  'purple-a': '보라 A',
  'purple-b': '보라 B',
  'gray-a': '회색 A',
  'gray-b': '회색 B',
};

export const HOLD_KINDS: readonly HoldKind[] = ['jug', 'crimp', 'sloper', 'pinch', 'pocket', 'rail', 'macro', 'foot', 'volume'];

/** 사진 한 장의 맞춘 카메라 (photoAlign.ts PhotoCamera와 같은 모양) */
export interface PublishCamera {
  pos: Vec3;
  rot: number[];
  f: number;
  cx: number;
  cy: number;
}

export interface PublishPhoto {
  /** 비공개 버킷에 올린 파일 키 (목 백엔드는 브라우저 저장소 키) */
  fileKey: string;
  width: number;
  height: number;
  camera: PublishCamera;
  /** 맞춘 점: 섹션 꼭짓점 id → 사진 위 위치 */
  pins: Record<string, Vec2>;
  /** 이 사진이 담은 면 */
  covered: string[];
}

export interface PublishHold {
  /** 섹션 안 유일 ('H12'), 정면에서 왼쪽 → 오른쪽, 아래 → 위 순서 */
  key: string;
  kind: 'hold' | 'volume';
  facet: string;
  pos: Vec3;
  rotDeg: number;
  sizeWcm: number;
  sizeHcm: number;
  type: HoldKind;
  colorHex: string;
  colorName: string;
  onVolumeKey: string | null;
  /** 윤곽을 그린 사진 (photos 순서), 윤곽 (사진 px) */
  photo: number | null;
  polygon: Vec2[] | null;
  /** 다른 사진에도 찍혔으면 그 사진 위 윤곽 (사진마다 하나) */
  outlines?: { photo: number; polygon: Vec2[] }[];
  /** 모델 점수 (세터가 더한 홀드는 null) */
  confidence: number | null;
  /** 3D 모양 (chooseShape) */
  catalogId: string | null;
  shape: string;
}

export interface PublishProblem {
  /** 비우면 "{섹션} {테이프 색} {n}" */
  name: string;
  gradeId: string;
  setterName: string;
  styleTags: string[];
  footRule: 'selected' | 'free';
  plannedRemovalAt: string | null;
  holds: { key: string; role: Role }[];
}

/** 모델이 찾은 것과 세터가 한 일 (다음 모델 학습용, US-021 내보내기) */
export interface PublishDetection {
  photo: number;
  polygon: Vec2[];
  cls: 'hold' | 'volume';
  score: number;
  action: 'kept' | 'edited' | 'deleted' | 'added';
  holdKey: string | null;
}

export interface PublishPayload {
  /** 섹션 키 ('comp-2') */
  sectionKey: string;
  /** 세팅일 YYYY-MM-DD */
  setAt: string;
  plannedRemovalAt: string | null;
  /** 추정 위치 오차 (cm): 사진 맞추기의 평균 어긋남 중 가장 큰 값 */
  positionErrorCm: number;
  photos: PublishPhoto[];
  holds: PublishHold[];
  problems: PublishProblem[];
  detections: PublishDetection[];
}

/** 면 정보 (wallFacets.json, 서버가 위치를 확인할 때) */
export interface FacetInfo {
  id: string;
  points: Vec3[];
  normal: Vec3;
}

export interface SectionInfo {
  label: string;
  maxAngleDeg: number;
  angleClass: string;
  facets: FacetInfo[];
}

// ───────────── 작은 계산 ─────────────

const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const subV = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const crossV = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec3): Vec3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const finite = (...xs: unknown[]) => xs.every((x) => typeof x === 'number' && Number.isFinite(x));
export const isYmd = (s: unknown): s is string =>
  typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`));

/** 점이 면 위(또는 볼륨 앞)에 있는지: 면 평면에서 앞으로 0 ~ maxLift, 면 다각형 안(여유 margin) */
export function onFacet(
  f: FacetInfo,
  p: Vec3,
  maxLift: number = PHOTO_SET_RULES.maxLiftM,
  margin: number = PHOTO_SET_RULES.edgeMarginM,
): boolean {
  const n = f.normal;
  const d = dot(subV(p, f.points[0]), n);
  if (d < -0.03 || d > maxLift + 0.03) return false;
  let ey = subV([0, 1, 0], [n[0] * n[1], n[1] * n[1], n[2] * n[1]]);
  if (Math.hypot(...ey) < 1e-2) ey = subV([0, 0, -1], [-n[0] * n[2], -n[1] * n[2], -n[2] * n[2]]);
  ey = norm(ey);
  const ex = norm(crossV(ey, n));
  const to2 = (q: Vec3): Vec2 => [dot(subV(q, f.points[0]), ex), dot(subV(q, f.points[0]), ey)];
  const poly = f.points.map(to2);
  const q = to2(p);
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if (yi > q[1] !== yj > q[1] && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  if (inside) return true;
  // 가장자리까지 거리
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i];
    const b = poly[(i + 1) % poly.length];
    const ab: Vec2 = [b[0] - a[0], b[1] - a[1]];
    const t = Math.max(0, Math.min(1, ((q[0] - a[0]) * ab[0] + (q[1] - a[1]) * ab[1]) / (ab[0] ** 2 + ab[1] ** 2 || 1)));
    best = Math.min(best, Math.hypot(q[0] - a[0] - ab[0] * t, q[1] - a[1] - ab[1] * t));
  }
  return best <= margin;
}

// ───────────── 3D 모양 (7.3절 4, US-023) ─────────────

export interface CatalogHold {
  id: string;
  type: string;
  wCm: number;
  hCm: number;
}

/**
 * 3D 모양 고르기: 세팅 설계 도구 카탈로그가 있으면 같은 종류 중 |log(가로 비)| + |log(세로 비)|가 가장 작은 것,
 * 없으면 종류별 기본 모양('basic:{종류}')을 잰 크기에 맞게 늘리고 줄임. 볼륨은 잘린 피라미드 'basic:volume'
 */
export function chooseShape(
  type: string,
  wCm: number,
  hCm: number,
  catalog: readonly CatalogHold[] = [],
): { catalogId: string | null; shape: string } {
  let best: CatalogHold | null = null;
  let bd = Infinity;
  for (const c of catalog) {
    if (c.type !== type || c.wCm <= 0 || c.hCm <= 0) continue;
    const d = Math.abs(Math.log(wCm / c.wCm)) + Math.abs(Math.log(hCm / c.hCm));
    if (d < bd) {
      bd = d;
      best = c;
    }
  }
  return best ? { catalogId: best.id, shape: `catalog:${best.id}` } : { catalogId: null, shape: `basic:${type}` };
}

// ───────────── 이름·번호 ─────────────

/** 문제 이름: 비었으면 "{섹션 이름} {테이프 색} {n}" (테이프 색마다 1부터, 쉬운 문제 먼저) */
export function problemNames(problems: readonly Pick<PublishProblem, 'name' | 'gradeId'>[], sectionLabel: string): string[] {
  const perGrade = new Map<string, number>();
  return problems.map((p) => {
    const n = (perGrade.get(p.gradeId) ?? 0) + 1;
    perGrade.set(p.gradeId, n);
    const name = cleanProblemName(p.name);
    return name || `${sectionLabel} ${GRADE_LABEL[p.gradeId] ?? p.gradeId} ${n}`;
  });
}

/** 테이프 색 쉬운 순으로 (같은 색은 처음 순서대로) — slug 번호와 이름 번호 순서 */
export function sortProblems<T extends Pick<PublishProblem, 'gradeId'>>(problems: readonly T[]): T[] {
  const lv = (id: string) => (PROPOSABLE_GRADE_IDS as readonly string[]).indexOf(id);
  return problems
    .map((p, i) => ({ p, i }))
    .sort((a, b) => lv(a.p.gradeId) - lv(b.p.gradeId) || a.i - b.i)
    .map((x) => x.p);
}

/** 공식 문제 slug (problem.ts officialSlug와 같음): 첫 세트 {벽}-{번호}-{n}, 다음 세트부터 {벽}-{번호}-s{세트}-{n} */
export function photoSetSlug(sectionKey: string, setNo: number, n: number): string {
  return setNo <= 1 ? `${sectionKey}-${n}` : `${sectionKey}-s${setNo}-${n}`;
}

/** 주요 홀드 종류 (홀드 종류를 key로 찾아서) */
export function problemMainType(p: Pick<PublishProblem, 'holds'>, holds: readonly Pick<PublishHold, 'key' | 'type'>[]): HoldKind {
  const typeOf = new Map(holds.map((h) => [h.key, h.type]));
  return mainHoldType(p.holds.map((h) => ({ role: h.role, type: typeOf.get(h.key) ?? 'jug' })));
}

// ───────────── 검사 ─────────────

/** 문제 하나 검사 (홀드 규칙은 유저 문제와 같음, US-022) */
export function validatePublishProblem(p: PublishProblem, holdKeys: ReadonlySet<string>, setAt: string): string[] {
  const R = PHOTO_SET_RULES;
  const errors: string[] = [];
  if (!(PROPOSABLE_GRADE_IDS as readonly string[]).includes(p.gradeId)) errors.push('테이프 색을 골라 주세요');
  if (charCount(cleanProblemName(p.name ?? '')) > R.nameMax) errors.push(`이름은 ${R.nameMax}자까지 쓸 수 있어요`);
  if (charCount((p.setterName ?? '').trim()) > R.setterMax) errors.push(`세터 표시 이름은 ${R.setterMax}자까지 쓸 수 있어요`);
  if (!Array.isArray(p.styleTags) || p.styleTags.some((t) => !(STYLE_TAGS as readonly string[]).includes(t)))
    errors.push('목록에 없는 스타일 태그가 있어요');
  else if (new Set(p.styleTags).size !== p.styleTags.length) errors.push('같은 스타일 태그를 두 번 고를 수 없어요');
  if (p.footRule !== 'selected' && p.footRule !== 'free') errors.push('발 규칙이 올바르지 않아요');
  if (p.plannedRemovalAt !== null && (!isYmd(p.plannedRemovalAt) || p.plannedRemovalAt < setAt))
    errors.push('철거 예정일은 세팅일 뒤여야 해요');
  if (!Array.isArray(p.holds)) return [...errors, '홀드를 골라 주세요'];
  if (p.holds.some((h) => !holdKeys.has(h.key))) errors.push('없는 홀드를 골랐어요');
  errors.push(...validateProblemHolds(p.holds.map((h) => ({ key: h.key, role: h.role, sectionId: 's', setId: 'new' }))));
  return errors;
}

/** 공개 내용 전체 검사. 어긴 규칙을 문장으로 (빈 배열 = 통과) */
export function validatePublish(payload: PublishPayload, section: SectionInfo | null): string[] {
  const R = PHOTO_SET_RULES;
  const errors: string[] = [];
  if (!section) return ['섹션을 골라 주세요'];
  if (!isYmd(payload.setAt)) errors.push('세팅일을 확인해 주세요');
  if (payload.plannedRemovalAt !== null && (!isYmd(payload.plannedRemovalAt) || payload.plannedRemovalAt < payload.setAt)) {
    errors.push('철거 예정일은 세팅일 뒤여야 해요');
  }
  if (!finite(payload.positionErrorCm) || payload.positionErrorCm < 0) errors.push('위치 오차 값이 올바르지 않아요');
  // 사진
  const photos = Array.isArray(payload.photos) ? payload.photos : [];
  if (photos.length < R.minPhotos || photos.length > R.maxPhotos) errors.push(`세팅 사진은 ${R.minPhotos}~${R.maxPhotos}장이어야 해요`);
  const facetIds = new Set(section.facets.map((f) => f.id));
  const covered = new Set<string>();
  photos.forEach((ph, i) => {
    const c = ph?.camera;
    if (typeof ph?.fileKey !== 'string' || !ph.fileKey || !finite(ph.width, ph.height) || ph.width < 1 || ph.height < 1) {
      errors.push(`사진 ${i + 1}의 파일 정보가 올바르지 않아요`);
    }
    if (!c || !Array.isArray(c.pos) || !Array.isArray(c.rot) || c.rot.length !== 9 || !finite(...c.pos, ...c.rot, c.f, c.cx, c.cy)) {
      errors.push(`사진 ${i + 1}을 벽과 맞춰 주세요`);
    }
    for (const id of ph?.covered ?? []) if (facetIds.has(id)) covered.add(id);
  });
  const missing = section.facets.filter((f) => !covered.has(f.id));
  if (missing.length) errors.push(`벽과 맞추지 않은 면이 있어요: ${missing.map((f) => f.id).join(', ')}`);
  // 홀드
  const holds = Array.isArray(payload.holds) ? payload.holds : [];
  if (!holds.length) errors.push('홀드가 하나도 없어요');
  if (holds.length > R.maxHolds) errors.push(`홀드는 ${R.maxHolds}개까지예요`);
  const keys = new Set<string>();
  const volumes = new Set(holds.filter((h) => h?.kind === 'volume').map((h) => h.key));
  const facetById = new Map(section.facets.map((f) => [f.id, f]));
  const bad = new Set<string>();
  for (const h of holds) {
    const why = (() => {
      if (typeof h?.key !== 'string' || !/^H\d{1,4}$/.test(h.key)) return '키';
      if (keys.has(h.key)) return '같은 키';
      keys.add(h.key);
      if (h.kind !== 'hold' && h.kind !== 'volume') return '종류';
      if (!HOLD_KINDS.includes(h.type) || (h.kind === 'volume') !== (h.type === 'volume')) return '종류';
      const f = facetById.get(h.facet);
      if (!f) return '면';
      if (!Array.isArray(h.pos) || !finite(...h.pos) || !onFacet(f, h.pos)) return '위치';
      if (
        !finite(h.sizeWcm, h.sizeHcm, h.rotDeg) ||
        h.sizeWcm < R.minSizeCm ||
        h.sizeHcm < R.minSizeCm ||
        h.sizeWcm > R.maxSizeCm ||
        h.sizeHcm > R.maxSizeCm
      ) {
        return '크기';
      }
      if (
        typeof h.colorHex !== 'string' ||
        !/^#[0-9a-f]{6}$/i.test(h.colorHex) ||
        typeof h.colorName !== 'string' ||
        !h.colorName ||
        h.colorName.length > 10
      ) {
        return '색';
      }
      if (h.onVolumeKey !== null && (h.kind === 'volume' || !volumes.has(h.onVolumeKey))) return '볼륨';
      if (h.photo !== null && (!Number.isInteger(h.photo) || h.photo < 0 || h.photo >= photos.length)) return '사진';
      const badPolygon = (poly: unknown) =>
        !Array.isArray(poly) ||
        poly.length < 3 ||
        poly.length > R.maxPolygonPoints ||
        poly.some((p) => !Array.isArray(p) || !finite(p[0], p[1]));
      if (h.polygon !== null && badPolygon(h.polygon)) return '윤곽';
      if (h.outlines !== undefined) {
        if (!Array.isArray(h.outlines) || h.outlines.length >= photos.length) return '윤곽';
        const seen = new Set<number>();
        for (const o of h.outlines) {
          if (!Number.isInteger(o?.photo) || o.photo < 0 || o.photo >= photos.length || o.photo === h.photo || seen.has(o.photo))
            return '윤곽';
          seen.add(o.photo);
          if (badPolygon(o.polygon)) return '윤곽';
        }
      }
      if (h.confidence !== null && (!finite(h.confidence) || h.confidence < 0 || h.confidence > 1)) return '점수';
      if (typeof h.shape !== 'string' || !h.shape) return '모양';
      return null;
    })();
    if (why) bad.add(why);
  }
  for (const why of bad) errors.push(`홀드 정보가 올바르지 않아요 (${why})`);
  // 문제
  const problems = Array.isArray(payload.problems) ? payload.problems : [];
  if (problems.length < R.minProblems) errors.push('문제를 하나 이상 묶어 주세요');
  if (problems.length > R.maxProblems) errors.push(`문제는 ${R.maxProblems}개까지예요`);
  problems.forEach((p, i) => {
    for (const e of validatePublishProblem(p, keys, payload.setAt)) errors.push(`문제 ${i + 1}: ${e}`);
  });
  // 찾은 것 기록
  if (
    !Array.isArray(payload.detections) ||
    payload.detections.some((d) => !d || !Number.isInteger(d.photo) || d.photo < 0 || d.photo >= photos.length)
  ) {
    errors.push('홀드 찾기 기록이 올바르지 않아요');
  }
  return errors;
}

// ───────────── 공개 요약·되돌리기 ─────────────

export interface PublishSummary {
  newProblems: number;
  newHolds: number;
  archivedOfficial: number;
  archivedUser: number;
}

/** 공개 요약 (US-023): 새 문제 n개, 보관될 공식 문제 m개, 보관될 유저 문제 k개 */
export function publishSummary(
  payload: Pick<PublishPayload, 'problems' | 'holds'>,
  current: { official: readonly { status: string }[]; user: readonly { status: string }[] },
): PublishSummary {
  return {
    newProblems: payload.problems.length,
    newHolds: payload.holds.length,
    archivedOfficial: current.official.filter((p) => p.status === 'active' || p.status === 'hidden').length,
    archivedUser: current.user.filter((p) => p.status === 'active').length,
  };
}

/** 되돌리기 (US-023): 공개 뒤 24시간 안, 새 세트에 영상·유저 문제가 없을 때만 */
export function undoBlockReason(publishedAt: string, now: number, newSetVideos: number, newSetUserProblems: number): string | null {
  const age = now - Date.parse(publishedAt);
  if (!(age >= 0) || age > PHOTO_SET_RULES.undoHours * 3600 * 1000)
    return `공개하고 ${PHOTO_SET_RULES.undoHours}시간이 지나 되돌릴 수 없어요`;
  if (newSetVideos > 0) return `새 세트 문제에 영상이 ${newSetVideos}개 있어 되돌릴 수 없어요`;
  if (newSetUserProblems > 0) return `새 세트 홀드로 만든 유저 문제가 ${newSetUserProblems}개 있어 되돌릴 수 없어요`;
  return null;
}

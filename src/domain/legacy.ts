// 예전 주소 → 새 주소 (PRD US-001)
//  - 처음 3D 버전: /?floor=2F&problem=m1-2-1  → /gym/ara/3d?floor=2F&problem=m1-2-1
//  - 컴피 벽 버전: /#comp-1, /#overview         → /gym/ara/3d?section=comp-1, /gym/ara/3d
const LEGACY_KEYS = ['floor', 'problem', 'section', 'equipment'];
const SECTION_HASH = /^#\/?(comp-\d+|overview)$/;

/** 옮겨야 하면 새 주소(경로+검색어), 아니면 null */
export function legacyRedirect(pathname: string, search: string, hash: string): string | null {
  if (pathname !== '/' && pathname !== '/index.html') return null;
  const params = new URLSearchParams(search);
  const out = new URLSearchParams();
  for (const k of LEGACY_KEYS) {
    const v = params.get(k);
    if (v) out.set(k, v);
  }
  const m = SECTION_HASH.exec(hash);
  if (m && m[1] !== 'overview' && !out.has('section')) out.set('section', m[1]);
  if (!out.size && !m) return null;
  const q = out.toString();
  return `/gym/ara/3d${q ? `?${q}` : ''}`;
}

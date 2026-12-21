// npm run gen:wall-facets
// 서버 함수가 사진 세팅 공개 때 홀드 위치를 확인하는 섹션·면 요약을 만든다 (PRD US-023)
// src/data/walls.js를 고쳤으면 다시 돌릴 것 (supabase/tests/shared-rules.test.ts가 같은지 확인)
import { writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { wallModel } from '../src/domain/geometry.ts';
import { wallFacetSummary } from '../src/domain/wallFacets.ts';

const out = resolve('supabase/functions/_shared/wallFacets.json');
const summary = wallFacetSummary(wallModel());
writeFileSync(out, `${JSON.stringify(summary)}\n`);
const facets = Object.values(summary).reduce((n, s) => n + s.facets.length, 0);
console.log(`면 요약 저장: ${out} (섹션 ${Object.keys(summary).length}, 면 ${facets})`);

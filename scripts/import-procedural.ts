// npm run import:procedural [-- 출력 파일]
// 개발·시연용: 절차 생성 홀드로 세트 스냅샷 JSON을 만든다 (운영 DB에는 넣지 않음, PRD US-003)
import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { wallModel } from '../src/domain/geometry.ts';
import { generateProceduralSnapshot } from '../src/domain/procedural.ts';

const out = resolve(process.argv[2] ?? 'supabase/seed/procedural.snapshot.json');
const snapshot = generateProceduralSnapshot(wallModel());
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(snapshot, null, 1)}\n`);
const holds = snapshot.sets.reduce((n, s) => n + s.holds.length, 0);
const problems = snapshot.sets.reduce((n, s) => n + s.problems.length, 0);
console.log(`스냅샷 저장: ${out} (세트 ${snapshot.sets.length}, 홀드 ${holds}, 문제 ${problems})`);

// npm run seed [-- --dev]
// 벽·섹션·난이도 체계를 Supabase DB에 넣는다. --dev면 개발용 절차 생성 세트(US-003 스냅샷)도 넣음.
// 두 번 실행해도 중복되지 않음 (upsert). 운영 DB에는 --dev를 쓰지 마세요 (FR-17)
import { createClient } from '@supabase/supabase-js';
import { existsSync, readFileSync } from 'node:fs';
import { GRADES } from '../src/domain/grades.ts';
import { wallModel, SECTION_ORDER } from '../src/domain/geometry.ts';
import { generateProceduralSnapshot } from '../src/domain/procedural.ts';
import type { Snapshot } from '../src/domain/snapshot.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error('SUPABASE_URL(또는 VITE_SUPABASE_URL)과 SUPABASE_SERVICE_ROLE_KEY가 필요해요 (.env)');
  process.exit(1);
}
const dev = process.argv.includes('--dev');
const db = createClient(url, key, { auth: { persistSession: false } });

// 타입이 생성된 DB 스키마가 없으므로 돌려받는 행 모양은 부르는 쪽에서 정한다
type Row = { id: string };
async function must<T = Row>(p: PromiseLike<{ data: unknown; error: { message: string } | null }>, what: string): Promise<T> {
  const { data, error } = await p;
  if (error) throw new Error(`${what}: ${error.message}`);
  if (data == null) throw new Error(`${what}: 돌려받은 행이 없어요`);
  return data as T;
}

const model = wallModel();
const gym = await must(
  db
    .from('gyms')
    .upsert(
      { slug: 'ara', name: '픽스볼더 아라점', config: { grades: GRADES, join_code_enabled: false } },
      { onConflict: 'slug' },
    )
    .select('id')
    .single(),
  '암장',
);
const wall = await must(
  db.from('walls').upsert({ gym_id: gym.id, key: 'comp', floor: '1F', name: '컴피 벽', sort: 0 }, { onConflict: 'gym_id,key' }).select('id').single(),
  '벽',
);
const sections = await must<(Row & { key: string })[]>(
  db
    .from('sections')
    .upsert(
      model.sections.map((s) => ({
        gym_id: gym.id,
        wall_id: wall.id,
        key: s.id,
        idx: s.no,
        name: s.label,
        max_angle: Math.round(s.maxAngleDeg * 10) / 10,
        angle_class: s.angleClass,
        sort: SECTION_ORDER.indexOf(s.id),
      })),
      { onConflict: 'gym_id,key' },
    )
    .select('id, key'),
  '섹션',
);
console.log(`암장·벽·섹션 ${sections.length}개`);

if (dev) {
  const file = 'supabase/seed/procedural.snapshot.json';
  const snap: Snapshot = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : generateProceduralSnapshot(model);
  const sectionId = new Map(sections.map((s) => [s.key, s.id]));
  for (const set of snap.sets) {
    const secId = sectionId.get(set.sectionId)!;
    const row = await must(
      db
        .from('sets')
        .upsert(
          {
            gym_id: gym.id,
            section_id: secId,
            set_no: set.setNo,
            source: set.source,
            status: 'active',
            set_at: set.setAt,
            planned_removal_at: set.plannedRemovalAt,
            position_error_cm: set.positionErrorCm,
          },
          { onConflict: 'section_id,set_no' },
        )
        .select('id')
        .single(),
      '세트',
    );
    const holds = await must<(Row & { key: string })[]>(
      db
        .from('holds')
        .upsert(
          set.holds.map((h) => ({
            gym_id: gym.id,
            set_id: row.id,
            section_id: secId,
            key: h.key,
            kind: h.kind,
            facet: h.facet,
            pos_x: h.pos[0],
            pos_y: h.pos[1],
            pos_z: h.pos[2],
            rot_deg: h.rotDeg,
            size_w_cm: h.sizeWcm,
            size_h_cm: h.sizeHcm,
            type: h.type,
            color_hex: h.colorHex,
            color_name: h.colorName,
            on_volume_key: h.onVolumeKey ?? null,
          })),
          { onConflict: 'set_id,key' },
        )
        .select('id, key'),
      '홀드',
    );
    const holdId = new Map(holds.map((h) => [h.key, h.id]));
    for (const p of set.problems) {
      const prob = await must(
        db
          .from('problems')
          .upsert(
            {
              gym_id: gym.id,
              wall_id: wall.id,
              section_id: secId,
              set_id: row.id,
              kind: 'official',
              slug: p.slug,
              name: p.name,
              grade_id: p.gradeId,
              setter_name: p.setterName,
              foot_rule: p.footRule,
              angle_class: p.angleClass,
              main_hold_type: p.mainHoldType,
              style_tags: p.styleTags,
              status: 'active',
              planned_removal_at: set.plannedRemovalAt,
            },
            { onConflict: 'gym_id,slug' },
          )
          .select('id')
          .single(),
        '문제',
      );
      await must(
        db
          .from('problem_holds')
          .upsert(
            p.holds.map((r) => ({ problem_id: prob.id, hold_id: holdId.get(r.key)!, role: r.role })),
            { onConflict: 'problem_id,hold_id' },
          )
          .select('problem_id'),
        '문제 홀드',
      );
    }
    console.log(`${set.sectionId}: 홀드 ${set.holds.length}, 문제 ${set.problems.length}`);
  }
}

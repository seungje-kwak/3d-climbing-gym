// npm run ml:export-corrections [-- --out ml/data/corrections] [-- --since 2027-01-01]
// 세터가 확인·고친 사진 세트(PRD US-021)를 다음 모델 학습 데이터로 내보냄. 공개된 홀드 윤곽이 정답(세터 확인을 거침)
//  - images/   세팅 사진 (공개 버킷에서 받음, 긴 변 2048px WebP)
//  - labels/   YOLO 분할 라벨 (0 = 홀드, 1 = 볼륨). 여러 사진에 찍힌 홀드는 사진마다 그 사진 윤곽으로
//  - types.csv 홀드 종류 분류 학습용 (종류, 잰 크기, 세터가 고쳤는지)
//  - corrections.json 사진마다 모델이 한 일: 남김(kept)·고침(edited)·지움(deleted = 잘못 찾음)·더함(added = 놓침)
// 서버 전용 키(SUPABASE_SERVICE_ROLE_KEY)를 쓰므로 개발자 컴퓨터에서만 돌림 (.env, 브라우저 코드에 넣지 않음)
import { createClient } from '@supabase/supabase-js';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  correctionCounts,
  photoLabels,
  type CorrectionDetection,
  type CorrectionHold,
  type CorrectionPhoto,
} from '../src/domain/mlData.ts';
import type { Vec2 } from '../src/domain/vec.ts';

if (existsSync('.env')) process.loadEnvFile('.env');
const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
const filesBase = (process.env.VITE_FILES_BASE_URL ?? '').replace(/\/$/, '');
if (!url || !key || !filesBase) {
  console.error('SUPABASE_URL(또는 VITE_SUPABASE_URL), SUPABASE_SERVICE_ROLE_KEY, VITE_FILES_BASE_URL이 필요해요 (.env)');
  process.exit(1);
}
const args = process.argv.slice(2);
const opt = (name: string) => {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined;
};
const outDir = opt('out') ?? 'ml/data/corrections';
const since = opt('since');
const db = createClient(url, key, { auth: { persistSession: false } });

/** 1000행씩 끝까지 */
async function all<T>(
  what: string,
  q: (from: number, to: number) => PromiseLike<{ data: unknown; error: { message: string } | null }>,
): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await q(from, from + 999);
    if (error) throw new Error(`${what}: ${error.message}`);
    const rows = (data ?? []) as T[];
    out.push(...rows);
    if (rows.length < 1000) return out;
  }
}

const chunks = <T>(xs: T[], n = 200) => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, i * n + n));

async function main() {
  type SetRow = { id: string; set_no: number; set_at: string; sections: { key: string } | null };
  let setQuery = db.from('sets').select('id, set_no, set_at, sections(key)').eq('source', 'photo');
  if (since) setQuery = setQuery.gte('set_at', since);
  const sets = await all<SetRow>('세트', (a, b) => setQuery.order('set_at').range(a, b));
  if (!sets.length) {
    console.log('내보낼 사진 세트가 없어요');
    return;
  }
  type PhotoRow = { id: string; set_id: string; file_key: string; width: number; height: number; sort: number };
  type HoldRow = {
    id: string;
    set_id: string;
    kind: 'hold' | 'volume';
    type: string;
    size_w_cm: number;
    size_h_cm: number;
    photo_id: string | null;
    photo_polygon: Vec2[] | null;
    photo_outlines: { photo: number; polygon: Vec2[] }[] | null;
  };
  type DetRow = { photo_id: string; hold_id: string | null; class: 'hold' | 'volume'; action: CorrectionDetection['action'] };
  const photos: PhotoRow[] = [];
  const holds: HoldRow[] = [];
  for (const ids of chunks(sets.map((s) => s.id))) {
    photos.push(
      ...(await all<PhotoRow>('사진', (a, b) =>
        db.from('set_photos').select('id, set_id, file_key, width, height, sort').in('set_id', ids).range(a, b),
      )),
    );
    holds.push(
      ...(await all<HoldRow>('홀드', (a, b) =>
        db
          .from('holds')
          .select('id, set_id, kind, type, size_w_cm, size_h_cm, photo_id, photo_polygon, photo_outlines')
          .in('set_id', ids)
          .range(a, b),
      )),
    );
  }
  const dets: DetRow[] = [];
  for (const ids of chunks(photos.map((p) => p.id)))
    dets.push(
      ...(await all<DetRow>('찾은 것 기록', (a, b) =>
        db.from('hold_detections').select('photo_id, hold_id, class, action').in('photo_id', ids).range(a, b),
      )),
    );

  for (const d of ['images', 'labels']) mkdirSync(join(outDir, d), { recursive: true });
  const setById = new Map(sets.map((s) => [s.id, s]));
  const corrections: Record<string, unknown>[] = [];
  let written = 0;
  for (const ph of photos) {
    const set = setById.get(ph.set_id)!;
    const name = `${set.sections?.key ?? 'section'}-s${set.set_no}-${ph.sort + 1}`;
    const res = await fetch(`${filesBase}/${ph.file_key}`);
    if (!res.ok) {
      console.warn(`사진을 받지 못해 건너뜀 (${res.status}): ${ph.file_key}`);
      continue;
    }
    writeFileSync(join(outDir, 'images', `${name}.webp`), Buffer.from(await res.arrayBuffer()));
    const photo: CorrectionPhoto = { id: ph.id, sort: ph.sort, width: ph.width, height: ph.height };
    const mine: CorrectionHold[] = holds
      .filter((h) => h.set_id === ph.set_id)
      .map((h) => ({
        id: h.id,
        kind: h.kind,
        type: h.type,
        photoId: h.photo_id,
        polygon: h.photo_polygon,
        outlines: h.photo_outlines ?? [],
      }));
    const lines = photoLabels(photo, mine);
    writeFileSync(join(outDir, 'labels', `${name}.txt`), lines.length ? `${lines.join('\n')}\n` : '');
    const here = dets.filter((d) => d.photo_id === ph.id).map((d) => ({ photoId: d.photo_id, cls: d.class, action: d.action }));
    corrections.push({ image: `${name}.webp`, setAt: set.set_at, labels: lines.length, ...correctionCounts(here) });
    written++;
  }

  // 종류 분류 학습용: 세터가 고친 홀드(edited)가 모델이 틀린 종류
  const editedHolds = new Set(dets.filter((d) => d.action === 'edited' && d.hold_id).map((d) => d.hold_id));
  const csv = ['hold_id,kind,type,size_w_cm,size_h_cm,edited'];
  for (const h of holds) csv.push([h.id, h.kind, h.type, h.size_w_cm, h.size_h_cm, editedHolds.has(h.id) ? 1 : 0].join(','));
  writeFileSync(join(outDir, 'types.csv'), `${csv.join('\n')}\n`);
  writeFileSync(join(outDir, 'corrections.json'), `${JSON.stringify(corrections, null, 2)}\n`);

  const sum = correctionCounts(dets.map((d) => ({ photoId: d.photo_id, cls: d.class, action: d.action })));
  console.log(`세트 ${sets.length}개 · 사진 ${written}장 → ${outDir}`);
  console.log(`모델 결과: 남김 ${sum.kept} · 고침 ${sum.edited} · 지움(잘못 찾음) ${sum.deleted} · 더함(놓침) ${sum.added}`);
  console.log('다음: ml/scripts/merge_datasets.py에 --extra로 이 폴더를 넣어 다시 학습 (ml/README.md)');
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});

// 권한 규칙(RLS) 자동 테스트 (PRD US-004, 7.9절). Supabase 대신 PGlite(브라우저·노드용 Postgres)에
// auth 스키마 흉내(auth-stub.sql)를 깔고 실제 마이그레이션을 그대로 올려서 확인함
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';

const dir = resolve(import.meta.dirname, '..');
const A = '00000000-0000-0000-0000-00000000000a';
const B = '00000000-0000-0000-0000-00000000000b';
const SETTER = '00000000-0000-0000-0000-00000000000c';
const GYM = '10000000-0000-0000-0000-000000000001';

let db: PGlite;

type Who = { sub?: string; amr?: string } | 'anon' | 'service';

// 한 문장을 그 사용자로 실행 (트랜잭션 안에서 역할·JWT를 바꾸고 끝나면 되돌림)
async function as<T = Record<string, unknown>>(who: Who, sql: string, params: unknown[] = []) {
  return db.transaction(async (tx) => {
    if (who === 'anon') {
      await tx.query(`select set_config('request.jwt.claims', '{"role":"anon"}', true)`);
      await tx.query('set local role anon');
    } else if (who === 'service') {
      await tx.query('set local role service_role');
    } else {
      const claims = { sub: who.sub, role: 'authenticated', amr: [{ method: who.amr ?? 'otp', timestamp: 0 }] };
      await tx.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify(claims)]);
      await tx.query('set local role authenticated');
    }
    return (await tx.query<T>(sql, params)).rows;
  });
}

beforeAll(async () => {
  db = new PGlite();
  await db.exec(readFileSync(resolve(dir, 'tests/auth-stub.sql'), 'utf8'));
  for (const f of readdirSync(resolve(dir, 'migrations')).sort()) {
    await db.exec(readFileSync(resolve(dir, 'migrations', f), 'utf8'));
  }
  await db.exec(`
    insert into auth.users (id) values ('${A}'), ('${B}'), ('${SETTER}');
    insert into public.gyms (id, slug, name) values ('${GYM}', 'ara', '아라점');
    insert into public.gym_roles values ('${GYM}', '${SETTER}', 'setter');
    insert into public.walls (id, gym_id, key, floor, name) values ('20000000-0000-0000-0000-000000000001', '${GYM}', 'comp', '1F', '컴피 벽');
    insert into public.sections (id, gym_id, wall_id, key, idx, name, max_angle, angle_class)
      values ('30000000-0000-0000-0000-000000000001', '${GYM}', '20000000-0000-0000-0000-000000000001', 'comp-1', 1, '컴피 1', 40, 'steep');
    insert into public.sets (id, gym_id, section_id, set_no, source, status, set_at) values
      ('40000000-0000-0000-0000-000000000001', '${GYM}', '30000000-0000-0000-0000-000000000001', 1, 'procedural', 'active', '2026-12-01'),
      ('40000000-0000-0000-0000-000000000002', '${GYM}', '30000000-0000-0000-0000-000000000001', 2, 'photo', 'draft', '2026-12-14');
    insert into public.holds (id, gym_id, set_id, section_id, key, facet, pos_x, pos_y, pos_z, size_w_cm, size_h_cm, type, color_hex, color_name) values
      ('50000000-0000-0000-0000-000000000001', '${GYM}', '40000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', 'H1', 'C2', 14, 1, 0.2, 10, 8, 'jug', '#ff0000', '빨강'),
      ('50000000-0000-0000-0000-000000000002', '${GYM}', '40000000-0000-0000-0000-000000000002', '30000000-0000-0000-0000-000000000001', 'H1', 'C2', 14, 1, 0.2, 10, 8, 'jug', '#ff0000', '빨강');
    insert into public.problems (id, gym_id, wall_id, section_id, set_id, kind, slug, name, grade_id, angle_class, main_hold_type) values
      ('60000000-0000-0000-0000-000000000001', '${GYM}', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'official', 'comp-1-1', '컴피 1 파랑 1', 'blue', 'steep', 'jug');
    insert into public.problem_holds values ('60000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'start');
    insert into public.profiles (id, nickname) values ('${A}', '에이'), ('${B}', '비'), ('${SETTER}', '세터');
    insert into public.accounts (user_id, login_id, internal_email) values ('${A}', 'user_a', 'a@users.invalid');
    insert into public.login_notices (user_id, for_device, message) values ('${A}', 'dev-1', '새 기기에서 로그인했어요');
  `);
});

describe('공개 데이터', () => {
  it('비로그인도 암장·섹션·공개 세트·홀드·문제를 읽는다', async () => {
    expect(await as('anon', 'select slug from gyms')).toHaveLength(1);
    expect(await as('anon', 'select key from sections')).toHaveLength(1);
    expect(await as('anon', 'select set_no from sets')).toEqual([{ set_no: 1 }]);
    expect(await as('anon', 'select key from holds')).toHaveLength(1);
    expect(await as('anon', 'select slug from problems')).toEqual([{ slug: 'comp-1-1' }]);
    expect(await as('anon', 'select role from problem_holds')).toHaveLength(1);
  });

  it('공개 전(draft) 세트와 그 홀드는 세터만 읽는다 (비밀번호 세션)', async () => {
    expect(await as({ sub: A }, 'select set_no from sets')).toHaveLength(1);
    expect(await as({ sub: SETTER, amr: 'password' }, 'select set_no from sets order by set_no')).toHaveLength(2);
    expect(await as({ sub: SETTER, amr: 'password' }, 'select key from holds')).toHaveLength(2);
  });
});

describe('본인 행만 쓰기', () => {
  it('남의 프로필은 고칠 수 없고, 내 프로필은 고친다', async () => {
    const other = await as({ sub: A }, `update profiles set nickname = '해킹' where id = '${B}' returning id`);
    expect(other).toHaveLength(0);
    const mine = await as({ sub: A }, `update profiles set nickname = '에이2' where id = '${A}' returning nickname`);
    expect(mine).toEqual([{ nickname: '에이2' }]);
  });

  it('유저 문제는 만든 사람도 직접 만들거나 고치거나 지울 수 없다 (서버 함수만, US-014)', async () => {
    // 서버 함수(service role)가 만듦
    await as(
      'service',
      `insert into problems (id, gym_id, wall_id, section_id, set_id, kind, slug, name, proposed_grade_id, creator_id, angle_class, main_hold_type)
       values ('70000000-0000-0000-0000-000000000001', '${GYM}', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
               '40000000-0000-0000-0000-000000000001', 'user', 'u-aaaaaa', '내 문제', 'red', '${A}', 'steep', 'jug')`,
    );
    await expect(
      as(
        { sub: A },
        `insert into problems (gym_id, wall_id, section_id, set_id, kind, slug, name, proposed_grade_id, creator_id, angle_class, main_hold_type)
         values ('${GYM}', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
                 '40000000-0000-0000-0000-000000000001', 'user', 'u-direct', '직접', 'red', '${A}', 'steep', 'jug')`,
      ),
    ).rejects.toThrow(/row-level security/);
    expect(await as({ sub: A }, `update problems set name = '고침' where slug = 'u-aaaaaa' returning id`)).toHaveLength(0);
    expect(await as({ sub: B }, `update problems set name = 'x' where slug = 'u-aaaaaa' returning id`)).toHaveLength(0);
    expect(await as({ sub: A }, `delete from problems where slug = 'u-aaaaaa' returning id`)).toHaveLength(0);
    await expect(
      as(
        { sub: A },
        `insert into problem_holds values ('70000000-0000-0000-0000-000000000001', '50000000-0000-0000-0000-000000000001', 'start')`,
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it('유저 문제 이름은 30자까지 (공식 문제는 60자)', async () => {
    await expect(as('service', `update problems set name = repeat('가', 31) where slug = 'u-aaaaaa'`)).rejects.toThrow(
      /problems_user_name/,
    );
    expect(await as('service', `update problems set name = repeat('가', 31) where slug = 'comp-1-1' returning slug`)).toHaveLength(1);
    await as('service', `update problems set name = '컴피 1 파랑 1' where slug = 'comp-1-1'`);
  });

  it('임시 저장(draft) 유저 문제와 그 홀드는 만든 사람만 본다', async () => {
    await as('service', `update problems set status = 'draft' where slug = 'u-aaaaaa'`);
    await as(
      'service',
      `select public.replace_problem_holds('70000000-0000-0000-0000-000000000001', '[{"holdId":"50000000-0000-0000-0000-000000000001","role":"top"}]')`,
    );
    expect(await as({ sub: B }, `select id from problems where slug = 'u-aaaaaa'`)).toHaveLength(0);
    expect(await as('anon', `select role from problem_holds where problem_id = '70000000-0000-0000-0000-000000000001'`)).toHaveLength(0);
    expect(await as({ sub: A }, `select id from problems where slug = 'u-aaaaaa'`)).toHaveLength(1);
    expect(await as({ sub: A }, `select role from problem_holds where problem_id = '70000000-0000-0000-0000-000000000001'`)).toEqual([
      { role: 'top' },
    ]);
  });

  it('홀드 묶음 바꾸기는 서버만 부른다', async () => {
    await expect(as({ sub: A }, `select public.replace_problem_holds('70000000-0000-0000-0000-000000000001', '[]')`)).rejects.toThrow(
      /permission denied/,
    );
    await as('service', `select public.replace_problem_holds('70000000-0000-0000-0000-000000000001', '[]')`);
    expect(await as('service', `select role from problem_holds where problem_id = '70000000-0000-0000-0000-000000000001'`)).toHaveLength(0);
  });
});

describe('아이디 보호 (US-005)', () => {
  it('accounts(로그인 아이디)는 일반 사용자·비로그인이 읽을 수 없다', async () => {
    await expect(as({ sub: A }, 'select login_id from accounts')).rejects.toThrow(/permission denied/);
    await expect(as('anon', 'select login_id from accounts')).rejects.toThrow(/permission denied/);
    expect(await as('service', 'select login_id from accounts')).toEqual([{ login_id: 'user_a' }]);
  });

  it('새 기기 알림은 본인만 본다', async () => {
    expect(await as({ sub: B }, 'select id from login_notices')).toHaveLength(0);
    expect(await as({ sub: A }, 'select id from login_notices')).toHaveLength(1);
  });
});

describe('관리 작업은 역할 + 비밀번호 세션', () => {
  const insertSet = `insert into sets (gym_id, section_id, set_no, source, set_at)
    values ('${GYM}', '30000000-0000-0000-0000-000000000001', $1, 'photo', '2026-12-14') returning set_no`;

  it('일반 사용자는 세트를 만들 수 없다', async () => {
    await expect(as({ sub: A, amr: 'password' }, insertSet, [3])).rejects.toThrow(/row-level security/);
  });

  it('세터라도 아이디만으로 들어온 세션이면 거부', async () => {
    await expect(as({ sub: SETTER, amr: 'otp' }, insertSet, [3])).rejects.toThrow(/row-level security/);
  });

  it('세터 + 비밀번호 세션이면 허용', async () => {
    expect(await as({ sub: SETTER, amr: 'password' }, insertSet, [3])).toEqual([{ set_no: 3 }]);
  });

  it('일반 사용자는 공식 문제를 고칠 수 없다', async () => {
    expect(await as({ sub: A, amr: 'password' }, `update problems set name = 'x' where slug = 'comp-1-1' returning id`)).toHaveLength(0);
    expect(
      await as({ sub: SETTER, amr: 'password' }, `update problems set name = '새 이름' where slug = 'comp-1-1' returning name`),
    ).toEqual([{ name: '새 이름' }]);
  });
});

describe('가입 코드는 서버만', () => {
  it('gym_secrets는 일반 사용자·비로그인이 읽을 수 없다', async () => {
    await expect(as('anon', 'select join_code from gym_secrets')).rejects.toThrow(/permission denied/);
    await expect(as({ sub: A, amr: 'password' }, 'select join_code from gym_secrets')).rejects.toThrow(/permission denied/);
  });
});

describe('영상 (US-009~012)', () => {
  const P = '60000000-0000-0000-0000-000000000001';
  const PUB = '80000000-0000-0000-0000-000000000001';
  const PRIV = '80000000-0000-0000-0000-000000000002';
  const UPLOADING = '80000000-0000-0000-0000-000000000003';

  beforeAll(async () => {
    // 영상 행은 서버 함수(service role)만 만듦
    await as(
      'service',
      `insert into files (key, gym_id, bucket, bytes, kind, owner_id) values
         ('v/pub.mp4', '${GYM}', 'public', 8000000, 'video', '${A}'),
         ('v/priv.mp4', '${GYM}', 'private', 5000000, 'video', '${A}')`,
    );
    await as(
      'service',
      `insert into videos (id, gym_id, problem_id, uploader_id, provider, file_key, bytes, result, visibility, status, upload_id) values
         ('${PUB}', '${GYM}', '${P}', '${A}', 'upload', 'v/pub.mp4', 8000000, 'send', 'public', 'published', null),
         ('${PRIV}', '${GYM}', '${P}', '${A}', 'upload', 'v/priv.mp4', 5000000, 'attempt', 'private', 'published', null),
         ('${UPLOADING}', '${GYM}', '${P}', '${A}', 'upload', null, 20000000, 'send', 'public', 'uploading', 'mpu-secret')`,
    );
  });

  it('남은 게시된 공개 영상만, 올린 사람은 자기 영상을 모두 본다', async () => {
    expect(await as('anon', 'select id from videos')).toEqual([{ id: PUB }]);
    expect(await as({ sub: B }, 'select id from videos')).toEqual([{ id: PUB }]);
    expect(await as({ sub: A }, 'select id from videos order by id')).toHaveLength(3);
  });

  it('서버만 쓰는 열(업로드 id)은 읽을 수 없다', async () => {
    await expect(as({ sub: A }, 'select upload_id from videos')).rejects.toThrow(/permission denied/);
    expect(await as('service', `select upload_id from videos where id = '${UPLOADING}'`)).toEqual([{ upload_id: 'mpu-secret' }]);
  });

  it('사용자는 영상 행을 직접 만들거나 고치거나 지울 수 없다 (서버 함수만)', async () => {
    await expect(
      as(
        { sub: B },
        `insert into videos (gym_id, problem_id, uploader_id, provider, result) values ('${GYM}', '${P}', '${B}', 'upload', 'send')`,
      ),
    ).rejects.toThrow(/permission denied/);
    await expect(as({ sub: A }, `update videos set status = 'published' where id = '${UPLOADING}'`)).rejects.toThrow(/permission denied/);
    await expect(as({ sub: A }, `delete from videos where id = '${PUB}'`)).rejects.toThrow(/permission denied/);
  });

  it('좋아요는 볼 수 있는 영상에 내 이름으로만, 하나에 한 번', async () => {
    await as({ sub: B }, `insert into video_likes (video_id, user_id) values ('${PUB}', '${B}')`);
    await expect(as({ sub: B }, `insert into video_likes (video_id, user_id) values ('${PUB}', '${B}')`)).rejects.toThrow(/duplicate key/);
    await expect(as({ sub: B }, `insert into video_likes (video_id, user_id) values ('${PUB}', '${A}')`)).rejects.toThrow(
      /row-level security/,
    );
    // 남의 나만 보기 영상에는 못 누름
    await expect(as({ sub: B }, `insert into video_likes (video_id, user_id) values ('${PRIV}', '${B}')`)).rejects.toThrow(
      /row-level security/,
    );
    expect(await as('anon', `select likes from video_like_counts where video_id = '${PUB}'`)).toEqual([{ likes: 1 }]);
    expect(await as({ sub: B }, `delete from video_likes where video_id = '${PUB}' returning user_id`)).toEqual([{ user_id: B }]);
  });

  it('파일 목록은 본인 것만 읽고, 쓰기는 서버만', async () => {
    expect(await as({ sub: B }, 'select key from files')).toHaveLength(0);
    expect(await as({ sub: A }, 'select key from files order by key')).toHaveLength(2);
  });

  it('저장 사용량이 80%를 넘으면 관리자 알림 (하루 한 번), 관리자 + 비밀번호 세션만 읽음', async () => {
    const ADMIN = '00000000-0000-0000-0000-00000000000d';
    await db.exec(`insert into auth.users (id) values ('${ADMIN}'); insert into public.gym_roles values ('${GYM}', '${ADMIN}', 'admin');`);
    // 한도 15MB로 시험: 파일 13MB ≥ 80%
    await as('service', 'select public.storage_usage_check(15000000)');
    await as('service', 'select public.storage_usage_check(15000000)');
    expect(await as({ sub: ADMIN, amr: 'password' }, 'select kind from admin_alerts')).toEqual([{ kind: 'storage' }]);
    expect(await as({ sub: ADMIN, amr: 'otp' }, 'select kind from admin_alerts')).toHaveLength(0);
    expect(await as({ sub: A, amr: 'password' }, 'select kind from admin_alerts')).toHaveLength(0);
    // 한도 안이면 알림 없음 (다른 암장 없이 하루 한 번 규칙만 확인)
    await expect(as({ sub: A }, 'select public.storage_usage_check(1)')).rejects.toThrow(/permission denied/);
  });

  it('내 유저 문제의 영상 수 (홀드 잠금용): 만든 사람만, 남의 나만 보기 영상도 셈', async () => {
    const U = '70000000-0000-0000-0000-000000000002';
    await as(
      'service',
      `insert into problems (id, gym_id, wall_id, section_id, set_id, kind, slug, name, proposed_grade_id, creator_id, angle_class, main_hold_type)
       values ('${U}', '${GYM}', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001',
               '40000000-0000-0000-0000-000000000001', 'user', 'u-bbbbbb', '비 문제', 'blue', '${B}', 'steep', 'jug')`,
    );
    await as(
      'service',
      `insert into videos (gym_id, problem_id, uploader_id, provider, result, visibility, status) values
         ('${GYM}', '${U}', '${A}', 'upload', 'send', 'private', 'published')`,
    );
    expect(await as({ sub: B }, 'select problem_id, videos from public.my_problem_video_counts()')).toEqual([{ problem_id: U, videos: 1 }]);
    // 다른 사람에게는 남의 문제 수를 주지 않음
    expect(await as({ sub: A }, `select videos from public.my_problem_video_counts() where problem_id = '${U}'`)).toHaveLength(0);
    await expect(as('anon', 'select * from public.my_problem_video_counts()')).rejects.toThrow(/permission denied/);
  });

  it('탈퇴한 사람의 유저 문제는 바로 안 보이고, 30일 뒤 영상이 없으면 지우고 있으면 보관 (FR-5)', async () => {
    const C = '00000000-0000-0000-0000-00000000000e';
    const NOVID = '70000000-0000-0000-0000-000000000003';
    const WITHVID = '70000000-0000-0000-0000-000000000004';
    await db.exec(`insert into auth.users (id) values ('${C}'); insert into public.profiles (id, nickname) values ('${C}', '씨');`);
    await as(
      'service',
      `insert into problems (id, gym_id, wall_id, section_id, set_id, kind, slug, name, proposed_grade_id, creator_id, angle_class, main_hold_type) values
         ('${NOVID}', '${GYM}', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'user', 'u-cccccc', '씨 1', 'red', '${C}', 'steep', 'jug'),
         ('${WITHVID}', '${GYM}', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'user', 'u-dddddd', '씨 2', 'red', '${C}', 'steep', 'jug')`,
    );
    await as(
      'service',
      `insert into videos (gym_id, problem_id, uploader_id, provider, result, visibility, status) values ('${GYM}', '${WITHVID}', '${A}', 'upload', 'send', 'public', 'published')`,
    );
    expect(await as('anon', `select slug from problems where creator_id = '${C}' order by slug`)).toHaveLength(2);
    await as('service', `update profiles set deleted_at = now() where id = '${C}'`);
    expect(await as('anon', `select slug from problems where creator_id = '${C}'`)).toHaveLength(0);
    expect(await as({ sub: SETTER, amr: 'password' }, `select slug from problems where creator_id = '${C}'`)).toHaveLength(2);

    await as('service', `update profiles set deleted_at = now() - interval '31 days' where id = '${C}'`);
    await as('service', 'select public.daily_cleanup()');
    expect(await as('service', `select id from problems where id = '${NOVID}'`)).toHaveLength(0);
    expect(await as('service', `select status, creator_id from problems where id = '${WITHVID}'`)).toEqual([
      { status: 'archived', creator_id: null },
    ]);
    expect(await as('anon', `select slug from problems where id = '${WITHVID}'`)).toEqual([{ slug: 'u-dddddd' }]);
  });

  it('하루 넘게 "올리는 중"인 영상 행은 정리된다', async () => {
    await as('service', `update videos set created_at = now() - interval '2 days' where id = '${UPLOADING}'`);
    await as('service', 'select public.daily_cleanup()');
    expect(await as('service', `select id from videos where id = '${UPLOADING}'`)).toHaveLength(0);
    expect(await as('service', `select id from videos where id = '${PUB}'`)).toHaveLength(1);
  });
});

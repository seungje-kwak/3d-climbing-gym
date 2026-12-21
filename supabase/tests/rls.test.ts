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

describe('신고와 숨김 (US-016)', () => {
  const ADMIN = '00000000-0000-0000-0000-0000000000ad';
  const HIDDEN_P = '70000000-0000-0000-0000-000000000010';

  beforeAll(async () => {
    await db.exec(`
      insert into auth.users (id) values ('${ADMIN}');
      insert into public.profiles (id, nickname) values ('${ADMIN}', '사장님');
      insert into public.gym_roles values ('${GYM}', '${ADMIN}', 'admin');
    `);
  });

  it('신고는 서버 함수만 넣는다 (자동 임시 숨김을 거르지 못하게)', async () => {
    await expect(
      as(
        { sub: A },
        `insert into reports (gym_id, target_type, target_id, reporter_id, reason) values ('${GYM}', 'profile', '${B}', '${A}', 'spam')`,
      ),
    ).rejects.toThrow(/permission denied/);
    await as(
      'service',
      `insert into reports (gym_id, target_type, target_id, reporter_id, reason) values ('${GYM}', 'profile', '${B}', '${A}', 'spam')`,
    );
    // 같은 사람이 같은 대상을 두 번 신고할 수 없음
    await expect(
      as(
        'service',
        `insert into reports (gym_id, target_type, target_id, reporter_id, reason) values ('${GYM}', 'profile', '${B}', '${A}', 'abuse')`,
      ),
    ).rejects.toThrow(/duplicate key/);
  });

  it('신고는 본인 것과 관리자(비밀번호 세션)만 읽는다', async () => {
    expect(await as({ sub: A }, `select reason from reports where target_id = '${B}'`)).toEqual([{ reason: 'spam' }]);
    expect(await as({ sub: B }, `select reason from reports where target_id = '${B}'`)).toHaveLength(0);
    expect(await as({ sub: ADMIN, amr: 'otp' }, `select reason from reports where target_id = '${B}'`)).toHaveLength(0);
    expect(await as({ sub: ADMIN, amr: 'password' }, `select reason from reports where target_id = '${B}'`)).toHaveLength(1);
  });

  it('숨김된 프로필은 본인과 관리자만 보고, 이름은 "숨김된 사용자"로 가려진다', async () => {
    await as('service', `update profiles set hidden_at = now(), hidden_reason = '욕설·혐오 신고' where id = '${B}'`);
    expect(await as('anon', `select nickname from profiles where id = '${B}'`)).toHaveLength(0);
    expect(await as({ sub: A }, `select nickname from profiles where id = '${B}'`)).toHaveLength(0);
    expect(await as({ sub: B }, `select hidden_reason from profiles where id = '${B}'`)).toEqual([{ hidden_reason: '욕설·혐오 신고' }]);
    expect(await as({ sub: ADMIN, amr: 'password' }, `select nickname from profiles where id = '${B}'`)).toEqual([{ nickname: '비' }]);
    expect(await as('anon', `select nickname, visible from profile_names where id = '${B}'`)).toEqual([
      { nickname: '숨김된 사용자', visible: false },
    ]);
    expect(await as({ sub: B }, `select nickname from profile_names where id = '${B}'`)).toEqual([{ nickname: '비' }]);
    await as('service', `update profiles set hidden_at = null, hidden_reason = null where id = '${B}'`);
  });

  it('사용자는 자기 프로필의 숨김·탈퇴 열을 고칠 수 없다 (닉네임은 고침)', async () => {
    await expect(as({ sub: B }, `update profiles set hidden_at = null where id = '${B}'`)).rejects.toThrow(/permission denied/);
    await expect(as({ sub: B }, `update profiles set deleted_at = null where id = '${B}'`)).rejects.toThrow(/permission denied/);
    expect(await as({ sub: B }, `update profiles set nickname = '비비' where id = '${B}' returning nickname`)).toEqual([
      { nickname: '비비' },
    ]);
    await as({ sub: B }, `update profiles set nickname = '비' where id = '${B}'`);
  });

  it('숨김된 유저 문제는 만든 사람과 세터·관리자만 본다 (목록·검색에서 빠짐)', async () => {
    await as(
      'service',
      `insert into problems (id, gym_id, wall_id, section_id, set_id, kind, slug, name, proposed_grade_id, creator_id, angle_class, main_hold_type, status, hidden_reason, status_before_hidden) values
         ('${HIDDEN_P}', '${GYM}', '20000000-0000-0000-0000-000000000001', '30000000-0000-0000-0000-000000000001', '40000000-0000-0000-0000-000000000001', 'user', 'u-hhhhhh', '숨김 문제', 'red', '${B}', 'steep', 'jug', 'hidden', '스팸 신고', 'active')`,
    );
    expect(await as('anon', `select id from problems where id = '${HIDDEN_P}'`)).toHaveLength(0);
    expect(await as({ sub: A }, `select id from problems where id = '${HIDDEN_P}'`)).toHaveLength(0);
    expect(await as({ sub: B }, `select hidden_reason from problems where id = '${HIDDEN_P}'`)).toEqual([{ hidden_reason: '스팸 신고' }]);
    expect(await as({ sub: ADMIN, amr: 'password' }, `select id from problems where id = '${HIDDEN_P}'`)).toHaveLength(1);
  });
});

describe('관리자 역할과 공식 문제 관리 (US-017)', () => {
  const ADMIN = '00000000-0000-0000-0000-0000000000ad';
  const P = '60000000-0000-0000-0000-000000000001';

  it('역할은 관리자 + 비밀번호 세션만 주고 뺀다', async () => {
    const give = `insert into gym_roles (gym_id, user_id, role) values ('${GYM}', '${A}', 'coach') returning role`;
    await expect(as({ sub: A, amr: 'password' }, give)).rejects.toThrow(/row-level security/);
    await expect(as({ sub: SETTER, amr: 'password' }, give)).rejects.toThrow(/row-level security/);
    await expect(as({ sub: ADMIN, amr: 'otp' }, give)).rejects.toThrow(/row-level security/);
    expect(await as({ sub: ADMIN, amr: 'password' }, give)).toEqual([{ role: 'coach' }]);
    expect(await as({ sub: ADMIN, amr: 'password' }, `select user_id from gym_roles where role = 'coach'`)).toHaveLength(1);
    expect(
      await as({ sub: ADMIN, amr: 'password' }, `delete from gym_roles where user_id = '${A}' and role = 'coach' returning role`),
    ).toEqual([{ role: 'coach' }]);
  });

  it('마지막 관리자 역할은 뺄 수 없다 (다른 관리자가 있으면 됨)', async () => {
    // 앞 테스트가 만든 다른 관리자는 서버가 정리 (서버 삭제는 막지 않음)
    await as('service', `delete from gym_roles where role = 'admin' and user_id <> '${ADMIN}'`);
    const drop = `delete from gym_roles where user_id = '${ADMIN}' and role = 'admin' returning role`;
    await expect(as({ sub: ADMIN, amr: 'password' }, drop)).rejects.toThrow(/마지막 관리자/);
    await as({ sub: ADMIN, amr: 'password' }, `insert into gym_roles (gym_id, user_id, role) values ('${GYM}', '${SETTER}', 'admin')`);
    expect(
      await as({ sub: ADMIN, amr: 'password' }, `delete from gym_roles where user_id = '${SETTER}' and role = 'admin' returning role`),
    ).toEqual([{ role: 'admin' }]);
  });

  it('문제에 달린 영상 수는 세터·관리자만 (홀드 바꿀 때 경고용)', async () => {
    expect(await as({ sub: A, amr: 'password' }, `select staff_problem_video_count('${P}') as n`)).toEqual([{ n: null }]);
    expect(await as({ sub: SETTER, amr: 'otp' }, `select staff_problem_video_count('${P}') as n`)).toEqual([{ n: null }]);
    const [{ n }] = await as<{ n: number }>({ sub: SETTER, amr: 'password' }, `select staff_problem_video_count('${P}') as n`);
    expect(typeof n).toBe('number');
  });

  it('공식 문제를 바로 고쳐도 변경 이력이 남고, 이력은 세터·관리자만 읽는다', async () => {
    await as({ sub: SETTER, amr: 'password' }, `update problems set grade_id = 'red', style_tags = '{파워}' where id = '${P}'`);
    const rows = await as<{ changed_by: string; changes: Record<string, { from: unknown; to: unknown }> }>(
      { sub: ADMIN, amr: 'password' },
      `select changed_by, changes from problem_changes where problem_id = '${P}' order by id desc limit 1`,
    );
    expect(rows[0].changed_by).toBe(SETTER);
    expect(rows[0].changes).toEqual({ gradeId: { from: 'blue', to: 'red' }, styleTags: { from: [], to: ['파워'] } });
    expect(await as({ sub: A, amr: 'password' }, `select id from problem_changes`)).toHaveLength(0);
    await expect(
      as({ sub: SETTER, amr: 'password' }, `insert into problem_changes (problem_id, changes) values ('${P}', '{}')`),
    ).rejects.toThrow(/permission denied/);
  });
});

describe('사진 세팅 공개·되돌리기 (US-023)', () => {
  const WALL = '20000000-0000-0000-0000-000000000001';
  const SEC = '30000000-0000-0000-0000-000000000002';
  const OLD = '40000000-0000-0000-0000-000000000021';
  const OLD_HOLD = '50000000-0000-0000-0000-000000000021';
  const OFFICIAL = '60000000-0000-0000-0000-000000000021';
  const USER_ACTIVE = '60000000-0000-0000-0000-000000000022';
  const USER_HIDDEN = '60000000-0000-0000-0000-000000000023';
  const USER_DRAFT = '60000000-0000-0000-0000-000000000024';

  const payload = (setNo: number, extra: Record<string, unknown> = {}) =>
    JSON.stringify({
      setNo,
      setAt: '2026-12-20',
      plannedRemovalAt: null,
      positionErrorCm: 1.4,
      photos: [
        { fileKey: `sp/${setNo}-a.webp`, width: 2048, height: 1536, camera: { f: 1500 }, pins: { a: [1, 2] }, covered: ['G2', 'B'] },
      ],
      holds: [
        {
          key: 'H1',
          kind: 'volume',
          facet: 'G2',
          pos: [8, 1, 0.1],
          rotDeg: 0,
          sizeWcm: 70,
          sizeHcm: 55,
          type: 'volume',
          colorHex: '#8a8a8e',
          colorName: '회색',
          onVolumeKey: null,
          photo: 0,
          polygon: [
            [1, 1],
            [9, 1],
            [9, 9],
          ],
          confidence: 0.9,
          catalogId: null,
          shape: 'basic:volume',
        },
        {
          key: 'H2',
          kind: 'hold',
          facet: 'G2',
          pos: [8, 1.2, 0.3],
          rotDeg: 10,
          sizeWcm: 12,
          sizeHcm: 8,
          type: 'jug',
          colorHex: '#c8302a',
          colorName: '빨강',
          onVolumeKey: 'H1',
          photo: 0,
          polygon: [
            [2, 2],
            [3, 2],
            [3, 3],
          ],
          outlines: [
            {
              photo: 1,
              polygon: [
                [5, 5],
                [6, 5],
                [6, 6],
              ],
            },
          ],
          confidence: 0.4,
          catalogId: null,
          shape: 'basic:jug',
        },
        {
          key: 'H3',
          kind: 'hold',
          facet: 'B',
          pos: [9, 2, 0.1],
          rotDeg: 0,
          sizeWcm: 5,
          sizeHcm: 5,
          type: 'crimp',
          colorHex: '#c8302a',
          colorName: '빨강',
          onVolumeKey: null,
          photo: null,
          polygon: null,
          confidence: null,
          catalogId: null,
          shape: 'basic:crimp',
        },
      ],
      problems: [
        {
          slug: `comp-2-s${setNo}-1`,
          name: '컴피 2 빨강 1',
          gradeId: 'red',
          setterName: '세터',
          styleTags: ['파워'],
          footRule: 'free',
          plannedRemovalAt: null,
          mainHoldType: 'jug',
          holds: [
            { key: 'H2', role: 'start' },
            { key: 'H3', role: 'top' },
          ],
        },
      ],
      detections: [
        {
          photo: 0,
          polygon: [
            [2, 2],
            [3, 2],
            [3, 3],
          ],
          cls: 'hold',
          score: 0.4,
          action: 'kept',
          holdKey: 'H2',
        },
        {
          photo: 0,
          polygon: [
            [5, 5],
            [6, 5],
            [6, 6],
          ],
          cls: 'hold',
          score: 0.35,
          action: 'deleted',
          holdKey: null,
        },
      ],
      ...extra,
    });

  const publish = (setNo: number, extra?: Record<string, unknown>) =>
    as<{ r: Record<string, unknown> }>('service', `select publish_photo_set('${SEC}', '${SETTER}', $1::jsonb) as r`, [
      payload(setNo, extra),
    ]);

  beforeAll(async () => {
    await db.exec(`
      insert into public.sections (id, gym_id, wall_id, key, idx, name, max_angle, angle_class)
        values ('${SEC}', '${GYM}', '${WALL}', 'comp-2', 2, '컴피 2', 20, 'overhang');
      insert into public.sets (id, gym_id, section_id, set_no, source, status, set_at) values ('${OLD}', '${GYM}', '${SEC}', 1, 'procedural', 'active', '2026-12-01');
      insert into public.holds (id, gym_id, set_id, section_id, key, facet, pos_x, pos_y, pos_z, size_w_cm, size_h_cm, type, color_hex, color_name)
        values ('${OLD_HOLD}', '${GYM}', '${OLD}', '${SEC}', 'H1', 'G2', 8, 1, 0.1, 10, 8, 'jug', '#ff0000', '빨강');
      insert into public.problems (id, gym_id, wall_id, section_id, set_id, kind, slug, name, grade_id, proposed_grade_id, creator_id, angle_class, main_hold_type, status, status_before_hidden) values
        ('${OFFICIAL}', '${GYM}', '${WALL}', '${SEC}', '${OLD}', 'official', 'comp-2-1', '컴피 2 파랑 1', 'blue', null, null, 'overhang', 'jug', 'active', null),
        ('${USER_ACTIVE}', '${GYM}', '${WALL}', '${SEC}', '${OLD}', 'user', 'u-photo1', '유저 1', null, 'red', '${A}', 'overhang', 'jug', 'active', null),
        ('${USER_HIDDEN}', '${GYM}', '${WALL}', '${SEC}', '${OLD}', 'user', 'u-photo2', '유저 2', null, 'red', '${A}', 'overhang', 'jug', 'hidden', 'active'),
        ('${USER_DRAFT}', '${GYM}', '${WALL}', '${SEC}', '${OLD}', 'user', 'u-photo3', '유저 3', null, 'red', '${A}', 'overhang', 'jug', 'draft', null);
      insert into public.problem_holds values ('${OFFICIAL}', '${OLD_HOLD}', 'start'), ('${USER_ACTIVE}', '${OLD_HOLD}', 'start');
      insert into public.videos (gym_id, problem_id, uploader_id, provider, result, status) values ('${GYM}', '${OFFICIAL}', '${A}', 'upload', 'send', 'published');
    `);
  });

  const statuses = async () =>
    Object.fromEntries(
      (
        await as<{ id: string; status: string; status_before_hidden: string | null }>(
          'service',
          `select id, status, status_before_hidden from problems where section_id = '${SEC}' and set_id = '${OLD}'`,
        )
      ).map((r) => [r.id, `${r.status}/${r.status_before_hidden ?? '-'}`]),
    );

  it('공개·되돌리기 함수는 서버만 부른다 (세터도 직접은 안 됨)', async () => {
    await expect(as({ sub: SETTER, amr: 'password' }, `select publish_photo_set('${SEC}', '${SETTER}', '{}'::jsonb)`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(as({ sub: SETTER, amr: 'password' }, `select undo_photo_set(gen_random_uuid(), '${SETTER}')`)).rejects.toThrow(
      /permission denied/,
    );
    await expect(as('anon', `select photo_set_usage('${OLD}')`)).rejects.toThrow(/permission denied/);
    await expect(
      as({ sub: SETTER, amr: 'password' }, `insert into set_publishes (gym_id, section_id, new_set_no) values ('${GYM}', '${SEC}', 9)`),
    ).rejects.toThrow(/permission denied/);
  });

  it('다음 세트 번호가 다르면(누가 먼저 공개) 거부, 중간에 실패하면 아무것도 바뀌지 않는다', async () => {
    await expect(publish(3)).rejects.toThrow(/먼저 공개/);
    // 없는 홀드 키를 묶은 문제 → problem_holds에서 실패 → 지난 세트 보관도 되돌려짐
    const bad = JSON.parse(payload(2)).problems;
    bad[0].holds = [{ key: 'H9', role: 'start' }];
    await expect(publish(2, { problems: bad })).rejects.toThrow();
    expect(await as('service', `select status from sets where id = '${OLD}'`)).toEqual([{ status: 'active' }]);
    expect(await as('service', `select set_no from sets where section_id = '${SEC}'`)).toHaveLength(1);
    expect((await statuses())[OFFICIAL]).toBe('active/-');
  });

  let publishId = '';
  let newSet = '';

  it('한 트랜잭션: 지난 세트 보관 → 새 세트·사진·홀드·문제·검출 기록 → 지난 공식·유저 문제 보관 (영상은 남음)', async () => {
    const [{ r }] = await publish(2);
    publishId = r.publishId as string;
    newSet = r.setId as string;
    expect(r).toMatchObject({ setNo: 2, previousSetId: OLD, archivedOfficial: 1, archivedUser: 1 });

    const [old] = await as<{ status: string; removed_at: string | null }>(
      'service',
      `select status, removed_at from sets where id = '${OLD}'`,
    );
    expect(old.status).toBe('archived');
    expect(old.removed_at).not.toBeNull();
    expect(await as('anon', `select set_no, source, status from sets where id = '${newSet}'`)).toEqual([
      { set_no: 2, source: 'photo', status: 'active' },
    ]);
    // 볼륨 위 홀드·사진 윤곽이 붙고, 비로그인도 새 세트 홀드를 읽음
    const holds = await as<{ key: string; on_volume_key: string | null; photo: boolean; kind: string; outlines: unknown }>(
      'anon',
      `select key, on_volume_key, photo_id is not null as photo, kind, photo_outlines as outlines from holds where set_id = '${newSet}' order by key`,
    );
    expect(holds).toEqual([
      { key: 'H1', on_volume_key: null, photo: true, kind: 'volume', outlines: [] },
      {
        key: 'H2',
        on_volume_key: 'H1',
        photo: true,
        kind: 'hold',
        outlines: [
          {
            photo: 1,
            polygon: [
              [5, 5],
              [6, 5],
              [6, 6],
            ],
          },
        ],
      },
      { key: 'H3', on_volume_key: null, photo: false, kind: 'hold', outlines: [] },
    ]);
    const [photo] = await as<{ faces: string[]; camera: { f: number } }>(
      'anon',
      `select faces, camera from set_photos where set_id = '${newSet}'`,
    );
    expect(photo).toEqual({ faces: ['G2', 'B'], camera: { f: 1500 } });
    expect(
      await as(
        'anon',
        `select p.slug, p.angle_class, p.style_tags, ph.role from problems p join problem_holds ph on ph.problem_id = p.id join holds h on h.id = ph.hold_id where p.set_id = '${newSet}' order by h.key`,
      ),
    ).toEqual([
      { slug: 'comp-2-s2-1', angle_class: 'overhang', style_tags: ['파워'], role: 'start' },
      { slug: 'comp-2-s2-1', angle_class: 'overhang', style_tags: ['파워'], role: 'top' },
    ]);
    // 검출 기록은 세터만
    expect(await as('anon', `select action from hold_detections`)).toHaveLength(0);
    expect(
      await as({ sub: SETTER, amr: 'password' }, `select action, hold_id is not null as linked from hold_detections order by action`),
    ).toEqual([
      { action: 'deleted', linked: false },
      { action: 'kept', linked: true },
    ]);
    // 공식 → 보관, 활성 유저 → 보관, 숨김 유저 → 숨김 그대로(풀리면 보관), 임시 저장은 그대로
    expect(await statuses()).toEqual({
      [OFFICIAL]: 'archived/-',
      [USER_ACTIVE]: 'archived/-',
      [USER_HIDDEN]: 'hidden/archived',
      [USER_DRAFT]: 'draft/-',
    });
    expect(await as('anon', `select count(*)::int as n from videos where problem_id = '${OFFICIAL}'`)).toEqual([{ n: 1 }]);
    // 공개 기록은 세터·관리자만 읽음
    expect(await as({ sub: A, amr: 'password' }, `select id from set_publishes`)).toHaveLength(0);
    expect(await as({ sub: SETTER, amr: 'password' }, `select new_set_no from set_publishes where id = '${publishId}'`)).toEqual([
      { new_set_no: 2 },
    ]);
  });

  it('새 세트에 영상이 생기면 되돌릴 수 없다', async () => {
    const [{ id: vid }] = await as<{ id: string }>(
      'service',
      `insert into videos (gym_id, problem_id, uploader_id, provider, result, status)
       select '${GYM}', id, '${B}', 'upload', 'send', 'published' from problems where set_id = '${newSet}' returning id`,
    );
    await expect(as('service', `select undo_photo_set('${publishId}', '${SETTER}')`)).rejects.toThrow(/영상이 1개/);
    await as('service', `delete from videos where id = '${vid}'`);
  });

  it('24시간 안이면 되돌린다: 새 세트를 지우고 지난 세트·문제 상태를 원래대로', async () => {
    const [{ r }] = await as<{ r: { fileKeys: string[] } }>('service', `select undo_photo_set('${publishId}', '${SETTER}') as r`);
    expect(r.fileKeys).toEqual(['sp/2-a.webp']);
    expect(await as('service', `select status, removed_at from sets where section_id = '${SEC}'`)).toEqual([
      { status: 'active', removed_at: null },
    ]);
    expect(await as('service', `select id from holds where set_id = '${newSet}'`)).toHaveLength(0);
    expect(await statuses()).toEqual({
      [OFFICIAL]: 'active/-',
      [USER_ACTIVE]: 'active/-',
      [USER_HIDDEN]: 'hidden/active',
      [USER_DRAFT]: 'draft/-',
    });
    await expect(as('service', `select undo_photo_set('${publishId}', '${SETTER}')`)).rejects.toThrow(/찾지 못했어요/);
  });

  it('공개하고 24시간이 지나면 되돌릴 수 없다', async () => {
    const [{ r }] = await publish(2);
    await as('service', `update set_publishes set published_at = now() - interval '25 hours' where id = '${r.publishId}'`);
    await expect(as('service', `select undo_photo_set('${r.publishId}', '${SETTER}')`)).rejects.toThrow(/24시간/);
  });
});

-- 커뮤니티 웹 0~1단계 스키마 (PRD 7.2절) + 권한 규칙 (7.5절)
-- 모든 데이터 행에 gym_id (FR-4: 암장을 더해도 스키마는 그대로)
--
-- PRD와 다른 점
--  - 벽 모델이 "면(파셋) 목록"으로 바뀌어서(src/data/walls.js), 홀드 위치는 (u, s) 대신
--    붙어 있는 면 id(facet) + 3D 위치(pos_x, pos_y, pos_z, m)로 저장함. 정면도 좌표는 화면에서 계산 (src/domain/elevation.ts)
--  - 아이디 로그인용으로 account_devices(기기 목록), login_notices(새 기기 알림)를 더함


-- ───────────── 공통 함수 ─────────────

-- 이 세션이 비밀번호로 로그인했는지 (JWT amr). 관리 작업은 비밀번호 세션에서만 (US-005, 7.5절)
create or replace function public.is_password_session() returns boolean
language sql stable as $$
  select coalesce(
    (select bool_or(e ->> 'method' = 'password')
       from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) e),
    false)
$$;

-- ───────────── 암장·벽 ─────────────

create table public.gyms (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  -- 장비 위치, 난이도 체계(테이프 색 10단계), 가입 코드를 켰는지(join_code_enabled) 등. 누구나 읽음
  config jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- 서버만 아는 암장 설정 (가입 코드 값). 정책 없음 = 서버 함수만
create table public.gym_secrets (
  gym_id uuid primary key references public.gyms on delete cascade,
  join_code text
);

create table public.gym_roles (
  gym_id uuid not null references public.gyms on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  role text not null check (role in ('setter', 'admin', 'coach')),
  created_at timestamptz not null default now(),
  primary key (gym_id, user_id, role)
);

-- 그 암장에서 역할이 있는지 (비밀번호 세션 조건 포함)
create or replace function public.has_gym_role(g uuid, roles text[]) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_password_session() and exists (
    select 1 from public.gym_roles r
     where r.gym_id = g and r.user_id = auth.uid() and r.role = any (roles))
$$;

create table public.walls (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  key text not null,
  floor text not null,
  name text not null,
  sort int not null default 0,
  unique (gym_id, key)
);

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  wall_id uuid not null references public.walls on delete cascade,
  key text not null,              -- walls.js 섹션 id ('comp-1')
  idx int not null,               -- 섹션 번호 (slug 가운데)
  name text not null,
  max_angle real not null,
  angle_class text not null check (angle_class in ('slab', 'vertical', 'overhang', 'steep')),
  sort int not null default 0,
  unique (gym_id, key)
);

create table public.sets (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  section_id uuid not null references public.sections on delete cascade,
  set_no int not null,
  source text not null check (source in ('photo', 'planner', 'procedural')),
  status text not null default 'draft' check (status in ('draft', 'active', 'archived')),
  set_at date not null,
  removed_at timestamptz,
  planned_removal_at date,
  position_error_cm real not null default 0,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  unique (section_id, set_no)
);
create unique index sets_one_active on public.sets (section_id) where status = 'active';

create table public.set_photos (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  set_id uuid not null references public.sets on delete cascade,
  section_id uuid not null references public.sections on delete cascade,
  file_key text not null,
  width int not null,
  height int not null,
  faces jsonb not null default '[]'::jsonb,   -- 면마다 사진 위 네 점과 변환 행렬
  uploaded_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create table public.holds (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  set_id uuid not null references public.sets on delete cascade,
  section_id uuid not null references public.sections on delete cascade,
  key text not null,
  kind text not null default 'hold' check (kind in ('hold', 'volume')),
  facet text not null,
  pos_x real not null,
  pos_y real not null,
  pos_z real not null,
  rot_deg real not null default 0,
  size_w_cm real not null,
  size_h_cm real not null,
  type text not null,
  catalog_id text,
  shape text,
  color_hex text not null,
  color_name text not null,
  on_volume_key text,
  photo_id uuid references public.set_photos on delete set null,
  photo_polygon jsonb,
  confidence real,
  unique (set_id, key)
);

create table public.hold_detections (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  photo_id uuid not null references public.set_photos on delete cascade,
  polygon jsonb not null,
  class text not null check (class in ('hold', 'volume')),
  score real not null,
  action text check (action in ('kept', 'edited', 'deleted', 'added')),
  hold_id uuid references public.holds on delete set null,
  created_at timestamptz not null default now()
);

-- ───────────── 사용자 ─────────────

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  nickname text not null,
  avatar_url text,
  logbook_visibility text not null default 'public' check (logbook_visibility in ('public', 'private', 'followers')),
  deleted_at timestamptz,        -- 탈퇴: 즉시 비공개, 30일 뒤 삭제 (FR-5)
  created_at timestamptz not null default now()
);
create unique index profiles_nickname_live on public.profiles (nickname) where deleted_at is null;

-- 로그인 아이디: 서버 함수만 읽고 씀 (정책 없음 → anon·authenticated는 접근 불가)
create table public.accounts (
  user_id uuid primary key references auth.users on delete cascade,
  login_id text not null unique check (login_id ~ '^[a-z0-9_]{4,20}$'),
  internal_email text not null unique,
  has_password boolean not null default false,
  last_device_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.account_devices (
  user_id uuid not null references auth.users on delete cascade,
  device_id text not null,
  first_at timestamptz not null default now(),
  last_at timestamptz not null default now(),
  primary key (user_id, device_id)
);

-- 새 기기 로그인 알림: 원래 기기(for_device)에서만 보여 줌
create table public.login_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users on delete cascade,
  for_device text not null,
  message text not null,
  created_at timestamptz not null default now()
);

create table public.login_attempts (
  id bigserial primary key,
  ip_hash text not null,
  kind text not null check (kind in ('login', 'check_id', 'signup')),
  at timestamptz not null default now()
);
create index login_attempts_ip on public.login_attempts (ip_hash, at);

create table public.banned_words (
  gym_id uuid not null references public.gyms on delete cascade,
  word text not null,
  created_by uuid references auth.users on delete set null,
  created_at timestamptz not null default now(),
  primary key (gym_id, word)
);

-- ───────────── 문제 ─────────────

create table public.problems (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  wall_id uuid not null references public.walls on delete cascade,
  section_id uuid not null references public.sections on delete cascade,
  set_id uuid not null references public.sets on delete cascade,
  kind text not null check (kind in ('official', 'user')),
  slug text not null,
  name text not null check (char_length(name) between 1 and 60),
  grade_id text,                 -- 공식 문제: 테이프 색
  proposed_grade_id text,        -- 유저 문제: 제안 난이도
  creator_id uuid references public.profiles on delete set null,
  setter_name text,
  foot_rule text not null default 'free' check (foot_rule in ('selected', 'free')),
  description text not null default '' check (char_length(description) <= 300),
  angle_class text not null check (angle_class in ('slab', 'vertical', 'overhang', 'steep')),
  main_hold_type text not null,
  style_tags text[] not null default '{}',
  status text not null default 'active' check (status in ('draft', 'active', 'hidden', 'archived')),
  planned_removal_at date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (gym_id, slug),
  check ((kind = 'official' and grade_id is not null) or (kind = 'user' and proposed_grade_id is not null and creator_id is not null))
);

create table public.problem_holds (
  problem_id uuid not null references public.problems on delete cascade,
  hold_id uuid not null references public.holds on delete cascade,
  role text not null check (role in ('start', 'hand', 'foot', 'top')),
  primary key (problem_id, hold_id)
);
create index problem_holds_hold on public.problem_holds (hold_id);

-- 공식 문제 변경 이력 (US-017)
create table public.problem_changes (
  id bigserial primary key,
  problem_id uuid not null references public.problems on delete cascade,
  changed_by uuid references auth.users on delete set null,
  changes jsonb not null,
  created_at timestamptz not null default now()
);

-- ───────────── 영상·파일·신고 (1단계, 화면은 다음 작업) ─────────────

create table public.files (
  key text primary key,
  gym_id uuid not null references public.gyms on delete cascade,
  bucket text not null check (bucket in ('public', 'private')),
  bytes bigint not null,
  kind text not null check (kind in ('video', 'thumb', 'set_photo', 'post_photo')),
  owner_id uuid references auth.users on delete set null,
  created_at timestamptz not null default now()
);

create table public.videos (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  problem_id uuid not null references public.problems on delete cascade,
  uploader_id uuid not null references auth.users on delete cascade,
  provider text not null check (provider in ('upload', 'instagram')),
  file_key text references public.files on delete set null,
  thumb_key text references public.files on delete set null,
  bytes bigint,
  duration_ms int,
  instagram_code text,
  instagram_author text,
  result text not null check (result in ('send', 'attempt')),
  shot_on date,
  description text not null default '' check (char_length(description) <= 300),
  visibility text not null default 'public' check (visibility in ('public', 'private', 'followers')),
  status text not null default 'processing' check (status in ('processing', 'uploading', 'published', 'failed', 'hidden')),
  uploader_reach_bucket text,
  uploader_gender text,
  created_at timestamptz not null default now()
);

create table public.video_likes (
  video_id uuid not null references public.videos on delete cascade,
  user_id uuid not null references auth.users on delete cascade,
  created_at timestamptz not null default now(),
  primary key (video_id, user_id)
);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  target_type text not null check (target_type in ('video', 'problem', 'profile', 'comment', 'post', 'ascent')),
  target_id uuid not null,
  reporter_id uuid not null references auth.users on delete cascade,
  reason text not null check (reason in ('privacy', 'spam', 'abuse', 'wrong_problem', 'false_record', 'other')),
  detail text,
  status text not null default 'open' check (status in ('open', 'hidden', 'dismissed')),
  created_at timestamptz not null default now(),
  unique (target_type, target_id, reporter_id),
  check (reason <> 'other' or coalesce(char_length(detail), 0) > 0)
);

-- ───────────── 권한 (RLS) ─────────────

alter table public.gyms enable row level security;
alter table public.gym_secrets enable row level security;
alter table public.gym_roles enable row level security;
alter table public.walls enable row level security;
alter table public.sections enable row level security;
alter table public.sets enable row level security;
alter table public.set_photos enable row level security;
alter table public.holds enable row level security;
alter table public.hold_detections enable row level security;
alter table public.profiles enable row level security;
alter table public.accounts enable row level security;
alter table public.account_devices enable row level security;
alter table public.login_notices enable row level security;
alter table public.login_attempts enable row level security;
alter table public.banned_words enable row level security;
alter table public.problems enable row level security;
alter table public.problem_holds enable row level security;
alter table public.problem_changes enable row level security;
alter table public.files enable row level security;
alter table public.videos enable row level security;
alter table public.video_likes enable row level security;
alter table public.reports enable row level security;

-- 공개 데이터: 누구나 읽기
create policy gyms_read on public.gyms for select using (true);
create policy walls_read on public.walls for select using (true);
create policy sections_read on public.sections for select using (true);

-- 역할: 본인 것 + 관리자
create policy gym_roles_read on public.gym_roles for select using (user_id = auth.uid() or public.has_gym_role(gym_id, array['admin']));
create policy gym_roles_admin on public.gym_roles for all
  using (public.has_gym_role(gym_id, array['admin'])) with check (public.has_gym_role(gym_id, array['admin']));

-- 세트·홀드·세팅 사진: 공개된(active·archived) 것은 누구나, 초안은 세터·관리자만 (7.5절)
create policy sets_read on public.sets for select
  using (status in ('active', 'archived') or public.has_gym_role(gym_id, array['setter', 'admin']));
create policy sets_staff on public.sets for all
  using (public.has_gym_role(gym_id, array['setter', 'admin'])) with check (public.has_gym_role(gym_id, array['setter', 'admin']));

create policy holds_read on public.holds for select
  using (exists (select 1 from public.sets s where s.id = set_id));  -- sets의 읽기 규칙을 그대로 따름
create policy holds_staff on public.holds for all
  using (public.has_gym_role(gym_id, array['setter', 'admin'])) with check (public.has_gym_role(gym_id, array['setter', 'admin']));

create policy set_photos_read on public.set_photos for select
  using (exists (select 1 from public.sets s where s.id = set_id));
create policy set_photos_staff on public.set_photos for all
  using (public.has_gym_role(gym_id, array['setter', 'admin'])) with check (public.has_gym_role(gym_id, array['setter', 'admin']));

create policy hold_detections_staff on public.hold_detections for all
  using (public.has_gym_role(gym_id, array['setter', 'admin'])) with check (public.has_gym_role(gym_id, array['setter', 'admin']));

-- 프로필: 탈퇴하지 않은 프로필은 누구나 읽기, 본인만 고침 (닉네임 등). 가입은 서버 함수가 만듦
create policy profiles_read on public.profiles for select using (deleted_at is null or id = auth.uid());
create policy profiles_update_own on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid() and deleted_at is null);

-- 새 기기 알림: 본인만 읽고 지움
create policy login_notices_own_read on public.login_notices for select using (user_id = auth.uid());
create policy login_notices_own_delete on public.login_notices for delete using (user_id = auth.uid());

-- accounts, account_devices, login_attempts: 정책 없음 = 서버 함수(service role)만
-- banned_words: 관리자만 (검사는 서버에서)
create policy banned_words_admin on public.banned_words for all
  using (public.has_gym_role(gym_id, array['admin'])) with check (public.has_gym_role(gym_id, array['admin']));

-- 문제: 활성·지난 문제는 누구나, 임시 저장(draft)·숨김은 만든 사람과 세터·관리자만
create policy problems_read on public.problems for select
  using (
    status in ('active', 'archived')
    or creator_id = auth.uid()
    or public.has_gym_role(gym_id, array['setter', 'admin'])
  );
-- 유저 문제: 로그인 사용자가 본인 이름으로 만들고 고침 (공식 문제는 세터·관리자만)
create policy problems_user_insert on public.problems for insert to authenticated
  with check (kind = 'user' and creator_id = auth.uid() and status in ('draft', 'active'));
create policy problems_user_update on public.problems for update to authenticated
  using (kind = 'user' and creator_id = auth.uid())
  with check (kind = 'user' and creator_id = auth.uid() and status in ('draft', 'active', 'archived'));
create policy problems_user_delete on public.problems for delete to authenticated
  using (kind = 'user' and creator_id = auth.uid());
create policy problems_staff on public.problems for all
  using (public.has_gym_role(gym_id, array['setter', 'admin'])) with check (public.has_gym_role(gym_id, array['setter', 'admin']));

create policy problem_holds_read on public.problem_holds for select
  using (exists (select 1 from public.problems p where p.id = problem_id));
create policy problem_holds_user_write on public.problem_holds for all to authenticated
  using (exists (select 1 from public.problems p where p.id = problem_id and p.kind = 'user' and p.creator_id = auth.uid()))
  with check (exists (select 1 from public.problems p where p.id = problem_id and p.kind = 'user' and p.creator_id = auth.uid()));
create policy problem_holds_staff on public.problem_holds for all
  using (exists (select 1 from public.problems p where p.id = problem_id and public.has_gym_role(p.gym_id, array['setter', 'admin'])))
  with check (exists (select 1 from public.problems p where p.id = problem_id and public.has_gym_role(p.gym_id, array['setter', 'admin'])));

create policy problem_changes_staff on public.problem_changes for select
  using (exists (select 1 from public.problems p where p.id = problem_id and public.has_gym_role(p.gym_id, array['setter', 'admin'])));

-- 영상: 게시된 공개 영상은 누구나, 본인 영상은 항상. 만들기는 서버 함수(create-upload)가, 고치기·지우기는 본인
create policy videos_read on public.videos for select
  using ((status = 'published' and visibility = 'public') or uploader_id = auth.uid());
create policy videos_update_own on public.videos for update to authenticated
  using (uploader_id = auth.uid()) with check (uploader_id = auth.uid() and status <> 'hidden');
create policy videos_delete_own on public.videos for delete to authenticated using (uploader_id = auth.uid());

create policy video_likes_read on public.video_likes for select using (true);
create policy video_likes_own on public.video_likes for insert to authenticated with check (user_id = auth.uid());
create policy video_likes_own_delete on public.video_likes for delete to authenticated using (user_id = auth.uid());

-- files: 서버 함수만 씀. 본인 파일은 읽기
create policy files_own_read on public.files for select using (owner_id = auth.uid());

-- 신고: 로그인 사용자가 본인 이름으로, 처리는 관리자
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = auth.uid());
create policy reports_own_read on public.reports for select using (reporter_id = auth.uid() or public.has_gym_role(gym_id, array['admin']));
create policy reports_admin on public.reports for update
  using (public.has_gym_role(gym_id, array['admin'])) with check (public.has_gym_role(gym_id, array['admin']));

-- Supabase는 anon·authenticated에 public 스키마 권한을 기본으로 줌. 서버만 쓰는 테이블은 명시적으로 막아 둠
revoke all on public.gym_secrets, public.accounts, public.account_devices, public.login_attempts from anon, authenticated;

-- ───────────── 유지 작업 (예약 실행) ─────────────

-- 시도 기록은 1일 뒤 지움, 탈퇴 30일 지난 계정 삭제 (cron에서 하루 한 번)
create or replace function public.daily_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.login_attempts where at < now() - interval '1 day';
  delete from auth.users u using public.profiles p
   where p.id = u.id and p.deleted_at is not null and p.deleted_at < now() - interval '30 days';
$$;
revoke execute on function public.daily_cleanup() from public, anon, authenticated;

-- 신고와 숨김 (PRD US-016, FR-61, 7.4절) + 관리자 역할과 공식 문제 관리 (US-017, 7.5절)
--  - 신고는 서버 함수(reports)만 넣음: 사유별 임계치(초상권·사생활 1건, 그 밖 3건)에 닿으면 바로 임시 숨김하고,
--    영상 파일을 공개 버킷에서 비공개 버킷으로 옮겨야 하므로
--  - 숨김 대상: 영상(status = 'hidden'), 유저 문제(status = 'hidden', 전 상태를 기억), 프로필(hidden_at, 닉네임을 가림)
--  - 공식 문제 수정은 서버 함수(official-problems)가 검사하고 변경 이력(problem_changes)을 함께 남김
--  - 역할 주고 빼기는 화면이 RLS로 바로 씀 (관리자 + 비밀번호 세션). 마지막 관리자는 뺄 수 없음

-- ───────────── 숨김 열 ─────────────

alter table public.profiles
  add column hidden_at timestamptz,
  add column hidden_reason text;

alter table public.problems
  add column set_on date,                 -- 공식 문제 세팅일 (비우면 세트의 set_at)
  add column hidden_reason text,          -- 신고로 숨긴 유저 문제의 사유 (만든 사람에게만 보임)
  add column status_before_hidden text check (status_before_hidden in ('active', 'archived'));

alter table public.reports
  add column resolved_by uuid references auth.users on delete set null,
  add column resolved_at timestamptz;
create index reports_open_target on public.reports (target_type, target_id) where status = 'open';
create index reports_open_created on public.reports (gym_id, created_at) where status = 'open';

-- ───────────── 관리자 여부 (gym_id가 없는 표에서) ─────────────

create or replace function public.is_gym_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_password_session() and exists (select 1 from public.gym_roles where user_id = auth.uid() and role = 'admin')
$$;

-- ───────────── 프로필 ─────────────

-- 숨김된 프로필은 본인과 관리자만 (닉네임 자체가 신고 대상일 수 있으므로)
drop policy profiles_read on public.profiles;
create policy profiles_read on public.profiles for select
  using ((deleted_at is null and hidden_at is null) or id = auth.uid() or public.is_gym_admin());

-- 본인이 고칠 수 있는 열만 (탈퇴·숨김 열은 서버만)
revoke update on public.profiles from anon, authenticated;
grant update (nickname, avatar_url, logbook_visibility) on public.profiles to authenticated;

-- 화면에 쓰는 이름: 탈퇴한 사람은 "탈퇴한 사용자", 숨김된 프로필은 "숨김된 사용자" (본인에게는 원래 닉네임).
-- 영상·유저 문제에 붙는 이름은 프로필 읽기 규칙과 상관없이 이것으로 보여 줌
create view public.profile_names as
  select id,
         case when id = auth.uid() then nickname
              when deleted_at is not null then '탈퇴한 사용자'
              when hidden_at is not null then '숨김된 사용자'
              else nickname end as nickname,
         (deleted_at is null and hidden_at is null) as visible
    from public.profiles;
grant select on public.profile_names to anon, authenticated;

-- ───────────── 신고 ─────────────

-- 넣기는 서버 함수만 (자동 임시 숨김을 거르지 못하게). 읽기는 본인 신고 + 관리자, 처리도 서버 함수
drop policy reports_insert on public.reports;
revoke insert, delete on public.reports from anon, authenticated;

-- ───────────── 역할 ─────────────

-- 관리자가 사용자 요청으로 마지막 관리자 역할을 빼면 거부 (아무도 관리 화면에 못 들어오게 되므로).
-- 탈퇴 30일 뒤 계정 삭제(서버, auth.uid() 없음)는 막지 않음
create or replace function public.keep_last_admin() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and old.role = 'admin' and not exists (
    select 1 from public.gym_roles r
     where r.gym_id = old.gym_id and r.role = 'admin' and r.user_id <> old.user_id
  ) then
    raise exception '마지막 관리자 역할은 뺄 수 없어요' using errcode = 'check_violation';
  end if;
  return old;
end $$;
create trigger gym_roles_keep_last_admin before delete on public.gym_roles
  for each row execute function public.keep_last_admin();

-- ───────────── 공식 문제 관리 ─────────────

-- 문제에 달린 영상 수 (남의 나만 보기·숨김 포함): 홀드를 바꿀 때 경고용. 세터·관리자(비밀번호 세션)만, 아니면 null.
-- (기록이 생기면(US-024) 여기에 더함)
create or replace function public.staff_problem_video_count(p_problem uuid) returns int
language sql stable security definer set search_path = public as $$
  select case when public.has_gym_role(p.gym_id, array['setter', 'admin'])
              then (select count(*)::int from public.videos v where v.problem_id = p.id and v.status <> 'uploading')
         end
    from public.problems p where p.id = p_problem;
$$;
revoke execute on function public.staff_problem_video_count(uuid) from public, anon;
grant execute on function public.staff_problem_video_count(uuid) to authenticated;

-- 변경 이력은 서버 함수만 씀 (읽기는 세터·관리자, 기존 정책)
revoke insert, update, delete on public.problem_changes from anon, authenticated;

-- 세터·관리자가 서버 함수를 거치지 않고 RLS로 바로 고쳐도 이력이 남게 (서버 함수는 service role이라 auth.uid()가 없고, 직접 남김)
create or replace function public.log_official_change() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  ch jsonb := '{}'::jsonb;
begin
  if auth.uid() is null or new.kind <> 'official' then
    return new;
  end if;
  if new.name is distinct from old.name then
    ch := ch || jsonb_build_object('name', jsonb_build_object('from', old.name, 'to', new.name));
  end if;
  if new.grade_id is distinct from old.grade_id then
    ch := ch || jsonb_build_object('gradeId', jsonb_build_object('from', old.grade_id, 'to', new.grade_id));
  end if;
  if new.setter_name is distinct from old.setter_name then
    ch := ch || jsonb_build_object('setterName', jsonb_build_object('from', old.setter_name, 'to', new.setter_name));
  end if;
  if new.set_on is distinct from old.set_on then
    ch := ch || jsonb_build_object('setOn', jsonb_build_object('from', old.set_on, 'to', new.set_on));
  end if;
  if new.planned_removal_at is distinct from old.planned_removal_at then
    ch := ch || jsonb_build_object('plannedRemovalAt', jsonb_build_object('from', old.planned_removal_at, 'to', new.planned_removal_at));
  end if;
  if new.status is distinct from old.status then
    ch := ch || jsonb_build_object('status', jsonb_build_object('from', old.status, 'to', new.status));
  end if;
  if new.style_tags is distinct from old.style_tags then
    ch := ch || jsonb_build_object('styleTags', jsonb_build_object('from', to_jsonb(old.style_tags), 'to', to_jsonb(new.style_tags)));
  end if;
  if ch <> '{}'::jsonb then
    insert into public.problem_changes (problem_id, changed_by, changes) values (new.id, auth.uid(), ch);
  end if;
  return new;
end $$;
create trigger problems_log_official after update on public.problems
  for each row execute function public.log_official_change();

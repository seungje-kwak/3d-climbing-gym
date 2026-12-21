-- 유저 문제 만들기·고치기·표시 (PRD US-013~015)
--  - 유저 문제와 그 홀드는 서버 함수(user-problems)만 만들고 고치고 지움: 금칙어, 홀드 규칙(같은 섹션의 활성 세트),
--    영상이 생긴 뒤의 홀드 잠금을 서버에서 확인하려고
--  - 세터·관리자(비밀번호 세션)는 지금처럼 직접 씀 (공식 문제 관리, US-017)
--  - 읽기는 그대로: 활성·보관 문제는 누구나, 임시 저장·숨김은 만든 사람과 세터·관리자

drop policy problems_user_insert on public.problems;
drop policy problems_user_update on public.problems;
drop policy problems_user_delete on public.problems;
drop policy problem_holds_user_write on public.problem_holds;

-- 유저 문제 이름은 30자까지 (공식 문제는 60자)
alter table public.problems add constraint problems_user_name check (kind <> 'user' or char_length(name) <= 30);

-- 내 문제 목록 (기록 탭)
create index problems_creator on public.problems (creator_id, updated_at desc) where kind = 'user';

-- 홀드 묶음 바꾸기: 지우고 다시 넣기를 한 번에 (서버 함수만 부름)
create or replace function public.replace_problem_holds(p_problem uuid, p_holds jsonb) returns void
language sql as $$
  delete from public.problem_holds where problem_id = p_problem;
  insert into public.problem_holds (problem_id, hold_id, role)
    select p_problem, (h ->> 'holdId')::uuid, h ->> 'role' from jsonb_array_elements(p_holds) h;
$$;
revoke execute on function public.replace_problem_holds(uuid, jsonb) from public, anon, authenticated;

-- 내 유저 문제마다 영상 수: 영상이 하나라도 있으면 홀드를 고칠 수 없음 (US-014).
-- 남의 나만 보기 영상·올리는 중인 영상도 세지만 개수만 돌려줌. (기록이 생기면(US-024) 여기에 더함)
create or replace function public.my_problem_video_counts() returns table (problem_id uuid, videos int)
language sql stable security definer set search_path = public as $$
  select p.id, count(v.id)::int
    from public.problems p left join public.videos v on v.problem_id = p.id
   where p.kind = 'user' and p.creator_id = auth.uid()
   group by p.id;
$$;
revoke execute on function public.my_problem_video_counts() from public, anon;
grant execute on function public.my_problem_video_counts() to authenticated;

-- 탈퇴 (FR-5): 콘텐츠는 즉시 비공개, 30일 뒤 삭제.
--  - 탈퇴한 사람의 유저 문제는 바로 안 보이게 (세터·관리자는 봄)
--  - 30일 뒤 계정을 지울 때: 영상이 없는 유저 문제는 지우고, 남의 영상이 달린 문제는 보관해서 영상과 함께 남김 (만든 사람은 비움)
create or replace function public.profile_deleted(uid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = uid and deleted_at is not null);
$$;

drop policy problems_read on public.problems;
create policy problems_read on public.problems for select
  using (
    (status in ('active', 'archived') and (kind = 'official' or creator_id is null or not public.profile_deleted(creator_id)))
    or creator_id = auth.uid()
    or public.has_gym_role(gym_id, array['setter', 'admin'])
  );

alter table public.problems drop constraint problems_check;
alter table public.problems add constraint problems_kind_fields check (
  (kind = 'official' and grade_id is not null) or (kind = 'user' and proposed_grade_id is not null)
);
alter table public.problems add constraint problems_user_creator check (kind <> 'user' or creator_id is not null or status = 'archived');

create or replace function public.daily_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.login_attempts where at < now() - interval '1 day';
  delete from public.problems p using public.profiles pr
   where p.creator_id = pr.id and p.kind = 'user' and pr.deleted_at < now() - interval '30 days'
     and not exists (select 1 from public.videos v where v.problem_id = p.id);
  update public.problems p set status = 'archived', updated_at = now() from public.profiles pr
   where p.creator_id = pr.id and p.kind = 'user' and pr.deleted_at < now() - interval '30 days';
  delete from auth.users u using public.profiles p
   where p.id = u.id and p.deleted_at is not null and p.deleted_at < now() - interval '30 days';
  delete from public.files f using public.videos v
   where v.status = 'uploading' and v.created_at < now() - interval '1 day' and f.key in (v.file_key, v.thumb_key);
  delete from public.videos where status = 'uploading' and created_at < now() - interval '1 day';
  select public.storage_usage_check();
$$;
revoke execute on function public.daily_cleanup() from public, anon, authenticated;

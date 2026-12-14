-- 영상 올리기·보기 (PRD US-009~012, 7.4절)
--  - 영상 행은 서버 함수(videos)만 만들고 고치고 지움: 저장소(R2) 파일과 함께 움직여야 하므로
--  - 사용자는 게시된 공개 영상과 내 영상을 읽고, 좋아요만 직접 씀
--  - 업로드 id(upload_id)처럼 서버만 쓰는 열은 읽기 권한에서 뺌

alter table public.videos
  add column instagram_kind text check (instagram_kind in ('reel', 'p')),
  add column instagram_thumb_url text,
  add column instagram_gone boolean not null default false,
  add column instagram_checked_at timestamptz,
  add column upload_id text,
  add column width int,
  add column height int,
  add column hidden_reason text;

alter table public.videos alter column status set default 'uploading';
alter table public.videos add constraint videos_one_source check (
  (provider = 'upload' and instagram_code is null) or (provider = 'instagram' and instagram_code is not null and file_key is null)
);

create index videos_problem_published on public.videos (problem_id) where status = 'published';
create index videos_uploader_created on public.videos (uploader_id, created_at);
create index videos_instagram_check on public.videos (instagram_checked_at nulls first) where provider = 'instagram';

-- 쓰기는 서버 함수만 (본인 고치기·지우기도 서버 함수가 저장소 파일과 함께 처리)
drop policy videos_update_own on public.videos;
drop policy videos_delete_own on public.videos;
revoke insert, update, delete on public.videos from anon, authenticated;

-- 읽기: 서버만 쓰는 열(upload_id, instagram_checked_at)은 뺌
revoke select on public.videos from anon, authenticated;
grant select (
  id, gym_id, problem_id, uploader_id, provider, file_key, thumb_key, bytes, duration_ms, width, height,
  instagram_code, instagram_kind, instagram_author, instagram_thumb_url, instagram_gone,
  result, shot_on, description, visibility, status, hidden_reason, created_at
) on public.videos to anon, authenticated;

-- 좋아요: 내가 볼 수 있는 영상에만 (남의 나만 보기 영상에 좋아요를 눌러 존재를 알아내지 못하게)
drop policy video_likes_own on public.video_likes;
create policy video_likes_own on public.video_likes for insert to authenticated
  with check (user_id = auth.uid() and exists (select 1 from public.videos v where v.id = video_id and v.status = 'published'
    and (v.visibility = 'public' or v.uploader_id = auth.uid())));

-- 영상별 좋아요 수 (목록에서 한 번에)
create or replace view public.video_like_counts with (security_invoker = true) as
  select video_id, count(*)::int as likes from public.video_likes group by video_id;
grant select on public.video_like_counts to anon, authenticated;

-- 관리자 알림 (저장 사용량 80% 등). 관리자 + 비밀번호 세션만 읽음
create table public.admin_alerts (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  kind text not null check (kind in ('storage', 'instagram')),
  message text not null,
  created_at timestamptz not null default now(),
  resolved_at timestamptz
);
alter table public.admin_alerts enable row level security;
create policy admin_alerts_read on public.admin_alerts for select
  using (public.has_gym_role(gym_id, array['admin']) and public.is_password_session());
create policy admin_alerts_resolve on public.admin_alerts for update
  using (public.has_gym_role(gym_id, array['admin']) and public.is_password_session())
  with check (public.has_gym_role(gym_id, array['admin']) and public.is_password_session());

-- 파일 저장 사용량이 무료 한도(10GB)의 80%에 닿으면 하루 한 번 알림 (7.4절)
create or replace function public.storage_usage_check(limit_bytes bigint default 10737418240) returns void
language sql security definer set search_path = public as $$
  insert into public.admin_alerts (gym_id, kind, message)
  select g.id, 'storage',
         format('파일 저장 사용량이 %s GB로 무료 한도(%s GB)의 80%%를 넘었어요. 7.4절의 정리 방법을 골라 주세요',
                round(t.total / 1073741824.0, 1), round(limit_bytes / 1073741824.0))
    from public.gyms g, (select coalesce(sum(bytes), 0) as total from public.files) t
   where t.total >= limit_bytes * 0.8
     and not exists (select 1 from public.admin_alerts a
                      where a.gym_id = g.id and a.kind = 'storage' and a.created_at > now() - interval '1 day');
$$;
revoke execute on function public.storage_usage_check(bigint) from public, anon, authenticated;

-- 하루 한 번: 기존 정리 + 하루 넘게 "올리는 중"인 영상 행 지움 + 저장 사용량 확인
-- (저장소에 남은 미완성 조각은 R2 수명 규칙으로 1일 뒤 지움, README 참고)
create or replace function public.daily_cleanup() returns void
language sql security definer set search_path = public as $$
  delete from public.login_attempts where at < now() - interval '1 day';
  delete from auth.users u using public.profiles p
   where p.id = u.id and p.deleted_at is not null and p.deleted_at < now() - interval '30 days';
  delete from public.files f using public.videos v
   where v.status = 'uploading' and v.created_at < now() - interval '1 day' and f.key in (v.file_key, v.thumb_key);
  delete from public.videos where status = 'uploading' and created_at < now() - interval '1 day';
  select public.storage_usage_check();
$$;
revoke execute on function public.daily_cleanup() from public, anon, authenticated;

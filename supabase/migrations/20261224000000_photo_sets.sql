-- 사진 세팅 등록 (PRD US-019~023, 7.3절)
--  - 사진은 서버 함수(photo-sets)가 준 서명 주소로 비공개 버킷에 올리고, 공개할 때 공개 버킷으로 옮김
--  - 공개는 한 트랜잭션(publish_photo_set): 지난 세트 보관(+removed_at) → 새 세트(source='photo')·사진·홀드·공식 문제·검출 기록
--    → 지난 세트의 공식 문제 보관 → 지난 세트 홀드로 만든 유저 문제 보관. 영상·기록은 문제에 그대로 남음
--  - 되돌리기(undo_photo_set): 공개 뒤 24시간 안, 새 세트에 영상·유저 문제가 없을 때만. 새 세트를 지우고 보관한 것을 원래 상태로
--  - 두 함수는 서버 함수(service role)만 부름: 섹션·면 위치·문제 규칙 검사를 서버 함수가 먼저 하므로

-- 사진 한 장의 맞춘 카메라와 맞춘 점 (faces는 이 사진이 담은 면 id 배열로 씀)
alter table public.set_photos
  add column sort int not null default 0,      -- 세트 안 사진 순서 (0이 대표 사진)
  add column camera jsonb,
  add column pins jsonb not null default '{}'::jsonb;

-- 여러 사진에 찍힌 홀드: 홀드를 그린 사진(photo_id, photo_polygon) 말고 다른 사진 위 윤곽 [{photo: 사진 순서(sort), polygon}]
alter table public.holds
  add column photo_outlines jsonb not null default '[]'::jsonb;

-- 공개 기록 (되돌리기와 공개 이력용)
create table public.set_publishes (
  id uuid primary key default gen_random_uuid(),
  gym_id uuid not null references public.gyms on delete cascade,
  section_id uuid not null references public.sections on delete cascade,
  new_set_id uuid references public.sets on delete set null,
  new_set_no int not null,
  previous_set_id uuid references public.sets on delete set null,
  -- 보관한 문제와 보관 전 상태 [{id, status, statusBeforeHidden}]
  archived_problems jsonb not null default '[]'::jsonb,
  summary jsonb not null default '{}'::jsonb,
  published_by uuid references auth.users on delete set null,
  published_at timestamptz not null default now(),
  undone_by uuid references auth.users on delete set null,
  undone_at timestamptz
);
create index set_publishes_section on public.set_publishes (section_id, published_at desc);

alter table public.set_publishes enable row level security;
create policy set_publishes_read on public.set_publishes for select
  using (public.has_gym_role(gym_id, array['setter', 'admin']));
revoke insert, update, delete on public.set_publishes from anon, authenticated;

-- 같은 세트에 같은 사진 파일이 두 번 들어가지 않게
create unique index set_photos_file on public.set_photos (file_key);

-- ───────────── 공개 ─────────────

-- p: {setNo, setAt, plannedRemovalAt, positionErrorCm,
--     photos: [{fileKey, width, height, camera, pins, covered}],
--     holds: [{key, kind, facet, pos:[x,y,z], rotDeg, sizeWcm, sizeHcm, type, colorHex, colorName, onVolumeKey, photo, polygon, outlines?, confidence, catalogId, shape}],
--     problems: [{slug, name, gradeId, setterName, styleTags, footRule, plannedRemovalAt, mainHoldType, holds: [{key, role}]}],
--     detections: [{photo, polygon, cls, score, action, holdKey}],
--     summary: {...}}
-- setNo는 서버 함수가 읽은 "다음 세트 번호": 그 사이 다른 사람이 공개했으면 거부 (slug가 세트 번호를 담으므로)
create or replace function public.publish_photo_set(p_section uuid, p_user uuid, p jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  sec record;
  old_set uuid;
  next_no int;
  new_set uuid;
  pub uuid;
  photo_ids uuid[] := '{}';
  ph jsonb;
  i int;
  pid uuid;
  h jsonb;
  hold_ids jsonb := '{}'::jsonb;
  hid uuid;
  pr jsonb;
  prid uuid;
  made jsonb := '[]'::jsonb;
  archived jsonb := '[]'::jsonb;
  n_official int := 0;
  n_user int := 0;
begin
  select s.id, s.gym_id, s.wall_id, s.angle_class into sec from public.sections s where s.id = p_section for update;
  if sec.id is null then
    raise exception '섹션을 찾지 못했어요' using hint = 'not_found';
  end if;

  select coalesce(max(set_no), 0) + 1 into next_no from public.sets where section_id = p_section;
  if next_no <> (p ->> 'setNo')::int then
    raise exception '다른 사람이 이 섹션에 먼저 공개했어요. 새로 고친 뒤 다시 해 주세요' using hint = 'stale';
  end if;

  -- 1) 지난 세트 보관
  select id into old_set from public.sets where section_id = p_section and status = 'active' for update;
  if old_set is not null then
    update public.sets set status = 'archived', removed_at = now() where id = old_set;
  end if;

  -- 2) 새 세트
  insert into public.sets (gym_id, section_id, set_no, source, status, set_at, planned_removal_at, position_error_cm, created_by)
    values (sec.gym_id, p_section, next_no, 'photo', 'active', (p ->> 'setAt')::date, (p ->> 'plannedRemovalAt')::date,
            coalesce((p ->> 'positionErrorCm')::real, 0), p_user)
    returning id into new_set;

  -- 3) 사진
  for ph, i in select value, ordinality - 1 from jsonb_array_elements(p -> 'photos') with ordinality loop
    insert into public.set_photos (gym_id, set_id, section_id, sort, file_key, width, height, faces, camera, pins, uploaded_by)
      values (sec.gym_id, new_set, p_section, i, ph ->> 'fileKey', (ph ->> 'width')::int, (ph ->> 'height')::int,
              coalesce(ph -> 'covered', '[]'::jsonb), ph -> 'camera', coalesce(ph -> 'pins', '{}'::jsonb), p_user)
      returning id into pid;
    photo_ids := photo_ids || pid;
  end loop;

  -- 4) 홀드 (사진 번호는 0부터)
  for h in select value from jsonb_array_elements(p -> 'holds') loop
    insert into public.holds (gym_id, set_id, section_id, key, kind, facet, pos_x, pos_y, pos_z, rot_deg, size_w_cm, size_h_cm,
                              type, catalog_id, shape, color_hex, color_name, on_volume_key, photo_id, photo_polygon, photo_outlines, confidence)
      values (sec.gym_id, new_set, p_section, h ->> 'key', h ->> 'kind', h ->> 'facet',
              (h -> 'pos' ->> 0)::real, (h -> 'pos' ->> 1)::real, (h -> 'pos' ->> 2)::real, coalesce((h ->> 'rotDeg')::real, 0),
              (h ->> 'sizeWcm')::real, (h ->> 'sizeHcm')::real, h ->> 'type', h ->> 'catalogId', h ->> 'shape',
              h ->> 'colorHex', h ->> 'colorName', h ->> 'onVolumeKey',
              case when jsonb_typeof(h -> 'photo') = 'number' then photo_ids[(h ->> 'photo')::int + 1] end,
              case when jsonb_typeof(h -> 'polygon') = 'array' then h -> 'polygon' end,
              case when jsonb_typeof(h -> 'outlines') = 'array' then h -> 'outlines' else '[]'::jsonb end,
              (h ->> 'confidence')::real)
      returning id into hid;
    hold_ids := hold_ids || jsonb_build_object(h ->> 'key', hid);
  end loop;

  -- 5) 공식 문제
  for pr in select value from jsonb_array_elements(p -> 'problems') loop
    insert into public.problems (gym_id, wall_id, section_id, set_id, kind, slug, name, grade_id, setter_name, foot_rule,
                                 angle_class, main_hold_type, style_tags, status, planned_removal_at)
      values (sec.gym_id, sec.wall_id, p_section, new_set, 'official', pr ->> 'slug', pr ->> 'name', pr ->> 'gradeId',
              nullif(pr ->> 'setterName', ''), coalesce(pr ->> 'footRule', 'free'), sec.angle_class, pr ->> 'mainHoldType',
              coalesce((select array_agg(t) from jsonb_array_elements_text(pr -> 'styleTags') t), '{}'),
              'active', (pr ->> 'plannedRemovalAt')::date)
      returning id into prid;
    insert into public.problem_holds (problem_id, hold_id, role)
      select prid, (hold_ids ->> (x ->> 'key'))::uuid, x ->> 'role' from jsonb_array_elements(pr -> 'holds') x;
    made := made || jsonb_build_object('id', prid, 'slug', pr ->> 'slug');
  end loop;

  -- 6) 검출 기록 (다음 모델 학습용)
  insert into public.hold_detections (gym_id, photo_id, polygon, class, score, action, hold_id)
    select sec.gym_id, photo_ids[(d ->> 'photo')::int + 1], d -> 'polygon', d ->> 'cls', (d ->> 'score')::real, d ->> 'action',
           (hold_ids ->> (d ->> 'holdKey'))::uuid
      from jsonb_array_elements(coalesce(p -> 'detections', '[]'::jsonb)) d;

  if old_set is not null then
    -- 7) 지난 세트의 공식 문제 보관 (활성·숨김 → 보관)
    with t as (
      update public.problems q set status = 'archived', updated_at = now()
        from (select id, status from public.problems where set_id = old_set and kind = 'official' and status in ('active', 'hidden')) b
       where q.id = b.id
       returning q.id, b.status
    )
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'status', status)), '[]'::jsonb), count(*) into archived, n_official from t;

    -- 8) 지난 세트 홀드로 만든 유저 문제 보관 (활성 → 보관, 신고로 숨김된 것은 숨김이 풀리면 보관으로)
    --    임시 저장(draft)은 그대로: 만든 사람이 고칠 때 지금 세트 홀드가 아니라고 알려 줌
    with t as (
      update public.problems q
         set status = case when b.status = 'active' then 'archived' else q.status end,
             status_before_hidden = case when b.status = 'hidden' then 'archived' else q.status_before_hidden end,
             updated_at = now()
        from (select id, status, status_before_hidden from public.problems
               where set_id = old_set and kind = 'user' and status in ('active', 'hidden')) b
       where q.id = b.id
       returning q.id, b.status, b.status_before_hidden
    )
    select archived || coalesce(jsonb_agg(jsonb_build_object('id', id, 'status', status, 'statusBeforeHidden', status_before_hidden)), '[]'::jsonb),
           count(*) filter (where status = 'active')
      into archived, n_user from t;
  end if;

  insert into public.set_publishes (gym_id, section_id, new_set_id, new_set_no, previous_set_id, archived_problems, summary, published_by)
    values (sec.gym_id, p_section, new_set, next_no, old_set, archived,
            coalesce(p -> 'summary', '{}'::jsonb) || jsonb_build_object('archivedOfficial', n_official, 'archivedUser', n_user), p_user)
    returning id into pub;

  return jsonb_build_object('publishId', pub, 'setId', new_set, 'setNo', next_no, 'previousSetId', old_set,
                            'problems', made, 'archivedOfficial', n_official, 'archivedUser', n_user);
end $$;
revoke execute on function public.publish_photo_set(uuid, uuid, jsonb) from public, anon, authenticated;

-- ───────────── 되돌리기 ─────────────

-- 새 세트에 달린 영상(올리는 중 포함)·유저 문제(임시 저장 포함) 수. 되돌리기 판단과 화면 안내용 (기록이 생기면(US-024) 여기에 더함)
create or replace function public.photo_set_usage(p_set uuid) returns table (videos int, user_problems int)
language sql stable security definer set search_path = public as $$
  select (select count(*)::int from public.videos v join public.problems q on q.id = v.problem_id where q.set_id = p_set),
         (select count(*)::int from public.problems q where q.set_id = p_set and q.kind = 'user');
$$;
revoke execute on function public.photo_set_usage(uuid) from public, anon, authenticated;

-- 되돌린 세트의 사진 파일 키를 돌려줌 (서버 함수가 저장소에서 지움)
create or replace function public.undo_photo_set(p_publish uuid, p_user uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  pb record;
  usage record;
  keys jsonb;
  later boolean;
begin
  select * into pb from public.set_publishes where id = p_publish for update;
  if pb.id is null or pb.undone_at is not null or pb.new_set_id is null then
    raise exception '되돌릴 공개를 찾지 못했어요' using hint = 'not_found';
  end if;
  perform 1 from public.sections where id = pb.section_id for update;
  if pb.published_at < now() - interval '24 hours' then
    raise exception '공개하고 24시간이 지나 되돌릴 수 없어요' using hint = 'too_late';
  end if;
  select exists (select 1 from public.sets where section_id = pb.section_id and set_no > pb.new_set_no) into later;
  if later or not exists (select 1 from public.sets where id = pb.new_set_id and status = 'active') then
    raise exception '그 뒤에 이 섹션을 다시 공개해서 되돌릴 수 없어요' using hint = 'superseded';
  end if;
  select * into usage from public.photo_set_usage(pb.new_set_id);
  if usage.videos > 0 then
    raise exception '새 세트 문제에 영상이 %개 있어 되돌릴 수 없어요', usage.videos using hint = 'has_videos';
  end if;
  if usage.user_problems > 0 then
    raise exception '새 세트 홀드로 만든 유저 문제가 %개 있어 되돌릴 수 없어요', usage.user_problems using hint = 'has_user_problems';
  end if;

  select coalesce(jsonb_agg(file_key), '[]'::jsonb) into keys from public.set_photos where set_id = pb.new_set_id;
  -- 새 세트를 지우면 사진·홀드·문제·검출 기록이 함께 지워짐 (on delete cascade)
  delete from public.sets where id = pb.new_set_id;

  if pb.previous_set_id is not null then
    update public.sets set status = 'active', removed_at = null where id = pb.previous_set_id;
  end if;
  update public.problems q
     set status = coalesce(a ->> 'status', q.status),
         status_before_hidden = case when a ? 'statusBeforeHidden' then a ->> 'statusBeforeHidden' else q.status_before_hidden end,
         updated_at = now()
    from jsonb_array_elements(pb.archived_problems) a
   where q.id = (a ->> 'id')::uuid;

  update public.set_publishes set undone_at = now(), undone_by = p_user where id = pb.id;
  return jsonb_build_object('fileKeys', keys, 'previousSetId', pb.previous_set_id);
end $$;
revoke execute on function public.undo_photo_set(uuid, uuid) from public, anon, authenticated;

-- ───────────── 정리 ─────────────

-- 공개하지 않고 둔 사진(비공개 버킷, 어느 세트에도 안 붙은 것) 중 7일 지난 것.
-- R2 파일은 DB에서 지울 수 없으므로 서버 함수(photo-sets)가 사진을 올릴 때마다 몇 장씩 파일과 행을 지움
create or replace function public.stale_set_photo_files() returns table (key text)
language sql stable security definer set search_path = public as $$
  select f.key from public.files f
   where f.kind = 'set_photo' and f.bucket = 'private' and f.created_at < now() - interval '7 days'
     and not exists (select 1 from public.set_photos s where s.file_key = f.key);
$$;
revoke execute on function public.stale_set_photo_files() from public, anon, authenticated;

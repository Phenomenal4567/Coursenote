-- MELNEST Campus — Phase 5+: Platform Settings, Bookmarks, Advanced Advertisement Campaigns, Help, Student Voice & Audit
-- Non-destructive, idempotent PostgreSQL migration. Apply after campus-academics.sql and existing CourseNote migrations.
begin;

-- ─── 1. PLATFORM SETTINGS ────────────────────────────────────────────────────
create table if not exists public.campus_settings (
  id smallint primary key check (id = 1),
  ads boolean not null default true,
  legacy_ad boolean not null default true,
  grant_cutoff timestamptz not null default '-infinity',
  retain_grants boolean not null default true,
  voice boolean not null default true,
  discussions boolean not null default true,
  polls boolean not null default true,
  posting boolean not null default true,
  comments boolean not null default true,
  moderate boolean not null default true,
  voice_opens timestamptz,
  voice_closes timestamptz,
  hourly_limit integer not null default 10 check (hourly_limit between 1 and 100),
  upload_mb integer not null default 5 check (upload_mb between 1 and 50),
  support text not null default '',
  maintenance boolean not null default false
);
insert into public.campus_settings(id) values (1) on conflict do nothing;

-- ─── 2. COURSE MATERIALS EXTENSIONS & BOOKMARKS ──────────────────────────────
alter table public.courses
  add column if not exists audience jsonb not null default '{"university_id":"lasustech"}'::jsonb,
  add column if not exists audiences jsonb not null default '[{"university_id":"lasustech"}]'::jsonb,
  add column if not exists category text not null default 'Lecture notes',
  add column if not exists featured boolean not null default false,
  add column if not exists protected boolean not null default true,
  add column if not exists visible boolean not null default true,
  add column if not exists archived boolean not null default false,
  add column if not exists publish_at timestamptz not null default now();

create index if not exists campus_courses_list on public.courses(visible, archived, publish_at);

create table if not exists public.campus_bookmarks (
  device text not null,
  course_id uuid references public.courses on delete cascade,
  created_at timestamptz default now(),
  primary key (device, course_id)
);

alter table public.verified_downloads add column if not exists device text;
create index if not exists campus_download_history on public.verified_downloads(device, downloaded_at desc);

-- ─── 3. ADVANCED ADVERTISEMENT CAMPAIGNS, PROGRESS & ANALYTICS ───────────────
create table if not exists public.campus_campaigns (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 2 and 140),
  description text not null default '',
  instructions text not null default '',
  image_path text,
  external_url text not null default '',
  tasks jsonb not null check (jsonb_typeof(tasks) = 'array' and jsonb_array_length(tasks) between 1 and 20),
  audience jsonb not null default '{}'::jsonb,
  audiences jsonb not null default '[]'::jsonb,
  starts_at timestamptz,
  ends_at timestamptz,
  enabled boolean not null default true,
  paused boolean not null default false,
  archived boolean not null default false,
  duration_minutes integer not null check (duration_minutes between 1 and 525600),
  revision integer not null default 1,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (ends_at is null or starts_at is null or ends_at > starts_at)
);

alter table public.campus_campaigns
  add column if not exists description text not null default '',
  add column if not exists external_url text not null default '',
  add column if not exists audiences jsonb not null default '[]'::jsonb,
  add column if not exists paused boolean not null default false,
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.campus_ad_progress (
  device text not null,
  campaign_id uuid references public.campus_campaigns on delete cascade,
  revision integer not null,
  step integer not null default 0,
  completed_tasks jsonb not null default '[]'::jsonb,
  granted_at timestamptz,
  expires_at timestamptz,
  primary key (device, campaign_id)
);

alter table public.campus_ad_progress
  add column if not exists completed_tasks jsonb not null default '[]'::jsonb;

create index if not exists idx_campus_ad_progress_expiry on public.campus_ad_progress(campaign_id, expires_at);

create table if not exists public.campus_ad_events (
  id bigint generated always as identity primary key,
  campaign_id uuid references public.campus_campaigns on delete set null,
  kind text not null check (kind in ('impression', 'click', 'task', 'grant')),
  college_id text,
  department_id text,
  level text,
  created_at timestamptz not null default now()
);

alter table public.campus_ad_events
  add column if not exists college_id text,
  add column if not exists department_id text,
  add column if not exists level text;

create index if not exists campus_ad_metrics on public.campus_ad_events(campaign_id, kind);
create index if not exists campus_ad_group_metrics on public.campus_ad_events(college_id, department_id, level);

-- Record a single task completion by task ID and automatically grant access when all compulsory tasks are done
create or replace function public.campus_ad_complete_task(
  p_device text,
  p_campaign uuid,
  p_revision integer,
  p_task_id text,
  p_college text default null,
  p_department text default null,
  p_level text default null
) returns jsonb
language plpgsql set search_path = public, pg_temp as $$
declare
  c public.campus_campaigns;
  r public.campus_ad_progress;
  s public.campus_settings;
  next_tasks jsonb;
  all_required_done boolean;
  was_granted boolean := false;
begin
  select * into s from public.campus_settings where id = 1 for share;
  select * into c from public.campus_campaigns
    where id = p_campaign and enabled and not paused and not archived
      and (starts_at is null or starts_at <= now())
      and (ends_at is null or ends_at > now())
    for share;

  if c.id is null or not s.ads or c.revision <> p_revision then
    raise exception 'Campaign changed';
  end if;

  if not exists (
    select 1 from jsonb_array_elements(c.tasks) t where t->>'id' = p_task_id
  ) then
    raise exception 'Unknown task';
  end if;

  insert into public.campus_ad_progress(device, campaign_id, revision, step, completed_tasks)
  values (p_device, c.id, c.revision, 0, '[]'::jsonb)
  on conflict do nothing;

  select * into r from public.campus_ad_progress
    where device = p_device and campaign_id = c.id
    for update;

  if r.expires_at is not null and r.expires_at > now() and r.granted_at >= s.grant_cutoff and r.revision = c.revision then
    return to_jsonb(r) - 'device';
  end if;

  if r.revision <> c.revision or (r.expires_at is not null and (r.expires_at <= now() or r.granted_at < s.grant_cutoff)) then
    r.completed_tasks := '[]'::jsonb;
    r.step := 0;
    r.granted_at := null;
    r.expires_at := null;
  end if;

  if not (r.completed_tasks ? p_task_id) then
    next_tasks := r.completed_tasks || to_jsonb(p_task_id);
    insert into public.campus_ad_events(campaign_id, kind, college_id, department_id, level)
    values (c.id, 'task', p_college, p_department, p_level);
  else
    next_tasks := r.completed_tasks;
  end if;

  select bool_and(next_tasks ? (t->>'id'))
  into all_required_done
  from jsonb_array_elements(c.tasks) t
  where coalesce((t->>'required')::boolean, true) = true;

  all_required_done := coalesce(all_required_done, true);

  update public.campus_ad_progress set
    revision = c.revision,
    completed_tasks = next_tasks,
    step = jsonb_array_length(next_tasks),
    granted_at = case when all_required_done then now() else null end,
    expires_at = case when all_required_done then now() + make_interval(mins => c.duration_minutes) else null end
  where device = p_device and campaign_id = c.id
  returning * into r;

  if all_required_done and r.expires_at is not null then
    was_granted := true;
    insert into public.campus_ad_events(campaign_id, kind, college_id, department_id, level)
    values (c.id, 'grant', p_college, p_department, p_level);
  end if;

  return (to_jsonb(r) - 'device') || jsonb_build_object('just_granted', was_granted);
end $$;

-- Aggregate advertisement analytics across campaigns and academic groups
create or replace function public.campus_ad_summary()
returns jsonb
language sql stable set search_path = public, pg_temp as $$
  with cfg as (
    select coalesce(grant_cutoff, '-infinity'::timestamptz) as cutoff
    from public.campus_settings where id = 1
  ),
  per_campaign as (
    select
      c.id as campaign_id,
      c.title,
      (select count(*) from public.campus_ad_events e where e.campaign_id = c.id and e.kind = 'impression') as impressions,
      (select count(*) from public.campus_ad_events e where e.campaign_id = c.id and e.kind = 'click') as clicks,
      (select count(*) from public.campus_ad_events e where e.campaign_id = c.id and e.kind = 'task') as task_completions,
      (select count(*) from public.campus_ad_events e where e.campaign_id = c.id and e.kind = 'grant') as grants_issued,
      (select count(*) from public.campus_ad_progress p, cfg
        where p.campaign_id = c.id and p.expires_at > now() and p.granted_at >= cfg.cutoff) as active_grants,
      (select count(*) from public.campus_ad_progress p, cfg
        where p.campaign_id = c.id and p.expires_at is not null and (p.expires_at <= now() or p.granted_at < cfg.cutoff)) as expired_grants
    from public.campus_campaigns c
  ),
  by_group as (
    select
      coalesce(college_id, 'unspecified') as college_id,
      coalesce(department_id, 'unspecified') as department_id,
      coalesce(level, 'unspecified') as level,
      count(*) filter (where kind = 'impression') as impressions,
      count(*) filter (where kind = 'click') as clicks,
      count(*) filter (where kind = 'task') as task_completions,
      count(*) filter (where kind = 'grant') as grants_issued
    from public.campus_ad_events
    group by 1, 2, 3
    order by grants_issued desc, impressions desc
    limit 50
  )
  select jsonb_build_object(
    'campaigns', coalesce((select jsonb_agg(per_campaign) from per_campaign), '[]'::jsonb),
    'groups', coalesce((select jsonb_agg(by_group) from by_group), '[]'::jsonb)
  )
$$;

-- ─── 4. HELP & REQUESTS, STUDENT VOICE, POLLS, RATE LIMITING & AUDIT ─────────
alter table public.campus_settings
  add column if not exists reactions boolean not null default true,
  add column if not exists max_message_length integer not null default 1800,
  add column if not exists voice_schedule jsonb not null default '{}'::jsonb,
  add column if not exists display_name text not null default 'MELNEST Campus',
  add column if not exists platform_description text not null default 'Everything campus. One place.',
  add column if not exists default_university text not null default 'lasustech',
  add column if not exists maintenance_message text not null default 'MELNEST Campus is undergoing scheduled maintenance. Please check back shortly.',
  add column if not exists maintenance_reopens_at timestamptz,
  add column if not exists feature_flags jsonb not null default '{"materials":true,"ads":true,"agenda":true,"notifications":true,"helpRequests":true,"discussions":true,"polls":true,"reactions":true,"replies":true,"bookmarks":true,"downloadHistory":true}'::jsonb,
  add column if not exists help_auto_reply text not null default '',
  add column if not exists agenda_auto_notify boolean not null default true;

-- Track anonymous device activity & opt-in PWA installation status (no invasive fingerprinting)
alter table public.campus_profiles
  add column if not exists last_active_at timestamptz not null default now(),
  add column if not exists pwa_installed boolean not null default false;
create index if not exists campus_profiles_activity on public.campus_profiles(last_active_at desc);
create index if not exists courses_created_idx on public.courses(created_at desc);
create index if not exists campus_votes_created_idx on public.campus_votes(created_at desc);

create table if not exists public.campus_requests (
  id uuid primary key default gen_random_uuid(),
  reference bigint generated always as identity unique,
  device text not null,
  category text not null,
  subject text not null,
  status text not null default 'pending' check (status in ('pending','in progress','awaiting student','resolved','closed','archived')),
  audience jsonb not null default '{}'::jsonb,
  admin_notes text not null default '',
  admin_unread boolean not null default true,
  student_unread boolean not null default false,
  first_response_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.campus_requests
  add column if not exists audience jsonb not null default '{}'::jsonb,
  add column if not exists admin_notes text not null default '',
  add column if not exists admin_unread boolean not null default true,
  add column if not exists student_unread boolean not null default false,
  add column if not exists first_response_at timestamptz;

alter table public.campus_requests drop constraint if exists campus_requests_status_check;
alter table public.campus_requests
  add constraint campus_requests_status_check
  check (status in ('pending','in progress','awaiting student','resolved','closed','archived'));

create index if not exists campus_requests_owner on public.campus_requests(device, updated_at desc);
create index if not exists campus_requests_admin_feed on public.campus_requests(status, admin_unread desc, updated_at desc);

create table if not exists public.campus_messages (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.campus_requests on delete cascade,
  staff boolean not null,
  body text not null,
  created_at timestamptz not null default now()
);
create index if not exists campus_message_thread on public.campus_messages(request_id, created_at);

create table if not exists public.campus_attachments (
  id uuid primary key default gen_random_uuid(),
  message_id uuid not null references public.campus_messages on delete cascade,
  path text not null unique,
  name text not null,
  mime text not null
);

create table if not exists public.campus_posts (
  id uuid primary key default gen_random_uuid(),
  device text not null,
  audience jsonb not null,
  parent_id uuid references public.campus_posts on delete cascade,
  body text not null,
  body_hash text,
  status text not null check (status in ('pending','published','hidden','archived','rejected')),
  pinned boolean not null default false,
  closed boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.campus_posts add column if not exists body_hash text;
create index if not exists campus_posts_feed on public.campus_posts(status, parent_id, pinned desc, created_at desc);
create index if not exists campus_posts_dup on public.campus_posts(device, body_hash, created_at desc);

create table if not exists public.campus_reactions (
  post_id uuid not null references public.campus_posts on delete cascade,
  device text not null,
  emoji text not null,
  created_at timestamptz not null default now(),
  primary key (post_id, device, emoji)
);
create index if not exists campus_reactions_post on public.campus_reactions(post_id);

create table if not exists public.campus_reports (
  id uuid primary key default gen_random_uuid(),
  device text not null,
  post_id uuid references public.campus_posts on delete cascade,
  reason text not null,
  reviewed boolean not null default false,
  created_at timestamptz not null default now(),
  unique (device, post_id)
);

create table if not exists public.campus_blocks (
  device text primary key,
  created_at timestamptz default now()
);

create table if not exists public.campus_polls (
  id uuid primary key default gen_random_uuid(),
  question text not null,
  description text not null default '',
  image_path text,
  options text[] not null check (cardinality(options) between 2 and 10),
  multiple boolean not null default false,
  results boolean not null default true,
  draft boolean not null default false,
  closed boolean not null default false,
  archived boolean not null default false,
  audience jsonb not null default '{}'::jsonb,
  opens timestamptz not null default now(),
  closes timestamptz,
  created_at timestamptz not null default now(),
  check (closes is null or closes > opens)
);
alter table public.campus_polls
  add column if not exists description text not null default '',
  add column if not exists image_path text,
  add column if not exists draft boolean not null default false;

create table if not exists public.campus_votes (
  poll_id uuid references public.campus_polls on delete cascade,
  device text not null,
  choices int[] not null,
  created_at timestamptz default now(),
  primary key (poll_id, device)
);

create or replace function public.campus_vote(p_device text, p_poll uuid, p_choices int[]) returns void
language plpgsql set search_path = public, pg_temp as $$
declare p public.campus_polls; s public.campus_settings;
begin
  select * into s from public.campus_settings where id = 1 for share;
  select * into p from public.campus_polls where id = p_poll for share;
  if not s.voice or not s.polls or s.maintenance or s.voice_opens > now() or s.voice_closes <= now()
    or p.id is null or p.draft or p.closed or p.archived or p.opens > now() or p.closes <= now()
    or exists (select 1 from public.campus_blocks where device = p_device)
    or not coalesce((select to_jsonb(a) from public.campus_profiles a where a.id = p_device), '{}'::jsonb) @> p.audience
  then raise exception 'Voting unavailable'; end if;
  if p_choices is null or cardinality(p_choices) < 1 or (not p.multiple and cardinality(p_choices) <> 1)
    or cardinality(p_choices) <> (select count(distinct x) from unnest(p_choices) x)
    or exists (select 1 from unnest(p_choices) x where x < 0 or x >= cardinality(p.options))
  then raise exception 'Invalid choices'; end if;
  insert into public.campus_votes values (p.id, p_device, p_choices, now());
end $$;

create or replace function public.campus_poll_totals(p_ids uuid[])
returns table(poll_id uuid, option_index int, votes bigint)
language sql stable as $$
  select v.poll_id, x, count(*)
  from public.campus_votes v
  cross join lateral unnest(v.choices) x
  where v.poll_id = any(p_ids)
  group by v.poll_id, x
$$;

create table if not exists public.campus_usage (
  device text,
  action text,
  window_start timestamptz,
  n integer not null,
  primary key (device, action)
);

create or replace function public.campus_allow(p_device text, p_action text, p_limit integer) returns boolean
language sql as $$
  insert into public.campus_usage as u values (p_device, p_action, date_trunc('hour', now()), 1)
  on conflict (device, action) do update
    set window_start = excluded.window_start,
        n = case when u.window_start = excluded.window_start then least(u.n + 1, p_limit + 1) else 1 end
  returning n <= p_limit
$$;

create or replace function public.campus_request_open(p_device text, p_category text, p_subject text, p_body text)
returns uuid language plpgsql set search_path = public, pg_temp as $$
declare rid uuid;
begin
  insert into public.campus_requests(device, category, subject) values (p_device, p_category, p_subject) returning id into rid;
  insert into public.campus_messages(request_id, staff, body) values (rid, false, p_body);
  return rid;
end $$;

create or replace function public.campus_reply(p_device text, p_staff boolean, p_request uuid, p_body text)
returns uuid language plpgsql set search_path = public, pg_temp as $$
declare rid uuid; mid uuid;
begin
  update public.campus_requests set updated_at = now()
    where id = p_request and status not in ('archived','closed') and (p_staff or device = p_device)
    returning id into rid;
  if rid is null then raise exception 'Conversation unavailable'; end if;
  insert into public.campus_messages(request_id, staff, body) values (rid, p_staff, p_body) returning id into mid;
  return mid;
end $$;

create table if not exists public.campus_audit (
  id bigint generated always as identity primary key,
  entity text not null,
  operation text not null,
  record_id text,
  actor text not null default 'primary-admin',
  detail jsonb not null default '{}'::jsonb,
  created_at timestamptz default now()
);
alter table public.campus_audit
  add column if not exists actor text not null default 'primary-admin',
  add column if not exists detail jsonb not null default '{}'::jsonb;
create index if not exists campus_audit_created_idx on public.campus_audit(created_at desc);
create index if not exists campus_audit_entity_idx on public.campus_audit(entity, created_at desc);

create or replace function public.campus_audit_change() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  insert into public.campus_audit(entity, operation, record_id)
  values (TG_TABLE_NAME, TG_OP, coalesce(to_jsonb(NEW)->>'id', to_jsonb(OLD)->>'id'));
  return null;
end $$;

do $$
declare t text; f regprocedure;
begin
  foreach t in array array[
    'campus_settings','campus_bookmarks','campus_campaigns','campus_ad_progress','campus_ad_events',
    'campus_requests','campus_messages','campus_attachments','campus_posts','campus_reactions','campus_reports',
    'campus_blocks','campus_polls','campus_votes','campus_usage','campus_audit'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from public, anon, authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;

  foreach t in array array[
    'campus_settings','campus_campaigns','campus_polls','courses','agenda_items','homepage_alert'
  ] loop
    execute format('drop trigger if exists campus_log on public.%I', t);
    execute format('create trigger campus_log after insert or update or delete on public.%I for each row execute function public.campus_audit_change()', t);
  end loop;

  foreach f in array array[
    'public.campus_vote(text,uuid,integer[])'::regprocedure,
    'public.campus_poll_totals(uuid[])'::regprocedure,
    'public.campus_allow(text,text,integer)'::regprocedure,
    'public.campus_request_open(text,text,text,text)'::regprocedure,
    'public.campus_reply(text,boolean,uuid,text)'::regprocedure,
    'public.campus_ad_complete_task(text,uuid,integer,text,text,text,text)'::regprocedure,
    'public.campus_ad_summary()'::regprocedure
  ] loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

commit;

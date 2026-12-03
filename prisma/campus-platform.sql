-- Apply after campus-academics.sql and the existing CourseNote migrations.
begin;
create table if not exists campus_settings (
 id smallint primary key check(id=1), ads boolean not null default true, legacy_ad boolean not null default true,
 grant_cutoff timestamptz not null default '-infinity', retain_grants boolean not null default true,
 voice boolean not null default true, discussions boolean not null default true, polls boolean not null default true,
 posting boolean not null default true, comments boolean not null default true, moderate boolean not null default true,
 voice_opens timestamptz, voice_closes timestamptz, hourly_limit integer not null default 10 check(hourly_limit between 1 and 100),
 upload_mb integer not null default 3 check(upload_mb between 1 and 3),
 support text not null default '', maintenance boolean not null default false
);
insert into campus_settings(id) values(1) on conflict do nothing;
alter table courses add column if not exists audience jsonb not null default '{"university_id":"lasustech"}',
 add column if not exists category text not null default 'Lecture notes', add column if not exists featured boolean not null default false,
 add column if not exists protected boolean not null default true, add column if not exists visible boolean not null default true,
 add column if not exists archived boolean not null default false, add column if not exists publish_at timestamptz not null default now();
-- Legacy rows continue to point to the same objects. All student reads now use scoped server routes.
revoke select on public.courses from public, anon, authenticated;
create index if not exists campus_courses_list on courses(visible,archived,publish_at);
create table if not exists campus_bookmarks(device text not null, course_id uuid references courses on delete cascade, created_at timestamptz default now(), primary key(device,course_id));
alter table verified_downloads add column if not exists device text;
create index if not exists campus_download_history on verified_downloads(device,downloaded_at desc);
create table if not exists campus_campaigns(
 id uuid primary key default gen_random_uuid(), title text not null, instructions text not null default '', image_path text,
 tasks jsonb not null check(jsonb_typeof(tasks)='array' and jsonb_array_length(tasks) between 1 and 20),
 audience jsonb not null default '{}', starts_at timestamptz, ends_at timestamptz, enabled boolean not null default true,
 archived boolean not null default false, duration_minutes integer not null check(duration_minutes between 1 and 525600),
 revision integer not null default 1, created_at timestamptz not null default now(),check(ends_at is null or starts_at is null or ends_at>starts_at));
create table if not exists campus_ad_progress(
 device text not null,campaign_id uuid references campus_campaigns on delete cascade,revision integer not null,step integer not null default 0,
 granted_at timestamptz,expires_at timestamptz,primary key(device,campaign_id));
create table if not exists campus_ad_events(id bigint generated always as identity primary key,campaign_id uuid references campus_campaigns on delete set null,
 kind text not null check(kind in ('impression','click','task','grant')),created_at timestamptz not null default now());
create index if not exists campus_ad_metrics on campus_ad_events(campaign_id,kind);
create or replace function campus_ad_step(p_device text,p_campaign uuid,p_revision integer,p_step integer) returns jsonb
language plpgsql set search_path=public,pg_temp as $$
declare c campus_campaigns; r campus_ad_progress; s campus_settings; n integer;
begin
 select * into s from campus_settings where id=1 for share;
 select * into c from campus_campaigns where id=p_campaign and enabled and not archived
 and (starts_at is null or starts_at<=now()) and (ends_at is null or ends_at>now()) for share;
 if c.id is null or not s.ads or c.revision<>p_revision or not coalesce((select to_jsonb(p) from campus_profiles p where id=p_device),'{}'::jsonb) @> c.audience then raise exception 'Campaign changed'; end if;
 insert into campus_ad_progress(device,campaign_id,revision) values(p_device,c.id,c.revision) on conflict do nothing;
 select * into r from campus_ad_progress where device=p_device and campaign_id=c.id for update;
 if r.expires_at>now() and r.granted_at>=s.grant_cutoff and r.revision=c.revision then return to_jsonb(r)-'device'; end if;
 if r.expires_at is not null or r.revision<>c.revision then r.step:=0; end if;
 if p_step<>r.step then raise exception 'Refresh campaign progress'; end if;
 n:=r.step+1;
 insert into campus_ad_events(campaign_id,kind) values(c.id,'task');
 update campus_ad_progress set revision=c.revision,step=n,granted_at=case when n=jsonb_array_length(c.tasks) then now() end,
 expires_at=case when n=jsonb_array_length(c.tasks) then now()+make_interval(mins=>c.duration_minutes) end
 where device=p_device and campaign_id=c.id returning * into r;
 if r.expires_at is not null then insert into campus_ad_events(campaign_id,kind) values(c.id,'grant'); end if;
 return to_jsonb(r)-'device';
end $$;

create table if not exists campus_requests(
 id uuid primary key default gen_random_uuid(),reference bigint generated always as identity unique, device text not null, category text not null,
 subject text not null,status text not null default 'pending' check(status in ('pending','in progress','resolved','closed','archived')),
 created_at timestamptz not null default now(),updated_at timestamptz not null default now());
create index if not exists campus_requests_owner on campus_requests(device,updated_at desc);
create table if not exists campus_messages(id uuid primary key default gen_random_uuid(),request_id uuid not null references campus_requests on delete cascade,
 staff boolean not null,body text not null,created_at timestamptz not null default now());
create index if not exists campus_message_thread on campus_messages(request_id,created_at);
create table if not exists campus_attachments(id uuid primary key default gen_random_uuid(),message_id uuid not null references campus_messages on delete cascade,
 path text not null unique,name text not null,mime text not null);
create table if not exists campus_posts(id uuid primary key default gen_random_uuid(),device text not null,audience jsonb not null,
 parent_id uuid references campus_posts on delete cascade,body text not null,status text not null check(status in ('pending','published','hidden','archived','rejected')),
 pinned boolean not null default false,closed boolean not null default false,created_at timestamptz not null default now());
create index if not exists campus_posts_feed on campus_posts(status,parent_id,pinned desc,created_at desc);
create table if not exists campus_reports(id uuid primary key default gen_random_uuid(),device text not null,post_id uuid references campus_posts on delete cascade,
 reason text not null,reviewed boolean not null default false,created_at timestamptz not null default now(),unique(device,post_id));
create table if not exists campus_blocks(device text primary key,created_at timestamptz default now());
create table if not exists campus_polls(id uuid primary key default gen_random_uuid(),question text not null,options text[] not null check(cardinality(options) between 2 and 10),
 multiple boolean not null default false,results boolean not null default true,closed boolean not null default false,archived boolean not null default false,
 audience jsonb not null default '{}',opens timestamptz not null default now(),closes timestamptz,created_at timestamptz not null default now(),check(closes is null or closes>opens));
create table if not exists campus_votes(poll_id uuid references campus_polls on delete cascade,device text not null,choices int[] not null,created_at timestamptz default now(),primary key(poll_id,device));
create or replace function campus_vote(p_device text,p_poll uuid,p_choices int[]) returns void language plpgsql set search_path=public,pg_temp as $$
declare p campus_polls; s campus_settings;
begin
 select * into s from campus_settings where id=1 for share;
 select * into p from campus_polls where id=p_poll for share;
 if not s.voice or not s.polls or s.maintenance or s.voice_opens>now() or s.voice_closes<=now() or p.id is null or p.closed or p.archived or p.opens>now() or p.closes<=now()
 or exists(select 1 from campus_blocks where device=p_device)
 or not coalesce((select to_jsonb(a) from campus_profiles a where a.id=p_device),'{}'::jsonb) @> p.audience then raise exception 'Voting unavailable';end if;
 if p_choices is null or cardinality(p_choices)<1 or (not p.multiple and cardinality(p_choices)<>1)
 or cardinality(p_choices)<>(select count(distinct x) from unnest(p_choices)x)
 or exists(select 1 from unnest(p_choices)x where x<0 or x>=cardinality(p.options)) then raise exception 'Invalid choices';end if;
 insert into campus_votes values(p.id,p_device,p_choices,now());
end $$;
create or replace function campus_poll_totals(p_ids uuid[]) returns table(poll_id uuid,option_index int,votes bigint)
language sql stable as $$select v.poll_id,x,count(*) from public.campus_votes v cross join lateral unnest(v.choices)x where v.poll_id=any(p_ids) group by v.poll_id,x$$;

create table if not exists campus_usage(device text,action text,window_start timestamptz,n integer not null,primary key(device,action));
create or replace function campus_allow(p_device text,p_action text,p_limit integer) returns boolean language sql as $$
 insert into public.campus_usage as u values(p_device,p_action,date_trunc('hour',now()),1)
 on conflict(device,action) do update set window_start=excluded.window_start,n=case when u.window_start=excluded.window_start then least(u.n+1,p_limit+1) else 1 end returning n<=p_limit
$$;
create or replace function campus_request_open(p_device text,p_category text,p_subject text,p_body text)
returns uuid language plpgsql set search_path=public,pg_temp as $$
declare rid uuid;
begin
 insert into campus_requests(device,category,subject) values(p_device,p_category,p_subject) returning id into rid;
 insert into campus_messages(request_id,staff,body) values(rid,false,p_body);
 return rid;
end $$;
create or replace function campus_reply(p_device text,p_staff boolean,p_request uuid,p_body text) returns uuid
language plpgsql set search_path=public,pg_temp as $$
declare rid uuid; mid uuid;
begin
 update campus_requests set updated_at=now() where id=p_request and status not in ('archived','closed') and (p_staff or device=p_device) returning id into rid;
 if rid is null then raise exception 'Conversation unavailable';end if;
 insert into campus_messages(request_id,staff,body) values(rid,p_staff,p_body) returning id into mid;return mid;
end $$;

create table if not exists campus_audit(id bigint generated always as identity primary key,entity text not null,operation text not null,record_id text,created_at timestamptz default now());
create or replace function campus_audit_change() returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
 insert into campus_audit(entity,operation,record_id) values(TG_TABLE_NAME,TG_OP,coalesce(to_jsonb(NEW)->>'id',to_jsonb(OLD)->>'id'));
 return null;
end $$;
do $$declare t text; f regprocedure; begin
 foreach t in array array['campus_settings','campus_bookmarks','campus_campaigns','campus_ad_progress','campus_ad_events','campus_requests','campus_messages','campus_attachments','campus_posts','campus_reports','campus_blocks','campus_polls','campus_votes','campus_usage','campus_audit'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('revoke all on public.%I from public,anon,authenticated',t);
 execute format('grant all on public.%I to service_role',t);
 end loop;
 foreach t in array array['campus_settings','campus_campaigns','campus_polls','courses','agenda_items','homepage_alert','campus_universities','campus_colleges','campus_departments','campus_programmes'] loop
 execute format('drop trigger if exists campus_log on public.%I',t);
 execute format('create trigger campus_log after insert or update or delete on public.%I for each row execute function campus_audit_change()',t);
 end loop;
 foreach f in array array['campus_vote(text,uuid,integer[])'::regprocedure,'campus_poll_totals(uuid[])'::regprocedure,'campus_allow(text,text,integer)'::regprocedure,'campus_request_open(text,text,text,text)'::regprocedure,'campus_reply(text,boolean,uuid,text)'::regprocedure,'campus_ad_step(text,uuid,integer,integer)'::regprocedure] loop
 execute format('revoke all on function %s from public,anon,authenticated',f);
 execute format('grant execute on function %s to service_role',f);
 end loop;
end $$;
commit;

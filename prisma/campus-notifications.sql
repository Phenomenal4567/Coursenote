-- Apply after campus-academics.sql and the original agenda schema.
-- Strictly additive & idempotent: preserves all existing agenda_items rows without retroactive push spam.
begin;

alter table public.agenda_items
  add column if not exists category text not null default 'General information',
  add column if not exists publication_state text not null default 'published' check (publication_state in ('draft','published','archived')),
  add column if not exists publish_at timestamptz not null default now(),
  add column if not exists expires_at timestamptz,
  add column if not exists pinned boolean not null default false,
  add column if not exists priority text not null default 'normal' check (priority in ('normal','important','urgent')),
  add column if not exists audiences jsonb not null default '[]',
  add column if not exists attachments jsonb not null default '[]',
  add column if not exists notification_revision integer not null default 0,
  add column if not exists push_channel text not null default 'production';

-- Historical entries retain their original publication date. Never enqueue historical content.
update public.agenda_items set publish_at = created_at
where publish_at = transaction_timestamp() and created_at < transaction_timestamp();

-- All targeted content is read through device-scoped server functions.
revoke all on public.agenda_items from public, anon, authenticated;
grant all on public.agenda_items to service_role;
create index if not exists campus_agenda_feed on public.agenda_items(publication_state,pinned desc,publish_at desc);

create table if not exists public.campus_notices (
  id uuid primary key default gen_random_uuid(),
  event_key text not null unique,
  channel text not null,
  kind text not null,
  priority text not null default 'normal' check (priority in ('normal','important','urgent')),
  title text not null,
  body text not null,
  path text not null default '/notifications',
  icon text,
  device_id text,
  audiences jsonb not null default '[]',
  agenda_id uuid references public.agenda_items(id) on delete cascade,
  publish_at timestamptz not null default now(),
  expires_at timestamptz,
  expanded_at timestamptz
);

alter table public.campus_notices
  add column if not exists priority text not null default 'normal';

create table if not exists public.campus_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  device_id text not null,
  channel text not null,
  endpoint text not null unique,
  keys jsonb not null,
  preferences jsonb not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(device_id,channel)
);

alter table public.campus_push_subscriptions
  add column if not exists preferences jsonb not null default '{}',
  add column if not exists updated_at timestamptz not null default now();

create table if not exists public.campus_notice_reads (
  notice_id uuid not null references public.campus_notices(id) on delete cascade,
  device_id text not null,
  read_at timestamptz not null default now(),
  primary key(device_id,notice_id)
);

create table if not exists public.campus_push_deliveries (
  notice_id uuid not null references public.campus_notices(id) on delete cascade,
  subscription_id uuid not null,
  status text not null default 'pending',
  attempts integer not null default 0,
  next_at timestamptz not null default now(),
  response_code integer,
  primary key(notice_id,subscription_id)
);

create index if not exists campus_notice_feed on public.campus_notices(channel,publish_at desc);
create index if not exists campus_notice_due on public.campus_notices(channel,publish_at) where expanded_at is null;
create index if not exists campus_delivery_due on public.campus_push_deliveries(next_at) where status in ('pending','retry','sending');

alter table public.campus_notices enable row level security;
alter table public.campus_push_subscriptions enable row level security;
alter table public.campus_notice_reads enable row level security;
alter table public.campus_push_deliveries enable row level security;

revoke all on public.campus_notices,public.campus_push_subscriptions,public.campus_notice_reads,public.campus_push_deliveries from public,anon,authenticated;
grant all on public.campus_notices,public.campus_push_subscriptions,public.campus_notice_reads,public.campus_push_deliveries to service_role;

-- Each audience is an OR of groups. Every field within one group must match.
create or replace function public.campus_matches_audiences(groups jsonb, profile jsonb)
returns boolean language sql immutable as $$
  select groups = '[]'::jsonb or exists(
    select 1 from jsonb_array_elements(groups) g where g <> '{}'::jsonb and coalesce(profile, '{}'::jsonb) @> g
  )
$$;

create or replace function public.campus_agenda_for_device(p_device text,p_search text default '',p_item uuid default null)
returns setof public.agenda_items language sql stable as $$
  select a.* from public.agenda_items a left join public.campus_profiles p on p.id=p_device
  where a.publication_state='published' and a.publish_at <= now() and (a.expires_at is null or a.expires_at>now())
    and public.campus_matches_audiences(a.audiences,to_jsonb(p))
    and (p_item is null or a.id=p_item)
    and (p_search='' or strpos(lower(a.title || ' ' || a.message || ' ' || coalesce(a.category,'')),lower(p_search))>0)
  order by a.pinned desc,a.publish_at desc,a.id
$$;

-- Keep the inbox event in the same transaction as its agenda entry. A scheduled
-- event remains invisible until publication. Normal edits update content silently
-- unless notification_revision is explicitly bumped.
create or replace function public.campus_sync_agenda_notice() returns trigger language plpgsql as $$
declare k text := 'agenda:' || new.id || ':' || new.notification_revision;
begin
  if new.publication_state <> 'published' then
    delete from public.campus_notices where agenda_id=new.id;
  else
    update public.campus_notices set audiences=new.audiences,expires_at=new.expires_at,priority=new.priority
      where agenda_id=new.id;
    -- Legacy announcements predate the notification system. Correcting those entries
    -- must not create a first dispatch, unless an explicit resend was requested.
    if tg_op='UPDATE' and old.publication_state='published' and old.notification_revision=new.notification_revision
        and not exists(select 1 from public.campus_notices where event_key=k) then return new; end if;
    insert into public.campus_notices(event_key,channel,kind,priority,title,body,path,audiences,agenda_id,publish_at,expires_at)
      values(k,new.push_channel,coalesce(nullif(new.category,''),'Agenda'),new.priority,new.title,left(new.message,500),'/agenda?item='||new.id,new.audiences,new.id,new.publish_at,new.expires_at)
      on conflict (event_key) do update set
        kind=excluded.kind,
        priority=excluded.priority,
        title=excluded.title,
        body=excluded.body,
        publish_at=excluded.publish_at,
        expires_at=excluded.expires_at,
        audiences=excluded.audiences;
  end if;
  return new;
end $$;

drop trigger if exists campus_sync_agenda_notice on public.agenda_items;
create trigger campus_sync_agenda_notice after insert or update on public.agenda_items
for each row execute function public.campus_sync_agenda_notice();

create or replace function public.campus_inbox(p_device text,p_channel text)
returns table(id uuid,title text,body text,path text,kind text,priority text,publish_at timestamptz,is_read boolean)
language sql stable as $$
  select n.id,n.title,n.body,n.path,n.kind,n.priority,n.publish_at,r.read_at is not null
  from public.campus_notices n left join public.campus_profiles p on p.id=p_device
  left join public.campus_notice_reads r on r.notice_id=n.id and r.device_id=p_device
  where n.channel=p_channel and n.publish_at<=now() and (n.expires_at is null or n.expires_at>now())
    and (n.device_id is null or n.device_id=p_device)
    and public.campus_matches_audiences(n.audiences,to_jsonb(p))
  order by n.publish_at desc,n.id
$$;

create or replace function public.campus_mark_read(p_device text,p_channel text,p_id uuid)
returns void language sql as $$
  insert into public.campus_notice_reads(notice_id,device_id)
  select id,p_device from public.campus_inbox(p_device,p_channel) where (p_id is null or id=p_id) and not is_read
  on conflict do nothing
$$;

-- The caller leases a bounded batch. A lost invocation becomes retryable after
-- its lease expires. The browser also uses the notice ID for notification tags.
create or replace function public.campus_claim_push(p_channel text,p_limit int default 16)
returns table(notice_id uuid,subscription_id uuid,attempts int,endpoint text,keys jsonb,
  title text,body text,path text,icon text,priority text)
language plpgsql as $$
declare n public.campus_notices;
begin
  for n in select * from public.campus_notices x
    where x.channel=p_channel and x.expanded_at is null and x.publish_at<=now()
    order by x.publish_at limit 16 for update skip locked
  loop
    if n.expires_at is null or n.expires_at>now() then
      insert into public.campus_push_deliveries(notice_id,subscription_id)
      select n.id,s.id from public.campus_push_subscriptions s left join public.campus_profiles p on p.id=s.device_id
      where s.channel=p_channel and s.created_at<=n.publish_at
        and (n.device_id is null or n.device_id=s.device_id)
        and public.campus_matches_audiences(n.audiences,to_jsonb(p))
        and (coalesce((s.preferences->>'urgentOnly')::boolean, false) = false or n.priority = 'urgent')
      on conflict do nothing;
    end if;
    update public.campus_notices set expanded_at=now() where id=n.id;
  end loop;

  return query with candidates as (
    select d.notice_id,d.subscription_id,
      (s.id is not null and (x.expires_at is null or x.expires_at>now()) and
       public.campus_matches_audiences(x.audiences,to_jsonb(p)) and
       (x.device_id is null or x.device_id=s.device_id) and
       (coalesce((s.preferences->>'urgentOnly')::boolean, false) = false or x.priority = 'urgent')) as eligible
    from public.campus_push_deliveries d join public.campus_notices x on x.id=d.notice_id
    left join public.campus_push_subscriptions s on s.id=d.subscription_id
    left join public.campus_profiles p on p.id=s.device_id
    where x.channel=p_channel and x.publish_at<=now() and d.next_at<=now() and d.status in ('pending','retry','sending')
    order by d.next_at,d.notice_id,d.subscription_id limit greatest(1,least(64,p_limit)) for update of d skip locked
  ), leased as (
    update public.campus_push_deliveries d set status=case when c.eligible then 'sending' else 'skipped' end,
      attempts=d.attempts+1,next_at=now()+interval '2 minutes'
    from candidates c where d.notice_id=c.notice_id and d.subscription_id=c.subscription_id
    returning d.notice_id,d.subscription_id,d.attempts,d.status
  ) select l.notice_id,l.subscription_id,l.attempts,s.endpoint,s.keys,x.title,x.body,x.path,x.icon,x.priority
    from leased l join public.campus_notices x on x.id=l.notice_id join public.campus_push_subscriptions s on s.id=l.subscription_id
    where l.status='sending';
end $$;

-- Preserve failure history when a provider expires an endpoint.
create or replace function public.campus_finish_push(p_notice uuid,p_sub uuid,p_attempt int,p_code int,p_state text,p_retry timestamptz)
returns void language plpgsql as $$
begin
  update public.campus_push_deliveries set status=p_state,response_code=p_code,next_at=p_retry
    where notice_id=p_notice and subscription_id=p_sub and attempts=p_attempt and status='sending';
  if found and p_code in (404,410) then delete from public.campus_push_subscriptions where id=p_sub; end if;
end $$;

create or replace function public.campus_delivery_stats(p_channel text)
returns table(notice_id uuid,targeted bigint,accepted bigint,failed bigint,expired bigint,remaining bigint,attempts bigint,read_count bigint,last_failure integer)
language sql stable as $$
  select x.id,
    count(d.subscription_id),
    count(*) filter(where d.status='accepted'),
    count(*) filter(where d.status='failed'),
    count(*) filter(where d.response_code in (404,410)),
    count(*) filter(where d.status in ('pending','retry','sending')),
    coalesce(sum(d.attempts),0)::bigint,
    (select count(*) from public.campus_notice_reads r where r.notice_id=x.id),
    max(d.response_code) filter(where d.status in ('retry','failed'))
    from (select id from public.campus_notices where channel=p_channel order by publish_at desc limit 100) x
    left join public.campus_push_deliveries d on d.notice_id=x.id group by x.id
$$;

create or replace function public.campus_estimate_push_audience(p_channel text, p_audiences jsonb default '[]'::jsonb, p_device text default null)
returns bigint language sql stable as $$
  select count(*)::bigint
  from public.campus_push_subscriptions s
  left join public.campus_profiles p on p.id = s.device_id
  where s.channel = p_channel
    and (p_device is null or s.device_id = p_device)
    and public.campus_matches_audiences(coalesce(p_audiences, '[]'::jsonb), to_jsonb(p))
$$;

revoke all on function public.campus_matches_audiences(jsonb,jsonb),public.campus_agenda_for_device(text,text,uuid),
  public.campus_sync_agenda_notice(),public.campus_inbox(text,text),public.campus_mark_read(text,text,uuid),
  public.campus_claim_push(text,int),public.campus_finish_push(uuid,uuid,int,int,text,timestamptz),
  public.campus_delivery_stats(text),public.campus_estimate_push_audience(text,jsonb,text) from public,anon,authenticated;
grant execute on function public.campus_matches_audiences(jsonb,jsonb),public.campus_agenda_for_device(text,text,uuid),
  public.campus_sync_agenda_notice(),public.campus_inbox(text,text),public.campus_mark_read(text,text,uuid),
  public.campus_claim_push(text,int),public.campus_finish_push(uuid,uuid,int,int,text,timestamptz),
  public.campus_delivery_stats(text),public.campus_estimate_push_audience(text,jsonb,text) to service_role;
create table if not exists public.campus_push_attempts (
 notice_id uuid references public.campus_notices(id) on delete cascade,
 subscription_id uuid not null, attempt integer not null, started_at timestamptz not null default now(),
 finished_at timestamptz, outcome text, response_code integer,
 primary key(notice_id,subscription_id,attempt)
);
alter table public.campus_push_deliveries add column if not exists shown_at timestamptz, add column if not exists clicked_at timestamptz;
alter table public.campus_push_attempts enable row level security;
revoke all on public.campus_push_attempts from public, anon, authenticated;
grant all on public.campus_push_attempts to service_role;
alter table public.campus_notices add column if not exists image text;
alter table public.campus_notices drop constraint if exists campus_notices_priority_check;
alter table public.campus_notices add constraint campus_notices_priority_check check(priority in ('low','normal','important','urgent'));
create or replace function public.campus_push_deadline(n public.campus_notices,event_time timestamptz)
returns timestamptz language sql stable as $$
 select least(n.expires_at,event_time,n.publish_at+case when n.priority='urgent' then interval '1 hour' when n.kind='Device test' then interval '5 minutes' else interval '3 days' end)
$$;
create or replace function public.campus_claim_push_v2(p_channel text,p_limit int default 16)
returns table(notice_id uuid,subscription_id uuid,attempts int,endpoint text,keys jsonb,
  title text,body text,path text,icon text,priority text,kind text,image text,deadline timestamptz)
language plpgsql as $$
declare n public.campus_notices;
begin
  for n in select * from public.campus_notices x
    where x.channel=p_channel and x.expanded_at is null and x.publish_at<=now()
    order by x.publish_at limit 16 for update skip locked
  loop
    if n.expires_at is null or n.expires_at>now() then
      insert into public.campus_push_deliveries(notice_id,subscription_id)
      select n.id,s.id from public.campus_push_subscriptions s left join public.campus_profiles p on p.id=s.device_id
      where s.channel=p_channel and s.created_at<=n.publish_at
        and (n.device_id is null or n.device_id=s.device_id)
        and public.campus_matches_audiences(n.audiences,to_jsonb(p))
        and (coalesce((s.preferences->>'urgentOnly')::boolean, false) = false or n.priority = 'urgent' or n.kind='Device test')
      on conflict do nothing;
    end if;
    update public.campus_notices set expanded_at=now() where id=n.id;
  end loop;

  return query with candidates as (
    select d.notice_id,d.subscription_id,
      (s.id is not null and public.campus_push_deadline(x,a.event_date)>now() and
       public.campus_matches_audiences(x.audiences,to_jsonb(p)) and
       (x.device_id is null or x.device_id=s.device_id) and
       (coalesce((s.preferences->>'urgentOnly')::boolean, false) = false or x.priority = 'urgent' or x.kind='Device test')) as eligible
    from public.campus_push_deliveries d join public.campus_notices x on x.id=d.notice_id
    left join public.campus_push_subscriptions s on s.id=d.subscription_id
    left join public.campus_profiles p on p.id=s.device_id
    left join public.agenda_items a on a.id=x.agenda_id
    where x.channel=p_channel and x.publish_at<=now() and d.next_at<=now() and d.status in ('pending','retry','sending')
    order by d.next_at,d.notice_id,d.subscription_id limit greatest(1,least(64,p_limit)) for update of d skip locked
  ), leased as (
    update public.campus_push_deliveries d set status=case when c.eligible then 'sending' else 'skipped' end,
      attempts=d.attempts+case when c.eligible then 1 else 0 end,next_at=now()+interval '2 minutes'
    from candidates c where d.notice_id=c.notice_id and d.subscription_id=c.subscription_id
    returning d.notice_id,d.subscription_id,d.attempts,d.status
  ), logged as (
    insert into public.campus_push_attempts(notice_id,subscription_id,attempt)
    select l.notice_id,l.subscription_id,l.attempts from leased l where l.status='sending'
  ) select l.notice_id,l.subscription_id,l.attempts,s.endpoint,s.keys,x.title,x.body,x.path,x.icon,x.priority,x.kind,x.image,public.campus_push_deadline(x,a.event_date)
    from leased l join public.campus_notices x on x.id=l.notice_id join public.campus_push_subscriptions s on s.id=l.subscription_id
    left join public.agenda_items a on a.id=x.agenda_id where l.status='sending';
end $$;


create or replace function public.campus_finish_push_v2(p_notice uuid,p_sub uuid,p_attempt int,p_code int,p_state text,p_retry timestamptz,p_endpoint text)
returns void language plpgsql as $$
begin
 update public.campus_push_deliveries set status=p_state,response_code=p_code,next_at=p_retry
 where notice_id=p_notice and subscription_id=p_sub and attempts=p_attempt and status='sending';
 if found then
   update public.campus_push_attempts set finished_at=now(),outcome=p_state,response_code=p_code
   where notice_id=p_notice and subscription_id=p_sub and attempt=p_attempt;
   if p_code in (404,410) then delete from public.campus_push_subscriptions where id=p_sub and endpoint=p_endpoint; end if;
 end if;
end $$;
create or replace function public.campus_estimate_push_v2(p_channel text,p_audiences jsonb,p_device text,p_priority text)
returns bigint language sql stable as $$
 select count(*) from public.campus_push_subscriptions s left join public.campus_profiles p on p.id=s.device_id
 where s.channel=p_channel and (p_device is null or s.device_id=p_device) and public.campus_matches_audiences(p_audiences,to_jsonb(p))
 and (p_priority='urgent' or not coalesce((s.preferences->>'urgentOnly')::boolean,false))
$$;
revoke all on function public.campus_push_deadline(public.campus_notices,timestamptz),public.campus_claim_push_v2(text,int),public.campus_finish_push_v2(uuid,uuid,int,int,text,timestamptz,text),public.campus_estimate_push_v2(text,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.campus_push_deadline(public.campus_notices,timestamptz),public.campus_claim_push_v2(text,int),public.campus_finish_push_v2(uuid,uuid,int,int,text,timestamptz,text),public.campus_estimate_push_v2(text,jsonb,text,text) to service_role;
create or replace function public.campus_push_signal(p_device text,p_channel text,p_notice uuid,p_click boolean)
returns void language sql as $$
 update public.campus_push_deliveries d set
 shown_at=case when not p_click then coalesce(d.shown_at,now()) else d.shown_at end,
 clicked_at=case when p_click then coalesce(d.clicked_at,now()) else d.clicked_at end
 from public.campus_push_subscriptions s where d.subscription_id=s.id and s.channel=p_channel
 and s.device_id=p_device and d.notice_id=p_notice and d.attempts>0
$$;
create or replace function public.campus_retry_push(p_channel text,p_notice uuid)
returns bigint language sql as $$
 with changed as (
 update public.campus_push_deliveries d set status='retry',next_at=now()
 from public.campus_notices n left join public.agenda_items a on a.id=n.agenda_id
 where n.channel=p_channel and n.id=p_notice and d.notice_id=n.id and d.status='failed'
 and (d.response_code in (0,401,403,408,429) or d.response_code>=500)
 and (d.response_code<>429 or d.next_at<=now()) and public.campus_push_deadline(n,a.event_date)>now()
 returning 1) select count(*) from changed
$$;
create or replace function public.campus_push_counts(p_channel text)
returns table(notice_id uuid,temporary bigint,shown bigint,clicked bigint) language sql stable as $$
 select d.notice_id,count(*) filter(where d.status='retry'),count(d.shown_at),count(d.clicked_at)
 from (select id from public.campus_notices where channel=p_channel order by publish_at desc limit 100) n
 join public.campus_push_deliveries d on d.notice_id=n.id group by d.notice_id
$$;
revoke all on function public.campus_push_counts(text),public.campus_retry_push(text,uuid),public.campus_push_signal(text,text,uuid,boolean) from public,anon,authenticated;
grant execute on function public.campus_push_counts(text),public.campus_retry_push(text,uuid),public.campus_push_signal(text,text,uuid,boolean) to service_role;
-- The API verifies a delivery-scoped HMAC before calling this service-only function.
create or replace function public.campus_signed_push_signal(p_channel text,p_notice uuid,p_subscription uuid,p_click boolean)
returns void language sql as $$
 update public.campus_push_deliveries d set
 shown_at=case when not p_click then coalesce(d.shown_at,now()) else d.shown_at end,
 clicked_at=case when p_click then coalesce(d.clicked_at,now()) else d.clicked_at end
 from public.campus_notices n where n.id=d.notice_id and n.channel=p_channel
 and d.notice_id=p_notice and d.subscription_id=p_subscription and d.attempts>0
$$;
revoke all on function public.campus_signed_push_signal(text,uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.campus_signed_push_signal(text,uuid,uuid,boolean) to service_role;
commit;

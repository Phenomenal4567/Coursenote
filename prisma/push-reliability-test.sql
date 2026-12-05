-- Disposable test fixture. Provision a fresh database with the three Supabase roles,
-- campus_profiles(id text primary key,level text), and
-- agenda_items(id uuid primary key default gen_random_uuid(),created_at timestamptz default now(),
-- title text,message text,event_date timestamptz). Apply campus-notifications.sql first.
begin;
do $$
declare job record; next_job record; agenda uuid; started timestamptz := clock_timestamp();
begin
 insert into campus_profiles(id,level) values ('push-check-a','100'),('push-check-b','200');
 insert into campus_push_subscriptions(device_id,channel,endpoint,keys) values
 ('push-check-a','fixture','https://example.invalid/a','{}'),('push-check-b','fixture','https://example.invalid/b','{}');
 insert into agenda_items(title,message,publication_state,push_channel,audiences) values
 ('Test lecture','Room 2','draft','fixture','[{"level":"100"}]') returning id into agenda;
 assert not exists(select 1 from campus_notices where agenda_id=agenda);
 update agenda_items set publication_state='published',publish_at=now()+interval '1 hour' where id=agenda;
 assert not exists(select 1 from campus_claim_push_v2('fixture',16));
 update agenda_items set publish_at=now() where id=agenda;
 select * into strict job from campus_claim_push_v2('fixture',16);
 assert job.endpoint='https://example.invalid/a';
 raise notice 'Synthetic draft-to-claim elapsed %',clock_timestamp()-started;
 update agenda_items set title='Room change' where id=agenda;
 assert not exists(select 1 from campus_claim_push_v2('fixture',16));
 assert (select count(*)=1 from campus_notices where agenda_id=agenda);
 perform campus_finish_push_v2(job.notice_id,job.subscription_id,job.attempts,429,'retry',now()+interval '1 hour',job.endpoint);
 assert not exists(select 1 from campus_claim_push_v2('fixture',16));
 update campus_push_deliveries set next_at=now() where notice_id=job.notice_id;
 select * into strict next_job from campus_claim_push_v2('fixture',16);
 assert next_job.attempts=2;
 update campus_push_subscriptions set endpoint='https://example.invalid/renewed' where id=job.subscription_id;
 perform campus_finish_push_v2(job.notice_id,job.subscription_id,2,410,'failed',now(),job.endpoint);
 assert exists(select 1 from campus_push_subscriptions where id=job.subscription_id);
 assert campus_retry_push('fixture',job.notice_id)=0;
 assert (select count(*)=2 from campus_push_attempts where notice_id=job.notice_id);
 insert into campus_notices(event_key,channel,title,body,kind) values ('test-all','fixture','Hello','World','Custom notification');
 assert (select count(*)=2 from campus_claim_push_v2('fixture',16));
 update campus_push_deliveries set next_at=now() where status='sending';
 assert (select count(*)=2 from campus_claim_push_v2('fixture',16));
 for job in select d.*, s.endpoint from campus_push_deliveries d join campus_push_subscriptions s on d.subscription_id=s.id where d.status='sending'
 loop
 perform campus_finish_push_v2(job.notice_id,job.subscription_id,job.attempts,410,'failed',now(),job.endpoint);
 end loop;
 assert not exists(select 1 from campus_push_subscriptions where channel='fixture');
end $$;
rollback;

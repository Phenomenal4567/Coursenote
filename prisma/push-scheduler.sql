-- Optional independent scheduler for an environment using Supabase Cron, pg_net and Vault.
-- Store campus_dispatch_url (the full HTTPS /api/admin/dispatch URL) and campus_cron_secret in Vault first.
-- Run only in the database that serves this channel, once deployment is approved.
do $$
begin
 if not exists(select 1 from vault.decrypted_secrets where name='campus_dispatch_url' and decrypted_secret ~ '^https://[^/?#]+/api/admin/dispatch$')
 or not exists(select 1 from vault.decrypted_secrets where name='campus_cron_secret' and length(decrypted_secret)>=32)
 then raise exception 'Configure the dispatch URL and scheduler secret in Vault first'; end if;
end $$;
select cron.schedule('campus-push-dispatch','* * * * *',$job$
 select net.http_get(
   url:=(select decrypted_secret from vault.decrypted_secrets where name='campus_dispatch_url'),
   headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='campus_cron_secret')),
   timeout_milliseconds:=20000
 );
$job$);

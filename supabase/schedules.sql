-- Run once AFTER deploying functions and configuring Vault secrets. No credentials in source control.
-- Create Vault secrets named `tennis_legends_url` (https://PROJECT.supabase.co)
-- and `tennis_legends_job_secret` (the same strong random secret as Edge Functions JOB_SECRET).
create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

select cron.schedule('tennis-legends-windows','* * * * *', $$select public.maintain_windows();$$);
select cron.schedule('tennis-legends-sync','*/5 * * * *', $$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_url')||'/functions/v1/sync-results',
    headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_job_secret'),'Content-Type','application/json'),body:='{}'::jsonb
  ) where exists(select 1 from public.tournaments where status in ('open','live'));
$$);
select cron.schedule('tennis-legends-watchdog','*/10 * * * *', $$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_url')||'/functions/v1/freshness-watchdog',
    headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_job_secret'),'Content-Type','application/json'),body:='{}'::jsonb
  ) where exists(select 1 from public.tournaments where status='live');
$$);
select cron.schedule('tennis-legends-push','* * * * *', $$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_url')||'/functions/v1/send-push',
    headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_job_secret'),'Content-Type','application/json'),body:='{}'::jsonb
  ) where exists(select 1 from public.notification_outbox where delivered_at is null and attempts<5);
$$);
select cron.schedule('tennis-legends-crosscheck','0 7 * * *', $$
  select net.http_post(
    url:=(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_url')||'/functions/v1/daily-crosscheck',
    headers:=jsonb_build_object('Authorization','Bearer '||(select decrypted_secret from vault.decrypted_secrets where name='tennis_legends_job_secret'),'Content-Type','application/json'),body:='{}'::jsonb
  ) where exists(select 1 from public.tournaments where status='live');
$$);

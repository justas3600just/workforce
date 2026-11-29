-- Neprivaloma: kasdieniai trūkstamų dokumentų priminimai 09:00 (Europe/Vilnius ~ 07:00 UTC).
-- Reikia įjungti pg_cron (Dashboard -> Database -> Extensions). Jei pg_cron nėra, failas nieko nedaro.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'workforce-missing-documents';
    perform cron.schedule('workforce-missing-documents', '0 7 * * *',
                          'select public.notify_missing_documents()');
  end if;
end $$;

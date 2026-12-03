-- Neprivaloma: penktadienio savaitės suvestinė ~17:00 Vilniaus laiku (15:00 UTC žiemą, 18:00 vasarą).
-- Reikia įjungti pg_cron (Dashboard -> Database -> Extensions). Jei pg_cron nėra, failas nieko nedaro.
do $$
begin
  if exists (select 1 from pg_available_extensions where name = 'pg_cron') then
    create extension if not exists pg_cron;
    perform cron.unschedule(jobid) from cron.job where jobname = 'workforce-weekly-summary';
    perform cron.schedule('workforce-weekly-summary', '0 15 * * 5',
                          'select public.send_weekly_summaries()');
  end if;
end $$;

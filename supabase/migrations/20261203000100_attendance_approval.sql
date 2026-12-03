-- =====================================================================
-- WORKFORCE — lankomumo tvirtinimas, darbo laiko skaičiavimas, savaitės
-- žiniaraštis.
--
--  * Kiekvienas darbuotojo atvykimas / išvykimas (QR ar kodas) įrašomas
--    su būsena „pending“ ir iškart praneša projekto vadovui.
--  * Projekto vadovas (manager) arba administratorius patvirtina, atmeta
--    (su priežastimi) arba pataiso laiką. Savo įrašų vadovas tvirtinti
--    negali – juos tvirtina administratorius.
--  * Darbo laikas skaičiuojamas VIENOJE vietoje – work_shifts(): tą patį
--    rezultatą mato darbuotojas, vadovas ir eksportas.
--  * Ištaisyta: pamaina per vidurnaktį (atvykimas 22:00, išvykimas 02:00)
--    anksčiau išvykimą įrašydavo kaip naują atvykimą.
--
-- Failas kartojamas saugiai (idempotentiškas).
-- =====================================================================

-- ---------- Tipai ir stulpeliai ----------
do $$ begin
  create type public.approval_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;

-- Esami (seni) įrašai laikomi patvirtintais; nauji – laukia patvirtinimo.
alter table public.attendance
  add column if not exists approval_status public.approval_status not null default 'approved',
  add column if not exists approved_by uuid references auth.users (id) on delete set null,
  add column if not exists approved_at timestamptz,
  add column if not exists rejection_reason text;
alter table public.attendance alter column approval_status set default 'pending';

do $$ begin
  alter table public.attendance add constraint attendance_rejection_reason
    check (approval_status <> 'rejected' or char_length(btrim(coalesce(rejection_reason, ''))) >= 3);
exception when duplicate_object then null; end $$;
do $$ begin
  alter table public.attendance add constraint attendance_rejection_reason_len
    check (rejection_reason is null or char_length(rejection_reason) <= 300);
exception when duplicate_object then null; end $$;

create index if not exists attendance_pending on public.attendance (created_at) where approval_status = 'pending';
create index if not exists attendance_approved_by on public.attendance (approved_by);
create index if not exists attendance_workplace on public.attendance (workplace_id);

-- ---------- Rolės ----------
-- Projekto vadovas arba administratorius (aktyvus)
create or replace function public.is_manager()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('admin', 'manager') and status = 'approved'
  );
$$;
revoke all on function public.is_manager() from public, anon;
grant execute on function public.is_manager() to authenticated;

-- Laiko formatas pranešimams: 8 val. 05 min.
create or replace function public.fmt_minutes(p_min integer)
returns text language sql immutable set search_path = '' as $$
  select (coalesce(p_min, 0) / 60)::text || ' val. ' || lpad((coalesce(p_min, 0) % 60)::text, 2, '0') || ' min.';
$$;

-- Pranešimas vadovams. Jei vadovų nėra – administratoriams. Pats darbuotojas neįtraukiamas.
create or replace function public.notify_managers(p_kind text, p_title text, p_body text, p_url text, p_exclude uuid default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.profiles where role = 'manager' and status = 'approved' and id is distinct from p_exclude) then
    insert into public.notifications (user_id, kind, title, body, url)
    select id, p_kind, p_title, coalesce(p_body, ''), coalesce(p_url, '/')
    from public.profiles where role = 'manager' and status = 'approved' and id is distinct from p_exclude;
  else
    insert into public.notifications (user_id, kind, title, body, url)
    select id, p_kind, p_title, coalesce(p_body, ''), coalesce(p_url, '/')
    from public.profiles where role = 'admin' and status = 'approved' and id is distinct from p_exclude;
  end if;
end $$;
revoke all on function public.notify_managers(text, text, text, text, uuid) from public, anon, authenticated;

-- ---------- Tvirtinimo apsauga (trigeris) ----------
-- * Darbuotojo nuskaitymas visada „pending“.
-- * Vadovo / admin rankinis įrašas (source = 'admin') – iškart patvirtintas.
-- * Būseną keisti gali tik vadovas / admin; savo įrašų vadovas keisti negali.
-- * approved_by / approved_at nustato tik serveris.
create or replace function public.attendance_approval_guard()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  rec public.attendance := coalesce(new, old);
begin
  -- SQL redaktorius / serverio užduotys (be naudotojo) – leidžiama
  if uid is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  -- Vadovas negali taisyti, pridėti ar trinti SAVO lankomumo (tik administratorius)
  if rec.user_id = uid and not public.is_admin()
     and (tg_op = 'DELETE' or tg_op = 'UPDATE' or (tg_op = 'INSERT' and new.source = 'admin')) then
    raise exception 'Savo lankomumo įrašų keisti negalima' using errcode = '42501';
  end if;

  if tg_op = 'DELETE' then return old; end if;

  if tg_op = 'INSERT' then
    if new.source = 'admin' then
      new.approval_status := 'approved';
      new.approved_by := uid;
      new.approved_at := now();
    else
      new.approval_status := 'pending';
      new.approved_by := null;
      new.approved_at := null;
    end if;
    new.rejection_reason := null;
    return new;
  end if;

  -- UPDATE
  if new.approval_status is distinct from old.approval_status then
    if not public.is_manager() then
      raise exception 'Tvirtinti gali tik projekto vadovas' using errcode = '42501';
    end if;
    new.approved_by := uid;
    new.approved_at := case when new.approval_status = 'pending' then null else now() end;
  elsif new.approved_by is distinct from old.approved_by or new.approved_at is distinct from old.approved_at then
    raise exception 'Neleidžiama' using errcode = '42501';
  end if;
  if new.approval_status <> 'rejected' then new.rejection_reason := null; end if;
  return new;
end $$;
drop trigger if exists attendance_approval_guard on public.attendance;
create trigger attendance_approval_guard before insert or update or delete on public.attendance
  for each row execute function public.attendance_approval_guard();

-- Vadovo pakeitimai -> pranešimas darbuotojui (tik kai keičiamas laikas / tipas, pridedama ar trinama)
create or replace function public.on_attendance_admin_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec public.attendance;
begin
  if auth.uid() is null or not public.is_manager() then
    return coalesce(new, old);
  end if;
  rec := coalesce(new, old);
  if tg_op = 'UPDATE' then
    if new.created_at is not distinct from old.created_at and new.kind is not distinct from old.kind then
      return new; -- tik tvirtinimas – atskiras pranešimas (žr. on_attendance_approval)
    end if;
    new.edited_by := auth.uid();
    new.edited_at := now();
  end if;
  if rec.user_id <> auth.uid() then
    perform public.notify(rec.user_id, 'attendance_changed', 'Lankomumo įrašas pakeistas',
      'Vadovas ' ||
      case tg_op when 'INSERT' then 'pridėjo' when 'UPDATE' then 'pakoregavo' else 'pašalino' end ||
      ' įrašą (' || to_char(rec.created_at at time zone 'Europe/Vilnius', 'YYYY-MM-DD HH24:MI') || ').',
      '/istorija');
  end if;
  return coalesce(new, old);
end $$;

-- Nauji nuskaitymai -> vadovui; atmetimas -> darbuotojui
create or replace function public.on_attendance_approval()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  who text;
  wp text;
  what text := case new.kind when 'check_in' then 'Atvykimas' else 'Išvykimas' end;
begin
  if tg_op = 'INSERT' and new.approval_status = 'pending' then
    select coalesce(nullif(full_name, ''), email) into who from public.profiles where id = new.user_id;
    select name into wp from public.workplaces where id = new.workplace_id;
    perform public.notify_managers('attendance_pending', what || ' laukia patvirtinimo',
      who || ' · ' || to_char(new.created_at at time zone 'Europe/Vilnius', 'HH24:MI') || ' · ' || coalesce(wp, ''),
      '/admin/tvirtinti', new.user_id);
  elsif tg_op = 'UPDATE' and new.approval_status = 'rejected' and old.approval_status is distinct from 'rejected' then
    perform public.notify(new.user_id, 'attendance_rejected', 'Lankomumo įrašas atmestas',
      what || ' ' || to_char(new.created_at at time zone 'Europe/Vilnius', 'YYYY-MM-DD HH24:MI') ||
      ': ' || coalesce(new.rejection_reason, '') || '. Jei tai klaida, kreipkitės į vadovą.', '/istorija');
  end if;
  return new;
end $$;
drop trigger if exists on_attendance_approval on public.attendance;
create trigger on_attendance_approval after insert or update of approval_status on public.attendance
  for each row execute function public.on_attendance_approval();

-- ---------- Registracija (pataisyta: pamainos per vidurnaktį) ----------
create or replace function public.register_attendance(
  p_code text,
  p_lat double precision default null,
  p_lng double precision default null,
  p_accuracy double precision default null
) returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  uid uuid := auth.uid();
  st public.account_status;
  code text;
  wp public.workplaces;
  last_rec public.attendance;
  new_kind public.attendance_kind;
  src text;
  dist double precision;
  ins public.attendance;
  worked int;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;
  select status into st from public.profiles where id = uid;
  if st is distinct from 'approved' then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  code := btrim(coalesce(p_code, ''));
  code := regexp_replace(code, '^.*/q/', '');
  code := regexp_replace(code, '[?#].*$', '');
  if char_length(code) < 6 or char_length(code) > 128 then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;

  select * into wp from public.workplaces
   where active and (qr_token = code or short_code = upper(replace(code, '-', '')));
  if not found then
    return jsonb_build_object('ok', false, 'error', 'invalid_code');
  end if;
  src := case when wp.qr_token = code then 'qr' else 'code' end;

  if wp.radius_m is not null and wp.latitude is not null and wp.longitude is not null then
    if p_lat is null or p_lng is null then
      return jsonb_build_object('ok', false, 'error', 'location_required', 'workplace', wp.name);
    end if;
    dist := 2 * 6371000 * asin(sqrt(
      power(sin(radians(p_lat - wp.latitude) / 2), 2) +
      cos(radians(wp.latitude)) * cos(radians(p_lat)) * power(sin(radians(p_lng - wp.longitude) / 2), 2)));
    if dist > wp.radius_m + least(coalesce(p_accuracy, 0), 100) then
      return jsonb_build_object('ok', false, 'error', 'outside_area', 'workplace', wp.name,
                                'distance_m', round(dist));
    end if;
  end if;

  -- Paskutinis galiojantis (neatmestas) įrašas per 16 val. – ne tik „šiandien“,
  -- kad pamaina per vidurnaktį būtų uždaryta teisingai.
  select * into last_rec from public.attendance
   where user_id = uid and approval_status <> 'rejected' and created_at >= now() - interval '16 hours'
   order by created_at desc limit 1;

  if found and last_rec.workplace_id = wp.id and last_rec.created_at > now() - interval '2 minutes' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', last_rec.id,
      'kind', last_rec.kind, 'created_at', last_rec.created_at, 'workplace', wp.name,
      'approval_status', last_rec.approval_status);
  end if;

  new_kind := case when found and last_rec.kind = 'check_in' then 'check_out' else 'check_in' end;

  insert into public.attendance (user_id, workplace_id, kind, source, latitude, longitude, accuracy_m)
  values (uid, wp.id, new_kind, src, p_lat, p_lng, p_accuracy)
  returning * into ins;

  if new_kind = 'check_out' then
    worked := floor(extract(epoch from (ins.created_at - last_rec.created_at)) / 60);
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false, 'id', ins.id, 'kind', ins.kind,
    'created_at', ins.created_at, 'workplace', wp.name, 'worked_minutes', worked,
    'approval_status', ins.approval_status);
end $$;
revoke all on function public.register_attendance(text, double precision, double precision, double precision) from public, anon;
grant execute on function public.register_attendance(text, double precision, double precision, double precision) to authenticated;

-- ---------- Darbo laikas: vienintelis skaičiavimo šaltinis ----------
-- Pamainos (atvykimas + po jo einantis išvykimas) pagal Vilniaus darbo dieną (atvykimo diena).
-- status: approved (abu patvirtinti), pending (bent vienas laukia), open (vyksta dabar),
--         unclosed (pamirštas išvykimas). Atmesti įrašai neskaičiuojami.
-- SECURITY INVOKER: taikomos RLS taisyklės (darbuotojas mato tik save).
create or replace function public.work_shifts(p_from date, p_to date, p_user uuid default null)
returns table (
  user_id uuid, work_date date,
  check_in_id uuid, check_in_at timestamptz, check_in_status public.approval_status,
  check_out_id uuid, check_out_at timestamptz, check_out_status public.approval_status,
  workplace_id uuid, minutes integer, status text
) language sql stable security invoker set search_path = '' as $$
  with ev as (
    select a.id, a.user_id, a.kind, a.created_at, a.approval_status, a.workplace_id,
           lead(a.id) over w as n_id, lead(a.kind) over w as n_kind,
           lead(a.created_at) over w as n_at, lead(a.approval_status) over w as n_status
    from public.attendance a
    where a.approval_status <> 'rejected'
      and a.created_at >= ((p_from - 1)::timestamp at time zone 'Europe/Vilnius')
      and a.created_at <  ((p_to + 2)::timestamp at time zone 'Europe/Vilnius')
      and (p_user is null or a.user_id = p_user)
    window w as (partition by a.user_id order by a.created_at)
  ), paired as (
    select e.*,
           (e.n_kind = 'check_out' and e.n_at - e.created_at <= interval '24 hours') as closed
    from ev e
    where e.kind = 'check_in'
  )
  select p.user_id,
         (p.created_at at time zone 'Europe/Vilnius')::date,
         p.id, p.created_at, p.approval_status,
         case when p.closed then p.n_id end,
         case when p.closed then p.n_at end,
         case when p.closed then p.n_status end,
         p.workplace_id,
         case when p.closed then floor(extract(epoch from (p.n_at - p.created_at)) / 60)::integer end,
         case
           when not p.closed and p.created_at > now() - interval '16 hours' then 'open'
           when not p.closed then 'unclosed'
           when p.approval_status = 'approved' and p.n_status = 'approved' then 'approved'
           else 'pending'
         end
  from paired p
  where (p.created_at at time zone 'Europe/Vilnius')::date between p_from and p_to
  order by p.user_id, p.created_at;
$$;
revoke all on function public.work_shifts(date, date, uuid) from public, anon;
grant execute on function public.work_shifts(date, date, uuid) to authenticated;

-- Savaitės žiniaraštis vadovui: visi aktyvūs darbuotojai × 7 dienos
create or replace function public.week_timesheet(p_week_start date)
returns jsonb language plpgsql stable security invoker set search_path = '' as $$
declare
  result jsonb;
begin
  if not public.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  if p_week_start is null or extract(isodow from p_week_start) <> 1 then
    raise exception 'Savaitė turi prasidėti pirmadienį' using errcode = '22023';
  end if;

  with s as (
    select * from public.work_shifts(p_week_start, p_week_start + 6)
  ), per_day as (
    select s.user_id, s.work_date,
           coalesce(sum(s.minutes) filter (where s.status = 'approved'), 0)::int as approved,
           coalesce(sum(s.minutes) filter (where s.status = 'pending'), 0)::int as pending,
           bool_or(s.status = 'open') as open,
           bool_or(s.status = 'unclosed') as unclosed,
           to_char(min(s.check_in_at) at time zone 'Europe/Vilnius', 'HH24:MI') as first_in,
           to_char(max(s.check_out_at) at time zone 'Europe/Vilnius', 'HH24:MI') as last_out
    from s group by s.user_id, s.work_date
  ), emp as (
    select p.id, p.full_name, p.email, p.job_title, p.role
    from public.profiles p
    where p.status = 'approved'
      and (p.role <> 'admin' or exists (select 1 from per_day d where d.user_id = p.id))
  )
  select jsonb_build_object(
    'week_start', p_week_start,
    'pending_records', (select count(*) from public.attendance a
                         where a.approval_status = 'pending'
                           and (a.created_at at time zone 'Europe/Vilnius')::date between p_week_start and p_week_start + 6),
    'employees', coalesce(jsonb_agg(jsonb_build_object(
      'user_id', e.id, 'full_name', e.full_name, 'email', e.email, 'job_title', e.job_title, 'role', e.role,
      'days', coalesce((select jsonb_object_agg(d.work_date::text, jsonb_build_object(
                  'approved', d.approved, 'pending', d.pending, 'open', d.open, 'unclosed', d.unclosed,
                  'first_in', d.first_in, 'last_out', d.last_out))
                from per_day d where d.user_id = e.id), '{}'::jsonb),
      'approved', coalesce((select sum(d.approved) from per_day d where d.user_id = e.id), 0),
      'pending', coalesce((select sum(d.pending) from per_day d where d.user_id = e.id), 0)
    ) order by lower(coalesce(nullif(e.full_name, ''), e.email))), '[]'::jsonb)
  ) into result
  from emp e;
  return result;
end $$;
revoke all on function public.week_timesheet(date) from public, anon;
grant execute on function public.week_timesheet(date) to authenticated;

-- ---------- Tvirtinimas (vienu paspaudimu, ir keli iškart) ----------
create or replace function public.approve_attendance(p_ids uuid[])
returns integer language plpgsql security invoker set search_path = '' as $$
declare
  n integer;
begin
  if not public.is_manager() then raise exception 'Tvirtinti gali tik projekto vadovas' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return 0; end if;
  if cardinality(p_ids) > 500 then raise exception 'Per daug įrašų vienu kartu' using errcode = '22023'; end if;
  update public.attendance
     set approval_status = 'approved'
   where id = any (p_ids)
     and approval_status = 'pending'
     and (user_id <> auth.uid() or public.is_admin());
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function public.approve_attendance(uuid[]) from public, anon;
grant execute on function public.approve_attendance(uuid[]) to authenticated;

create or replace function public.reject_attendance(p_id uuid, p_reason text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  if not public.is_manager() then raise exception 'Atmesti gali tik projekto vadovas' using errcode = '42501'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 3 then
    raise exception 'Nurodykite priežastį' using errcode = '22023';
  end if;
  update public.attendance
     set approval_status = 'rejected', rejection_reason = left(btrim(p_reason), 300)
   where id = p_id and approval_status <> 'rejected';
  if not found then raise exception 'Įrašas nerastas' using errcode = '22023'; end if;
end $$;
revoke all on function public.reject_attendance(uuid, text) from public, anon;
grant execute on function public.reject_attendance(uuid, text) to authenticated;

-- ---------- Suvestinė (vadovui ir administratoriui) ----------
create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  day_start timestamptz := (date_trunc('day', now() at time zone 'Europe/Vilnius')) at time zone 'Europe/Vilnius';
begin
  if not public.is_manager() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'pending_accounts', (select count(*) from public.profiles where status = 'pending'),
    'pending_documents', (select count(*) from public.documents where status = 'pending'),
    'pending_attendance', (select count(*) from public.attendance where approval_status = 'pending'),
    'employees', (select count(*) from public.profiles where status = 'approved' and role <> 'admin'),
    'checkins_today', (select count(distinct user_id) from public.attendance
                        where created_at >= day_start and kind = 'check_in' and approval_status <> 'rejected'),
    'on_site', (select count(*) from (
        select distinct on (user_id) kind from public.attendance
        where created_at >= now() - interval '16 hours' and approval_status <> 'rejected'
        order by user_id, created_at desc) t
      where t.kind = 'check_in')
  );
end $$;

-- Trūkstamų dokumentų priminimai – ir projekto vadovams
create or replace function public.notify_missing_documents()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  n integer := 0;
  r record;
begin
  for r in
    select p.id, string_agg(dt.name, ', ' order by dt.sort_order) as missing
    from public.profiles p
    cross join public.document_types dt
    where p.status in ('approved', 'pending') and p.role in ('employee', 'manager') and dt.required
      and not exists (select 1 from public.documents d
                      where d.user_id = p.id and d.doc_type_id = dt.id and d.status in ('pending', 'approved'))
    group by p.id
  loop
    if not exists (select 1 from public.notifications
                   where user_id = r.id and kind = 'documents_missing'
                     and created_at > now() - interval '6 days') then
      perform public.notify(r.id, 'documents_missing', 'Trūksta dokumentų',
        'Įkelkite: ' || r.missing, '/dokumentai');
      n := n + 1;
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.notify_missing_documents() from public, anon, authenticated;

-- ---------- Penktadienio savaitės suvestinė (kviečiama pg_cron) ----------
create or replace function public.send_weekly_summaries(p_week_start date default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  ws date := coalesce(p_week_start,
    (date_trunc('week', now() at time zone 'Europe/Vilnius'))::date);
  n integer := 0;
  r record;
  total_min integer := 0;
  pending_cnt integer;
  people integer := 0;
begin
  for r in
    select s.user_id,
           coalesce(sum(s.minutes) filter (where s.status in ('approved', 'pending')), 0)::int as total,
           coalesce(sum(s.minutes) filter (where s.status = 'approved'), 0)::int as approved,
           count(distinct s.work_date) filter (where s.minutes > 0) as days
    from public.work_shifts(ws, ws + 6) s
    join public.profiles p on p.id = s.user_id and p.status = 'approved'
    group by s.user_id
  loop
    perform public.notify(r.user_id, 'week_summary', 'Savaitės suvestinė',
      'Išdirbta ' || public.fmt_minutes(r.total) || ' per ' || r.days || ' d.' ||
      case when r.approved < r.total then ' Patvirtinta: ' || public.fmt_minutes(r.approved) || '.' else ' Viskas patvirtinta.' end,
      '/istorija');
    n := n + 1;
    total_min := total_min + r.total;
    people := people + 1;
  end loop;

  select count(*) into pending_cnt from public.attendance
   where approval_status = 'pending'
     and (created_at at time zone 'Europe/Vilnius')::date between ws and ws + 6;
  if people > 0 then
    perform public.notify_managers('week_report', 'Savaitės žiniaraštis paruoštas',
      people || ' darbuotojai, iš viso ' || public.fmt_minutes(total_min) || '.' ||
      case when pending_cnt > 0 then ' Laukia patvirtinimo: ' || pending_cnt || ' įrašai.' else '' end,
      '/admin/savaite');
  end if;
  return n;
end $$;
revoke all on function public.send_weekly_summaries(date) from public, anon, authenticated;

-- ---------- RLS: projekto vadovas ----------
drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_manager());

drop policy if exists attendance_select on public.attendance;
create policy attendance_select on public.attendance for select to authenticated
  using (user_id = auth.uid() or public.is_manager());
drop policy if exists attendance_admin_insert on public.attendance;
create policy attendance_admin_insert on public.attendance for insert to authenticated
  with check (public.is_manager());
drop policy if exists attendance_admin_update on public.attendance;
create policy attendance_admin_update on public.attendance for update to authenticated
  using (public.is_manager()) with check (public.is_manager());
drop policy if exists attendance_admin_delete on public.attendance;
create policy attendance_admin_delete on public.attendance for delete to authenticated
  using (public.is_admin());

-- Klientas negali tiesiogiai nustatyti, kas ir kada patvirtino (tai daro trigeris)
revoke update on public.attendance from authenticated;
grant update (kind, created_at, workplace_id, note, approval_status, rejection_reason) on public.attendance to authenticated;

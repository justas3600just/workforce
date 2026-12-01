-- =====================================================================
-- WORKFORCE — pradinė duomenų bazės schema (Supabase / Postgres 15+)
-- Saugumas: visos lentelės su RLS. Lankomumas registruojamas TIK per
-- serverio funkciją register_attendance() (serverio laikas, QR tikrinimas).
-- =====================================================================

-- ---------- Tipai ----------
do $$ begin
  create type public.user_role as enum ('employee', 'admin');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.account_status as enum ('pending', 'approved', 'rejected', 'disabled');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.doc_status as enum ('pending', 'approved', 'rejected');
exception when duplicate_object then null; end $$;
do $$ begin
  create type public.attendance_kind as enum ('check_in', 'check_out');
exception when duplicate_object then null; end $$;

-- ---------- Lentelės ----------
create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text not null default '',
  phone       text,
  job_title   text,
  role        public.user_role not null default 'employee',
  status      public.account_status not null default 'pending',
  approved_at timestamptz,
  approved_by uuid references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint full_name_len check (char_length(full_name) <= 120),
  constraint phone_len check (phone is null or char_length(phone) <= 30)
);

create table if not exists public.workplaces (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (char_length(name) between 1 and 120),
  address     text,
  qr_token    text not null unique,
  short_code  text not null unique,
  latitude    double precision,
  longitude   double precision,
  radius_m    integer check (radius_m is null or radius_m between 20 and 5000),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.attendance (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references public.profiles (id) on delete cascade,
  workplace_id uuid not null references public.workplaces (id) on delete restrict,
  kind         public.attendance_kind not null,
  created_at   timestamptz not null default now(),
  source       text not null default 'qr' check (source in ('qr', 'code', 'admin')),
  latitude     double precision,
  longitude    double precision,
  accuracy_m   double precision,
  note         text,
  edited_by    uuid references auth.users (id) on delete set null,
  edited_at    timestamptz
);
create index if not exists attendance_user_time on public.attendance (user_id, created_at desc);
create index if not exists attendance_time on public.attendance (created_at desc);

create table if not exists public.document_types (
  id          smallint generated always as identity primary key,
  name        text not null unique,
  description text,
  required    boolean not null default false,
  sort_order  smallint not null default 100
);

create table if not exists public.documents (
  id               uuid primary key default gen_random_uuid(),
  user_id          uuid not null references public.profiles (id) on delete cascade,
  doc_type_id      smallint not null references public.document_types (id),
  file_path        text not null unique,
  file_name        text not null,
  mime_type        text not null,
  size_bytes       integer not null check (size_bytes > 0 and size_bytes <= 10485760),
  status           public.doc_status not null default 'pending',
  rejection_reason text,
  reviewed_by      uuid references auth.users (id) on delete set null,
  reviewed_at      timestamptz,
  created_at       timestamptz not null default now()
);
create index if not exists documents_user on public.documents (user_id, created_at desc);
create index if not exists documents_status on public.documents (status);

create table if not exists public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  kind       text not null,
  title      text not null,
  body       text not null default '',
  url        text not null default '/',
  read_at    timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user on public.notifications (user_id, created_at desc);

create table if not exists public.push_subscriptions (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  endpoint   text not null unique,
  p256dh     text not null,
  auth       text not null,
  user_agent text,
  created_at timestamptz not null default now()
);

-- ---------- Pagalbinės funkcijos ----------
create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and status = 'approved'
  );
$$;

create or replace function public.my_status()
returns public.account_status language sql stable security definer set search_path = '' as $$
  select status from public.profiles where id = auth.uid();
$$;

-- Atsitiktinis žetonas (64 hex simboliai) be pgcrypto
create or replace function public.random_token()
returns text language sql volatile set search_path = '' as $$
  select replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
$$;

-- 8 simbolių kodas rankiniam įvedimui (be painių simbolių 0/O/1/I)
create or replace function public.random_short_code()
returns text language plpgsql volatile set search_path = '' as $$
declare
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; -- 32 simboliai
  b bytea := uuid_send(gen_random_uuid());
  idx int[] := array[0, 1, 2, 3, 4, 5, 9, 10]; -- praleidžiami versijos/varianto baitai
  result text := '';
  i int;
begin
  foreach i in array idx loop
    result := result || substr(alphabet, (get_byte(b, i) % 32) + 1, 1);
  end loop;
  return result;
end $$;

create or replace function public.workplaces_defaults()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.qr_token is null or new.qr_token = '' then new.qr_token := public.random_token(); end if;
  if new.short_code is null or new.short_code = '' then new.short_code := public.random_short_code(); end if;
  return new;
end $$;
drop trigger if exists workplaces_defaults on public.workplaces;
create trigger workplaces_defaults before insert on public.workplaces
  for each row execute function public.workplaces_defaults();

-- Naujas vartotojas -> profilis (laukiantis patvirtinimo)
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, email, full_name, phone)
  values (
    new.id,
    coalesce(new.email, ''),
    left(coalesce(new.raw_user_meta_data ->> 'full_name', ''), 120),
    left(nullif(new.raw_user_meta_data ->> 'phone', ''), 30)
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Darbuotojas negali pats keisti savo rolės, būsenos ar el. pašto
create or replace function public.protect_profile()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or public.is_admin() then
    if new.status = 'approved' and old.status is distinct from 'approved' then
      new.approved_at := now();
      new.approved_by := auth.uid();
    end if;
    return new;
  end if;
  if new.role is distinct from old.role
     or new.status is distinct from old.status
     or new.email is distinct from old.email
     or new.approved_at is distinct from old.approved_at
     or new.approved_by is distinct from old.approved_by then
    raise exception 'Neleidžiama keisti šių laukų' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists protect_profile on public.profiles;
create trigger protect_profile before update on public.profiles
  for each row execute function public.protect_profile();

-- ---------- Pranešimai (įrašai, kuriuos send-push funkcija išsiunčia) ----------
create or replace function public.notify(p_user uuid, p_kind text, p_title text, p_body text, p_url text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, body, url)
  values (p_user, p_kind, p_title, coalesce(p_body, ''), coalesce(p_url, '/'));
$$;
revoke all on function public.notify(uuid, text, text, text, text) from public;

create or replace function public.notify_admins(p_kind text, p_title text, p_body text, p_url text)
returns void language sql security definer set search_path = '' as $$
  insert into public.notifications (user_id, kind, title, body, url)
  select id, p_kind, p_title, coalesce(p_body, ''), coalesce(p_url, '/')
  from public.profiles where role = 'admin' and status = 'approved';
$$;
revoke all on function public.notify_admins(text, text, text, text) from public;

create or replace function public.on_profile_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    perform public.notify_admins('account_new', 'Nauja paskyra laukia patvirtinimo',
      coalesce(nullif(new.full_name, ''), new.email), '/admin/darbuotojai');
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.notify(new.id, 'account_approved', 'Paskyra patvirtinta',
        'Jūsų paskyra patvirtinta. Galite registruoti darbo laiką.', '/');
    elsif new.status = 'rejected' then
      perform public.notify(new.id, 'account_rejected', 'Paskyra nepatvirtinta',
        'Jūsų paskyros registracija atmesta. Susisiekite su administratoriumi.', '/profilis');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists on_profile_change on public.profiles;
create trigger on_profile_change after insert or update of status on public.profiles
  for each row execute function public.on_profile_change();

create or replace function public.on_document_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  type_name text;
  who text;
begin
  select name into type_name from public.document_types where id = new.doc_type_id;
  if tg_op = 'INSERT' then
    select coalesce(nullif(full_name, ''), email) into who from public.profiles where id = new.user_id;
    perform public.notify_admins('document_new', 'Naujas dokumentas peržiūrai',
      who || ': ' || type_name, '/admin/dokumentai');
  elsif new.status is distinct from old.status then
    if new.status = 'approved' then
      perform public.notify(new.user_id, 'document_approved', 'Dokumentas patvirtintas',
        type_name || ' patvirtintas.', '/dokumentai');
    elsif new.status = 'rejected' then
      perform public.notify(new.user_id, 'document_rejected', 'Dokumentas atmestas',
        type_name || coalesce(': ' || nullif(new.rejection_reason, ''), '') ||
        '. Įkelkite naują dokumentą.', '/dokumentai');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists on_document_change on public.documents;
create trigger on_document_change after insert or update of status on public.documents
  for each row execute function public.on_document_change();

-- Darbuotojas negali pats keisti dokumento būsenos
create or replace function public.protect_document()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    raise exception 'Neleidžiama' using errcode = '42501';
  end if;
  if new.status is distinct from old.status then
    new.reviewed_at := now();
    new.reviewed_by := auth.uid();
    if new.status <> 'rejected' then new.rejection_reason := null; end if;
  end if;
  return new;
end $$;
drop trigger if exists protect_document on public.documents;
create trigger protect_document before update on public.documents
  for each row execute function public.protect_document();

-- Administratoriaus lankomumo pakeitimai -> pranešimas darbuotojui
create or replace function public.on_attendance_admin_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  rec public.attendance;
begin
  if auth.uid() is null or not public.is_admin() then
    return coalesce(new, old);
  end if;
  rec := coalesce(new, old);
  if tg_op = 'UPDATE' then
    new.edited_by := auth.uid();
    new.edited_at := now();
  end if;
  if rec.user_id <> auth.uid() then
    perform public.notify(rec.user_id, 'attendance_changed', 'Lankomumo įrašas pakeistas',
      'Administratorius ' ||
      case tg_op when 'INSERT' then 'pridėjo' when 'UPDATE' then 'pakoregavo' else 'pašalino' end ||
      ' įrašą (' || to_char(rec.created_at at time zone 'Europe/Vilnius', 'YYYY-MM-DD HH24:MI') || ').',
      '/istorija');
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists on_attendance_admin_change on public.attendance;
create trigger on_attendance_admin_change before insert or update or delete on public.attendance
  for each row execute function public.on_attendance_admin_change();

-- ---------- Lankomumo registracija (vienintelis būdas darbuotojui) ----------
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
  day_start timestamptz := (date_trunc('day', now() at time zone 'Europe/Vilnius')) at time zone 'Europe/Vilnius';
  worked int;
begin
  if uid is null then
    return jsonb_build_object('ok', false, 'error', 'not_authenticated');
  end if;
  select status into st from public.profiles where id = uid;
  if st is distinct from 'approved' then
    return jsonb_build_object('ok', false, 'error', 'not_approved');
  end if;

  -- QR gali būti URL (https://.../q/<žetonas>) arba žetonas/trumpasis kodas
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

  -- Neprivaloma geozona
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

  -- Apsauga nuo dvigubo nuskaitymo (2 min.)
  select * into last_rec from public.attendance
   where user_id = uid and created_at >= day_start
   order by created_at desc limit 1;
  if found and last_rec.workplace_id = wp.id and last_rec.created_at > now() - interval '2 minutes' then
    return jsonb_build_object('ok', true, 'duplicate', true, 'id', last_rec.id,
      'kind', last_rec.kind, 'created_at', last_rec.created_at, 'workplace', wp.name);
  end if;

  new_kind := case when found and last_rec.kind = 'check_in' then 'check_out' else 'check_in' end;

  insert into public.attendance (user_id, workplace_id, kind, source, latitude, longitude, accuracy_m)
  values (uid, wp.id, new_kind, src, p_lat, p_lng, p_accuracy)
  returning * into ins;

  if new_kind = 'check_out' then
    worked := floor(extract(epoch from (ins.created_at - last_rec.created_at)) / 60);
  end if;

  return jsonb_build_object('ok', true, 'duplicate', false, 'id', ins.id, 'kind', ins.kind,
    'created_at', ins.created_at, 'workplace', wp.name, 'worked_minutes', worked);
end $$;
revoke all on function public.register_attendance(text, double precision, double precision, double precision) from public, anon;
grant execute on function public.register_attendance(text, double precision, double precision, double precision) to authenticated;

-- Push prenumeratos išsaugojimas (tas pats įrenginys gali pereiti kitam vartotojui)
create or replace function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_user_agent text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated' using errcode = '42501'; end if;
  if p_endpoint !~ '^https://' or char_length(p_endpoint) > 1000 then
    raise exception 'invalid_endpoint' using errcode = '22023';
  end if;
  delete from public.push_subscriptions where endpoint = p_endpoint;
  insert into public.push_subscriptions (user_id, endpoint, p256dh, auth, user_agent)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, left(p_user_agent, 300));
end $$;
revoke all on function public.save_push_subscription(text, text, text, text) from public, anon;
grant execute on function public.save_push_subscription(text, text, text, text) to authenticated;

-- Administratoriaus suvestinė
create or replace function public.admin_dashboard()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  day_start timestamptz := (date_trunc('day', now() at time zone 'Europe/Vilnius')) at time zone 'Europe/Vilnius';
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  return jsonb_build_object(
    'pending_accounts', (select count(*) from public.profiles where status = 'pending'),
    'pending_documents', (select count(*) from public.documents where status = 'pending'),
    'employees', (select count(*) from public.profiles where status = 'approved'),
    'checkins_today', (select count(distinct user_id) from public.attendance
                        where created_at >= day_start and kind = 'check_in'),
    'on_site', (select count(*) from (
        select distinct on (user_id) kind from public.attendance
        where created_at >= day_start order by user_id, created_at desc) t
      where t.kind = 'check_in')
  );
end $$;
revoke all on function public.admin_dashboard() from public, anon;
grant execute on function public.admin_dashboard() to authenticated;

-- QR kodo pakeitimas (seni atspausdinti / nufotografuoti kodai nebegalioja)
create or replace function public.rotate_workplace_qr(p_id uuid)
returns public.workplaces language plpgsql security definer set search_path = '' as $$
declare
  wp public.workplaces;
begin
  if not public.is_admin() then raise exception 'forbidden' using errcode = '42501'; end if;
  update public.workplaces
     set qr_token = public.random_token(), short_code = public.random_short_code()
   where id = p_id
  returning * into wp;
  return wp;
end $$;
revoke all on function public.rotate_workplace_qr(uuid) from public, anon;
grant execute on function public.rotate_workplace_qr(uuid) to authenticated;

-- Trūkstamų privalomų dokumentų priminimai (kviečiama kas dieną per pg_cron / Edge Function)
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
    where p.status in ('approved', 'pending') and p.role = 'employee' and dt.required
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

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.workplaces enable row level security;
alter table public.attendance enable row level security;
alter table public.document_types enable row level security;
alter table public.documents enable row level security;
alter table public.notifications enable row level security;
alter table public.push_subscriptions enable row level security;

-- anon neturi prieigos prie jokių duomenų
revoke all on all tables in schema public from anon;

drop policy if exists profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
drop policy if exists profiles_update on public.profiles;
create policy profiles_update on public.profiles for update to authenticated
  using (id = auth.uid() or public.is_admin()) with check (id = auth.uid() or public.is_admin());

drop policy if exists workplaces_select on public.workplaces;
create policy workplaces_select on public.workplaces for select to authenticated
  using (public.is_admin());
drop policy if exists workplaces_admin on public.workplaces;
create policy workplaces_admin on public.workplaces for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- Darbuotojams rodomas tik objekto pavadinimas (be QR žetono)
create or replace view public.workplace_names with (security_invoker = false) as
  select id, name from public.workplaces;
revoke all on public.workplace_names from anon;
grant select on public.workplace_names to authenticated;

drop policy if exists attendance_select on public.attendance;
create policy attendance_select on public.attendance for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists attendance_admin_insert on public.attendance;
create policy attendance_admin_insert on public.attendance for insert to authenticated
  with check (public.is_admin());
drop policy if exists attendance_admin_update on public.attendance;
create policy attendance_admin_update on public.attendance for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists attendance_admin_delete on public.attendance;
create policy attendance_admin_delete on public.attendance for delete to authenticated
  using (public.is_admin());

drop policy if exists document_types_select on public.document_types;
create policy document_types_select on public.document_types for select to authenticated using (true);
drop policy if exists document_types_admin on public.document_types;
create policy document_types_admin on public.document_types for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

drop policy if exists documents_select on public.documents;
create policy documents_select on public.documents for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
drop policy if exists documents_insert on public.documents;
create policy documents_insert on public.documents for insert to authenticated
  with check (
    user_id = auth.uid()
    and status = 'pending'
    and public.my_status() in ('pending', 'approved')
    and file_path like auth.uid()::text || '/%'
  );
drop policy if exists documents_update on public.documents;
create policy documents_update on public.documents for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists documents_delete on public.documents;
create policy documents_delete on public.documents for delete to authenticated
  using ((user_id = auth.uid() and status = 'pending') or public.is_admin());

drop policy if exists notifications_select on public.notifications;
create policy notifications_select on public.notifications for select to authenticated
  using (user_id = auth.uid());
drop policy if exists notifications_update on public.notifications;
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

drop policy if exists push_select on public.push_subscriptions;
create policy push_select on public.push_subscriptions for select to authenticated
  using (user_id = auth.uid());
drop policy if exists push_delete on public.push_subscriptions;
create policy push_delete on public.push_subscriptions for delete to authenticated
  using (user_id = auth.uid());

-- Stulpelių lygio teisės
grant select, update on public.profiles to authenticated;
grant select, insert, update, delete on public.workplaces to authenticated;
grant select, insert, update, delete on public.attendance to authenticated;
grant select, insert, update, delete on public.document_types to authenticated;
grant select, insert, update, delete on public.documents to authenticated;
grant select on public.notifications to authenticated;
revoke update on public.notifications from authenticated;
grant update (read_at) on public.notifications to authenticated;
grant select, delete on public.push_subscriptions to authenticated;

-- ---------- Privati dokumentų saugykla ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760,
        array['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'])
on conflict (id) do update set public = false,
  file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists documents_obj_insert on storage.objects;
create policy documents_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents' and (storage.foldername(name))[1] = auth.uid()::text
              and public.my_status() in ('pending', 'approved'));
drop policy if exists documents_obj_select on storage.objects;
create policy documents_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
drop policy if exists documents_obj_delete on storage.objects;
create policy documents_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------- Pradiniai duomenys ----------
insert into public.document_types (name, description, required, sort_order) values
  ('Asmens tapatybės dokumentas', 'Pasas arba asmens tapatybės kortelė', true, 10),
  ('Darbo sutartis', 'Pasirašyta darbo sutartis', true, 20),
  ('Sveikatos pažyma', 'Galiojanti sveikatos patikrinimo pažyma', true, 30),
  ('Darbų saugos instruktažas', 'Instruktažo registracijos lapas arba pažymėjimas', false, 40),
  ('Kvalifikacijos pažymėjimas', 'Profesinės kvalifikacijos dokumentai', false, 50),
  ('Kitas dokumentas', null, false, 90)
on conflict (name) do nothing;

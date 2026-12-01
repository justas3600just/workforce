\set ON_ERROR_STOP 1
-- Paruošimas (kaip service role / SQL editorius)
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000a','admin@wf.lt','{"full_name":"Admin Adminas"}');
update public.profiles set role='admin', status='approved' where email='admin@wf.lt';
insert into auth.users (id, email, raw_user_meta_data) values
 ('00000000-0000-0000-0000-00000000000e','jonas@wf.lt','{"full_name":"Jonas Jonaitis","phone":"+37060000000"}'),
 ('00000000-0000-0000-0000-00000000000f','ona@wf.lt','{"full_name":"Ona Onaitė"}');
update public.profiles set role='admin', status='approved' where email='admin@wf.lt';
insert into public.workplaces (name, latitude, longitude, radius_m) values ('Statybvietė Vilnius', 54.6872, 25.2797, 200);
insert into public.workplaces (name) values ('Sandėlis Kaunas');

create or replace function t_assert(cond boolean, msg text) returns void language plpgsql as $$
begin if not coalesce(cond,false) then raise exception 'FAIL: %', msg; end if; raise notice 'PASS: %', msg; end $$;
grant execute on function t_assert(boolean,text) to authenticated;

-- 1. Profiliai sukurti automatiškai, laukia patvirtinimo
select t_assert((select status from profiles where email='jonas@wf.lt')='pending', 'naujas profilis = pending');
select t_assert((select count(*) from notifications n join profiles p on p.id=n.user_id where p.role='admin' and kind='account_new')=2, 'adminui pranešta apie 2 naujas paskyras');

-- 2. Darbuotojas: negali pasitvirtinti pats
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$ begin
  begin update profiles set status='approved' where id=auth.uid(); raise exception 'FAIL: self-approve leido';
  exception when insufficient_privilege then raise notice 'PASS: savęs patvirtinimas blokuotas'; end;
  begin update profiles set role='admin' where id=auth.uid(); raise exception 'FAIL: self-admin leido';
  exception when insufficient_privilege then raise notice 'PASS: savęs pakėlimas į adminą blokuotas'; end;
end $$;
update profiles set phone='+37061111111' where id=auth.uid();
select t_assert((select phone from profiles where id=auth.uid())='+37061111111', 'darbuotojas gali keisti telefoną');
select t_assert((select count(*) from profiles)=1, 'darbuotojas mato tik savo profilį');
select t_assert((select count(*) from workplaces)=0, 'darbuotojas nemato QR žetonų');
select t_assert((select count(*) from workplace_names)=2, 'darbuotojas mato objektų pavadinimus');
select t_assert((register_attendance('ABCDEFGH')->>'error')='not_approved', 'nepatvirtintas negali registruotis');
commit;

-- 3. Adminas patvirtina
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update profiles set status='approved' where email in ('jonas@wf.lt','ona@wf.lt');
select t_assert((select count(*) from profiles)=3, 'adminas mato visus profilius');
commit;
select t_assert((select approved_by from profiles where email='jonas@wf.lt')='00000000-0000-0000-0000-00000000000a', 'approved_by užpildytas');
select t_assert(exists(select 1 from notifications n join profiles p on p.id=n.user_id where p.email='jonas@wf.lt' and kind='account_approved'), 'darbuotojui pranešta apie patvirtinimą');

-- 4. Lankomumas
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$ begin
  begin insert into attendance (user_id, workplace_id, kind) select auth.uid(), id, 'check_in' from workplace_names limit 1;
    raise exception 'FAIL: tiesioginis insert leido';
  exception when insufficient_privilege then raise notice 'PASS: tiesioginis lankomumo įrašymas blokuotas'; end;
end $$;
select t_assert((register_attendance('neegzistuoja123')->>'error')='invalid_code', 'neteisingas kodas atmestas');
commit;
-- Kaunas (be geozonos) per QR URL
select qr_token as kaunas_token, short_code as kaunas_code from workplaces where name='Sandėlis Kaunas' \gset
select qr_token as vilnius_token from workplaces where name='Statybvietė Vilnius' \gset
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select register_attendance('https://workforce.example.lt/q/' || :'kaunas_token') as r1 \gset
select t_assert((:'r1'::jsonb->>'kind')='check_in' and (:'r1'::jsonb->>'workplace')='Sandėlis Kaunas', 'QR URL -> check_in');
select register_attendance(:'kaunas_token') as r2 \gset
select t_assert((:'r2'::jsonb->>'duplicate')::boolean, 'pakartotinis nuskaitymas per 2 min. = dublikatas');
select t_assert((select count(*) from attendance)=1, 'dublikatas neįrašytas');
commit;
update attendance set created_at = now() - interval '3 hours';  -- simuliuojam laiką
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select register_attendance(lower(substr(:'kaunas_code',1,4)) || '-' || lower(substr(:'kaunas_code',5))) as r3 \gset
select t_assert((:'r3'::jsonb->>'kind')='check_out' and (:'r3'::jsonb->>'worked_minutes')::int between 179 and 181, 'rankinis kodas (mažosios, su brūkšniu) -> check_out, 180 min');
select t_assert((select source from attendance order by created_at desc limit 1)='code', 'šaltinis = code');
-- geozona
select t_assert((register_attendance(:'vilnius_token')->>'error')='location_required', 'geozonai reikia vietos');
select t_assert((register_attendance(:'vilnius_token', 54.8985, 23.9036, 20)->>'error')='outside_area', 'Kaune esant Vilniaus objektui atmesta');
select t_assert((register_attendance(:'vilnius_token', 54.6880, 25.2800, 30)->>'kind')='check_in', 'geozonos viduje priimta');
commit;
-- kito darbuotojo duomenys
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000f';
select t_assert((select count(*) from attendance)=0, 'Ona nemato Jono lankomumo');
commit;

-- 5. Dokumentai + saugykla
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-0000-0000-00000000000e/abc-pasas.pdf');
do $$ begin
  begin insert into storage.objects (bucket_id, name) values ('documents', '00000000-0000-0000-0000-00000000000f/x.pdf');
    raise exception 'FAIL: įkėlė į svetimą aplanką';
  exception when insufficient_privilege then raise notice 'PASS: svetimas saugyklos aplankas blokuotas'; end;
  begin insert into documents (user_id, doc_type_id, file_path, file_name, mime_type, size_bytes, status)
        values (auth.uid(), 1, auth.uid()::text || '/y.pdf', 'y.pdf', 'application/pdf', 100, 'approved');
    raise exception 'FAIL: įkėlė jau patvirtintą';
  exception when insufficient_privilege then raise notice 'PASS: negalima įkelti su approved būsena'; end;
end $$;
insert into documents (user_id, doc_type_id, file_path, file_name, mime_type, size_bytes)
  values (auth.uid(), 1, '00000000-0000-0000-0000-00000000000e/abc-pasas.pdf', 'pasas.pdf', 'application/pdf', 2048);
update documents set status='approved';
select t_assert((select status from documents limit 1)='pending', 'darbuotojas negali patvirtinti savo dokumento (0 eilučių paveikta)');
commit;
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000f';
select t_assert((select count(*) from documents)=0 and (select count(*) from storage.objects)=0, 'Ona nemato Jono dokumentų nei failų');
commit;
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select t_assert((select count(*) from storage.objects)=1, 'adminas mato failą');
update documents set status='rejected', rejection_reason='Neryški nuotrauka';
commit;
select t_assert(exists(select 1 from notifications where kind='document_rejected' and body like '%Neryški nuotrauka%'), 'pranešimas apie atmetimą su priežastimi');
select t_assert(exists(select 1 from notifications where kind='document_new'), 'adminui pranešta apie naują dokumentą');

-- 6. Admino lankomumo korekcija -> pranešimas
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
update attendance set created_at = created_at - interval '5 minutes' where kind='check_out';
commit;
select t_assert(exists(select 1 from notifications where kind='attendance_changed'), 'pranešimas apie lankomumo korekciją');
select t_assert((select edited_by from attendance where kind='check_out')='00000000-0000-0000-0000-00000000000a', 'edited_by užpildytas');

-- 7. Pranešimai: tik read_at keičiamas
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
update notifications set read_at = now();
do $$ begin
  begin update notifications set title='hack'; raise exception 'FAIL: title keičiamas';
  exception when insufficient_privilege then raise notice 'PASS: pranešimo turinys nekeičiamas'; end;
end $$;
select save_push_subscription('https://fcm.googleapis.com/fcm/send/abc','p','a','UA');
commit;
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000f';
select save_push_subscription('https://fcm.googleapis.com/fcm/send/abc','p','a','UA');
commit;
select t_assert((select count(*) from push_subscriptions)=1 and (select user_id from push_subscriptions)='00000000-0000-0000-0000-00000000000f', 'push prenumerata perkelta naujam vartotojui');

-- 8. Trūkstami dokumentai + suvestinė
select t_assert(notify_missing_documents()=2, 'priminimai 2 darbuotojams');
select t_assert(notify_missing_documents()=0, 'priminimai nesikartoja');
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select admin_dashboard() as d \gset
select t_assert((:'d'::jsonb->>'on_site')::int=1 and (:'d'::jsonb->>'pending_documents')::int=0, 'suvestinė: 1 objekte');
commit;
begin;
set local role anon;
do $$ begin
  begin perform count(*) from profiles; raise exception 'FAIL: anon mato profilius';
  exception when insufficient_privilege then raise notice 'PASS: anon neturi prieigos'; end;
end $$;
commit;
-- 9. QR kodo pakeitimas
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
do $$ begin
  begin perform rotate_workplace_qr((select id from workplace_names limit 1)); raise exception 'FAIL: darbuotojas pakeitė QR';
  exception when insufficient_privilege then raise notice 'PASS: darbuotojas negali keisti QR'; end;
end $$;
commit;
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000a';
select (rotate_workplace_qr(id)).qr_token as new_token from workplaces where name='Sandėlis Kaunas' \gset
commit;
update attendance set created_at = created_at - interval '1 day';
begin;
set local role authenticated; set local request.jwt.claim.sub = '00000000-0000-0000-0000-00000000000e';
select t_assert((register_attendance(:'kaunas_token')->>'error')='invalid_code', 'senas QR po pakeitimo nebegalioja');
select t_assert((register_attendance(:'new_token')->>'ok')::boolean, 'naujas QR veikia');
commit;
select 'ALL DB TESTS PASSED' as result;

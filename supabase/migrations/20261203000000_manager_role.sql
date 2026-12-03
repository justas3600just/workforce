-- =====================================================================
-- Nauja rolė: projekto vadovas (manager).
-- Atskiras failas: PostgreSQL naują enum reikšmę leidžia naudoti tik
-- po to, kai ji įrašyta (commit) – kitos migracijos ją jau naudoja.
-- =====================================================================
alter type public.user_role add value if not exists 'manager';

-- =====================================================================
-- Projekto vadovas mato objektų QR kodus (tik skaityti), kad galėtų
-- parodyti juos darbuotojams savo telefone ar atspausdinti.
-- Kurti, redaguoti, keisti QR ar išjungti objektus gali tik administratorius.
-- Paleisti galima kelis kartus.
-- =====================================================================
drop policy if exists workplaces_select on public.workplaces;
create policy workplaces_select on public.workplaces for select to authenticated
  using (public.is_manager());

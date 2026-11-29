begin;
create extension if not exists pgtap;
select plan(4);

-- ============================================================
-- A lookup presses only the menu, the search and the list's pages (0315): the second instructions of
-- `consulta.tela` are the only ones in force, keep away from the expedientes and the ciência, and keep the rest of
-- the first ones.
-- ============================================================

select is(
  (select array_agg(version order by version) from public.prompt_versions where task = 'consulta.tela' and is_active),
  array[2],
  'the second instructions of the lookup are the only ones in force'
);
select ok(
  (select system_prompt like '%Tomar ciência%' and system_prompt like '%nunca clique em "Tomar ciência"%'
     and system_prompt like '%só preenche campos de texto da pesquisa%'
   from public.prompt_versions where task = 'consulta.tela' and version = 2),
  'they keep the lookup away from the expedientes and the ciência, and to the search''s text fields and buttons'
);
select ok(
  (select system_prompt like '%Novo processo incidental%' and system_prompt like '%lista_sem_o_processo%'
     and system_prompt like '%no acervo nem nos expedientes%'
     and system_prompt not like '%não escolha nada que nenhum fato dê%'
   from public.prompt_versions where task = 'consulta.tela' and version = 2),
  'and keep the rest of the first ones'
);
select is(
  (select output_schema from public.prompt_versions where task = 'consulta.tela' and version = 2),
  (select output_schema from public.prompt_versions where task = 'consulta.tela' and version = 1),
  'with the same answer'
);

select * from finish();
rollback;

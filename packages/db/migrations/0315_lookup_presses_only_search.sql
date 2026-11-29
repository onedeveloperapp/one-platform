-- ============================================================
-- 0315 · A lookup presses only the menu, the search and the list's pages (2026-11-29)
-- ============================================================
--
-- one-4f's review of 0314 before it reached the lawyers: the robot's list of what a lookup never presses let
-- "Tomar ciência", "Responder", "Visualizar ato" and "Reenviar" through. In the PJe, opening an act among the
-- "Expedientes", or its ciência, records the lawyer's ciência and starts a deadline in their name (Lei 11.419/2006,
-- art. 5º, § 1º: the intimação is done on the day the lawyer consults its content), which nothing undoes. The robot
-- now presses only what the menu, the search of lawsuits and the list's pages are made of, types only in a text field
-- of the search, and chooses no list's line and ticks no box (`checkLookupPlan`, `mayPressInLookup`); the second
-- instructions of `consulta.tela` tell the AI so, and to keep away from the expedientes.

insert into public.prompt_versions (task, version, provider, model, effort, system_prompt, output_schema, max_tokens, is_active, note)
select
  'consulta.tela',
  (select max(w.version) + 1 from public.prompt_versions w where w.task = 'consulta.tela'),
  current_version.provider,
  current_version.model,
  current_version.effort,
  replace(
    replace(
      replace(
        current_version.system_prompt,
        '- Nunca clique num botão ou link que envie, protocole, peticione, assine, junte, distribua, finalize, confirme um envio, salve um rascunho ou comece um processo: "Protocolar", "Peticionar", "Assinar", "Juntar", "Enviar", "Finalizar", "Novo processo", "Novo processo incidental". Nunca abra a lista de rascunhos ("Não protocolado"): um rascunho não é a ação protocolada.',
        '- A consulta só preenche campos de texto da pesquisa e só clica no menu, na pesquisa ou consulta de processos, nos botões de pesquisar, consultar, buscar, filtrar e limpar e nas páginas da lista. Não escolha opção de lista, não marque caixa e não clique em mais nada: o programa recusa, e o que a tela pedir fora disso é pergunta para o advogado.
- Nunca abra os expedientes, as intimações, as citações nem um ato de um processo, e nunca clique em "Tomar ciência", "Dar ciência", "Responder" ou "Visualizar": abrir um expediente pode registrar a ciência do advogado e começar um prazo em nome dele.
- Nunca clique num botão ou link que envie, protocole, peticione, assine, junte, distribua, finalize, confirme um envio, salve um rascunho ou comece um processo: "Protocolar", "Peticionar", "Assinar", "Juntar", "Enviar", "Finalizar", "Novo processo", "Novo processo incidental". Nunca abra a lista de rascunhos ("Não protocolado"): um rascunho não é a ação protocolada.'),
      'Não preencha outros campos e não escolha nada que nenhum fato dê.',
      'Não preencha outros campos, não escolha opção de lista e não marque caixa.'),
    'Um menu que só se abre ao clicar é clicado e lido de novo. Não procure a ação no painel nem nas listas de expedientes.',
    'Um menu que só se abre ao clicar é clicado e lido de novo. Não procure a ação no painel, no acervo nem nos expedientes.'),
  current_version.output_schema,
  current_version.max_tokens,
  false,
  'Segunda versão (0315): só preenche campos de texto da pesquisa e só clica no menu, na pesquisa e nas páginas da lista; nunca abre expedientes nem toma ciência, o que começaria um prazo em nome do advogado.'
from (
  select v.provider, v.model, v.effort, v.system_prompt, v.output_schema, v.max_tokens from public.prompt_versions v
  where v.task = 'consulta.tela'
  order by v.is_active desc, v.version desc
  limit 1
) current_version
where not exists (
  select 1 from public.prompt_versions w where w.task = 'consulta.tela' and w.system_prompt like '%Tomar ciência%'
);

update public.prompt_versions as v set is_active = false
where v.task = 'consulta.tela' and v.is_active
  and exists (
    select 1 from public.prompt_versions w where w.task = 'consulta.tela' and w.system_prompt like '%Tomar ciência%'
  );

update public.prompt_versions set is_active = true
where task = 'consulta.tela'
  and version = (select max(w.version) from public.prompt_versions w where w.task = 'consulta.tela')
  and system_prompt like '%Tomar ciência%';

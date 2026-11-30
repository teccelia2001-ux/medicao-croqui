-- Apaga a Medição de Campo do banco (pedido de 30/11/2026). Projeto setor_de_qualidade.
-- Rodar no SQL Editor, UM PASSO DE CADA VEZ, na ordem. O passo 3 não tem volta.
--
-- FICA (a Medição por Croqui usa):
--   medicao_supervisores, medicao_servicos, medicao_valor_us (logins e catálogo),
--   as funções medicao_eh_supervisor, medicao_eh_admin, medicao_recebida,
--   medicao_criar_usuario, medicao_trocar_senha, medicao_excluir_usuario,
--   e as fotos das obras que foram para o Croqui (bucket medicao-fotos, pasta da obra):
--   o Croqui procura lá a foto que não está na pasta dele.
-- SAI:
--   a tabela medicao_obras (todas as obras da Medição de Campo) e a view medicao_obras_lista,
--   e as pastas de fotos das obras que NÃO foram para o Croqui (passo 4, pelo Storage).

-- 1) confere: cada obra da Medição de Campo, se está no Croqui e quantas fotos tem.
--    As que têm no_croqui = true continuam no Croqui (mesmo id, mesmas fotos).
select o.numero, s.nome as supervisor, o.qtd_pontos, o.total, o.atualizada_em,
       exists (select 1 from public.medicao_croqui_obras c where c.id = o.id) as no_croqui,
       (select count(*) from storage.objects f
         where f.bucket_id = 'medicao-fotos' and f.name like o.id::text || '/%') as fotos,
       o.id as pasta_das_fotos
  from public.medicao_obras o
  left join public.medicao_supervisores s on s.user_id = o.supervisor_id
 order by no_croqui desc, o.numero;

-- 2) confere: as obras do Croqui que vieram da Medição de Campo têm as fotos lá
--    (fotos_na_lista = fotos que a obra cita; fotos_no_bucket = arquivos em medicao-fotos).
select c.numero,
       (select count(*) from jsonb_object_keys(c.fotos)) as fotos_na_lista,
       (select count(*) from storage.objects f
         where f.bucket_id = 'medicao-fotos' and f.name like c.id::text || '/%') as fotos_no_bucket
  from public.medicao_croqui_obras c
 where exists (select 1 from public.medicao_obras o where o.id = c.id)
 order by c.numero;

-- 3) APAGA as obras da Medição de Campo (sem volta). As do Croqui não mudam.
drop view if exists public.medicao_obras_lista;
drop table if exists public.medicao_obras;   -- leva junto o gatilho medicao_recebida dela
select 'medição de campo apagada' as resultado,
       (select count(*) from public.medicao_croqui_obras) as obras_no_croqui;

-- 4) fotos que sobraram sem obra: pastas em medicao-fotos que não são de obra do Croqui.
--    O Supabase não deixa apagar arquivo por SQL: abra Storage › medicao-fotos, marque
--    as pastas desta lista (o nome da pasta é o id) e clique em Delete.
select split_part(f.name, '/', 1) as pasta, count(*) as fotos
  from storage.objects f
 where f.bucket_id = 'medicao-fotos'
   and not exists (select 1 from public.medicao_croqui_obras c where c.id::text = split_part(f.name, '/', 1))
 group by 1
 order by 1;

-- Medição por Croqui — traz 4 obras da Medição de Campo (pedido de 30/11/2026).
-- Rodar UMA vez no SQL Editor do projeto setor_de_qualidade (rodar de novo não duplica).
--
-- As duas tabelas guardam a obra no mesmo formato (o Croqui só acrescenta o projeto e o lugar
-- de cada ponto no croqui). A obra é copiada com o MESMO id e o MESMO supervisor dono, com os
-- pontos, os serviços e a lista das fotos. A obra da Medição de Campo não muda.
-- As fotos continuam na pasta da Medição de Campo (medicao-fotos/<obra>/): o app do Croqui,
-- desde a versão 116, procura lá a foto que não está na pasta dele.
-- Sem projeto: depois de anexar o PDF na obra, cada ponto é marcado em "Marcar no croqui".

-- 1) confere antes: devem aparecer as 4 obras, de JEFERSON MARCELO
select o.numero, o.municipio, s.nome as supervisor, o.qtd_pontos, o.total, o.atualizada_em,
       exists (select 1 from public.medicao_croqui_obras c where c.id = o.id) as ja_no_croqui
  from public.medicao_obras o
  left join public.medicao_supervisores s on s.user_id = o.supervisor_id
 where o.numero in ('0032503170', '0032503268', '0032502255', '0032503206')
 order by o.numero;

-- 2) copia (a que já estiver no Croqui com o mesmo id fica como está)
insert into public.medicao_croqui_obras (
  id, numero, local, municipio, departamento, equipe, obs, pontos, fotos, projeto,
  total, total_us, qtd_pontos, supervisor_id, criada_em, atualizada_em)
select id, numero, local, municipio, departamento, equipe, obs, pontos, fotos, null,
       total, total_us, qtd_pontos, supervisor_id, criada_em, atualizada_em
  from public.medicao_obras
 where numero in ('0032503170', '0032503268', '0032502255', '0032503206')
on conflict (id) do nothing;

-- 3) resultado: as 4 no Croqui
select c.numero, s.nome as supervisor, c.qtd_pontos, c.total, jsonb_array_length(c.pontos) as pontos_json,
       (select count(*) from jsonb_object_keys(c.fotos)) as fotos
  from public.medicao_croqui_obras c
  left join public.medicao_supervisores s on s.user_id = c.supervisor_id
 where c.numero in ('0032503170', '0032503268', '0032502255', '0032503206')
 order by c.numero;

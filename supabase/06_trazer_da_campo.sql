-- Medição por Croqui — trazer obras da Medição de Campo (administrador, Painel › Backup).
-- Rodar uma vez no SQL Editor do projeto setor_de_qualidade (pode rodar de novo).
--
-- As duas tabelas guardam a obra no mesmo formato (o Croqui só acrescenta o projeto e o
-- lugar de cada ponto no croqui). O Painel copia antes as fotos (medicao-fotos/<obra>/ para
-- medicao-croqui/<obra>/) e depois chama esta função, que copia a obra com o MESMO id e o
-- MESMO supervisor dono. Pelas regras normais o administrador não consegue gravar obra no nome
-- de outro supervisor; por isso a função roda como dona do banco, e só para o administrador.
-- A obra da Medição de Campo não muda. Obra que já está no Croqui (mesmo id) não é tocada.

create or replace function public.croqui_trazer_da_campo(p_id uuid)
returns text language plpgsql security definer set search_path = public as $$
declare
  v_numero text;
begin
  if not public.medicao_eh_admin() then
    raise exception 'Só o administrador traz obras da Medição de Campo.';
  end if;
  select numero into v_numero from public.medicao_obras where id = p_id;
  if v_numero is null then
    raise exception 'A obra não está na Medição de Campo.';
  end if;
  if exists (select 1 from public.medicao_croqui_obras where id = p_id) then
    return 'ja';
  end if;
  insert into public.medicao_croqui_obras (
    id, numero, local, municipio, departamento, equipe, obs, pontos, fotos, projeto,
    total, total_us, qtd_pontos, supervisor_id, criada_em, atualizada_em)
  select id, numero, local, municipio, departamento, equipe, obs, pontos, fotos, null,
         total, total_us, qtd_pontos, supervisor_id, criada_em, atualizada_em
    from public.medicao_obras where id = p_id;
  return 'ok';
end $$;

revoke all on function public.croqui_trazer_da_campo(uuid) from public, anon;
grant execute on function public.croqui_trazer_da_campo(uuid) to authenticated;

select 'ok' as resultado;

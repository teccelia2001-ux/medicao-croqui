-- Medição por Croqui — pastas da lista de obras (versão 117, 30/11/2026).
-- Rodar uma vez no SQL Editor do projeto setor_de_qualidade (pode rodar de novo).
--
-- Cada login tem as suas pastas (o administrador também, com as obras dos outros). A lista
-- inteira fica numa linha: [{ "id", "nome", "obras": [ids das obras], "criada_em" }].
-- Só arruma a lista: as obras não mudam. Sem esta tabela as pastas ficam só no aparelho.

create table if not exists public.medicao_croqui_pastas (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  pastas jsonb not null default '[]'::jsonb,
  atualizada_em timestamptz not null default now()
);

alter table public.medicao_croqui_pastas enable row level security;

drop policy if exists "croqui pastas ler" on public.medicao_croqui_pastas;
create policy "croqui pastas ler" on public.medicao_croqui_pastas for select to authenticated
  using (user_id = auth.uid());
drop policy if exists "croqui pastas criar" on public.medicao_croqui_pastas;
create policy "croqui pastas criar" on public.medicao_croqui_pastas for insert to authenticated
  with check (user_id = auth.uid() and public.medicao_eh_supervisor());
drop policy if exists "croqui pastas alterar" on public.medicao_croqui_pastas;
create policy "croqui pastas alterar" on public.medicao_croqui_pastas for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());

select 'ok' as resultado;

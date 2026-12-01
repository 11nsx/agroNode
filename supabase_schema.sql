-- Estrutura compativel com o seu projeto Supabase (tabelas: modulos, leituras, comandos)

create table if not exists public.modulos (
  id int4 primary key,
  created_at timestamptz not null default now(),
  intervalo_minutos int4 not null default 30,
  baterial_atual int4,
  ultima_comunicacao timestamptz
);

create table if not exists public.leituras (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  modulo_id int4 not null references public.modulos(id),
  umidade int4
);

create table if not exists public.comandos (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  modulo_id int4 references public.modulos(id),
  acao text not null,
  valor_parametro int4,
  status text not null default 'pendente'
);

-- Habilita atualizacoes em tempo real (Supabase Realtime)
alter publication supabase_realtime add table public.leituras;
alter publication supabase_realtime add table public.modulos;
alter publication supabase_realtime add table public.comandos;

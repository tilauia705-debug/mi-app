-- Ejecutar una sola vez en Supabase > SQL Editor.
create table if not exists public.apexrise_data (
  user_id uuid primary key references auth.users(id) on delete cascade,
  payload jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.apexrise_data enable row level security;

create policy "Cada usuario puede leer sus propios datos"
on public.apexrise_data for select
using (auth.uid() = user_id);

create policy "Cada usuario puede crear sus propios datos"
on public.apexrise_data for insert
with check (auth.uid() = user_id);

create policy "Cada usuario puede actualizar sus propios datos"
on public.apexrise_data for update
using (auth.uid() = user_id)
with check (auth.uid() = user_id);

-- Ejecutar únicamente en una base de pruebas con 01_schema.sql ya aplicado.
-- No modifica los diagnósticos ni citas existentes.
begin;
create table if not exists public.receta_medica (
  id_receta integer generated always as identity primary key,
  id_diagnostico integer not null unique references public.diagnostico(id_diagnostico),
  fecha_registro timestamptz not null default now(),
  observaciones varchar(500) not null default ''
);
create table if not exists public.receta_detalle (
  id_detalle integer generated always as identity primary key,
  id_receta integer not null references public.receta_medica(id_receta),
  orden integer not null check (orden between 1 and 20),
  medicamento varchar(150) not null check (btrim(medicamento) <> ''),
  dosis varchar(100) not null check (btrim(dosis) <> ''),
  via varchar(80) not null check (btrim(via) <> ''),
  frecuencia varchar(100) not null check (btrim(frecuencia) <> ''),
  duracion varchar(100) not null check (btrim(duracion) <> ''),
  unique (id_receta, orden)
);
alter table public.receta_medica enable row level security;
alter table public.receta_detalle enable row level security;
revoke all on public.receta_medica, public.receta_detalle from anon, authenticated;
commit;

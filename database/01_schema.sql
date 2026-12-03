-- =====================================================================
-- Clínica San Antonio · 01_schema.sql
-- Crea las tablas del DBD, sus restricciones, índices y activa RLS.
-- Ejecutar UNA sola vez en Supabase > SQL Editor (proyecto vacío).
-- =====================================================================

create extension if not exists btree_gist;   -- para impedir horarios solapados
create extension if not exists pgcrypto;     -- para hashear contraseñas en el seed

-- ---------------------------------------------------------------------
-- Usuario y subclases (herencia: una tabla por clase)
-- ---------------------------------------------------------------------
create table usuario (
  id_usuario  integer generated always as identity primary key,
  nombres     varchar(50) not null,
  apellidos   varchar(50) not null,
  dni         varchar(8)  not null unique,
  telefono    varchar(9)  not null,
  correo      varchar(80) not null unique,
  contrasena  varchar(60) not null,                 -- hash bcrypt (60 caracteres)
  estado      varchar(10) not null default 'activo',
  constraint ck_usuario_dni      check (dni ~ '^[0-9]{8}$'),
  constraint ck_usuario_telefono check (telefono ~ '^9[0-9]{8}$'),
  constraint ck_usuario_estado   check (estado in ('activo', 'inactivo'))
);

create table administrador (
  id_administrador integer primary key references usuario (id_usuario),
  cargo            varchar(40) not null
);

create table paciente (
  id_paciente      integer primary key references usuario (id_usuario),
  fecha_nacimiento date        not null,
  direccion        varchar(100),
  sexo             char(1)     not null,            -- añadido: lo usa el registro del frontend
  seguro           varchar(30) not null default 'Particular',          -- añadido
  alergias         varchar(100) not null default 'Ninguna conocida',   -- añadido
  constraint ck_paciente_sexo check (sexo in ('F', 'M'))
);

create table especialidad (
  id_especialidad integer generated always as identity primary key,
  nombre          varchar(40)  not null unique,
  descripcion     varchar(100) not null
);

create table medico (
  id_medico       integer primary key references usuario (id_usuario),
  nro_colegiatura varchar(10) not null unique,
  rne             varchar(10),                       -- añadido (opcional)
  titulo          varchar(5)  not null default 'Dr.',-- añadido: 'Dr.' / 'Dra.'
  tarifa          numeric(8,2) not null,             -- añadido: precio de la consulta
  consultorio     varchar(40) not null,              -- añadido
  constraint ck_medico_titulo check (titulo in ('Dr.', 'Dra.')),
  constraint ck_medico_tarifa check (tarifa > 0)
);

create table medico_especialidad (
  id_medico       integer not null references medico (id_medico),
  id_especialidad integer not null references especialidad (id_especialidad),
  primary key (id_medico, id_especialidad)
);

-- ---------------------------------------------------------------------
-- Agenda y horarios
-- ---------------------------------------------------------------------
create table agenda_medica (
  id_agenda        integer generated always as identity primary key,
  id_medico        integer not null unique references medico (id_medico),
  id_administrador integer not null references administrador (id_administrador)
);

create table horario (
  id_horario  integer generated always as identity primary key,
  id_agenda   integer     not null references agenda_medica (id_agenda),
  fecha       date        not null,
  hora_inicio time        not null,
  hora_fin    time        not null,
  estado      varchar(15) not null default 'disponible',
  constraint ck_horario_horas  check (hora_fin > hora_inicio),
  constraint ck_horario_estado check (estado in ('disponible', 'ocupado', 'bloqueado')),
  -- un médico no puede tener dos horarios que se solapen
  constraint ex_horario_sin_cruce exclude using gist (
    id_agenda with =,
    tsrange(fecha + hora_inicio, fecha + hora_fin) with &&
  )
);
create index ix_horario_agenda_fecha on horario (id_agenda, fecha);

-- ---------------------------------------------------------------------
-- Cita, pago y reembolso
-- ---------------------------------------------------------------------
create table cita (
  id_cita           integer generated always as identity primary key,
  id_paciente       integer      not null references paciente (id_paciente),
  id_medico         integer      not null references medico (id_medico),
  id_horario        integer      not null references horario (id_horario),
  motivo            varchar(255) not null,           -- añadido: motivo de consulta
  fecha_registro    timestamptz  not null default now(),
  estado            varchar(20)  not null,
  fecha_limite_pago timestamptz,                     -- cambió de DATE a TIMESTAMP: el plazo es de 24 horas
  reprogramada      boolean      not null default false,
  fecha_cancelacion timestamptz,
  constraint ck_cita_estado check (estado in
    ('Pendiente de pago', 'Confirmada', 'Reprogramada', 'Atendida', 'Cancelada')),
  constraint ck_cita_cancelacion check ((estado = 'Cancelada') = (fecha_cancelacion is not null))
);
create index ix_cita_paciente on cita (id_paciente);
create index ix_cita_medico   on cita (id_medico);
create index ix_cita_horario  on cita (id_horario);

-- Una cita ACTIVA por horario. Una cancelada libera el horario y no cuenta.
create unique index uq_cita_activa_por_horario
  on cita (id_horario)
  where estado in ('Pendiente de pago', 'Confirmada', 'Reprogramada');

-- Línea de tiempo de la cita (reemplaza el arreglo "eventos" del frontend)
-- y conserva el historial de reasignaciones de médico.
create table cita_evento (
  id_evento   integer generated always as identity primary key,
  id_cita     integer      not null references cita (id_cita),
  fecha       timestamptz  not null default now(),
  descripcion varchar(200) not null,
  actor       varchar(80)  not null
);
create index ix_cita_evento_cita on cita_evento (id_cita, fecha);

-- El pago existe solo cuando el paciente pagó (Cita 1 --- 0..1 Pago)
create table pago (
  id_pago            integer generated always as identity primary key,
  id_cita            integer      not null unique references cita (id_cita),
  metodo_pago        varchar(20)  not null,
  monto              numeric(8,2) not null,
  fecha_pago         timestamptz  not null default now(),
  estado             varchar(15)  not null default 'Pagado',
  codigo_transaccion varchar(20)  not null unique,   -- añadido: se muestra en el ticket
  constraint ck_pago_monto  check (monto > 0),
  constraint ck_pago_estado check (estado in ('Pagado', 'Cancelado'))
);

create table solicitud_reembolso (
  id_solicitud    integer generated always as identity primary key,
  id_pago         integer      not null unique references pago (id_pago),
  fecha_solicitud timestamptz  not null default now(),
  monto_reembolso numeric(8,2) not null,
  estado          varchar(15)  not null default 'Pendiente',
  constraint ck_reembolso_monto  check (monto_reembolso > 0),
  constraint ck_reembolso_estado check (estado in ('Pendiente', 'Aprobada'))
);

-- ---------------------------------------------------------------------
-- Historial clínico y diagnóstico
-- ---------------------------------------------------------------------
create table historial_clinico (
  id_historial   integer generated always as identity primary key,
  id_paciente    integer not null unique references paciente (id_paciente),
  fecha_apertura date    not null default current_date
);

create table diagnostico (
  id_diagnostico     integer generated always as identity primary key,
  id_cita            integer      not null unique references cita (id_cita),
  id_historial       integer      not null references historial_clinico (id_historial),
  descripcion        varchar(500) not null,          -- diagnóstico
  codigo_cie10       varchar(10)  not null,          -- añadido
  tratamiento        varchar(500) not null,          -- añadido
  indicaciones       varchar(500) not null,          -- añadido
  informacion_clinica varchar(500) not null,         -- observaciones del médico
  fecha_registro     timestamptz  not null default now()
);
create index ix_diagnostico_historial on diagnostico (id_historial);

-- ---------------------------------------------------------------------
-- Notificaciones (Usuario M:N Notificacion)
-- ---------------------------------------------------------------------
create table notificacion (
  id_notificacion integer generated always as identity primary key,
  id_cita         integer references cita (id_cita),         -- puede ser NULL
  tipo            varchar(40)  not null,                     -- título corto; ampliado de 20 a 40
  mensaje         varchar(255) not null,
  fecha_envio     timestamptz  not null default now()
);

create table destinatario_notificacion (
  id_notificacion integer not null references notificacion (id_notificacion),
  id_usuario      integer not null references usuario (id_usuario),
  leida           boolean not null default false,
  fecha_lectura   timestamptz,
  primary key (id_notificacion, id_usuario),
  constraint ck_destinatario_lectura check (leida or fecha_lectura is null)
);
create index ix_destinatario_usuario on destinatario_notificacion (id_usuario, leida);

-- ---------------------------------------------------------------------
-- Reglas que un CHECK no puede expresar (comparan dos tablas)
-- ---------------------------------------------------------------------
create function fn_cita_medico_coincide_con_horario() returns trigger
language plpgsql as $$
begin
  if not exists (
    select 1 from horario h join agenda_medica a using (id_agenda)
    where h.id_horario = new.id_horario and a.id_medico = new.id_medico
  ) then
    raise exception 'El horario % no pertenece a la agenda del médico %', new.id_horario, new.id_medico
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_cita_medico_horario
  before insert or update of id_medico, id_horario on cita
  for each row execute function fn_cita_medico_coincide_con_horario();

create function fn_reembolso_no_supera_pago() returns trigger
language plpgsql as $$
begin
  if new.monto_reembolso > (select monto from pago where id_pago = new.id_pago) then
    raise exception 'El reembolso no puede superar el monto pagado'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_reembolso_monto
  before insert or update on solicitud_reembolso
  for each row execute function fn_reembolso_no_supera_pago();

create function fn_diagnostico_mismo_paciente() returns trigger
language plpgsql as $$
begin
  if (select id_paciente from cita where id_cita = new.id_cita)
     is distinct from (select id_paciente from historial_clinico where id_historial = new.id_historial) then
    raise exception 'El historial clínico no corresponde al paciente de la cita'
      using errcode = 'check_violation';
  end if;
  return new;
end $$;
create trigger trg_diagnostico_paciente
  before insert or update on diagnostico
  for each row execute function fn_diagnostico_mismo_paciente();

-- ---------------------------------------------------------------------
-- Seguridad: RLS activado SIN políticas = la API pública de Supabase
-- (clave anon) no puede leer ni escribir nada. Solo el backend,
-- conectado con el usuario postgres, accede a los datos.
-- ---------------------------------------------------------------------
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
  end loop;
end $$;

revoke all on all tables in schema public from anon, authenticated;

-- RN Consultorio · base de datos (etapa 1)
-- Pegar completo en Supabase → SQL Editor → Run. Se puede volver a correr sin romper nada.

create extension if not exists btree_gist;

-- ---------- personal (quién puede entrar) ----------
create table if not exists public.personal (
  user_id uuid primary key references auth.users(id) on delete cascade,
  nombre text not null default '',
  email text not null default '',
  rol text not null default 'secretaria' check (rol in ('admin','profesional','secretaria')),
  profesional_id uuid,
  activo boolean not null default true,
  creado timestamptz not null default now()
);

create or replace function public.es_personal() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.personal where user_id = auth.uid() and activo);
$$;

create or replace function public.es_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.personal where user_id = auth.uid() and activo and rol = 'admin');
$$;

-- El primer usuario que se registra queda como administrador; los demás quedan pendientes.
create or replace function public.nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.personal) then
    insert into public.personal (user_id, nombre, email, rol)
    values (new.id, coalesce(new.raw_user_meta_data->>'nombre', ''), coalesce(new.email, ''), 'admin');
  end if;
  return new;
end $$;

drop trigger if exists al_crear_usuario on auth.users;
create trigger al_crear_usuario after insert on auth.users
  for each row execute function public.nuevo_usuario();

-- Usuarios registrados que todavía no tienen acceso (solo lo ve el administrador)
create or replace function public.usuarios_pendientes()
returns table (user_id uuid, email text, creado timestamptz)
language sql stable security definer set search_path = public as $$
  select u.id, u.email::text, u.created_at
  from auth.users u
  where public.es_admin() and not exists (select 1 from public.personal p where p.user_id = u.id)
  order by u.created_at desc;
$$;

-- ---------- profesionales ----------
create table if not exists public.profesionales (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  titulo text not null default 'Dr.',
  color text not null default '#F5C400',
  activo boolean not null default true,
  creado timestamptz not null default now()
);

-- ---------- pacientes ----------
create table if not exists public.pacientes (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  apellido text not null default '',
  dni text not null default '',
  telefono text not null default '',
  email text not null default '',
  fecha_nac date,
  obra_social text not null default '',
  nro_afiliado text not null default '',
  direccion text not null default '',
  como_nos_conocio text not null default '',
  acepta_whatsapp boolean not null default false,
  notas text not null default '',
  activo boolean not null default true,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists pacientes_busqueda on public.pacientes (lower(apellido), lower(nombre));

-- ---------- turnos ----------
create table if not exists public.turnos (
  id uuid primary key default gen_random_uuid(),
  paciente_id uuid references public.pacientes(id) on delete set null,
  profesional_id uuid references public.profesionales(id) on delete set null,
  inicio timestamptz not null,
  fin timestamptz not null,
  motivo text not null default '',
  estado text not null default 'reservado'
    check (estado in ('reservado','confirmado','atendido','ausente','cancelado')),
  notas text not null default '',
  origen text not null default 'manual',
  recordatorio_enviado timestamptz,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now(),
  check (fin > inicio)
);
create index if not exists turnos_inicio on public.turnos (inicio);
create index if not exists turnos_paciente on public.turnos (paciente_id);

-- Un profesional no puede tener dos turnos superpuestos (los cancelados no cuentan)
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'turnos_sin_superposicion') then
    alter table public.turnos add constraint turnos_sin_superposicion
      exclude using gist (profesional_id with =, tstzrange(inicio, fin) with &&)
      where (estado <> 'cancelado' and profesional_id is not null);
  end if;
end $$;

-- ---------- laboratorio G3 ----------
create table if not exists public.lab_trabajos (
  id text primary key,
  cliente text not null default 'Sin asignar',
  paciente text not null default '',
  trabajo text not null default 'Trabajo',
  ingreso date,
  entrega date,
  estado text not null default 'Pendiente',
  entregado date,
  notas text not null default '',
  origen text not null default '',
  carpeta text not null default '',
  precio numeric not null default 0,
  borrado boolean not null default false,
  actualizado timestamptz not null default now()
);

-- ---------- configuración (horarios, plantillas de mensajes) ----------
create table if not exists public.config (
  clave text primary key,
  valor jsonb not null,
  actualizado timestamptz not null default now()
);

insert into public.config (clave, valor) values
  ('consultorio', jsonb_build_object(
    'nombre', 'RN Odontología',
    'sede', 'Avellaneda',
    'direccion', '',
    'hora_desde', '13:00',
    'hora_hasta', '19:30',
    'duracion', 30,
    'dias', jsonb_build_array(1,2,3,4,5))),
  ('plantillas', jsonb_build_object(
    'recordatorio', 'Hola {nombre}! Te recordamos tu turno en RN Odontología el {dia} a las {hora} con {profesional}. Respondé SI para confirmar o escribinos si necesitás cambiarlo.',
    'cumpleanos', '¡Feliz cumpleaños, {nombre}! Todo el equipo de RN Odontología te desea un gran día.',
    'control', 'Hola {nombre}! Ya pasaron 6 meses de tu última visita a RN Odontología. ¿Coordinamos tu control?'))
on conflict (clave) do nothing;

-- ---------- fecha de actualización automática ----------
create or replace function public.marcar_actualizado() returns trigger
language plpgsql as $$ begin new.actualizado = now(); return new; end $$;

do $$ declare t text; begin
  foreach t in array array['pacientes','turnos','lab_trabajos','config'] loop
    execute format('drop trigger if exists %I on public.%I', t || '_actualizado', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.marcar_actualizado()', t || '_actualizado', t);
  end loop;
end $$;

-- ---------- seguridad: solo el personal habilitado ve y edita ----------
do $$ declare t text; begin
  foreach t in array array['profesionales','pacientes','turnos','lab_trabajos','config'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists personal_todo on public.%I', t);
    execute format('create policy personal_todo on public.%I for all to authenticated using (public.es_personal()) with check (public.es_personal())', t);
  end loop;
end $$;

alter table public.personal enable row level security;
drop policy if exists personal_ver on public.personal;
create policy personal_ver on public.personal for select to authenticated
  using (public.es_personal() or user_id = auth.uid());
drop policy if exists personal_admin on public.personal;
create policy personal_admin on public.personal for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

revoke all on function public.usuarios_pendientes() from public, anon;
grant execute on function public.usuarios_pendientes() to authenticated;
grant execute on function public.es_personal() to authenticated;
grant execute on function public.es_admin() to authenticated;

-- ---------- permisos para usuarios con sesión (la seguridad por fila sigue aplicando) ----------
grant usage on schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to authenticated;
alter default privileges in schema public grant select, insert, update, delete on tables to authenticated;

-- =====================================================================
-- Etapa 1b · Sedes (Avellaneda y Campana) y permisos por sede
-- Se puede correr varias veces.
-- =====================================================================

create table if not exists public.sedes (
  id text primary key,
  nombre text not null,
  direccion text not null default '',
  hora_desde text not null default '13:00',
  hora_hasta text not null default '19:30',
  duracion int not null default 30,
  dias jsonb not null default '[1,2,3,4,5]',
  activo boolean not null default true,
  creado timestamptz not null default now()
);
insert into public.sedes (id, nombre) values ('avellaneda', 'Avellaneda'), ('campana', 'Campana')
on conflict (id) do nothing;

-- Pasar el horario que ya estaba cargado a la sede Avellaneda
update public.sedes s set
  direccion = coalesce(c.valor->>'direccion', s.direccion),
  hora_desde = coalesce(c.valor->>'hora_desde', s.hora_desde),
  hora_hasta = coalesce(c.valor->>'hora_hasta', s.hora_hasta),
  duracion = coalesce((c.valor->>'duracion')::int, s.duracion),
  dias = coalesce(c.valor->'dias', s.dias)
from public.config c
where c.clave = 'consultorio' and s.id = 'avellaneda' and not coalesce((c.valor->>'migrado')::boolean, false);
update public.config set valor = valor || '{"migrado": true}' where clave = 'consultorio';

alter table public.personal add column if not exists sedes text[] not null default '{avellaneda}';
alter table public.profesionales add column if not exists sede_id text not null default 'avellaneda' references public.sedes(id);
alter table public.pacientes add column if not exists sede_id text not null default 'avellaneda' references public.sedes(id);
alter table public.turnos add column if not exists sede_id text not null default 'avellaneda' references public.sedes(id);
create index if not exists pacientes_sede on public.pacientes (sede_id);
create index if not exists turnos_sede on public.turnos (sede_id, inicio);

-- Los administradores tienen todas las sedes
update public.personal set sedes = array(select id from public.sedes) where rol = 'admin';

-- ---------- funciones de permisos ----------
create or replace function public.mi_rol() returns text
language sql stable security definer set search_path = public as $$
  select rol from public.personal where user_id = auth.uid() and activo;
$$;

create or replace function public.puede_sede(s text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.personal
                 where user_id = auth.uid() and activo and (rol = 'admin' or s = any(sedes)));
$$;

create or replace function public.mi_profesional() returns uuid
language sql stable security definer set search_path = public as $$
  select profesional_id from public.personal where user_id = auth.uid() and activo;
$$;

-- El primer usuario queda administrador de todas las sedes
create or replace function public.nuevo_usuario() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.personal) then
    insert into public.personal (user_id, nombre, email, rol, sedes)
    values (new.id, coalesce(new.raw_user_meta_data->>'nombre', ''), coalesce(new.email, ''), 'admin',
            array(select id from public.sedes));
  end if;
  return new;
end $$;

-- Usuarios pendientes: ahora también con el nombre que pusieron al registrarse
drop function if exists public.usuarios_pendientes();
create or replace function public.usuarios_pendientes()
returns table (user_id uuid, email text, nombre text, creado timestamptz)
language sql stable security definer set search_path = public as $$
  select u.id, u.email::text, coalesce(u.raw_user_meta_data->>'nombre', ''), u.created_at
  from auth.users u
  where public.es_admin() and not exists (select 1 from public.personal p where p.user_id = u.id)
  order by u.created_at desc;
$$;
revoke all on function public.usuarios_pendientes() from public, anon;
grant execute on function public.usuarios_pendientes() to authenticated;
grant execute on function public.mi_rol() to authenticated;
grant execute on function public.puede_sede(text) to authenticated;
grant execute on function public.mi_profesional() to authenticated;

-- ---------- reglas de acceso ----------
alter table public.sedes enable row level security;
drop policy if exists sedes_ver on public.sedes;
create policy sedes_ver on public.sedes for select to authenticated using (public.puede_sede(id));
drop policy if exists sedes_admin on public.sedes;
create policy sedes_admin on public.sedes for all to authenticated using (public.es_admin()) with check (public.es_admin());

-- profesionales y pacientes: cada uno ve los de sus sedes
drop policy if exists personal_todo on public.profesionales;
drop policy if exists por_sede on public.profesionales;
create policy por_sede on public.profesionales for all to authenticated
  using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));

drop policy if exists personal_todo on public.pacientes;
drop policy if exists por_sede on public.pacientes;
create policy por_sede on public.pacientes for all to authenticated
  using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));

-- turnos: admin y secretaria ven la agenda de la sede; un profesional ve solo la suya
drop policy if exists personal_todo on public.turnos;
drop policy if exists por_sede on public.turnos;
create policy por_sede on public.turnos for all to authenticated
  using (public.puede_sede(sede_id) and (public.mi_rol() <> 'profesional' or profesional_id = public.mi_profesional()))
  with check (public.puede_sede(sede_id) and (public.mi_rol() <> 'profesional' or profesional_id = public.mi_profesional()));

-- laboratorio G3: solo administradores
drop policy if exists personal_todo on public.lab_trabajos;
drop policy if exists solo_admin on public.lab_trabajos;
create policy solo_admin on public.lab_trabajos for all to authenticated
  using (public.es_admin()) with check (public.es_admin());

-- configuración (mensajes): todos la leen, solo admin la cambia
drop policy if exists personal_todo on public.config;
drop policy if exists config_ver on public.config;
create policy config_ver on public.config for select to authenticated using (public.es_personal());
drop policy if exists config_admin on public.config;
create policy config_admin on public.config for all to authenticated using (public.es_admin()) with check (public.es_admin());

grant select, insert, update, delete on all tables in schema public to authenticated;

-- =====================================================================
-- Etapa 1c · Google Calendar
-- Las claves de Google quedan en tablas que solo ve el servidor.
-- =====================================================================
create table if not exists public.google_cuentas (
  profesional_id uuid primary key references public.profesionales(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  email text not null default '',
  refresh_token text not null,
  cal_turnos text,
  cal_familia text,
  compartido_con text not null default '',
  actualizado timestamptz not null default now()
);
create table if not exists public.google_estado (
  state text primary key,
  user_id uuid not null,
  profesional_id uuid not null,
  creado timestamptz not null default now()
);
alter table public.google_cuentas enable row level security;
alter table public.google_estado enable row level security;
revoke all on public.google_cuentas from anon, authenticated;
revoke all on public.google_estado from anon, authenticated;

-- Etapa 1d · Permisos del servidor (la función gcal usa el rol service_role)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;
alter default privileges in schema public grant all on tables to service_role;
-- Etapa 2 · Pendientes de la secretaria (turnos por dar y tareas)
create table if not exists public.tareas (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  tipo text not null default 'tarea' check (tipo in ('tarea','turno')),
  titulo text not null default '',
  detalle text not null default '',
  paciente_id uuid references public.pacientes(id) on delete cascade,
  profesional_id uuid references public.profesionales(id) on delete set null,
  turno_id uuid references public.turnos(id) on delete set null,
  vence date,
  asignada_a uuid references auth.users(id) on delete set null,
  hecho boolean not null default false,
  hecho_en timestamptz,
  hecho_por uuid,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists tareas_sede on public.tareas (sede_id, hecho, vence);
create index if not exists tareas_turno on public.tareas (turno_id);
alter table public.tareas enable row level security;
drop policy if exists por_sede on public.tareas;
create policy por_sede on public.tareas for all to authenticated
  using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));
grant select, insert, update, delete on public.tareas to authenticated;
grant all on public.tareas to service_role;
drop trigger if exists tareas_actualizado on public.tareas;
create trigger tareas_actualizado before update on public.tareas for each row execute function public.marcar_actualizado();
select count(*) as tareas from public.tareas;
-- Etapa 2b · Trabajos de laboratorio por pedir/recibir (en Pendientes)
alter table public.tareas drop constraint if exists tareas_tipo_check;
alter table public.tareas add constraint tareas_tipo_check check (tipo in ('tarea','turno','lab'));
alter table public.tareas add column if not exists laboratorio text not null default '';
alter table public.tareas add column if not exists estado_lab text not null default 'a_pedir';
alter table public.tareas add column if not exists pedido_en date;
alter table public.tareas add column if not exists lab_id text;
select column_name from information_schema.columns where table_name='tareas' and column_name in ('laboratorio','estado_lab','pedido_en','lab_id') order by 1;
-- Etapa 3 · Ficha clínica: fotos, escaneos y odontograma
create table if not exists public.archivos (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  tipo text not null default 'foto' check (tipo in ('foto','escaneo','rx','documento','otro')),
  nombre text not null default '',
  ruta text not null unique,
  tamano bigint not null default 0,
  mime text not null default '',
  nota text not null default '',
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now()
);
create index if not exists archivos_pac on public.archivos (paciente_id, creado desc);
alter table public.archivos enable row level security;
drop policy if exists por_sede on public.archivos;
create policy por_sede on public.archivos for all to authenticated
  using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));
grant select, insert, update, delete on public.archivos to authenticated;
grant all on public.archivos to service_role;

create table if not exists public.odontogramas (
  paciente_id uuid primary key references public.pacientes(id) on delete cascade,
  sede_id text not null references public.sedes(id),
  datos jsonb not null default '{}'::jsonb,
  actualizado timestamptz not null default now(),
  actualizado_por uuid default auth.uid()
);
alter table public.odontogramas enable row level security;
drop policy if exists por_sede on public.odontogramas;
create policy por_sede on public.odontogramas for all to authenticated
  using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));
grant select, insert, update, delete on public.odontogramas to authenticated;
grant all on public.odontogramas to service_role;
drop trigger if exists odontogramas_actualizado on public.odontogramas;
create trigger odontogramas_actualizado before update on public.odontogramas for each row execute function public.marcar_actualizado();

-- archivos privados: carpeta = sede/paciente/archivo
insert into storage.buckets (id, name, public, file_size_limit)
values ('pacientes', 'pacientes', false, 52428800)
on conflict (id) do update set public = false, file_size_limit = 52428800;
drop policy if exists "pacientes por sede ver" on storage.objects;
drop policy if exists "pacientes por sede subir" on storage.objects;
drop policy if exists "pacientes por sede borrar" on storage.objects;
create policy "pacientes por sede ver" on storage.objects for select to authenticated
  using (bucket_id = 'pacientes' and public.puede_sede((storage.foldername(name))[1]));
create policy "pacientes por sede subir" on storage.objects for insert to authenticated
  with check (bucket_id = 'pacientes' and public.puede_sede((storage.foldername(name))[1]));
create policy "pacientes por sede borrar" on storage.objects for delete to authenticated
  using (bucket_id = 'pacientes' and public.puede_sede((storage.foldername(name))[1]));
select (select count(*) from storage.buckets where id='pacientes') as bucket, (select count(*) from public.archivos) as archivos, (select count(*) from public.odontogramas) as odontogramas;
-- Etapa 3b · Historia clínica (evoluciones)
create table if not exists public.evoluciones (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  profesional_id uuid references public.profesionales(id) on delete set null,
  fecha date not null default current_date,
  tipo text not null default 'consulta',
  piezas text[] not null default '{}',
  texto text not null default '',
  datos jsonb not null default '{}'::jsonb,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists evoluciones_pac on public.evoluciones (paciente_id, fecha desc);
alter table public.evoluciones enable row level security;
drop policy if exists por_sede on public.evoluciones;
create policy por_sede on public.evoluciones for all to authenticated
  using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));
grant select, insert, update, delete on public.evoluciones to authenticated;
grant all on public.evoluciones to service_role;
drop trigger if exists evoluciones_actualizado on public.evoluciones;
create trigger evoluciones_actualizado before update on public.evoluciones for each row execute function public.marcar_actualizado();
select count(*) as evoluciones from public.evoluciones;
-- Etapa 4 · Aranceles, planes de tratamiento y pagos
create table if not exists public.prestaciones (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  nombre text not null,
  categoria text not null default '',
  precio numeric not null default 0,
  activo boolean not null default true,
  orden int not null default 0,
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists prestaciones_sede on public.prestaciones (sede_id, orden);
create table if not exists public.planes (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  profesional_id uuid references public.profesionales(id) on delete set null,
  titulo text not null default 'Plan de tratamiento',
  estado text not null default 'borrador' check (estado in ('borrador','presentado','aceptado','en_curso','terminado','rechazado')),
  items jsonb not null default '[]'::jsonb,
  descuento numeric not null default 0,
  notas text not null default '',
  validez date,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists planes_pac on public.planes (paciente_id, creado desc);
create table if not exists public.pagos (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  plan_id uuid references public.planes(id) on delete set null,
  fecha date not null default current_date,
  monto numeric not null check (monto <> 0),
  medio text not null default 'Efectivo',
  concepto text not null default '',
  numero bigint generated always as identity,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now()
);
create index if not exists pagos_pac on public.pagos (paciente_id, fecha desc);
create index if not exists pagos_sede on public.pagos (sede_id, fecha desc);
do $$ declare t text; begin
  foreach t in array array['prestaciones','planes','pagos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists por_sede on public.%I', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
  end loop;
end $$;
create policy por_sede on public.planes for all to authenticated using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));
create policy por_sede on public.pagos for all to authenticated using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));
-- aranceles: todos los de la sede los ven, solo administradores los cambian
drop policy if exists ver on public.prestaciones; drop policy if exists editar on public.prestaciones;
create policy ver on public.prestaciones for select to authenticated using (public.puede_sede(sede_id));
create policy editar on public.prestaciones for all to authenticated using (public.es_admin()) with check (public.es_admin());
drop trigger if exists prestaciones_actualizado on public.prestaciones;
create trigger prestaciones_actualizado before update on public.prestaciones for each row execute function public.marcar_actualizado();
drop trigger if exists planes_actualizado on public.planes;
create trigger planes_actualizado before update on public.planes for each row execute function public.marcar_actualizado();
-- lista inicial de prestaciones (sin precio) para cada sede, solo si está vacía
insert into public.prestaciones (sede_id, nombre, categoria, orden)
select s.id, x.nombre, x.cat, x.ord from public.sedes s
cross join (values
 ('Consulta / diagnóstico','Diagnóstico',1),('Radiografía periapical','Diagnóstico',2),('Limpieza y profilaxis','Prevención',3),('Fluoración','Prevención',4),('Sellante (por pieza)','Prevención',5),
 ('Operatoria simple (1 cara)','Operatoria',10),('Operatoria compuesta (2 caras)','Operatoria',11),('Operatoria compleja (3 o más caras)','Operatoria',12),('Reconstrucción con perno','Operatoria',13),
 ('Carilla de resina directa','Estética',20),('Carilla cerámica','Estética',21),('Blanqueamiento','Estética',22),
 ('Endodoncia unirradicular','Endodoncia',30),('Endodoncia birradicular','Endodoncia',31),('Endodoncia multirradicular','Endodoncia',32),
 ('Extracción simple','Cirugía',40),('Extracción de tercer molar','Cirugía',41),
 ('Corona','Prótesis',50),('Corona sobre implante','Prótesis',51),('Incrustación','Prótesis',52),('Prótesis removible','Prótesis',53),('Placa miorrelajante','Prótesis',54),
 ('Implante','Implantes',60),('Raspaje y alisado (por cuadrante)','Periodoncia',70)
) as x(nombre, cat, ord)
where not exists (select 1 from public.prestaciones p where p.sede_id = s.id);
select (select count(*) from public.prestaciones) as prestaciones, (select count(*) from public.planes) as planes, (select count(*) from public.pagos) as pagos;
-- Etapa 4b · Ingresos y egresos, y reparto por profesional
alter table public.pagos add column if not exists profesional_id uuid references public.profesionales(id) on delete set null;
update public.pagos pg set profesional_id = pl.profesional_id from public.planes pl where pg.plan_id = pl.id and pg.profesional_id is null;
alter table public.profesionales add column if not exists porcentaje numeric check (porcentaje between 0 and 100);
create table if not exists public.movimientos (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  fecha date not null default current_date,
  tipo text not null check (tipo in ('ingreso','egreso')),
  categoria text not null default '',
  concepto text not null default '',
  monto numeric not null check (monto > 0),
  medio text not null default 'Efectivo',
  profesional_id uuid references public.profesionales(id) on delete set null,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now()
);
create index if not exists movimientos_sede on public.movimientos (sede_id, fecha desc);
alter table public.movimientos enable row level security;
drop policy if exists solo_admin on public.movimientos;
create policy solo_admin on public.movimientos for all to authenticated using (public.es_admin()) with check (public.es_admin());
grant select, insert, update, delete on public.movimientos to authenticated;
grant all on public.movimientos to service_role;

-- números privados de cada usuario (solo los ve su dueño, ni siquiera otro administrador)
create table if not exists public.mis_numeros (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  datos jsonb not null default '{}'::jsonb,
  actualizado timestamptz not null default now()
);
alter table public.mis_numeros enable row level security;
drop policy if exists solo_yo on public.mis_numeros;
create policy solo_yo on public.mis_numeros for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.mis_numeros to authenticated;
select 'listo' as estado, (select count(*) from public.movimientos) as movimientos;
-- Etapa 5 · Tratamientos: seguimiento de presupuestos y tratamientos en curso
alter table public.planes add column if not exists presentado_en timestamptz;
alter table public.planes add column if not exists aceptado_en timestamptz;
alter table public.planes add column if not exists seguimiento date;
alter table public.planes add column if not exists motivo_rechazo text not null default '';
-- fechas automáticas: cuándo se presentó y cuándo se aceptó
create or replace function public.planes_fechas() returns trigger
language plpgsql as $$
begin
  if new.estado <> 'borrador' and new.presentado_en is null then new.presentado_en = now(); end if;
  if new.estado in ('aceptado','en_curso','terminado') and new.aceptado_en is null then new.aceptado_en = now(); end if;
  if new.estado <> 'rechazado' then new.motivo_rechazo = ''; end if;
  return new;
end $$;
drop trigger if exists planes_fechas on public.planes;
create trigger planes_fechas before insert or update on public.planes for each row execute function public.planes_fechas();
-- planes que ya existían: se toma la última modificación como fecha aproximada
update public.planes set presentado_en = actualizado where estado <> 'borrador' and presentado_en is null;
update public.planes set aceptado_en = actualizado where estado in ('aceptado','en_curso','terminado') and aceptado_en is null;
create index if not exists planes_sede_estado on public.planes (sede_id, estado);
-- mensaje de seguimiento de presupuesto
update public.config set valor = valor || jsonb_build_object('seguimiento',
  'Hola {nombre}! ¿Cómo estás? Te escribo de RN Odontología por el plan de tratamiento que te pasamos. ¿Te quedó alguna duda? Si querés, te reservamos el primer turno para arrancar.')
where clave = 'plantillas' and not (valor ? 'seguimiento');
select count(*) filter (where presentado_en is not null) as presentados, count(*) filter (where aceptado_en is not null) as aceptados from public.planes;

-- Etapa 5 · Sillones (dos sillones en Avellaneda: un profesional puede tener un turno en cada uno a la vez)
alter table public.turnos add column if not exists sillon text not null default '';
alter table public.turnos drop constraint if exists turnos_sin_superposicion;
alter table public.turnos add constraint turnos_sin_superposicion
  exclude using gist (profesional_id with =, sillon with =, tstzrange(inicio, fin) with &&)
  where (estado <> 'cancelado' and profesional_id is not null);

-- Etapa 6 · Estado "esperando confirmación" (como en Benty: creado → esperando → confirmado)
alter table public.turnos drop constraint if exists turnos_estado_check;
alter table public.turnos add constraint turnos_estado_check check (estado in ('reservado','esperando','confirmado','atendido','ausente','cancelado'));

-- Etapa 7 · Sobreturnos: el usuario decide si un turno que se pisa queda como sobreturno
alter table public.turnos add column if not exists sobreturno boolean not null default false;
alter table public.turnos drop constraint if exists turnos_sin_superposicion;
alter table public.turnos add constraint turnos_sin_superposicion
  exclude using gist (profesional_id with =, sillon with =, tstzrange(inicio, fin) with &&)
  where (estado <> 'cancelado' and profesional_id is not null and not sobreturno);

-- Etapa 8 · Una sola carga: cierre de cada turno (qué se hizo y qué se cobró), egresos de la secretaria y agenda traída de Benty
alter table public.turnos add column if not exists cierre jsonb;
alter table public.turnos add column if not exists benty_id text;
create unique index if not exists turnos_benty on public.turnos (benty_id) where benty_id is not null;
alter table public.pacientes add column if not exists benty_id text;
create index if not exists pacientes_benty on public.pacientes (benty_id) where benty_id is not null;
alter table public.pagos add column if not exists turno_id uuid references public.turnos(id) on delete set null;
alter table public.pagos add column if not exists benty_id text;
create unique index if not exists pagos_benty on public.pagos (benty_id) where benty_id is not null;
create index if not exists pagos_turno on public.pagos (turno_id) where turno_id is not null;
alter table public.movimientos add column if not exists turno_id uuid references public.turnos(id) on delete set null;
alter table public.movimientos add column if not exists benty_id text;
create unique index if not exists movimientos_benty on public.movimientos (benty_id) where benty_id is not null;
-- la secretaria carga egresos (materiales, laboratorio, sueldos…) y ve solo los que cargó ella
drop policy if exists carga_egresos on public.movimientos;
create policy carga_egresos on public.movimientos for insert to authenticated
  with check (public.puede_sede(sede_id) and tipo = 'egreso');
drop policy if exists ver_mis_cargas on public.movimientos;
create policy ver_mis_cargas on public.movimientos for select to authenticated
  using (public.puede_sede(sede_id) and creado_por = auth.uid());
drop policy if exists editar_mis_cargas on public.movimientos;
create policy editar_mis_cargas on public.movimientos for update to authenticated
  using (public.puede_sede(sede_id) and creado_por = auth.uid()) with check (public.puede_sede(sede_id) and tipo = 'egreso');
drop policy if exists borrar_mis_cargas on public.movimientos;
create policy borrar_mis_cargas on public.movimientos for delete to authenticated
  using (public.puede_sede(sede_id) and creado_por = auth.uid() and fecha >= current_date - 7);
-- estado de la sincronización con Benty (una fila por sede: benty_avellaneda…): la puede guardar cualquiera del personal
drop policy if exists benty_sync on public.config;
create policy benty_sync on public.config for all to authenticated
  using (public.es_personal() and clave like 'benty\_%') with check (public.es_personal() and clave like 'benty\_%');
select 'etapa 8 lista' as estado;

-- Etapa 12 · Solo los administradores pueden borrar pacientes (al borrar uno se van también su historia, odontograma, archivos, planes y pagos)
-- No depende de las etapas 9 a 11. "restrictive" se suma a la regla por sede: para borrar hay que cumplir las dos.
drop policy if exists borrar_solo_admin on public.pacientes;
create policy borrar_solo_admin on public.pacientes as restrictive for delete to authenticated using (public.es_admin());
select 'etapa 12 lista' as estado;

-- Etapa 13 · Solo los administradores pueden borrar evoluciones, fotos y archivos, y pagos (planes y turnos siguen como estaban)
-- Los diseños de sonrisa (mime application/x-rn-sonrisa) quedan afuera: la herramienta reemplaza sus propios archivos al guardar.
drop policy if exists borrar_solo_admin on public.evoluciones;
create policy borrar_solo_admin on public.evoluciones as restrictive for delete to authenticated using (public.es_admin());
drop policy if exists borrar_solo_admin on public.pagos;
create policy borrar_solo_admin on public.pagos as restrictive for delete to authenticated using (public.es_admin());
drop policy if exists borrar_solo_admin on public.archivos;
create policy borrar_solo_admin on public.archivos as restrictive for delete to authenticated
  using (public.es_admin() or mime = 'application/x-rn-sonrisa');
-- El archivo guardado tampoco se puede borrar mientras figure en la ficha
drop policy if exists "pacientes borrar solo admin" on storage.objects;
create policy "pacientes borrar solo admin" on storage.objects as restrictive for delete to authenticated
  using (bucket_id <> 'pacientes' or public.es_admin() or not exists (
    select 1 from public.archivos a where a.ruta = objects.name and a.mime <> 'application/x-rn-sonrisa'));
select 'etapa 13 lista' as estado;

-- Etapa 9 · Avisos a recepción en tiempo real (el profesional marca "Terminé" y a la secretaria le aparece el aviso para cobrar)
do $$ begin
  if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename='turnos') then
    alter publication supabase_realtime add table public.turnos;
  end if;
end $$;
select 'etapa 9 lista' as estado;

-- Etapa 10 · Controles de 6 meses vencidos, lista de espera y huecos de la agenda
-- Se puede correr varias veces.
create table if not exists public.lista_espera (
  id uuid primary key default gen_random_uuid(),
  sede_id text not null references public.sedes(id),
  paciente_id uuid not null references public.pacientes(id) on delete cascade,
  profesional_id uuid references public.profesionales(id) on delete set null,  -- vacío = cualquiera
  motivo text not null default '',
  duracion int not null default 30 check (duracion > 0),
  dias int[] not null default '{}',        -- 0 = domingo; vacío = cualquier día
  desde text,                              -- 'HH:MM'
  hasta text,
  sirve_hasta date,
  urgente boolean not null default false,
  nota text not null default '',
  ofrecido_en timestamptz,
  ofrecido_txt text not null default '',
  activa boolean not null default true,
  turno_id uuid references public.turnos(id) on delete set null,
  creado_por uuid default auth.uid(),
  creado timestamptz not null default now(),
  actualizado timestamptz not null default now()
);
create index if not exists lista_espera_sede on public.lista_espera (sede_id) where activa;
create index if not exists lista_espera_pac on public.lista_espera (paciente_id) where activa;

-- a quién ya se le avisó del control, a quién más adelante y a quién no
create table if not exists public.control_avisos (
  paciente_id uuid primary key references public.pacientes(id) on delete cascade,
  sede_id text not null references public.sedes(id),
  avisado_en timestamptz,
  posponer_hasta date,
  nunca boolean not null default false,
  actualizado timestamptz not null default now()
);

do $$ declare t text; begin
  foreach t in array array['lista_espera','control_avisos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists por_sede on public.%I', t);
    execute format('create policy por_sede on public.%I for all to authenticated using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id))', t);
    execute format('grant select, insert, update, delete on public.%I to authenticated', t);
    execute format('grant all on public.%I to service_role', t);
    execute format('drop trigger if exists %I on public.%I', t || '_actualizado', t);
    execute format('create trigger %I before update on public.%I for each row execute function public.marcar_actualizado()', t || '_actualizado', t);
  end loop;
end $$;

-- turnos cancelados que no hace falta cubrir
alter table public.turnos add column if not exists no_cubrir boolean not null default false;

-- Pacientes de la sede con el control vencido. Mira la agenda de todos los profesionales (un profesional solo ve la suya),
-- para no avisarle a quien ya vino o ya tiene turno con otro. Visita = turno pasado que no se canceló ni faltó, o una evolución.
create or replace function public.controles_vencidos(p_sede text, p_meses int default 6)
returns table (paciente_id uuid, ultima date, profesional_id uuid, avisado_en timestamptz, posponer_hasta date, nunca boolean)
language sql stable security definer set search_path = public as $$
  with hoy as (select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d),
  visitas as (
    select t.paciente_id, (t.inicio at time zone 'America/Argentina/Buenos_Aires')::date as f, t.profesional_id
    from public.turnos t where t.sede_id = p_sede and t.paciente_id is not null and t.inicio < now() and t.estado not in ('cancelado','ausente')
    union all
    select e.paciente_id, e.fecha, e.profesional_id from public.evoluciones e, hoy where e.sede_id = p_sede and e.fecha <= hoy.d
  ),
  ult as (select distinct on (v.paciente_id) v.paciente_id, v.f, v.profesional_id from visitas v order by v.paciente_id, v.f desc, v.profesional_id nulls last)
  select u.paciente_id, u.f, u.profesional_id,
         case when a.actualizado::date >= u.f then a.avisado_en end,
         case when a.actualizado::date >= u.f then a.posponer_hasta end,
         coalesce(a.nunca, false)
  from ult u
  join public.pacientes p on p.id = u.paciente_id and p.activo and p.sede_id = p_sede
  left join public.control_avisos a on a.paciente_id = u.paciente_id
  cross join hoy
  where public.puede_sede(p_sede)
    and u.f <= (hoy.d - make_interval(months => p_meses))::date
    -- ya tiene turno, o faltó/canceló hace poco (está en "Para reprogramar")
    and not exists (select 1 from public.turnos t where t.paciente_id = u.paciente_id
      and ((t.inicio >= now() and t.estado <> 'cancelado') or (t.inicio >= now() - interval '30 days' and t.estado in ('ausente','cancelado'))))
    -- ya está en "Turnos por dar" o en la lista de espera
    and not exists (select 1 from public.tareas x where x.paciente_id = u.paciente_id and x.tipo = 'turno' and not x.hecho)
    and not exists (select 1 from public.lista_espera l, hoy h2 where l.paciente_id = u.paciente_id and l.activa and coalesce(l.sirve_hasta, h2.d) >= h2.d);
$$;
revoke all on function public.controles_vencidos(text, int) from public, anon;
grant execute on function public.controles_vencidos(text, int) to authenticated;

-- mensaje para ofrecer un hueco (se cambia en Ajustes)
update public.config set valor = valor || jsonb_build_object('hueco',
  'Hola {nombre}! Te escribimos de RN Odontología: se liberó un turno el {dia} a las {hora} con {profesional}. ¿Lo querés? Avisanos cuanto antes, porque se lo damos al primero que confirma.')
where clave = 'plantillas' and not (valor ? 'hueco');
notify pgrst, 'reload schema';
select 'etapa 10 lista' as estado, (select count(*) from public.lista_espera) as en_espera;

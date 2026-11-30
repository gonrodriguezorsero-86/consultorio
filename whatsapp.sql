-- =====================================================================
-- Secretaría WhatsApp IA · tablas y configuración
-- Correr en Supabase → SQL Editor después de supabase.sql. Se puede correr varias veces.
-- =====================================================================

-- Una conversación por número de WhatsApp
create table if not exists public.wa_conversaciones (
  telefono text primary key,                      -- formato WhatsApp: 5491122334455
  sede_id text not null default 'avellaneda' references public.sedes(id),
  paciente_id uuid references public.pacientes(id) on delete set null,
  nombre_wa text not null default '',             -- nombre de perfil de WhatsApp
  bot_pausado_hasta timestamptz,                  -- si una persona del equipo contesta, el bot se calla hasta esta hora
  ultimo_mensaje timestamptz not null default now(),
  creado timestamptz not null default now()
);

-- Todos los mensajes (paciente, bot y equipo)
create table if not exists public.wa_mensajes (
  id uuid primary key default gen_random_uuid(),
  telefono text not null references public.wa_conversaciones(telefono) on delete cascade,
  autor text not null check (autor in ('paciente','bot','equipo')),
  texto text not null default '',
  wa_id text unique,                              -- id de WhatsApp (evita procesar dos veces el mismo mensaje)
  creado timestamptz not null default now()
);
create index if not exists wa_mensajes_tel on public.wa_mensajes (telefono, creado desc);

alter table public.wa_conversaciones enable row level security;
alter table public.wa_mensajes enable row level security;
drop policy if exists por_sede on public.wa_conversaciones;
create policy por_sede on public.wa_conversaciones for all to authenticated
  using (public.puede_sede(sede_id)) with check (public.puede_sede(sede_id));
drop policy if exists por_sede on public.wa_mensajes;
create policy por_sede on public.wa_mensajes for select to authenticated
  using (exists (select 1 from public.wa_conversaciones c where c.telefono = wa_mensajes.telefono and public.puede_sede(c.sede_id)));
grant select, insert, update, delete on public.wa_conversaciones to authenticated;
grant select on public.wa_mensajes to authenticated;
grant all on public.wa_conversaciones, public.wa_mensajes to service_role;

-- Buscar paciente por teléfono ignorando formato (+54 9, 15, guiones, espacios): compara los últimos 8 dígitos
create or replace function public.buscar_paciente_tel(tel text, sede text)
returns table (id uuid, nombre text, apellido text, telefono text)
language sql stable security definer set search_path = public as $$
  select p.id, p.nombre, p.apellido, p.telefono from public.pacientes p
  where p.activo and p.sede_id = sede
    and length(regexp_replace(p.telefono, '\D', '', 'g')) >= 8
    and right(regexp_replace(p.telefono, '\D', '', 'g'), 8) = right(regexp_replace(tel, '\D', '', 'g'), 8)
  limit 5;
$$;
revoke all on function public.buscar_paciente_tel(text, text) from public, anon, authenticated;
grant execute on function public.buscar_paciente_tel(text, text) to service_role;

-- Configuración del bot (se edita acá o desde Supabase → Table editor → config → clave "bot")
insert into public.config (clave, valor) values ('bot', jsonb_build_object(
  'activo', true,
  -- Mientras esté cargado, el bot SOLO contesta a estos números (modo prueba). Vaciar la lista = contesta a todos.
  'solo_numeros', jsonb_build_array('5491100000000'),
  'sede', 'avellaneda',
  'nombre_bot', 'Asistente de RN Odontología',
  'telefono_urgencias', '5491100000000',          -- tu celular, formato 549 + área + número
  'pausa_horas', 12,                               -- horas que el bot se calla cuando alguien del equipo contesta
  -- Motivos que el bot agenda directo. El resto queda como pedido de turno para la secretaria.
  'agenda_directa', jsonb_build_array('primera consulta','control','limpieza','reprogramar'),
  'profesional_por_defecto', null,                 -- id del profesional (tabla profesionales) para turnos directos
  -- Horario propio por profesional (opcional). Si no está, usa el horario de la sede.
  -- ej: {"<id>": {"dias":[1,2,4], "desde":"13:30", "hasta":"19:00"}}
  'horarios_profesional', '{}'::jsonb,
  'duracion_turno', 30,
  'anticipacion_min_horas', 3,                     -- no ofrece turnos que empiecen antes de esto
  'info', 'Completar: dirección exacta, cómo llegar, obras sociales que se aceptan, medios de pago, si hay estacionamiento.'
)) on conflict (clave) do nothing;

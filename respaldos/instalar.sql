-- RN Consultorio · respaldos automáticos (Etapa 11)
-- Pegar completo en Supabase → SQL Editor → Run. Se puede volver a correr sin romper nada.
-- La función "respaldo" (functions/respaldo) copia la base y los archivos de pacientes a un Google Drive del consultorio.

create extension if not exists pg_cron;
create extension if not exists pg_net;

-- Una sola fila con la conexión a Google Drive y el estado. Solo la ve el servidor.
create table if not exists public.respaldo_config (
  id int primary key default 1 check (id = 1),
  url text not null,
  secreto text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  refresh_token text,
  email text not null default '',
  carpeta_base text,
  carpeta_archivos text,
  conectado_en timestamptz,
  oauth_estado text,
  oauth_en timestamptz,
  ocupado_hasta timestamptz not null default '-infinity',
  ultimo_error text,
  ultimo_error_en timestamptz
);
insert into public.respaldo_config (id, url)
values (1, 'https://mzdqypyjudzjcywfzrvu.supabase.co/functions/v1/respaldo')
on conflict (id) do update set url = excluded.url;

-- Un renglón por copia diaria de la base
create table if not exists public.respaldos (
  fecha date primary key,
  drive_id text,
  bytes bigint,
  fuentes jsonb,
  intentos int not null default 0,
  subido_en timestamptz,
  verificado_en timestamptz
);

-- Qué versión de cada archivo ya está copiada en Drive
create table if not exists public.respaldo_archivos (
  bucket text not null,
  ruta text not null,
  etag text not null,
  drive_id text,
  bytes bigint,
  copiado_en timestamptz,
  error text,
  intentado_en timestamptz,
  primary key (bucket, ruta, etag)
);

do $$ declare t text; begin
  foreach t in array array['respaldo_config','respaldos','respaldo_archivos'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon, authenticated', t);
  end loop;
end $$;

-- Archivos de pacientes que todavía no están en Drive (los que fallaron se reintentan a las 6 horas)
create or replace function public.respaldo_pendientes()
returns table (bucket text, ruta text, etag text, bytes bigint, en_espera boolean)
language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name, btrim(o.metadata->>'eTag', '"'), coalesce((o.metadata->>'size')::bigint, 0),
         coalesce(a.error is not null and a.intentado_en > now() - interval '6 hours', false)
  from storage.objects o
  left join public.respaldo_archivos a on a.bucket = o.bucket_id and a.ruta = o.name and a.etag = btrim(o.metadata->>'eTag', '"')
  where o.metadata->>'eTag' is not null and a.copiado_en is null
  order by o.created_at;
$$;
revoke all on function public.respaldo_pendientes() from public, anon, authenticated;

-- Estado para la app. Va por la base (no por la función) para que el aviso salga aunque la función esté caída.
create or replace function public.respaldo_estado() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.es_admin() then raise exception 'Solo para administradores.'; end if;
  return (select jsonb_build_object(
    'conectado', c.refresh_token is not null, 'email', c.email, 'conectado_en', c.conectado_en,
    'error', c.ultimo_error, 'error_en', c.ultimo_error_en,
    'ultimo', (select max(subido_en) from public.respaldos where verificado_en is not null),
    'copias', (select count(*) from public.respaldos where verificado_en is not null),
    'archivos', (select count(*) from public.respaldo_archivos where copiado_en is not null),
    'pendientes', (select count(*) from public.respaldo_pendientes()),
    'pendiente_desde', (select min(o.created_at) from public.respaldo_pendientes() p join storage.objects o on o.bucket_id = p.bucket and o.name = p.ruta)
  ) from public.respaldo_config c where c.id = 1);
end $$;
revoke all on function public.respaldo_estado() from public, anon;
grant execute on function public.respaldo_estado() to authenticated;

-- Cada 15 minutos llama a la función: hace la copia del día (desde las 3 de la mañana) y suma los archivos nuevos.
-- Si algo falla, la vuelta siguiente lo reintenta sola.
select cron.schedule('respaldo-automatico', '*/15 * * * *', $$
  select net.http_post(url := url, headers := jsonb_build_object('Content-Type', 'application/json', 'x-respaldo', secreto),
                       body := '{"accion":"avanzar"}'::jsonb, timeout_milliseconds := 145000)
  from public.respaldo_config where refresh_token is not null
$$);
select 'respaldos listos' as estado;

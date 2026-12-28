// RN Consultorio · respaldos automáticos en Google Drive (Supabase Edge Function "respaldo")
// Desplegar con "Verify JWT" apagado: valida al administrador por su cuenta, recibe la vuelta de Google
// y la llamada automática de la base (respaldos/instalar.sql), que se identifica con un secreto propio.
//
// Cada llamada a "avanzar" hace UN paso corto (Supabase limita el tiempo y la memoria de cada corrida):
//   1. copia del día de la base  2. prueba de recuperación de esa copia  3. archivos de pacientes que falten
import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@3";
import { createHash } from "node:crypto";

const SB_URL = Deno.env.get("SUPABASE_URL") ?? "";
function claveServidor(): string {
  try {
    const d = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    const v = d.default ?? Object.values(d)[0];
    if (typeof v === "string" && v) return v;
  } catch (_) { /* sigue */ }
  return Deno.env.get("SUPABASE_SECRET_KEY") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "";
}
const CLIENT_ID = Deno.env.get("GOOGLE_CLIENT_ID") ?? "";
const CLIENT_SECRET = Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "";
const APP_URL = Deno.env.get("APP_URL") ?? "https://gonrodriguezorsero-86.github.io/consultorio/";
const REDIRECT = SB_URL + "/functions/v1/respaldo";
// drive.file: la app solo ve los archivos que creó ella, nada más del Drive.
const SCOPE = "https://www.googleapis.com/auth/drive.file";
const DRIVE = "https://www.googleapis.com/drive/v3";
const SUBIDA = "https://www.googleapis.com/upload/drive/v3/files";

const HORA_COPIA = 3;            // hora argentina desde la que se hace la copia del día
const DIAS_DIARIAS = 35;         // se guardan todas las de los últimos 35 días y la primera de cada mes
const MAX_INTENTOS = 6;          // por día, para la copia de la base
const LOTE_MS = 80_000, LOTE_BYTES = 60 * 1048576, LOTE_ARCHIVOS = 100;
const A_LA_VEZ = 6, GRANDE = 8 * 1048576; // los archivos grandes van de a uno, para no pasarse de memoria
// Claves de Google: no salen de la base. Si hay que recuperar, se vuelve a conectar Google.
const SIN_COPIAR = ["google_cuentas", "google_estado", "respaldo_config"];

const db = createClient(SB_URL, claveServidor(), { auth: { persistSession: false, autoRefreshToken: false } });
type Sql = ReturnType<typeof postgres>;
type Config = { refresh_token: string | null; email: string; carpeta_base: string | null; carpeta_archivos: string | null; secreto: string; oauth_estado: string | null; oauth_en: Date | null };
type Fuente = { nombre: string; consulta: string; filas: number; huella: string };

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-api-version, x-region",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (o: unknown, status = 200) =>
  new Response(JSON.stringify(o), { status, headers: { ...cors, "Content-Type": "application/json" } });
class Err extends Error { constructor(public status: number, msg: string) { super(msg); } }

// ---------- Google Drive ----------
async function tokenDesde(body: Record<string, string>) {
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: CLIENT_ID, client_secret: CLIENT_SECRET, ...body }),
  });
  const j = await r.json();
  if (j.error === "invalid_grant") throw new Err(409, "Google Drive se desconectó. Hay que volver a conectarlo en Ajustes → Respaldos.");
  if (!r.ok) throw new Err(502, "Google rechazó la conexión (" + (j.error || r.status) + ").");
  return j as { access_token: string; refresh_token?: string; scope?: string };
}
async function errorDrive(r: Response) {
  const t = await r.text();
  if (/storageQuotaExceeded/.test(t)) return new Err(507, "El Google Drive de los respaldos está lleno. Hay que liberar lugar o ampliar el espacio.");
  return new Err(r.status, "Google Drive respondió " + r.status + ": " + t.slice(0, 200));
}
async function drive(at: string, method: string, path: string, body?: unknown) {
  const r = await fetch(DRIVE + path, {
    method,
    headers: { Authorization: "Bearer " + at, "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw await errorDrive(r);
  return r.status === 204 ? null : await r.json();
}
async function subir(at: string, carpeta: string, nombre: string, mime: string, datos: Uint8Array) {
  const ini = await fetch(SUBIDA + "?uploadType=resumable&fields=id,size,md5Checksum", {
    method: "POST",
    headers: { Authorization: "Bearer " + at, "Content-Type": "application/json", "X-Upload-Content-Type": mime, "X-Upload-Content-Length": String(datos.length) },
    body: JSON.stringify({ name: nombre, parents: [carpeta] }),
  });
  if (!ini.ok) throw await errorDrive(ini);
  await ini.body?.cancel();
  const r = await fetch(ini.headers.get("Location")!, { method: "PUT", headers: { "Content-Type": mime }, body: datos as BodyInit });
  if (!r.ok) throw await errorDrive(r);
  const f = await r.json() as { id: string; size: string; md5Checksum: string };
  if (f.md5Checksum !== createHash("md5").update(datos).digest("hex")) {
    await drive(at, "DELETE", "/files/" + f.id).catch(() => {});
    throw new Err(502, "El archivo llegó dañado a Google Drive.");
  }
  return f;
}
async function carpetaViva(at: string, id: string | null) {
  if (!id) return false;
  try { return !(await drive(at, "GET", "/files/" + id + "?fields=id,trashed")).trashed; }
  catch (e) { if ((e as Err).status === 404) return false; throw e; }
}
// Si alguien borró las carpetas en Drive, se crean de nuevo y se vuelve a copiar todo.
async function asegurarCarpetas(sql: Sql, at: string, c: Config) {
  const crear = async (name: string, parent?: string) =>
    (await drive(at, "POST", "/files?fields=id", { name, mimeType: "application/vnd.google-apps.folder", ...(parent ? { parents: [parent] } : {}) })).id as string;
  const [hayBase, hayArch] = await Promise.all([carpetaViva(at, c.carpeta_base), carpetaViva(at, c.carpeta_archivos)]);
  if (hayBase && hayArch) return;
  const raiz = await crear("RN Consultorio - Respaldos (no borrar)");
  if (!hayBase) c.carpeta_base = await crear("Base de datos", raiz);
  if (!hayArch) { c.carpeta_archivos = await crear("Archivos de pacientes", raiz); await sql`delete from public.respaldo_archivos`; }
  await sql`update public.respaldo_config set carpeta_base = ${c.carpeta_base}, carpeta_archivos = ${c.carpeta_archivos} where id = 1`;
}

// ---------- 1. copia de la base ----------
// Todas las tablas de la app (las nuevas entran solas), los usuarios sin contraseña y la lista de archivos.
async function fuentes(sql: Sql) {
  const t = await sql`
    select c.relname as nombre, format('select * from public.%I', c.relname) as consulta from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p') and not c.relispartition
      and not exists (select 1 from pg_depend d where d.objid = c.oid and d.deptype = 'e')
      and c.relname <> all(${SIN_COPIAR}) order by 1`;
  return [
    ...t.map((x) => ({ nombre: "public." + x.nombre, consulta: x.consulta as string })),
    { nombre: "auth.users", consulta: "select id, email, raw_user_meta_data, created_at from auth.users" },
    { nombre: "storage.objects", consulta: "select bucket_id, name, btrim(metadata->>'eTag', '\"') as etag, metadata->>'mimetype' as mime, (metadata->>'size')::bigint as size from storage.objects where metadata->>'eTag' is not null" },
  ];
}
// Huella del contenido: si una sola letra de una sola fila cambia, la huella es otra.
const HUELLA = "count(*)::int as filas, coalesce(md5(string_agg(md5(to_jsonb(x)::text), '' order by md5(to_jsonb(x)::text))), '') as huella";

async function copiarBase(sql: Sql, at: string, c: Config, fecha: string) {
  const gz = new CompressionStream("gzip");
  const w = gz.writable.getWriter(), enc = new TextEncoder();
  const salida = new Response(gz.readable).arrayBuffer();
  salida.catch(() => {});
  const hechas: Fuente[] = [];
  try {
    // "repeatable read": foto de toda la base en un mismo instante, aunque alguien esté cargando datos
    await sql.begin("isolation level repeatable read read only", async (tx) => {
      const lista = await fuentes(tx as unknown as Sql);
      await w.write(enc.encode(JSON.stringify({ formato: 1, app: "RN Consultorio", creado: new Date().toISOString() }) + "\n"));
      for (const f of lista) {
        const [h] = await tx.unsafe(`select ${HUELLA} from (${f.consulta}) x`);
        const fuente = { ...f, filas: h.filas, huella: h.huella } as Fuente;
        hechas.push(fuente);
        await w.write(enc.encode(JSON.stringify({ tabla: f.nombre, filas: h.filas, huella: h.huella }) + "\n"));
        for await (const filas of tx.unsafe(`select to_jsonb(x)::text as j from (${f.consulta}) x`).cursor(500)) {
          if (filas.length) await w.write(enc.encode(filas.map((r) => r.j).join("\n") + "\n"));
        }
      }
    });
    await w.close();
  } catch (e) { await w.abort(e).catch(() => {}); throw e; }
  const datos = new Uint8Array(await salida);
  const f = await subir(at, c.carpeta_base!, `rn-base-${fecha}.ndjson.gz`, "application/gzip", datos);
  await sql`update public.respaldos set drive_id = ${f.id}, bytes = ${datos.length}, fuentes = ${sql.json(hechas)}, subido_en = now() where fecha = ${fecha}`;
}

// ---------- 2. prueba de recuperación ----------
// Baja la copia de Drive, la carga en tablas provisorias y compara cada tabla con la original del momento de la copia.
async function* lineas(cuerpo: ReadableStream<Uint8Array>) {
  let resto = "";
  const txt = cuerpo.pipeThrough(new DecompressionStream("gzip") as unknown as ReadableWritablePair<Uint8Array, Uint8Array>).pipeThrough(new TextDecoderStream());
  for await (const parte of txt) {
    const p = (resto + parte).split("\n");
    resto = p.pop()!;
    yield* p;
  }
  if (resto) throw new Err(500, "La copia está cortada.");
}
async function probarBase(sql: Sql, at: string, r: { fecha: string; drive_id: string; fuentes: Fuente[] }) {
  const bajada = await fetch(`${DRIVE}/files/${r.drive_id}?alt=media`, { headers: { Authorization: "Bearer " + at } });
  if (!bajada.ok) throw await errorDrive(bajada);
  const it = lineas(bajada.body!);
  await sql.begin(async (tx) => {
    await it.next(); // encabezado
    for (const f of r.fuentes) {
      const cab = JSON.parse((await it.next()).value || "{}");
      if (cab.tabla !== f.nombre) throw new Err(500, "La copia no tiene la tabla " + f.nombre + ".");
      await tx.unsafe(`create temp table prueba on commit drop as ${f.consulta} limit 0`);
      for (let n = 0; n < f.filas;) {
        const lote: string[] = [];
        while (n < f.filas && lote.length < 500) { const l = await it.next(); if (l.done) throw new Err(500, "La copia está cortada."); lote.push(l.value); n++; }
        await tx.unsafe("insert into prueba select * from jsonb_populate_recordset(null::prueba, $1::text::jsonb)", ["[" + lote.join(",") + "]"]);
      }
      const [h] = await tx.unsafe(`select ${HUELLA} from prueba x`);
      if (h.filas !== f.filas || h.huella !== f.huella) throw new Err(500, "La prueba de recuperación no coincide en la tabla " + f.nombre + ".");
      await tx.unsafe("drop table prueba");
    }
  });
}
// Compara lo anotado como copiado con lo que de verdad hay en Drive; lo que falte se vuelve a copiar.
async function revisarArchivos(sql: Sql, at: string, c: Config) {
  const hay: string[] = [];
  let pageToken = "";
  do {
    const q = new URLSearchParams({ q: `'${c.carpeta_archivos}' in parents and trashed = false`, fields: "nextPageToken,files(id)", pageSize: "1000", ...(pageToken ? { pageToken } : {}) });
    const p = await drive(at, "GET", "/files?" + q);
    for (const f of p.files) hay.push(f.id);
    pageToken = p.nextPageToken || "";
  } while (pageToken);
  await sql`delete from public.respaldo_archivos where copiado_en is not null and drive_id <> all(${hay})`;
}
async function borrarViejas(sql: Sql, at: string) {
  const viejas = await sql`
    select fecha::text, drive_id from public.respaldos r
    where fecha < current_date - ${DIAS_DIARIAS}::int
      and fecha <> (select min(fecha) from public.respaldos m where m.verificado_en is not null and date_trunc('month', m.fecha) = date_trunc('month', r.fecha))
      and (select count(*) from public.respaldos where verificado_en > now() - interval '15 days') >= 7
    order by fecha limit 10`;
  for (const v of viejas) {
    if (v.drive_id) await drive(at, "DELETE", "/files/" + v.drive_id).catch((e) => { if (e.status !== 404) throw e; });
    await sql`delete from public.respaldos where fecha = ${v.fecha}`;
  }
}

// ---------- 3. archivos de pacientes ----------
// El nombre en Drive dice la versión y la ruta original, así se pueden recuperar aunque se pierda la base.
// Lo que se borra en la app queda en Drive.
export const nombreEnDrive = (bucket: string, ruta: string, etag: string) => etag.slice(0, 8) + "." + encodeURIComponent(bucket + "/" + ruta);

async function copiarArchivos(sql: Sql, at: string, c: Config) {
  const pend = await sql`select * from public.respaldo_pendientes() where not en_espera limit ${LOTE_ARCHIVOS}`;
  const t0 = Date.now();
  let bytes = 0;
  const copiar = async (o: (typeof pend)[number]) => {
    try {
      const { data, error } = await db.storage.from(o.bucket).download(o.ruta);
      if (error) throw new Err(502, "No se pudo leer de Supabase: " + error.message);
      const datos = new Uint8Array(await data.arrayBuffer());
      if (datos.length !== Number(o.bytes)) throw new Err(502, "El archivo no llegó completo desde Supabase.");
      const f = await subir(at, c.carpeta_archivos!, nombreEnDrive(o.bucket, o.ruta, o.etag), data.type || "application/octet-stream", datos);
      await sql`insert into public.respaldo_archivos (bucket, ruta, etag, drive_id, bytes, copiado_en)
        values (${o.bucket}, ${o.ruta}, ${o.etag}, ${f.id}, ${datos.length}, now())
        on conflict (bucket, ruta, etag) do update set drive_id = excluded.drive_id, bytes = excluded.bytes, copiado_en = now(), error = null`;
    } catch (e) {
      const st = (e as Err).status;
      if (st === 507 || st === 401 || st === 403 || st === 429) throw e; // problema de la cuenta, no del archivo
      await sql`insert into public.respaldo_archivos (bucket, ruta, etag, error, intentado_en)
        values (${o.bucket}, ${o.ruta}, ${o.etag}, ${(e as Error).message}, now())
        on conflict (bucket, ruta, etag) do update set error = excluded.error, intentado_en = now()`;
    }
  };
  for (let i = 0; i < pend.length;) {
    const grupo = [pend[i++]];
    while (i < pend.length && grupo.length < A_LA_VEZ && Number(grupo[0].bytes) < GRANDE && Number(pend[i].bytes) < GRANDE) grupo.push(pend[i++]);
    const pesa = grupo.reduce((s, o) => s + Number(o.bytes), 0);
    if (bytes && (Date.now() - t0 > LOTE_MS || bytes + pesa > LOTE_BYTES)) break;
    bytes += pesa;
    // espera a todo el grupo aunque uno falle, así no queda nada copiando por atrás
    const mal = (await Promise.allSettled(grupo.map(copiar))).find((x) => x.status === "rejected");
    if (mal) throw (mal as PromiseRejectedResult).reason;
  }
}

// ---------- un paso ----------
async function avanzar(sql: Sql, manual: boolean) {
  const [c] = await sql<Config[]>`update public.respaldo_config set ocupado_hasta = now() + interval '7 minutes'
    where id = 1 and refresh_token is not null and ocupado_hasta < now() returning *`;
  if (!c) {
    const [x] = await sql`select refresh_token is not null as conectado from public.respaldo_config where id = 1`;
    if (!x?.conectado) throw new Err(400, "Primero conectá Google Drive.");
    return { paso: "ocupado", sigue: true };
  }
  try {
    const [a] = await sql`select (now() at time zone 'America/Argentina/Buenos_Aires')::date::text as hoy, extract(hour from now() at time zone 'America/Argentina/Buenos_Aires')::int as hora`;
    const [r] = await sql`select fecha::text, drive_id, fuentes, intentos, verificado_en from public.respaldos where fecha = ${a.hoy}`;
    const [p] = await sql`select count(*)::int as n from public.respaldo_pendientes() where not en_espera`;
    const tocaBase = !r?.verificado_en && (manual || (a.hora >= HORA_COPIA && (r?.intentos ?? 0) < MAX_INTENTOS));
    let paso = "nada";
    if (tocaBase || p.n) {
      const at = (await tokenDesde({ grant_type: "refresh_token", refresh_token: c.refresh_token! })).access_token;
      if (tocaBase && !r?.drive_id) {
        paso = "base";
        await sql`insert into public.respaldos (fecha, intentos) values (${a.hoy}, 1) on conflict (fecha) do update set intentos = respaldos.intentos + 1`;
        await asegurarCarpetas(sql, at, c);
        await copiarBase(sql, at, c, a.hoy);
      } else if (tocaBase) {
        paso = "prueba";
        try { await probarBase(sql, at, r as unknown as { fecha: string; drive_id: string; fuentes: Fuente[] }); }
        catch (e) {
          // copia que no se puede recuperar: se descarta y la próxima vuelta hace otra
          await sql`update public.respaldos set drive_id = null where fecha = ${a.hoy}`;
          await drive(at, "DELETE", "/files/" + r.drive_id).catch(() => {});
          throw e;
        }
        await sql`update public.respaldos set verificado_en = now() where fecha = ${a.hoy}`;
        await revisarArchivos(sql, at, c);
        await borrarViejas(sql, at);
      } else {
        paso = "archivos";
        await asegurarCarpetas(sql, at, c);
        await copiarArchivos(sql, at, c);
      }
    }
    await sql`update public.respaldo_config set ultimo_error = null, ultimo_error_en = null where id = 1`;
    const [q] = await sql`select count(*)::int as n from public.respaldo_pendientes() where not en_espera`;
    return { paso, pendientes: q.n, sigue: paso === "base" || q.n > 0 };
  } catch (e) {
    await sql`update public.respaldo_config set ultimo_error = ${(e as Error).message}, ultimo_error_en = now() where id = 1`;
    throw e;
  } finally {
    await sql`update public.respaldo_config set ocupado_hasta = '-infinity' where id = 1`;
  }
}

// ---------- conexión con Google (una sola vez) ----------
async function conectar(sql: Sql) {
  if (!CLIENT_ID || !CLIENT_SECRET) throw new Err(500, "Falta configurar Google (GOOGLE_CLIENT_ID y GOOGLE_CLIENT_SECRET en Supabase).");
  const state = crypto.randomUUID() + crypto.randomUUID();
  await sql`update public.respaldo_config set oauth_estado = ${state}, oauth_en = now() where id = 1`;
  const u = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  u.search = new URLSearchParams({ client_id: CLIENT_ID, redirect_uri: REDIRECT, response_type: "code", scope: SCOPE, access_type: "offline", prompt: "consent select_account", state }).toString();
  return { url: u.toString() };
}
async function vuelta(sql: Sql, url: URL) {
  const back = (estado: string, msg = "") => Response.redirect(APP_URL + "?respaldo=" + estado + (msg ? "&msg=" + encodeURIComponent(msg) : ""), 302);
  try {
    if (url.searchParams.get("error")) return back("cancelado");
    const [c] = await sql<Config[]>`update public.respaldo_config set oauth_estado = null
      where id = 1 and oauth_estado = ${url.searchParams.get("state") || ""} and oauth_en > now() - interval '1 hour' returning *`;
    if (!c) return back("error", "El enlace venció. Probá conectar de nuevo.");
    const tk = await tokenDesde({ grant_type: "authorization_code", code: url.searchParams.get("code") || "", redirect_uri: REDIRECT });
    if (!tk.refresh_token) return back("error", "Google no dio permiso permanente. Probá conectar de nuevo.");
    if (!(tk.scope || "").split(" ").includes(SCOPE)) return back("error", "Faltó tildar el permiso de Google Drive. Probá conectar de nuevo.");
    const email = (await drive(tk.access_token, "GET", "/about?fields=user")).user?.emailAddress || "";
    // otra cuenta: carpetas nuevas (asegurarCarpetas las crea y vuelve a copiar todo)
    const misma = email === c.email;
    await sql`update public.respaldo_config set refresh_token = ${tk.refresh_token}, email = ${email}, conectado_en = now(), ultimo_error = null, ultimo_error_en = null,
      carpeta_base = ${misma ? c.carpeta_base : null}, carpeta_archivos = ${misma ? c.carpeta_archivos : null} where id = 1`;
    if (!misma) { await sql`delete from public.respaldos`; await sql`delete from public.respaldo_archivos`; }
    return back("ok");
  } catch (e) {
    return back("error", (e as Error).message);
  }
}

async function exigirAdmin(req: Request) {
  const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!jwt) throw new Err(401, "Falta la sesión.");
  const { data, error } = await db.auth.getUser(jwt);
  if (error || !data.user) throw new Err(401, "La sesión venció. Volvé a ingresar.");
  const { data: p } = await db.from("personal").select("rol,activo").eq("user_id", data.user.id).maybeSingle();
  if (!p?.activo || p.rol !== "admin") throw new Err(403, "Solo para administradores.");
}

export async function handler(req: Request): Promise<Response> {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  const url = new URL(req.url);
  const sql = postgres(Deno.env.get("SUPABASE_DB_URL") ?? "", { max: 1, prepare: false, connection: { TimeZone: "UTC" }, onnotice: () => {} });
  try {
    if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) return await vuelta(sql, url);
    if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
    const b = await req.json().catch(() => ({}));
    const secreto = req.headers.get("x-respaldo");
    if (secreto) {
      const [c] = await sql`select 1 from public.respaldo_config where id = 1 and secreto = ${secreto}`;
      if (!c || b.accion !== "avanzar") throw new Err(403, "No autorizado.");
      return json(await avanzar(sql, false));
    }
    await exigirAdmin(req);
    if (b.accion === "conectar") return json(await conectar(sql));
    if (b.accion === "avanzar") return json(await avanzar(sql, true));
    return json({ error: "Acción desconocida" }, 400);
  } catch (e) {
    const st = e instanceof Err ? e.status : 500;
    return json({ error: (e as Error).message }, st >= 400 && st < 600 ? st : 500);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

if (!Deno.env.get("RESPALDO_TEST")) Deno.serve(handler);

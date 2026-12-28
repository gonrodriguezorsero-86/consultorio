// RN Consultorio · recuperar la app desde un respaldo de Google Drive. Ver respaldos/LEEME.md.
// Carga la copia en un proyecto de Supabase NUEVO (se niega si ya tiene pacientes).
//
//   deno run -A respaldos/restaurar.ts <rn-base-AAAA-MM-DD.ndjson.gz> <carpeta "Archivos de pacientes" descargada>
//
// Variables: DB_URL (conexión a la base nueva), SUPABASE_URL y SUPABASE_SECRET_KEY del proyecto nuevo.
import { createClient } from "npm:@supabase/supabase-js@2";
import postgres from "npm:postgres@3";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const [base, carpeta] = Deno.args;
if (!base || !carpeta) { console.error("Uso: deno run -A respaldos/restaurar.ts <copia.ndjson.gz> <carpeta de archivos>"); Deno.exit(2); }
const falta = ["DB_URL", "SUPABASE_URL", "SUPABASE_SECRET_KEY"].filter((k) => !Deno.env.get(k));
if (falta.length) { console.error("Faltan variables: " + falta.join(", ")); Deno.exit(2); }

const sql = postgres(Deno.env.get("DB_URL")!, { max: 1, prepare: false, connection: { TimeZone: "UTC" }, onnotice: () => {} });
const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SECRET_KEY")!, { auth: { persistSession: false, autoRefreshToken: false } });

// ---------- leer la copia ----------
const lineas = new TextDecoder().decode(gunzipSync(await Deno.readFile(base))).split("\n");
console.log("Copia del", JSON.parse(lineas[0]).creado);
const datos = new Map<string, { filas: string[]; huella: string }>();
for (let i = 1; i < lineas.length && lineas[i];) {
  const cab = JSON.parse(lineas[i++]);
  datos.set(cab.tabla, { filas: lineas.slice(i, i + cab.filas), huella: cab.huella });
  i += cab.filas;
}
const id = (s: string) => '"' + s.replaceAll('"', '""') + '"';

const [{ n }] = await sql`select count(*)::int as n from public.pacientes`;
if (n) { console.error(`La base de destino ya tiene ${n} pacientes. Solo se recupera en un proyecto nuevo.`); Deno.exit(1); }

// ---------- usuarios (sin contraseña: cada uno la define de nuevo) ----------
for (const l of datos.get("auth.users")!.filas) {
  const u = JSON.parse(l);
  const { error } = await sb.auth.admin.createUser({ id: u.id, email: u.email, email_confirm: true, user_metadata: u.raw_user_meta_data ?? {} });
  if (error && !/already/i.test(error.message)) throw new Error("Usuario: " + error.message);
}

// ---------- tablas ----------
const tablas = [...datos.keys()].filter((t) => t.startsWith("public.")).map((t) => t.slice(7));
const destino = new Set((await sql`select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p')`).map((x) => x.relname));
const ausentes = tablas.filter((t) => !destino.has(t));
if (ausentes.length) throw new Error("En la base nueva faltan estas tablas (correr todo supabase.sql primero): " + ausentes.join(", "));
// primero las tablas a las que otras apuntan
const refs = await sql`select c.relname as hija, p.relname as madre from pg_constraint k join pg_class c on c.oid = k.conrelid join pg_class p on p.oid = k.confrelid
  where k.contype = 'f' and k.connamespace = 'public'::regnamespace and p.relnamespace = 'public'::regnamespace and c.oid <> p.oid`;
const orden: string[] = [];
while (orden.length < tablas.length) {
  const listas = tablas.filter((t) => !orden.includes(t) && refs.every((r) => r.hija !== t || !tablas.includes(r.madre) || orden.includes(r.madre)));
  if (!listas.length) throw new Error("Hay tablas que se apuntan entre sí; hay que cargarlas a mano.");
  orden.push(...listas);
}
await sql.begin(async (tx) => {
  for (const t of orden) await tx.unsafe(`alter table public.${id(t)} disable trigger user`);
  for (const t of [...orden].reverse()) await tx.unsafe(`delete from public.${id(t)}`);
  for (const t of orden) {
    const { filas, huella } = datos.get("public." + t)!;
    const cols = await tx`select attname as c, attidentity <> '' as auto from pg_attribute where attrelid = ${"public." + id(t)}::regclass and attnum > 0 and not attisdropped and attgenerated = ''`;
    const claves = filas.length ? Object.keys(JSON.parse(filas[0])) : [];
    const sobran = claves.filter((k) => !cols.some((c) => c.c === k));
    if (sobran.length) console.warn(`  aviso: ${t} no tiene en la base nueva: ${sobran.join(", ")}`);
    const usar = cols.filter((c) => claves.includes(c.c)).map((c) => id(c.c)).join(", ");
    for (let i = 0; i < filas.length; i += 500) {
      await tx.unsafe(`insert into public.${id(t)} (${usar}) overriding system value select ${usar} from jsonb_populate_recordset(null::public.${id(t)}, $1::text::jsonb)`, ["[" + filas.slice(i, i + 500).join(",") + "]"]);
    }
    for (const c of cols.filter((c) => c.auto)) {
      await tx.unsafe(`select setval(pg_get_serial_sequence('public.${id(t)}', '${c.c}'), coalesce((select max(${id(c.c)}) from public.${id(t)}), 0) + 1, false)`);
    }
    const [h] = await tx.unsafe(`select count(*)::int as filas, coalesce(md5(string_agg(md5(to_jsonb(x)::text), '' order by md5(to_jsonb(x)::text))), '') as huella from public.${id(t)} x`);
    if (h.filas !== filas.length) throw new Error(`${t}: se cargaron ${h.filas} de ${filas.length} filas.`);
    console.log(`  ${t}: ${h.filas} filas${h.huella === huella ? ", idénticas" : ", con columnas distintas a las de la copia"}`);
  }
  for (const t of orden) await tx.unsafe(`alter table public.${id(t)} enable trigger user`);
  // la base nueva todavía no tiene Drive conectado: las copias se anotan de nuevo desde cero
  for (const t of ["respaldos", "respaldo_archivos"]) if (destino.has(t)) await tx.unsafe(`delete from public.${t}`);
});

// ---------- archivos ----------
const enDisco = new Map<string, string>();
async function recorrer(dir: string) {
  for await (const f of Deno.readDir(dir)) f.isDirectory ? await recorrer(dir + "/" + f.name) : enDisco.set(f.name, dir + "/" + f.name);
}
await recorrer(carpeta);
let ok = 0;
const mal: string[] = [];
for (const l of datos.get("storage.objects")!.filas) {
  const o = JSON.parse(l);
  const ruta = enDisco.get(o.etag.slice(0, 8) + "." + encodeURIComponent(o.bucket_id + "/" + o.name));
  if (!ruta) { mal.push(o.name + ": no está en la carpeta"); continue; }
  const cuerpo = await Deno.readFile(ruta);
  if (cuerpo.length !== o.size) { mal.push(o.name + ": tamaño distinto"); continue; }
  if (/^[0-9a-f]{32}$/.test(o.etag) && createHash("md5").update(cuerpo).digest("hex") !== o.etag) console.warn("  aviso: " + o.name + " no coincide con su huella original");
  const { error } = await sb.storage.from(o.bucket_id).upload(o.name, cuerpo, { contentType: o.mime || "application/octet-stream", upsert: true });
  if (error) mal.push(o.name + ": " + error.message); else ok++;
}
console.log(`Archivos recuperados: ${ok}.` + (mal.length ? ` Con problemas: ${mal.length}` : ""));
mal.forEach((m) => console.log("  " + m));
await sql.end();
Deno.exit(mal.length ? 1 : 0);

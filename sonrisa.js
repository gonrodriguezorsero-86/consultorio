// RN Consultorio · diseño de sonrisa dentro de la ficha. La herramienta vive en sonrisa/ y corre en un iframe
// para que sus estilos no se mezclen con la app; este módulo la conecta con los archivos del paciente.
// Cada diseño es una fila de "archivos" con este mime: el estado va en "nota" y las dos fotos en un archivo de Storage.
export const MIME_SONRISA = 'application/x-rn-sonrisa';

const ok = async p => { const { data, error } = await p; if (error) throw error; return data; };
const fecha = f => new Date(f).toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', year: '2-digit' });
const base64 = b => new Promise((o, m) => { const r = new FileReader(); r.onload = () => o(r.result.split(',')[1]); r.onerror = () => m(r.error); r.readAsDataURL(b); });

export function montarSonrisa({ sb, contenedor, paciente, sede, errMsg, toast, subirFoto }) {
  const bucket = () => sb.storage.from('pacientes');
  const leer = async ruta => ok(bucket().download(ruta));
  let marco = null, fila = null, lista = [], abriendo = 0, vivo = true;

  contenedor.innerHTML = `<div class="son-bar"><select aria-label="Diseños guardados"></select><button type="button" class="btn ghost" data-a="nuevo">+ Diseño nuevo</button><button type="button" class="btn danger" data-a="borrar">Borrar</button><span class="hint" role="status"></span></div><div class="son-m"></div>`;
  const sel = contenedor.querySelector('select'), est = contenedor.querySelector('[role=status]'), borrar = contenedor.querySelector('[data-a=borrar]');

  function pintarBarra() {
    sel.innerHTML = (fila ? '' : '<option value="">Diseño nuevo</option>') + lista.map((x, i) => `<option value="${x.id}">Diseño del ${fecha(x.creado)}${lista.some((y, j) => j !== i && fecha(y.creado) === fecha(x.creado)) ? ` (${lista.length - i})` : ''}</option>`).join('');
    sel.value = fila ? fila.id : ''; borrar.hidden = !fila; borrar.dataset.c = ''; borrar.textContent = 'Borrar';
  }

  // Lo que usa la herramienta desde adentro del iframe. Queda atado a un diseño: si se cambia de diseño, se arma otro.
  function puente(f) {
    let mia = f;
    const decir = t => { if (marco && marco.rnFicha === p) { est.textContent = t; est.classList.toggle('bad', /^No se/.test(t)); } };
    const p = {
      pacienteId: paciente.id, estado: decir, guardado: () => !!mia,
      async cargar() { return mia ? { S: JSON.parse(mia.nota).S, fotos: JSON.parse(await (await leer(mia.ruta)).text()) } : null; },
      async guardar({ S, fotos }) {
        decir('Guardando…');
        let ruta = null;
        try {
          const cambios = { nota: JSON.stringify({ S }) };
          if (fotos) {
            const b = new Blob([JSON.stringify(fotos)], { type: 'application/json' });
            ruta = `${sede}/${paciente.id}/${Date.now()}-${Math.random().toString(36).slice(2, 6)}-diseno-sonrisa.json`;
            await ok(bucket().upload(ruta, b, { contentType: 'application/json', upsert: false }));
            Object.assign(cambios, { ruta, tamano: b.size });
          }
          if (mia) {
            const r = await ok(sb.from('archivos').update(cambios).eq('id', mia.id).select());
            if (!r.length) throw new Error('Este diseño se borró desde otro equipo.');
            const vieja = mia.ruta; Object.assign(mia, r[0]);
            if (ruta) bucket().remove([vieja]).catch(() => {});
          } else {
            mia = await ok(sb.from('archivos').insert({ sede_id: sede, paciente_id: paciente.id, tipo: 'otro', nombre: 'Diseño de sonrisa', mime: MIME_SONRISA, ...cambios }).select().single());
            lista.unshift(mia);
            if (marco && marco.rnFicha === p) fila = mia;
            pintarBarra();
          }
          decir('Guardado ✓');
        } catch (e) {
          if (ruta) bucket().remove([ruta]).catch(() => {});
          decir('No se pudo guardar'); toast('Diseño de sonrisa: ' + errMsg(e), true); throw e;
        }
      },
      async archivos(tipo) {
        const l = (await ok(sb.from('archivos').select('id,nombre,ruta,creado').eq('paciente_id', paciente.id).eq('tipo', tipo).order('creado', { ascending: false })))
          .filter(x => (tipo === 'foto' ? /\.(jpe?g|png|webp|gif)$/i : /\.(stl|ply)$/i).test(x.nombre));
        const urls = {};
        if (tipo === 'foto' && l.length) for (const x of await ok(bucket().createSignedUrls(l.map(a => a.ruta), 3600)) || []) urls[x.path] = x.signedUrl;
        return l.map(x => ({ id: x.id, nombre: x.nombre, fecha: fecha(x.creado), url: urls[x.ruta] }));
      },
      async bajar(id) { const a = await ok(sb.from('archivos').select('nombre,ruta').eq('id', id).single()); return new File([await leer(a.ruta)], a.nombre); },
      subirFoto,
      async ia(pedido, imagenes) {
        const { data, error } = await sb.functions.invoke('ia', { body: { accion: 'sonrisa', pedido, imagenes: await Promise.all(imagenes.map(base64)) } });
        if (!error && data && !data.error) return data;
        let m = (data && data.error) || error.message;
        try { m = (await error.context.json()).error || m; } catch (_) { /* queda el mensaje general */ }
        // la versión anterior de la función no conoce este pedido y contesta que no llegó la foto
        throw new Error(/^La foto no llegó/.test(m) ? 'Falta actualizar la función "ia" en Supabase. Mientras tanto podés trabajar a mano.' : m);
      },
    };
    return p;
  }

  function abrir(f) {
    fila = f; est.textContent = ''; pintarBarra();
    marco = document.createElement('iframe'); marco.title = 'Diseño de sonrisa'; marco.rnFicha = puente(f); marco.src = 'sonrisa/index.html';
    contenedor.querySelector('.son-m').replaceChildren(marco);
  }
  const herramienta = () => { try { return marco && marco.contentWindow && marco.contentWindow.sonrisa; } catch (_) { return null; } };
  const guardar = async () => { const h = herramienta(); return h ? h.guardar() : true; };
  const pendiente = () => { const h = herramienta(); return !!(h && h.pendiente()); };

  async function cambiar(f) {
    const n = ++abriendo; if (!await guardar()) { pintarBarra(); return; }
    if (vivo && n === abriendo) abrir(f);
  }
  sel.onchange = () => cambiar(lista.find(x => x.id === sel.value) || null);
  contenedor.querySelector('[data-a=nuevo]').onclick = () => cambiar(null);
  borrar.onclick = async () => {
    if (!fila) return;
    if (!borrar.dataset.c) { borrar.dataset.c = '1'; borrar.textContent = '¿Seguro?'; return; }
    const f = fila; borrar.disabled = true;
    try {
      await guardar(); // que no quede un guardado a medio camino
      await ok(sb.from('archivos').delete().eq('id', f.id)); await bucket().remove([f.ruta]);
      lista = lista.filter(x => x.id !== f.id); toast('Diseño borrado.'); if (vivo) abrir(lista[0] || null);
    } catch (e) { toast(errMsg(e), true); }
    borrar.disabled = false;
  };

  (async () => {
    est.textContent = 'Cargando…';
    try {
      const l = await ok(sb.from('archivos').select('*').eq('paciente_id', paciente.id).eq('mime', MIME_SONRISA).order('creado', { ascending: false }));
      if (!vivo) return; lista = l; abrir(lista[0] || null);
    } catch (e) { est.textContent = 'No se pudieron cargar los diseños: ' + errMsg(e); }
  })();

  return { guardar, pendiente, avisar(t) { est.textContent = t; est.classList.add('bad'); }, desmontar() { vivo = false; contenedor.innerHTML = ''; marco = null; } };
}

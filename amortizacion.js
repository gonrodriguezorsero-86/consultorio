// Amortización de equipos: cuánto vale hoy cada compra y cuánto falta para que se pague sola.
// Los equipos salen de los egresos con categoría "Equipamiento (inversión)". agrupar() y amortizar() no tocan la pantalla ni la base.
import { calcular, FAMILIAS, EQUIPO, norm, num, suma, dia, ymd } from './rentabilidad.js';

const VIDA = 5, DIA = 864e5;   // años de vida útil si no se elige otra
const CORONAS = 'Coronas, incrustaciones y prótesis';
const dias = (a, b) => Math.round((+dia(b) - +dia(a)) / DIA);
const masDias = (f, n) => { const x = dia(f); x.setDate(x.getDate() + n); return ymd(x); };

/* ---------- de los egresos a los equipos ---------- */
// "segunda cuota de destiladora" y "Destiladora en 6 cuotas, total 299.000" son el mismo equipo
const SOBRAN = new Set('cuota cuotas primera primer segunda segundo tercera tercer cuarta quinta sexta septima octava novena decima ultima ultimo de del la el los las en a por con y total pago pague pagamos pagado saldo sena anticipo compra compramos compre usd dolar dolares peso pesos cada una'.split(' '));
export function nombreEquipo(concepto){
  const l = String(concepto || '').split(/[\s,;:()$·]+/).filter(w => w && !/^[\d.,/°ªº%-]+$/.test(w) && !SOBRAN.has(norm(w)));
  const s = l.join(' '); return s ? s[0].toUpperCase() + s.slice(1) : 'Equipo';
}
function totalEscrito(concepto){ const m = /total\D{0,6}(\d{1,3}(?:\.\d{3})+|\d+)/.exec(norm(concepto)); return m ? +m[1].replace(/\./g, '') : 0; }
/* cfg: { items:{clave:{ nombre, inicio, vida, precio, modo, trats, mes }}, de:{egreso:clave}, previos:[{ id, nombre, fecha, monto }] } */
export function agrupar(movs, cfg = {}){
  const items = cfg.items || {}, de = cfg.de || {}, G = new Map(), actual = {};
  const sumar = (k, nombre, p) => { const g = G.get(k) || { k, nombre, pagos: [] }; g.pagos.push(p); G.set(k, g); return g; };
  movs.filter(m => m.tipo === 'egreso' && m.categoria === EQUIPO).sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.id).localeCompare(String(b.id))).forEach(m => {
    const n = nombreEquipo(m.concepto), clave = norm(n), p = { id: m.id, fecha: m.fecha, monto: +m.monto || 0, concepto: m.concepto || '' };
    if (de[m.id]) return sumar(de[m.id], n, p);
    // el mismo nombre más de un año después es otra compra; sin nombre, cada egreso va aparte
    const a = actual[clave];
    if (n !== 'Equipo' && a && dias(a.ultima, m.fecha) <= 365){ a.ultima = m.fecha; return sumar(a.k, n, p); }
    actual[clave] = { k: a || n === 'Equipo' ? 'mov:' + m.id : clave, ultima: m.fecha };
    sumar(actual[clave].k, n, p);
  });
  (cfg.previos || []).forEach(p => sumar('previo:' + p.id, p.nombre, { id: 'previo:' + p.id, fecha: p.fecha, monto: num(p.monto), concepto: '', previo: true }));
  return [...G.values()].map(g => {
    const c = items[g.k] || {}, pagado = suma(g.pagos, p => p.monto), nombre = c.nombre || g.nombre;
    const corona = /fresadora|escaner|scanner|impresora/.test(norm(nombre));
    return { ...g, nombre, pagado, costo: Math.max(pagado, num(c.precio) || Math.max(0, ...g.pagos.map(p => totalEscrito(p.concepto)))), inicio: c.inicio || g.pagos[0].fecha,
      vida: Math.min(30, num(c.vida)) || VIDA, modo: c.modo || (corona ? 'trat' : 'tiempo'), supuesto: !c.modo && corona, trats: c.trats || (corona ? [CORONAS] : []), mes: num(c.mes) };
  });
}

/* ---------- la cuenta ---------- */
// lo que dejaron los tratamientos desde que cada equipo se usa; si dos equipos comparten uno, se reparte según lo que costaron
export function recuperado(equipos, { hoy, ...base }){
  const L = equipos.filter(e => e.modo === 'trat' && e.trats.length && e.inicio <= hoy), out = {};
  L.forEach(e => out[e.k] = 0);
  const cortes = [...new Set(L.map(e => e.inicio))].sort();
  // sin los equipos: la compra que se está recuperando no puede restarse también como gasto
  const movs = (base.movs || []).filter(m => m.categoria !== EQUIPO);
  cortes.forEach((d, i) => {
    const h = cortes[i + 1] ? masDias(cortes[i + 1], -1) : hoy, r = calcular({ ...base, movs, d, h }), puestos = L.filter(e => e.inicio <= d);
    r.tratamientos.forEach(t => {
      const usan = puestos.filter(e => e.trats.includes(t.n)), total = suma(usan, e => e.costo);
      usan.forEach(e => out[e.k] += t.queda * (total ? e.costo / total : 1 / usan.length));
    });
  });
  return out;
}
export function amortizar(e, hoy, rec){
  const a = dia(e.inicio), fin = ymd(new Date(a.getFullYear(), a.getMonth() + Math.round(e.vida * 12), a.getDate(), 12));
  const total = dias(e.inicio, fin), van = Math.max(0, Math.min(total, dias(e.inicio, hoy))), porDia = e.costo / total;
  const r = { fin, total, van, quedan: total - van, porDia, vale: e.costo - porDia * van, usado: total ? van / total : 1 };
  if (e.modo === 'tiempo' || e.modo === 'trat' && !e.trats.length || e.modo === 'mes' && !e.mes) return r;
  const uso = Math.max(0, dias(e.inicio, hoy)), ritmo = e.modo === 'mes' ? e.mes * 12 / 365 : uso ? (rec || 0) / uso : 0;
  const junto = Math.max(0, e.modo === 'mes' ? ritmo * uso : rec || 0), falta = Math.max(0, e.costo - junto);
  // con pocos días de uso el ritmo todavía no dice nada
  const pronto = e.modo === 'trat' && uso < 30, faltanDias = falta && ritmo > 0 && !pronto ? Math.ceil(falta / ritmo) : null;
  return { ...r, junto, falta, ritmo, pronto, faltanDias, cuando: faltanDias != null && faltanDias < 36500 ? masDias(hoy, faltanDias) : null };
}

/* ---------- pantalla ---------- */
export function montarEquipos(app){
  const { $, esc, toast, errMsg, plata, todas, cargarMis, guardarMis } = app;
  let crudo = null, turno = 0; const abiertos = new Set();
  const cfg = () => { const c = app.mis.equipos ||= {}; c.items ||= {}; c.de ||= {}; c.previos ||= []; return c; };
  const item = k => cfg().items[k] ||= {};
  const fecha = f => { const x = dia(f); return x.getDate() + '/' + (x.getMonth() + 1) + '/' + x.getFullYear(); };
  const n0 = n => Math.round(n).toLocaleString('es-AR'), nd = n => n0(n) + (Math.round(n) === 1 ? ' día' : ' días');
  const barra = (p, c) => `<div style="height:10px;background:#efeee8;border-radius:6px;margin:8px 0 6px"><div style="height:10px;border-radius:6px;width:${Math.max(0, Math.min(100, p * 100))}%;background:var(${c})"></div></div>`;

  async function pintar(){
    const yo = ++turno, hoy = ymd(new Date());
    await cargarMis();
    const eq = await todas('movimientos', 'id,fecha,tipo,categoria,concepto,monto', x => x.eq('categoria', EQUIPO).order('id'));
    const usan = agrupar(eq, cfg()).filter(e => e.modo === 'trat' && e.trats.length && e.inicio <= hoy);
    let datos = null;
    if (usan.length){
      const min = usan.map(e => e.inicio).sort()[0], d = masDias(min, -75);
      const [pagos, movs, turnos] = await Promise.all([
        todas('pagos', 'id,fecha,monto,concepto,paciente_id,profesional_id,turno_id', x => x.gte('fecha', d).order('id')),
        todas('movimientos', 'id,fecha,tipo,categoria,concepto,monto,profesional_id,turno_id', x => x.gte('fecha', min).order('id')),
        todas('turnos', 'id,inicio,fin,estado,motivo,cierre,paciente_id,profesional_id', x => x.gte('inicio', dia(d).toISOString()).order('id'))
      ]);
      datos = { pagos, movs, turnos };
    }
    if (yo !== turno) return;
    crudo = { eq, datos, hoy }; dibujar(true);
  }

  function cuentas(){
    const L = agrupar(crudo.eq, cfg()), { hoy, datos } = crudo;
    const rec = datos ? recuperado(L, { ...datos, hoy, profs: app.S.prof, datos: app.datosRent() }) : {};
    return L.map(e => ({ ...e, a: amortizar(e, hoy, rec[e.k]) })).sort((x, y) => y.inicio.localeCompare(x.inicio));
  }

  function resultado(e){
    const a = e.a, cuotas = e.costo > e.pagado + 1 ? `<p class="hint" style="margin:6px 0 0">Llevás pagado ${plata(e.pagado)} de ${plata(e.costo)}.</p>` : '';
    const futuro = e.inicio > crudo.hoy;
    const tiempo = futuro ? `Empieza a contar el ${fecha(e.inicio)}.` : a.quedan ? `Hoy vale ${plata(a.vale)}. Pierde ${plata(a.porDia)} por día y le quedan ${nd(a.quedan)} de vida útil, hasta el ${fecha(a.fin)}.` : `Terminó su vida útil el ${fecha(a.fin)}.`;
    if (a.junto == null) return `<div style="font:600 20px var(--head)">${a.quedan ? 'Falta amortizar ' + plata(a.vale) : 'Ya está amortizado'}</div>${barra(a.usado, '--acc')}<p style="margin:0;font-size:14px">${tiempo}</p>${cuotas}`;
    const como = e.modo === 'mes' ? `lo que calculaste, ${plata(e.mes)} por mes` : `lo que dejaron ${e.trats.map(esc).join(' y ')}`;
    const ritmo = futuro ? '' : !a.falta ? '' : a.pronto ? 'Con menos de 30 días de uso todavía no se puede estimar la fecha.' : a.cuando ? `A este ritmo (${plata(a.ritmo)} por día) faltan unos <b>${nd(a.faltanDias)}</b>: cerca del ${fecha(a.cuando)}.` : 'Por ahora no está recuperando nada.';
    return `<div style="font:600 20px var(--head);color:var(${a.falta ? '--ink' : '--ok'})">${a.falta ? 'Te falta recuperar ' + plata(a.falta) : 'Ya se pagó solo'}</div>${barra(e.costo ? a.junto / e.costo : 1, '--ok')}
      <p style="margin:0;font-size:14px">Recuperaste ${plata(a.junto)} de ${plata(e.costo)}, según ${como}. ${ritmo}</p>
      <p class="hint" style="margin:6px 0 0">${tiempo}</p>${cuotas}
      ${e.supuesto ? '<p class="hint" style="margin:6px 0 0;color:#7a6100">Supuse en qué tratamientos lo usás. Confirmalo o cambialo en "Ajustar".</p>' : ''}`;
  }

  function ajustes(e, L){
    const c = cfg().items[e.k] || {}, op = (v, t) => `<option value="${v}"${e.modo === v ? ' selected' : ''}>${t}</option>`;
    return `<details${abiertos.has(e.k) ? ' open' : ''} style="margin-top:10px"><summary class="link" style="cursor:pointer;font-size:13px">Ajustar</summary>
      <div style="display:flex;flex-direction:column;gap:10px;margin-top:8px">
      <label>Nombre<input data-c="nombre" value="${esc(e.nombre)}" autocomplete="off"></label>
      <div class="row"><label>Se usa desde<input data-c="inicio" type="date" value="${esc(e.inicio)}"></label><label>Vida útil (años)<input data-c="vida" type="number" min="1" max="30" step="1" inputmode="numeric" value="${e.vida}"></label></div>
      <label>Precio total, si lo pagás en cuotas<input data-c="precio" type="number" min="0" step="1000" inputmode="numeric" placeholder="${Math.round(e.costo)}" value="${c.precio ?? ''}"></label>
      <label>Cómo se recupera<select data-c="modo">${op('trat', 'Con lo que dejan los tratamientos donde se usa')}${op('mes', 'Con un monto por mes que me ahorra o me suma')}${op('tiempo', 'Solo por tiempo (no genera plata directa)')}</select></label>
      ${e.modo === 'mes' ? `<label>Cuánto te ahorra o te suma por mes ($)<input data-c="mes" type="number" min="0" step="1000" inputmode="numeric" value="${c.mes ?? ''}"></label>` : ''}
      ${e.modo === 'trat' ? `<div><span class="hint" style="font-size:13px">Tratamientos donde lo usás</span>${FAMILIAS.map(f => `<label class="chk" style="font-size:13px;margin-top:4px"><input type="checkbox" data-trat="${esc(f)}"${e.trats.includes(f) ? ' checked' : ''}> ${esc(f)}</label>`).join('')}</div>` : ''}
      ${e.pagos[0].previo ? `<button type="button" class="link" data-quitar style="align-self:flex-start;font-size:13px;color:var(--bad)">Quitar este equipo</button>`
        : `<div><span class="hint" style="font-size:13px">Pagos cargados en egresos</span><table class="capas"><tbody>${e.pagos.map(p => `<tr><td>${fecha(p.fecha)} · ${plata(p.monto)}<div class="hint">${esc(p.concepto)}</div></td><td style="width:45%"><select data-pago="${esc(p.id)}" aria-label="A qué equipo corresponde este pago">${L.filter(x => !x.pagos[0].previo).map(x => `<option value="${esc(x.k)}"${x.k === e.k ? ' selected' : ''}>${esc(x.nombre)}</option>`).join('')}${e.pagos.length > 1 ? `<option value="mov:${esc(p.id)}">Es otro equipo aparte</option>` : ''}</select></td></tr>`).join('')}</tbody></table></div>`}
      </div></details>`;
  }

  function dibujar(todo){
    if (!crudo) return;
    const L = cuentas(), rec = L.filter(e => e.a.junto != null);
    $('#eq-res').innerHTML = `<div><span>Invertido en equipos</span><b>${plata(suma(L, e => e.costo))}</b><span>${L.length} ${L.length === 1 ? 'equipo' : 'equipos'}</span></div>
      <div><span>Te falta recuperar</span><b>${rec.length ? plata(suma(rec, e => e.a.falta)) : '—'}</b><span>de los que generan plata</span></div>
      <div><span>Valen hoy</span><b>${plata(suma(L, e => e.a.vale))}</b><span>por el tiempo de uso</span></div>
      <div><span>Desgaste por día</span><b>${plata(suma(L, e => e.inicio <= crudo.hoy && e.a.quedan ? e.a.porDia : 0))}</b><span>ya descontado en Rentabilidad</span></div>`;
    if (todo) $('#eq-list').innerHTML = L.map(e => `<div class="card" data-eq="${esc(e.k)}"><h3>${esc(e.nombre)}</h3><div data-res style="margin-top:6px"></div>${ajustes(e, L)}</div>`).join('') || '<p class="hint">Todavía no hay equipos. Cargá la compra en + Egreso con la categoría "Equipamiento (inversión)" y aparece acá sola.</p>';
    document.querySelectorAll('#eq-list [data-eq]').forEach(c => { const e = L.find(x => x.k === c.dataset.eq); if (e) c.querySelector('[data-res]').innerHTML = resultado(e); });
    $('#eq-nota').hidden = !L.some(e => e.modo === 'trat');
  }

  const caja = $('#fn-equipos'), rehacer = () => pintar().catch(err => toast(errMsg(err), true));
  caja.addEventListener('toggle', e => { const c = e.target.closest('[data-eq]'); if (c) abiertos[e.target.open ? 'add' : 'delete'](c.dataset.eq); }, true);
  caja.addEventListener('input', e => {
    const t = e.target, c = t.closest('[data-eq]'), k = t.dataset.c; if (!c || !['vida', 'precio', 'mes'].includes(k)) return;
    const it = item(c.dataset.eq); if (t.value === '') delete it[k]; else it[k] = Math.max(0, num(t.value));
    dibujar(); guardarMis();
  });
  caja.addEventListener('change', e => {
    const t = e.target, c = t.closest('[data-eq]'); if (!c) return;
    const k = c.dataset.eq, campo = t.dataset.c;
    if (t.dataset.trat){
      const e0 = agrupar(crudo.eq, cfg()).find(x => x.k === k), it = item(k);
      it.modo = 'trat'; it.trats = FAMILIAS.filter(f => f === t.dataset.trat ? t.checked : e0.trats.includes(f));
    } else if (t.dataset.pago){ cfg().de[t.dataset.pago] = t.value; abiertos.add(t.value); }
    else if (['nombre', 'inicio', 'modo'].includes(campo)){ const v = t.value.trim(); if (v) item(k)[campo] = v; else delete item(k)[campo]; }
    else return;
    guardarMis(); rehacer();
  });
  caja.addEventListener('click', e => {
    const t = e.target; if (!('quitar' in t.dataset)) return;
    if (t.dataset.ok !== '1'){ t.dataset.ok = '1'; t.textContent = '¿Quitarlo?'; return; }
    const k = t.closest('[data-eq]').dataset.eq; cfg().previos = cfg().previos.filter(p => 'previo:' + p.id !== k); delete cfg().items[k]; guardarMis(); rehacer();
  });
  $('#f-eqprev').onsubmit = e => {
    e.preventDefault(); const f = e.target;
    cfg().previos.push({ id: crypto.randomUUID(), nombre: f.nombre.value.trim(), fecha: f.fecha.value, monto: +f.monto.value });
    f.reset(); f.closest('details').open = false; guardarMis(); toast('Equipo agregado.'); rehacer();
  };
  // para Rentabilidad: la vida útil de cada compra y los equipos anteriores a la app
  function paraRentabilidad(movs){
    const vidas = {}, extra = [];
    agrupar(movs, cfg()).forEach(g => g.pagos.forEach(p => { vidas[p.id] = Math.round(g.vida * 12); if (p.previo) extra.push({ id: p.id, fecha: p.fecha, monto: p.monto, tipo: 'egreso', categoria: EQUIPO, concepto: g.nombre }); }));
    return { vidas, extra };
  }
  return { pintar, paraRentabilidad };
}

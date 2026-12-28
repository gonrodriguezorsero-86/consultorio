// Asesor financiero: con lo que queda en el consultorio y las tasas del día, dice si conviene ahorrar, invertir, cancelar deudas o tomar un crédito.
// aconsejar(), evaluarCompra() y opciones() no tocan la pantalla ni la red, para poder probarlas solas.
// Las tasas las lee el navegador de ArgentinaDatos (copia pública de los datos del BCRA y de los tarifarios). Nunca se manda nada del consultorio.

const num = v => { const n = typeof v === 'number' ? v : parseFloat(String(v ?? '').replace(',', '.')); return Number.isFinite(n) ? n : 0; };
const suma = (l, f) => l.reduce((s, x) => s + (+f(x) || 0), 0);
const dia = s => new Date(s + 'T12:00:00');
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const pc = v => (Math.round(v * 1000) / 10).toLocaleString('es-AR') + '%';
const MESES_COLCHON = 3;      // meses de gastos que conviene tener siempre a mano
const PARTE_CUOTA = 0.5;      // una cuota sana no se lleva más que la mitad de lo que sobra
const DIAS_SALDO = 45;        // después de esto el saldo que cargaste ya no sirve
const DIAS_TASAS = 12;        // tasas más viejas que esto no se usan para aconsejar

/* ---------- período: los últimos 3 meses con los cobros cargados completos ---------- */
export function periodo(ultimoPago, hoy = new Date()){
  if (!ultimoPago) return null;
  let fin = new Date(hoy.getFullYear(), hoy.getMonth(), 0, 12);
  // si los cobros se cortan más de una semana antes de fin de mes, ese mes está a medias
  while ((fin - dia(ultimoPago)) / 864e5 > 7) fin = new Date(fin.getFullYear(), fin.getMonth(), 0, 12);
  return { d: ymd(new Date(fin.getFullYear(), fin.getMonth() - 2, 1, 12)), h: ymd(fin), viejo: (hoy - fin) / 864e5 > 65 };
}

/* ---------- mercado ---------- */
const BASES = ['https://api.argentinadatos.com/v1/finanzas/', 'https://raw.githubusercontent.com/enzonotario/esjs-argentina-datos/main/datos/v1/finanzas/'];
async function bajar(ruta){
  let err;
  for (const b of BASES){
    try{
      const r = await fetch(b + ruta + (b.includes('raw.') ? '/index.json' : ''), { signal: AbortSignal.timeout(12000) });
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return await r.json();
    }catch(e){ err = e; }
  }
  throw err;
}
// el servidor da la tasa en tanto por uno
const tea = (tna, dias) => Math.pow(1 + tna * dias / 365, 365 / dias) - 1;
const GRANDES = [[/nacion argentina/, 'Nación'], [/provincia de buenos aires/, 'Provincia'], [/galicia/, 'Galicia'], [/santander/, 'Santander'], [/bbva/, 'BBVA'], [/macro/, 'Macro']];
const nombreBanco = s => { const g = GRANDES.find(([re]) => re.test(norm(s))); if (g) return 'Banco ' + g[1]; const t = String(s).replace(/\b(S\.?A\.?U?\.?|SOCIEDAD ANONIMA|COOPERATIVO LIMITADO|COMPAÑ?[IÍ]A FINANCIERA)(?=\s|$)/gi, '').replace(/\s+/g, ' ').trim(); return t === t.toUpperCase() ? t.toLowerCase().replace(/(^|\s)(?!(?:de|del|la|y)\s)\S/g, c => c.toUpperCase()).replace(/\b[^aeiou\s]+\b/gi, c => c.length > 1 ? c.toUpperCase() : c) : t; };
// líneas que solo son para empleados, jubilados o quien cobra el sueldo en ese banco
const NO_INDEP = /haber|sueldo|jubil|pension|anses|\bauh\b|empleado|previsional/;

export function opciones({ pf, fci, letras, creditos, rem, series }, hoy = new Date()){
  const dias = f => (hoy - new Date(f.length > 10 ? f : f + 'T12:00:00')) / 864e5;
  const o = { ahorro: [], grandes: [], creditos: [], inflacion: null, fecha: '', viejas: false };
  const cerca = (series || []).find(s => s.slug === 'tasa-personales');
  // los plazos fijos no traen fecha: vale la del último dato del BCRA que sale en la misma tanda
  o.fecha = cerca ? cerca.hasta : ''; o.viejas = !cerca || dias(cerca.hasta) > DIAS_TASAS;
  if (cerca) o.personales = cerca.ultimoValor / 100;
  if (pf){
    const m = new Map();
    pf.forEach(x => { const t = +x.tnaClientes || 0, n = nombreBanco(x.entidad), k = norm(n).replace(/^banco (de(l)? )?/, ''); if (t > 0 && t < 3 && (!m.has(k) || m.get(k).tna < t)) m.set(k, { n, tna: t }); });
    const l = [...m.values()].sort((a, b) => b.tna - a.tna);
    o.grandes = GRANDES.map(g => l.find(x => x.n === 'Banco ' + g[1])).filter(Boolean).sort((a, b) => b.tna - a.tna);
    if (l.length) o.ahorro.push({ k:'pf', n:'Plazo fijo a 30 días', quien: l.filter(x => x.tna > l[0].tna - 0.0051).slice(0, 4).map(x => x.n).join(', '), tna: l[0].tna, tea: tea(l[0].tna, 30), detalle:'La plata queda quieta 30 días.' });
  }
  if (fci && fci.fondos){
    const l = fci.fondos.filter(f => /peso/i.test(f.moneda) && /mercado de dinero/i.test(f.tipoRenta) && f.patrimonio > 3e10 && num(f.inversionMinima) <= 1e5 && dias(f.fecha) <= DIAS_TASAS && f.rendimientos && f.rendimientos.tnaEstimada > 0)
      .map(f => ({ n: f.nombre.replace(/ - Clase.*/, ''), tna: f.rendimientos.tnaEstimada / 100 })).sort((a, b) => b.tna - a.tna).filter((f, i, a) => a.findIndex(x => x.n === f.n) === i);
    if (l.length) o.ahorro.push({ k:'fci', n:'Fondo de dinero', quien: l.slice(0, 3).map(x => x.n).join(', '), tna: l[0].tna, tea: tea(l[0].tna, 1), detalle:'La sacás el mismo día. Es lo que usan las billeteras virtuales.' });
  }
  if (letras && letras.letras && dias(letras.fechaActualizacion) <= DIAS_TASAS){
    const l = letras.letras.filter(x => /^[ST]\d/.test(x.ticker) && x.monedaCupon === 'ARS').map(x => ({ ...x, faltan: Math.round(-dias(x.fechaVencimiento)) })).filter(x => x.faltan >= 25 && x.faltan <= 200).sort((a, b) => b.teaPorcentaje - a.teaPorcentaje)[0];
    if (l) o.ahorro.push({ k:'letra', n:'Letra del Tesoro ' + l.ticker, quien:'desde el banco o un broker', tna: l.tnaPorcentaje / 100, tea: l.teaPorcentaje / 100, detalle:`Vence en ${l.faltan} días. Si la vendés antes, el precio puede bajar.` });
  }
  o.ahorro.sort((a, b) => b.tea - a.tea);
  o.creditos = (creditos || []).filter(c => c.moneda === 'ARS' && c.cftTea > 0 && !NO_INDEP.test(norm(c.condiciones + ' ' + c.producto))).map(c => ({ n: c.nombreComercial, linea: c.producto, cond: c.condiciones || '', cft: c.cftTea, meses: (c.metadata || {}).plazoMaxMeses || null, enlace: /^https:\/\//.test(c.enlace || '') ? c.enlace : '' })).sort((a, b) => a.cft - b.cft);
  const inf = (rem || []).find(x => x.muestra === 'todos' && /IPC nivel general/i.test(x.indicador) && /12 meses/.test(x.periodo));
  if (inf) o.inflacion = inf.mediana / 100;
  return o;
}

/* ---------- consejos ---------- */
/* r: resultado de calcular() (rentabilidad.js). personal: gastos de la casa por mes. plan: { saldo, saldoFecha, deudas:[{n, debo, cft}] } (cft en %).
   Lo que sobra ya tiene apartado el desgaste de los equipos. */
export function aconsejar({ r, personal = 0, meta = 0, plan = {}, m = null, hoy = new Date() }){
  const meses = r.meses || 1, sobra = r.quedo / meses - personal, gasto = (r.abrir - r.equipos) / meses + personal, colchon = gasto * MESES_COLCHON;
  const haySaldo = plan.saldo !== '' && plan.saldo != null, viejoSaldo = haySaldo && (!plan.saldoFecha || (hoy - dia(plan.saldoFecha)) / 864e5 > DIAS_SALDO);
  const saldo = haySaldo ? num(plan.saldo) : null, libre = haySaldo ? Math.max(0, saldo - colchon) : 0;
  const tasas = m && !m.viejas ? m : null, mejor = tasas && tasas.ahorro[0] || null, de = k => tasas && tasas.ahorro.find(x => x.k === k) || null;
  const c = [], cara = (plan.deudas || []).filter(d => num(d.debo) > 0 && num(d.cft) / 100 > (mejor ? mejor.tea : 0.3)).sort((a, b) => num(b.cft) - num(a.cft))[0];
  if (sobra <= 0) c.push({ k:'falta', tono:'mal', falta: -sobra });
  if (cara) c.push({ k:'deuda', tono:'mal', deuda: cara });
  if (!haySaldo || viejoSaldo) c.push({ k: haySaldo ? 'saldo-viejo' : 'saldo', tono:'dato' });
  else if (saldo > 0 && libre <= 0) c.push({ k:'colchon', tono:'bien', monto: saldo, falta: colchon - saldo, opcion: de('fci'), meses: sobra > 0 ? Math.ceil((colchon - saldo) / sobra) : null });
  else if (libre > 0 && !cara) c.push({ k:'invertir', tono:'bien', monto: libre, opcion: de('pf') || mejor, larga: de('letra') });
  if (sobra > 0 && !cara) c.push({ k:'sobra', tono:'bien', monto: sobra, meta, cubre: sobra >= meta });
  return { sobra, gasto, colchon, saldo, libre, viejoSaldo, cuotaMax: Math.max(0, sobra * PARTE_CUOTA), mejor, plazoFijo: de('pf'), consejos: c };
}

const cuotaDe = (p, cft, n) => { const i = Math.pow(1 + cft, 1 / 12) - 1; return i ? p * i / (1 - Math.pow(1 + i, -n)) : p / n; };
/* compra: { precio, cuotas, cft (en tanto por uno), deja: $ por mes que sumaría } */
export function evaluarCompra({ precio, cuotas, cft, deja = 0 }, { sobra, libre, cuotaMax, mejor }, inflacion){
  const n = Math.max(1, Math.round(cuotas)), cuota = cuotaDe(precio, cft, n), inf = inflacion == null ? 0 : inflacion, im = Math.pow(1 + inf, 1 / 12) - 1;
  // qué cuesta de más el crédito, en plata de hoy
  const hoyVale = im ? cuota * (1 - Math.pow(1 + im, -n)) / im : cuota * n, extra = hoyVale - precio;
  // en cuántos meses se junta, con lo guardado rindiendo y el precio subiendo con la inflación
  const rm = Math.pow(1 + (mejor ? mejor.tea : 0), 1 / 12) - 1;
  let junta = null, tengo = libre, sale = precio;
  for (let k = 0; k <= 60; k++){ if (tengo >= sale){ junta = k; break; } tengo = tengo * (1 + rm) + Math.max(0, sobra); sale *= 1 + im; }
  const base = { cuota, total: cuota * n, extra, junta, n };
  if (cft <= (mejor ? mejor.tea : inf) && cuota <= Math.max(cuotaMax, libre / n)) return { ...base, v:'credito', por:'barato' };
  if (junta === 0) return { ...base, v:'contado' };
  if (cuota > cuotaMax) return { ...base, v:'no', por:'cuota' };
  // esperar cuesta lo que el equipo habría dejado en esos meses
  if (deja > 0 && deja * (junta == null ? n : junta) > extra) return { ...base, v:'credito', por:'deja' };
  return { ...base, v:'ahorrar' };
}

/* ---------- créditos para el consultorio (creditos.json) ---------- */
// Ningún banco ni la Caja publica estas líneas como dato diario: se revisan cada 2 o 3 días y se corrigen en creditos.json.
// "visto" es el día en que se comprobó cada una. Pasado este plazo se siguen mostrando, pero ya no se usan para aconsejar.
const DIAS_LINEA = 60;
export const vigente = (l, hoy = new Date()) => (hoy - dia(l.visto)) / 864e5 <= DIAS_LINEA;
export const sugeridas = (lineas, hoy = new Date()) => (lineas || []).filter(l => l.sugerir && l.cft > 0 && vigente(l, hoy)).sort((a, b) => a.cft - b.cft);
/* qué costo usar si no escribiste el CFT: el más barato de los que aceptan ese monto y esas cuotas */
export function referencia(precio, cuotas, m, lineas, hoy = new Date()){
  const l = sugeridas(lineas, hoy).find(x => precio >= (x.min || 0) && precio <= (x.max || Infinity) && (!cuotas || (x.cuotas ? x.cuotas.includes(cuotas) : cuotas <= x.maxCuotas)));
  const c = m && !m.viejas && m.creditos[0];
  if (l && !(c && c.cft < l.cft)) return { cft: l.cft, cuotas: cuotas || (l.cuotas ? l.cuotas[0] : Math.min(24, l.maxCuotas)), de: l.n };
  return c ? { cft: c.cft, cuotas: cuotas || 12, de:'el más barato de los bancos' } : null;
}

/* ---------- cauciones ---------- */
const COSTO_BROKER = 0.0242;     // lo que se queda el broker por año: 2 puntos más IVA
const MARGEN_CAUCION = 0.05;     // avisa si después de ese costo paga 5 puntos más que el plazo fijo y los fondos
const diaArg = d => new Date(d - 3 * 36e5).toISOString().slice(0, 10);
/* filas de ArgentinaDatos (tasas en %). Solo valen las actualizadas hoy: la tasa cambia todos los días */
export function mejorCaucion(filas, ahorro, hoy = new Date()){
  const l = (filas || []).filter(x => x.plazo >= 1 && x.plazo <= 30 && x.montoContado >= 1e6 && x.tasaActual > 0 && x.tasaActual < 300 && x.fechaActualizacion && diaArg(new Date(x.fechaActualizacion)) === diaArg(hoy)).sort((a, b) => b.tasaActual - a.tasaActual)[0];
  if (!l) return null;
  const tna = l.tasaActual / 100 - COSTO_BROKER, otra = Math.max(0, ...(ahorro || []).filter(x => x.k === 'pf' || x.k === 'fci').map(x => x.tna));
  return { dias: l.plazo, bruta: l.tasaActual / 100, tna, tea: tea(tna, l.plazo), otra, alerta: otra > 0 && tna - otra >= MARGEN_CAUCION - 1e-9 };
}

/* ---------- pantalla ---------- */
const HORAS_CACHE = 6;
const DIAS_NOVEDAD = 14;
export function montarAsesor(app){
  const { $, esc, plata, cargarMis, guardarMis, resumen, dueno, ultimoPago, LS, abrir } = app;
  let r = null, per = null, m = null, turno = 0, a = null, cred = null, cau = null;
  const plan = () => { const x = app.mis; x.ases ||= {}; x.ases.deudas ||= []; x.ases.compra ||= {}; return x.ases; };
  const personal = () => suma(app.mis.pers || [], g => num(g.v));
  const signo = v => (v < 0 ? '− ' : '') + plata(Math.abs(v));
  const fecha = s => { const x = dia(s); return x.getDate() + '/' + (x.getMonth() + 1) + '/' + x.getFullYear(); };

  async function mercado(completo){
    const g = LS.get('rn_mercado', null), nuevo = g && Date.now() - g.t < HORAS_CACHE * 36e5;
    if (nuevo && (g.completo || !completo)) return g.m;
    const [pf, fci, letras, creditos, rem, series] = (await Promise.allSettled(['tasas/plazoFijo', completo && 'fci/comparatasas', completo && 'letras', completo && 'creditos/prestamosPersonales', completo && 'rem/ultimo', 'bcra/series'].map(x => x ? bajar(x) : null))).map(x => x.status === 'fulfilled' ? x.value : null);
    if (!pf && !fci && !series) return g ? { ...g.m, viejas: g.m.viejas || Date.now() - g.t > DIAS_TASAS * 864e5 } : null;
    const x = opciones({ pf, fci, letras, creditos, rem, series });
    // si algo no bajó, no se guarda como completo: la próxima vez se vuelve a pedir
    if (pf && series && (!completo || (fci && letras && creditos && rem))) LS.set('rn_mercado', { t: Date.now(), completo: !!completo, m: x });
    return x;
  }
  // las líneas de crédito están en la misma app
  async function lineas(){
    try{ const x = await fetch('creditos.json'); if (!x.ok) throw new Error('HTTP ' + x.status); return await x.json(); }
    catch(e){ console.warn('Asesor, créditos:', e.message); return null; }
  }
  // esta tasa se mueve durante el día: se guarda media hora y no tiene respaldo en GitHub
  async function cauciones(){
    const g = LS.get('rn_cauciones', null);
    if (g && Date.now() - g.t < 18e5) return g.l;
    try{
      const x = await fetch(BASES[0] + 'cauciones/ars', { signal: AbortSignal.timeout(8000) });
      if (!x.ok) throw new Error('HTTP ' + x.status);
      const l = await x.json(); LS.set('rn_cauciones', { t: Date.now(), l }); return l;
    }catch(e){ return null; }
  }
  async function cuentas(){
    await cargarMis();
    per = periodo(await ultimoPago());
    return per ? resumen(per.d, per.h) : null;
  }

  /* aviso al abrir la app: sin montos, porque la pantalla la puede ver un paciente */
  async function avisar(){
    const box = $('#ases-aviso'); box.hidden = true;
    if (!app.admin) return;
    const yo = turno;   // si mientras tanto cambia la sede, el usuario o entra al asesor, este aviso ya no va
    await cargarMis();
    if (!app.mis.rent || !dueno()) return;   // todavía no cargó los datos de Rentabilidad
    const [x, mk, filas, cr] = await Promise.all([cuentas(), mercado(false), cauciones(), lineas()]);
    if (!x || per.viejo || yo !== turno) return;
    const y = aconsejar({ r: x, personal: personal(), plan: plan(), m: mk }), c = y.consejos.find(z => z.k !== 'saldo-viejo' && z.k !== 'saldo') || y.consejos[0];
    const visto = LS.get('rn_ases_visto', {}), vistos = LS.get('rn_ases_vistos', {}), hoy = diaArg(new Date());
    const q = mk && !mk.viejas ? mejorCaucion(filas, mk.ahorro) : null, nov = cr && cr.novedad, apurado = c && (c.k === 'falta' || c.k === 'deuda');
    const paga = y.plazoFijo ? ` Hoy un plazo fijo paga hasta ${pc(y.plazoFijo.tna)} anual.` : '';
    const avisos = [];
    // una caución con buen margen vale solo por hoy, y solo si hay plata para poner
    if (q && q.alerta && !apurado && (y.sobra > 0 || y.libre > 0)) avisos.push({ id:'caucion', hasta: hoy, txt:`hoy las cauciones a ${q.dias === 1 ? '1 día' : q.dias + ' días'} pagan ${pc(q.tna)} anual, contra ${pc(q.otra)} de un plazo fijo o un fondo.` });
    const txt = c && { falta:'hay algo para revisar en las cuentas de los últimos meses.', deuda:'conviene adelantar una deuda antes que ahorrar.', colchon:'la plata guardada puede estar rindiendo sin perder disponibilidad.', invertir:'hay plata que podés poner a rendir.' + paga, sobra:'está quedando plata todos los meses y podés hacerla rendir.' + paga, 'saldo-viejo':'actualizá cuánta plata hay guardada para recibir consejos.' }[c.k];
    const consejo = txt && !(visto.k === c.k && Date.now() - visto.t < 7 * 864e5) ? { k: c.k, txt } : null;
    if (consejo && apurado) avisos.push(consejo);
    if (nov && nov.texto && (Date.now() - dia(nov.fecha)) / 864e5 <= DIAS_NOVEDAD) avisos.push({ id:'novedad', hasta: nov.id, txt: nov.texto[0].toLowerCase() + nov.texto.slice(1) });
    if (consejo && !apurado) avisos.push(consejo);
    const v = avisos.find(z => z.k || vistos[z.id] !== z.hasta);
    if (!v) return;
    box.innerHTML = `<div class="card" style="margin:10px 14px 0;padding:10px 12px;border-color:var(--acc);display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span><b>Asesor financiero:</b> ${esc(v.txt)}</span><span style="display:flex;gap:8px"><button class="btn ghost" data-a="no" style="padding:6px 10px">Ahora no</button><button class="btn" data-a="ver" style="padding:6px 10px">Ver</button></span></div>`;
    box.onclick = e => { const b = e.target.closest('[data-a]'); if (!b) return; box.hidden = true; if (v.id) LS.set('rn_ases_vistos', { ...vistos, [v.id]: v.hasta }); else if (b.dataset.a === 'no') LS.set('rn_ases_visto', { k: v.k, t: Date.now() }); if (b.dataset.a !== 'no') abrir(); };
    box.hidden = false;
  }

  async function pintar(){
    const yo = ++turno;
    if (!r) $('#as-consejos').innerHTML = '<p class="hint">Haciendo las cuentas y buscando las tasas de hoy…</p>';
    const [x, mk, filas, cr] = await Promise.all([cuentas(), mercado(true), cauciones(), lineas()]);
    if (yo !== turno) return;
    r = x; m = mk; cred = cr; cau = mk && !mk.viejas ? mejorCaucion(filas, mk.ahorro) : null; $('#ases-aviso').hidden = true;
    formulario(); dibujar();
  }

  function credito(caja){
    const banco = m && !m.viejas && m.creditos[0], inf = m && m.inflacion != null ? `, contra ${pc(m.inflacion)} de inflación esperada` : '';
    const bancos = banco ? `El préstamo más barato de los bancos cuesta ${pc(banco.cft)} por año con todo incluido${inf}.` : '';
    const [l, ...otras] = sugeridas(cred && cred.lineas);
    if (!l) return bancos && caja('dato', 'Crédito: solo para algo que deje más de lo que cuesta', bancos + ' Preguntá también en la Caja de Odontólogos. Probá tu compra acá abajo.');
    const n = l.cuotas ? l.cuotas[0] : l.maxCuotas, monto = l.min || 1e7, cuota = cuotaDe(monto, Math.pow(1 + l.tna / 12, 12) - 1, n), o = otras.find(x => !x.min || x.min < monto);
    return caja('dato', 'Si vas a sacar un crédito, empezá por estos', `<b>${esc(l.n)}</b>: ${montos(l)}${pc(l.tna)} de tasa ${esc(l.tasa)}, ${l.aprox ? 'cerca de ' : ''}${pc(l.cft)} por año con todo. La cuota por ${plata(monto)} en ${n} cuotas es de ${plata(cuota)}${l.tasa === 'variable' ? ' al principio' : ''}: ${cuota <= a.cuotaMax ? 'entra en lo que podés pagar' : 'pasa de lo que podés pagar sin ajustarte'}. ${esc(l.detalle)}${o ? ` ${l.min ? `Si necesitás menos de ${plata(l.min)}, mirá` : 'Mirá también'} <b>${esc(o.n)}</b>: ${pc(o.cft)} por año, tasa ${esc(o.tasa)}.` : ''} ${bancos} Un crédito sirve si lo que comprás deja más de lo que cuesta.`);
  }
  const montos = l => l.min && l.max ? `${plata(l.min)} a ${plata(l.max)}, ` : l.max ? `hasta ${plata(l.max)}, ` : l.min ? `desde ${plata(l.min)}, ` : '';
  function dibujar(){
    if (!r){ $('#as-res').innerHTML = ''; $('#as-consejos').innerHTML = '<p>Todavía no hay cobros cargados, así que no puedo calcular lo que queda.</p>'; pintarMercado(); return; }
    const pers = personal(); a = aconsejar({ r, personal: pers, meta: num(app.mis.ahorro), plan: plan(), m });
    $('#as-res').innerHTML = `
      <div style="border-color:var(${a.sobra < 0 ? '--bad' : '--ok'})"><span>Te sobra por mes</span><b style="color:var(${a.sobra < 0 ? '--bad' : '--ok'})">${signo(a.sobra)}</b><span>después del consultorio${pers ? ' y de tu casa' : ''}</span></div>
      <div><span>Conviene tener guardado</span><b>${plata(a.colchon)}</b><span>${MESES_COLCHON} meses de gastos</span></div>
      <div><span>Podés poner a rendir</span><b>${a.saldo == null ? '—' : plata(a.libre)}</b><span>${a.saldo == null ? 'falta cuánto tenés guardado' : 'lo que pasa de esa reserva'}</span></div>
      <div><span>Cuota que podés pagar</span><b>${plata(a.cuotaMax)}</b><span>por mes, la mitad de lo que sobra</span></div>`;
    const caja = (c, t, x) => `<div style="border-left:4px solid var(--${c === 'mal' ? 'bad' : c === 'bien' ? 'ok' : 'acc'});padding:4px 0 4px 12px;margin:12px 0"><b>${t}</b><div style="font-size:14px;line-height:1.5;margin-top:2px">${x}</div></div>`;
    const rinde = (o, v) => o ? ` Hoy para eso conviene <b>${o.k === 'letra' ? 'una' : 'un'} ${esc(o.n[0].toLowerCase() + o.n.slice(1))}</b> (${esc(o.quien)}): ${pc(o.tna)} anual, unos ${plata(v * (Math.pow(1 + o.tea, 1 / 12) - 1))} por mes.` : '';
    const real = o => o && m.inflacion != null ? (o.tea > m.inflacion ? ` Le gana a la inflación que se espera (${pc(m.inflacion)} en 12 meses).` : ` No le gana a la inflación que se espera (${pc(m.inflacion)} en 12 meses): si ya tenés que comprar materiales o equipos, adelantar esa compra puede rendir más.`) : '';
    $('#as-consejos').innerHTML = a.consejos.map(c => ({
      falta: () => caja('mal', 'Hoy no conviene ahorrar ni sacar un crédito', `Faltan unos ${plata(c.falta)} por mes para cubrir ${pers ? 'el consultorio y tu casa' : 'el consultorio'}. Un crédito para tapar eso lo agranda. Primero mirá en Rentabilidad a dónde se va la plata.`),
      deuda: () => caja('mal', `Primero cancelá ${esc(c.deuda.n || 'tu deuda más cara')}`, `Te cobra ${pc(num(c.deuda.cft) / 100)} por año${a.mejor ? ` y lo que mejor rinde hoy da ${pc(a.mejor.tea)}` : ''}. Cada peso que adelantás ahí rinde más que cualquier inversión.`),
      saldo: () => caja('dato', 'Decime cuánta plata hay guardada', 'La app sabe lo que entra y lo que sale, pero no lo que hay en el banco o en efectivo. Cargalo abajo, en "Tus datos", y te digo cuánto dejar a mano y cuánto poner a rendir.'),
      'saldo-viejo': () => caja('dato', 'Actualizá cuánta plata hay guardada', `Lo último que cargaste${plan().saldoFecha ? ' es del ' + fecha(plan().saldoFecha) : ' no tiene fecha'}.`),
      colchon: () => caja('bien', 'Usá lo guardado como reserva y que rinda mientras tanto', `Te faltan ${plata(c.falta)} para tener ${MESES_COLCHON} meses de gastos cubiertos${c.meses ? `; a este ritmo llegás en ${c.meses} ${c.meses === 1 ? 'mes' : 'meses'}` : ''}. Hasta ahí no la inmovilices.${rinde(c.opcion, c.monto)}`),
      invertir: () => caja('bien', `Podés invertir ${plata(c.monto)}`, `Ya tenés cubiertos ${MESES_COLCHON} meses de gastos y esto es lo que pasa de ahí.${rinde(c.opcion, c.monto)}${real(c.opcion)}${c.larga && c.larga !== c.opcion && c.larga.tea > c.opcion.tea ? ` Lo que no vayas a necesitar por unos meses puede ir a una letra del Tesoro (${esc(c.larga.n.split(' ').pop())}, ${pc(c.larga.tna)} anual).` : ''}`),
      sobra: () => caja('bien', `Te quedan unos ${plata(c.monto)} por mes para ahorrar`, `Es el promedio de los últimos 3 meses completos.${c.meta ? (c.cubre ? ` Alcanza para tu meta de ahorro de ${plata(c.meta)}.` : ` Tu meta es ${plata(c.meta)}: faltan ${plata(c.meta - c.monto)}.`) : ''}`)
    })[c.k]()).join('') + (cau && cau.alerta && !a.consejos.some(c => c.k === 'falta' || c.k === 'deuda') ? caja('bien', 'Hoy las cauciones pagan bien', `A ${cau.dias === 1 ? '1 día' : cau.dias + ' días'} dan ${pc(cau.tna)} anual después de lo que cobra el broker, contra ${pc(cau.otra)} de lo mejor entre plazo fijo y fondos. Se hacen desde un broker y la plata queda quieta hasta que vence. La tasa cambia durante el día: mirala antes de operar.`) : '') + (a.sobra > 0 ? credito(caja) : '');
    const falta = [];
    if (per.viejo) falta.push(`Los cobros están cargados completos hasta el ${fecha(per.h)}, así que esto no refleja lo último.`);
    if (r.faltan.pct.length || r.faltan.fijos.length || r.sinNombre.length) falta.push('Faltan datos en Rentabilidad: el resultado puede ser menor.');
    if (!pers) falta.push('No descontamos los gastos de tu casa: cargalos en Mis números.');
    $('#as-falta').hidden = !falta.length; $('#as-falta').textContent = falta.join(' ');
    $('#as-per').textContent = `Cuentas del ${fecha(r.desde)} al ${fecha(r.hasta)}, las mismas de Rentabilidad. Ya se apartó el desgaste de los equipos.`;
    pintarMercado(); pintarCompra();
  }

  function pintarMercado(){
    const ls = cred ? cred.lineas.map(l => ({ ...l, ok: vigente(l) })).sort((x, y) => (x.cft || x.tna || 9) - (y.cft || y.tna || 9)) : [], link = (u, t) => /^https:\/\//.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t);
    $('#as-lineas').innerHTML = ls.map(l => { const costo = l.cft || l.tna; return `<tr><td><b>${link(l.url, l.n)}</b><div class="hint">${montos(l)}${l.cuotas ? l.cuotas.join(' o ') : 'hasta ' + l.maxCuotas} cuotas${l.tasa ? ' · tasa ' + esc(l.tasa) : ''}</div><div class="hint">${esc(l.detalle)}${l.ok ? '' : ` Visto el ${fecha(l.visto)}: puede haber cambiado.`}</div></td><td style="text-align:right;white-space:nowrap"><b>${costo && l.ok ? (l.aprox && l.cft ? '≈ ' : '') + pc(costo) : 'Consultar'}</b>${costo && l.ok ? `<div class="hint">${l.cft ? 'tasa ' + pc(l.tna) : 'sin impuestos ni gastos'}</div>` : ''}</td></tr>`; }).join('') || '<tr><td class="hint">No pude traer los créditos. Volvé a entrar.</td></tr>';
    $('#as-lineas-n').innerHTML = cred ? `Revisado el ${fecha(cred.revisado)}. El banco decide si te lo da y cuánto: preguntá siempre el CFT. Para la Caja hace falta un año de afiliación y no tener deudas ni declaraciones juradas atrasadas.${(cred.noSirven || []).map(x => ` No sirve: ${link(x.url, x.n)}, ${esc(x.motivo)}.`).join('')}` : '';
    if (!m){ $('#as-ahorro').innerHTML = $('#as-cred').innerHTML = '<tr><td class="hint">No pude traer las tasas. Revisá internet y volvé a entrar.</td></tr>'; $('#as-fuente').textContent = $('#as-grandes').textContent = ''; return; }
    const filas = cau ? [...m.ahorro, { n:`Caución a ${cau.dias === 1 ? '1 día' : cau.dias + ' días'}`, quien:'desde un broker', tna: cau.tna, tea: cau.tea, detalle:`Paga ${pc(cau.bruta)}; acá ya descontamos cerca de 2,4 puntos del broker. La plata queda quieta hasta que vence.` }].sort((x, y) => y.tea - x.tea) : m.ahorro;
    $('#as-ahorro').innerHTML = filas.map(o => `<tr><td><b>${esc(o.n)}</b><div class="hint">${esc(o.quien)}</div><div class="hint">${esc(o.detalle)}</div></td><td style="text-align:right;white-space:nowrap"><b>${pc(o.tna)}</b><div class="hint">${pc(o.tea)} en un año</div></td></tr>`).join('') || '<tr><td class="hint">Sin datos.</td></tr>';
    $('#as-grandes').textContent = m.grandes.length ? 'Plazo fijo en los bancos grandes: ' + m.grandes.map(x => x.n.replace('Banco ', '') + ' ' + pc(x.tna)).join(' · ') + '.' : '';
    $('#as-cred').innerHTML = m.creditos.slice(0, 5).map(c => `<tr><td><b>${esc(c.n)}</b><div class="hint">${c.enlace ? `<a href="${esc(c.enlace)}" target="_blank" rel="noopener">${esc(c.linea)}</a>` : esc(c.linea)}${c.cond ? ' · ' + esc(c.cond) : ''}${c.meses ? ' · hasta ' + c.meses + ' meses' : ''}</div></td><td style="text-align:right;white-space:nowrap"><b>${pc(c.cft)}</b></td></tr>`).join('') || '<tr><td class="hint">Sin datos.</td></tr>';
    $('#as-fuente').textContent = (m.viejas ? 'Ojo: estas tasas no están al día, así que no las uso para aconsejar. ' : '') + (m.fecha ? `Datos del Banco Central al ${fecha(m.fecha)} y tarifarios de los bancos, vía ArgentinaDatos. ` : '') + 'Es una guía: confirmá la tasa antes de operar y consultá a tu contador por los impuestos.';
  }

  const ref = () => { const c = plan().compra; return referencia(num(c.precio), num(c.cuotas), m, cred && cred.lineas); };
  function pintarCompra(){
    const c = plan().compra, precio = num(c.precio), out = $('#as-compra-out'), escrito = c.cft !== '' && c.cft != null, rf = ref(), cft = escrito ? num(c.cft) / 100 : rf && rf.cft;
    $('#f-ascompra').cft.placeholder = rf ? (Math.round(rf.cft * 1000) / 10).toLocaleString('es-AR') : '60';
    if (!(precio > 0)){ out.innerHTML = '<p class="hint">Poné el precio y te digo si conviene ahorrar o financiarlo.</p>'; return; }
    if (cft == null){ out.innerHTML = '<p class="hint">Poné el CFT que te ofrecen.</p>'; return; }
    const v = evaluarCompra({ precio, cuotas: num(c.cuotas) || (escrito ? 12 : rf.cuotas), cft, deja: num(c.deja) }, { ...a, mejor: a.plazoFijo || a.mejor }, m && m.inflacion), mes = k => k + (k === 1 ? ' mes' : ' meses');
    const junta = v.junta == null ? 'Con lo que sobra hoy tardarías más de 5 años en juntarla.' : `La juntás en ${mes(v.junta)}.`;
    const t = {
      contado: ['ok', 'Compralo al contado', 'Te alcanza con lo que pasa de tu reserva, y el crédito cuesta más de lo que rinde esa plata.'],
      credito: v.por === 'barato' ? ['ok', 'Conviene en cuotas', 'Financiarlo cuesta igual o menos de lo que rinde tu plata. Fijate si al contado te hacen descuento.'] : ['ok', 'El crédito se paga solo', `Esperar a juntar la plata te haría perder más de lo que cuesta el crédito. ${junta}`],
      no: ['bad', 'Con estas cuotas no', `La cuota pasa de los ${plata(a.cuotaMax)} que podés pagar sin ajustarte. ${junta} También podés probar con más cuotas.`],
      ahorrar: ['ok', 'Conviene ahorrar y comprarlo después', `${junta}${num(c.deja) ? '' : ' Si el equipo te va a dejar plata por mes, cargalo: puede cambiar la respuesta.'}`]
    }[v.v];
    out.innerHTML = `<div style="font:600 17px var(--head);color:var(--${t[0]})">${t[1]}</div><p style="margin:4px 0 8px;font-size:14px;line-height:1.5">${t[2]}</p>
      <div class="item"><div class="t"><b>Cuota</b><span>${v.n} cuotas · CFT ${pc(cft)}${escrito ? '' : ` (${esc(rf.de)})`}</span></div><b>${plata(v.cuota)}</b></div>
      <div class="item"><div class="t"><b>Total que pagás</b><span>${m && m.inflacion != null ? `en plata de hoy, ${v.extra >= 0 ? plata(v.extra) + ' más' : plata(-v.extra) + ' menos'} que al contado` : 'sin descontar inflación'}</span></div><b>${plata(v.total)}</b></div>`;
  }

  /* datos que carga cada uno */
  const filaDeuda = (d, i) => `<tr data-i="${i}"><td><input data-d="n" value="${esc(d.n || '')}" placeholder="Tarjeta, préstamo…" aria-label="Qué deuda es"></td><td><input data-d="debo" type="number" min="0" step="1000" inputmode="numeric" value="${esc(d.debo ?? '')}" placeholder="Debo $" aria-label="Cuánto debés"></td><td style="width:92px"><input data-d="cft" type="number" min="0" step="0.1" inputmode="decimal" value="${esc(d.cft ?? '')}" placeholder="CFT %" aria-label="Costo financiero total anual, en porcentaje"></td><td style="width:26px"><button type="button" class="link" data-x="${i}" aria-label="Quitar">✕</button></td></tr>`;
  const pintarDeudas = () => { $('#as-deudas').innerHTML = plan().deudas.map(filaDeuda).join(''); };
  function formulario(){
    const p = plan(), f = $('#f-ases');
    if (!f.contains(document.activeElement)){ f.saldo.value = p.saldo ?? ''; pintarDeudas(); }
    $('#as-saldo-f').textContent = p.saldoFecha ? 'Cargado el ' + fecha(p.saldoFecha) + '.' : '';
    const g = $('#f-ascompra');
    if (!g.contains(document.activeElement)) ['precio', 'cuotas', 'cft', 'deja'].forEach(k => g[k].value = p.compra[k] ?? '');
  }
  $('#f-ases').addEventListener('input', e => {
    const t = e.target, p = plan();
    if (t.name === 'saldo'){ p.saldo = t.value === '' ? '' : Math.max(0, num(t.value)); p.saldoFecha = t.value === '' ? '' : ymd(new Date()); $('#as-saldo-f').textContent = p.saldoFecha ? 'Cargado hoy.' : ''; }
    else if (t.dataset.d) p.deudas[+t.closest('tr').dataset.i][t.dataset.d] = t.value;
    dibujar(); guardarMis();
  });
  $('#f-ases').addEventListener('click', e => {
    if (e.target.id === 'as-add') plan().deudas.push({ n:'', debo:'', cft:'' });
    else if (e.target.dataset.x) plan().deudas.splice(+e.target.dataset.x, 1);
    else return;
    pintarDeudas(); dibujar(); guardarMis();
  });
  $('#f-ascompra').addEventListener('input', e => { plan().compra[e.target.name] = e.target.value; if (r) pintarCompra(); guardarMis(); });
  ['#f-ases', '#f-ascompra'].forEach(s => $(s).addEventListener('submit', e => e.preventDefault()));
  return { pintar, avisar, limpiar(){ turno++; r = null; $('#ases-aviso').hidden = true; } };
}

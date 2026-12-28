// Rentabilidad: cruza cobros, egresos, turnos y lo que se lleva cada profesional.
// calcular() no toca la pantalla ni la base, para poder probarla sola.

export const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
export const num = v => +String(v ?? '').replace(',', '.') || 0;
export const suma = (l, f) => l.reduce((s, x) => s + (+f(x) || 0), 0);
export const dia = s => new Date(s + 'T12:00:00');
const MES_VIDA_EQUIPO = 60;   // un equipo se reparte en 5 años, salvo que en Equipos se haya puesto otra vida útil
const PAGO_PROF = 'Pago a profesionales';
export const EQUIPO = 'Equipamiento (inversión)';

/* ---------- tratamientos agrupados (preparar, cementar y el provisorio son partes de una misma corona) ---------- */
export const SIN = 'Sin identificar';
const CONSULTA = 'Consultas y controles', LIMPIEZA = 'Limpieza y prevención', NINOS = 'Niños y ortopedia';
const CON_LAB = ['Coronas, incrustaciones y prótesis', 'Implantes', 'Placas miorrelajantes', 'Ortodoncia', NINOS];
const REGLAS = [
  // nombran la endodoncia, pero son lo que viene después
  [/reconstruc.*(endo|conducto)/, 'Reconstrucción con fibra'],
  [/(incrustac|corona).*post ?endo/, 'Coronas, incrustaciones y prótesis'],
  [/(?=.*control)(?=.*(endo|conducto)).*limpieza/, LIMPIEZA],
  [/control.*(endo|conducto)/, CONSULTA],
  [/implante|seno|pilar|destape|injerto|regeneracion osea/, 'Implantes'],
  [/relajante|\bpmr\b/, 'Placas miorrelajantes'],
  [/\bninos?\b|temporari|ionomero|barniz|ortoped|proteccion pulpar/, NINOS],
  [/ortodon|bracket|alineador|aparato|contencion/, 'Ortodoncia'],
  [/endo\b|endodon|conducto|retrata|apertura/, 'Endodoncia'],
  [/corona|incrustac|provisori|cement|escane|tallado|preparac|puente|protesis|porcelana|zirconio|carilla ceram|cromo|\bpegar\b|despegad|enfilado|rodete|\bppr\b/, 'Coronas, incrustaciones y prótesis'],
  [/\bclase\b|composite|\bcaries?\b|arreglo|amalgama|resina|restaurac|operatoria|carilla|margen gingival/, 'Restauraciones (composite)'],
  [/fibra|poste|perno|reconstruc/, 'Reconstrucción con fibra'],
  [/blanque/, 'Blanqueamiento'],
  [/periodon|raspaje/, 'Periodoncia'],
  [/exodonc|extracc|cirug|muela de juicio|sutura|frenect|alveolar/, 'Cirugía y extracciones'],
  [/limpieza|profilax|ultrasonido|fluor|tartrec|sellante/, LIMPIEZA],
  [/urgencia|dolor|molestia|rotura|fractur|se le rompi/, 'Urgencias'],
  [/consulta|control|primera vez|revision|odontograma/, CONSULTA]
];
export const FAMILIAS = [...new Set(REGLAS.map(x => x[1]))].sort();
export function familia(txt){ const t = norm(txt); const r = t && REGLAS.find(([re]) => re.test(t)); return r ? r[1] : ''; }

/* ---------- gastos de todos los meses ---------- */
export const FIJOS = [
  { k:'alquiler', n:'Alquiler y expensas', cat:'Alquiler' },
  { k:'servicios', n:'Luz, gas, agua, internet y celular', cat:'Servicios (luz, gas, agua, internet)', mis:/servicio|luz|gas\b|internet/ },
  { k:'sueldos', n:'Sueldos de empleados', cat:'Sueldos y cargas', mis:/sueldo|asistente|secretaria/ },
  { k:'impuestos', n:'Monotributo e impuestos', cat:'Impuestos', re:/monotributo|ingresos brutos|\biibb\b/, mis:/monotributo|impuesto/ },
  { k:'caja', n:'Caja de odontólogos y matrícula', re:/caja (de )?odontolog|matricula/, mis:/caja|matricula/ },
  { k:'contador', n:'Contador', cat:'Contador', re:/contador/, mis:/contador/ },
  { k:'programas', n:'Programas (Benty y otros)', cat:'Software y sistemas', mis:/benty|software|programa/ },
  { k:'residuos', n:'Residuos patológicos', re:/residuo|patogenic|patologic/, mis:/residuo/ },
  { k:'seguros', n:'Seguros (mala praxis y otros)', cat:'Seguros y matrícula', mis:/seguro|praxis/ },
  { k:'insumos', n:'Guantes, barbijos y bioseguridad', cat:'Insumos y bioseguridad', mis:/insumo|biosegur|materiales fijos/ },
  { k:'otros', n:'Otros gastos fijos' }
];
const CAT_AMPLIA = ['', 'Otros', 'Impuestos', 'Seguros y matrícula'];
// cada egreso va a un solo lugar
export function destino(m){
  const c = m.categoria || '';
  if (c === PAGO_PROF) return 'prof';
  if (c === EQUIPO) return 'equipo';
  if (c === 'Materiales dentales') return 'mat';
  if (c === 'Laboratorio') return 'lab';
  const t = norm(m.concepto);
  const x = (CAT_AMPLIA.includes(c) && FIJOS.find(f => f.re && f.re.test(t))) || FIJOS.find(f => f.cat && f.cat === c);
  return x ? x.k : 'varios';
}
// primera vez: aprovecha los gastos que ya estaban en Mis números
export function fijosDesdeMis(lista){
  const o = {};
  (lista || []).forEach(g => { const v = num(g.v); if (!v) return; const f = FIJOS.find(x => x.mis && x.mis.test(norm(g.n))) || { k:'otros' }; o[f.k] = (o[f.k] || 0) + v; });
  return o;
}

/* ---------- la cuenta ---------- */
export const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
// meses entre dos fechas, con qué parte de cada mes entra
function mesesDe(d, h){
  const out = [], a = dia(d), b = dia(h);
  for (let x = new Date(a.getFullYear(), a.getMonth(), 1, 12); x <= b; x = new Date(x.getFullYear(), x.getMonth() + 1, 1, 12)){
    const tot = new Date(x.getFullYear(), x.getMonth() + 1, 0).getDate();
    const i = x.getMonth() === a.getMonth() && x.getFullYear() === a.getFullYear() ? a.getDate() : 1;
    const f = x.getMonth() === b.getMonth() && x.getFullYear() === b.getFullYear() ? b.getDate() : tot;
    out.push({ m: ymd(x).slice(0, 7), parte: (f - i + 1) / tot });
  }
  return out;
}
function horasUnidas(l){
  let tot = 0, fin = -Infinity;
  l.slice().sort((a, b) => a[0] - b[0]).forEach(([a, b]) => { if (b > fin){ tot += b - Math.max(a, fin); fin = b; } });
  return tot / 36e5;
}
/* d, h: período. pagos, movs, turnos: pueden traer fechas de más, acá se recortan.
   datos: { dueno, fijos:{clave:$ por mes}, porTrabajo:{profesional:true},
   pagoDe:{profesional:tratamiento}: de qué son los pagos de quien cobra por trabajo, si el concepto no lo dice,
   vidas: {egreso de equipo: meses de vida útil}.
   porTrat:{profesional:{ pct:{tratamiento:%}, desde, montos:{tratamiento:$ por turno} }} }   personal: $ por mes que hay que cubrir en casa */
export function calcular({ d, h, ahora = new Date(), pagos = [], movs = [], turnos = [], profs = [], datos = {}, personal = 0, vidas = {} }){
  const hoy = ymd(ahora);
  let hasta = h > hoy ? hoy : h, desde = d;
  // antes del primer cobro cargado no hay con qué comparar
  const primero = pagos.map(p => p.fecha).filter(f => f >= d && f <= hasta).sort()[0];
  if (primero && primero.slice(0, 7) > desde.slice(0, 7)) desde = primero.slice(0, 7) + '-01';
  const en = f => f >= desde && f <= hasta;
  const P = pagos.filter(p => en(p.fecha)).map(p => ({ ...p })), M = movs.filter(m => en(m.fecha));
  const meses = desde <= hasta ? mesesDe(desde, hasta) : [], nMeses = suma(meses, x => x.parte);
  const dueno = datos.dueno || null, porTrabajo = datos.porTrabajo || {}, porTrat = datos.porTrat || {}, pagoDe = datos.pagoDe || {}, est = datos.fijos || {};

  // turnos atendidos (igual que en Mis números: los pasados que no quedaron ausentes ni cancelados)
  const vino = t => t.paciente_id && (t.estado === 'atendido' || (!['ausente', 'cancelado'].includes(t.estado) && new Date(t.fin) < ahora));
  const T = turnos.filter(vino).map(t => ({ ...t, a: +new Date(t.inicio), b: +new Date(t.fin), f: ymd(new Date(t.inicio)) }));
  const TP = T.filter(t => en(t.f)), hs = t => (t.b - t.a) / 36e5;
  const horas = suma(TP, hs);

  // qué tratamiento fue cada turno y cada cobro
  const cobrosDe = new Map(), turnosDe = new Map(), porId = new Map(T.map(t => [t.id, t]));
  pagos.forEach(p => { const fam = familia(p.concepto); if (fam) (cobrosDe.get(p.paciente_id) || cobrosDe.set(p.paciente_id, []).get(p.paciente_id)).push({ t:+dia(p.fecha), fam }); });
  const cerca = (l, t, dias) => { let r = null; (l || []).forEach(x => { const q = Math.abs(x.t - t); if (q <= dias * 864e5 && (!r || q < r.q)) r = { q, fam: x.fam }; }); return r ? r.fam : ''; };
  T.forEach(t => {
    t.exacto = !!(t.cierre && t.cierre.categoria);
    const m = norm(t.motivo), ajuste = /ajuste|pulido|retoque/;
    if (t.exacto) t.fam = familia(t.cierre.categoria) || (ajuste.test(norm(t.cierre.categoria)) ? CONSULTA : SIN);
    // "Ajuste", "Control" o "Caries" de un chico: lo dice el cobro, no el motivo
    else if (['', CONSULTA, 'Restauraciones (composite)', 'Cirugía y extracciones'].includes(familia(m)) && cerca(cobrosDe.get(t.paciente_id), t.a, 45) === NINOS) t.fam = NINOS;
    else t.fam = familia(m) || cerca(cobrosDe.get(t.paciente_id), t.a, 45) || (ajuste.test(m) ? CONSULTA : SIN);
    if (t.fam !== SIN) (turnosDe.get(t.paciente_id) || turnosDe.set(t.paciente_id, []).get(t.paciente_id)).push({ t: t.a, fam: t.fam, f: t.f, prof: t.profesional_id });
  });
  const famPago = p => { const t = p.turno_id && porId.get(p.turno_id); if (t && t.fam !== SIN) return t.fam; return familia(p.concepto) || cerca(turnosDe.get(p.paciente_id), +dia(p.fecha), 75) || SIN; };

  const F = {}, fam = n => F[n] || (F[n] = { n, turnos:0, horas:0, cobrado:0, mat:0, prof:0, sillon:0 });
  TP.forEach(t => { const x = fam(t.fam); x.turnos++; x.horas += hs(t); });
  // Benty no dice quién hizo el trabajo y muchos cobros llegaron a nombre de otro: vale quien atendió ese tratamiento
  const igual = (a, b) => a === b || ([CONSULTA, LIMPIEZA].includes(a) && [CONSULTA, LIMPIEZA].includes(b));
  // coronas, implantes y placas llevan varias visitas: quien pega un provisorio no es quien hizo el trabajo
  const conAutor = n => n !== SIN && (n === NINOS || !CON_LAB.includes(n) || n === 'Ortodoncia');
  let corregidos = 0;
  P.filter(p => /^benty/i.test(p.concepto || '')).forEach(p => {
    const n = famPago(p), t0 = +dia(p.fecha), l = !conAutor(n) ? [] : (turnosDe.get(p.paciente_id) || []).filter(t => t.prof && igual(t.fam, n)).map(t => ({ ...t, q: Math.round(Math.abs(+dia(t.f) - t0) / 864e5) })).filter(t => t.q <= 45);
    const min = Math.min(...l.map(t => t.q)), quien = [...new Set(l.filter(t => t.q === min).map(t => t.prof))];
    if (quien.length === 1 && quien[0] !== p.profesional_id){ p.profesional_id = quien[0]; corregidos++; }
  });
  P.forEach(p => { fam(famPago(p)).cobrado += +p.monto || 0; });
  // reparte un total según un peso; lo que no se puede repartir queda en "Sin identificar"
  const repartir = (total, pesos, campo) => {
    if (!total) return;
    const l = Object.entries(pesos).filter(x => x[1] > 0), s = suma(l, x => x[1]);
    if (!s) fam(SIN)[campo] += total; else l.forEach(([n, v]) => fam(n)[campo] += total * v / s);
  };
  const pesoCobrado = (lista = P) => { const o = {}; lista.forEach(p => { const n = famPago(p); o[n] = (o[n] || 0) + (+p.monto || 0); }); return o; };
  const pesoHoras = lista => { const o = {}; lista.forEach(t => o[t.fam] = (o[t.fam] || 0) + hs(t)); return o; };

  // materiales y laboratorio: directo al turno cuando se cargó ahí; el resto, según lo cobrado
  const cobT = pesoCobrado(), cobLab = Object.fromEntries(Object.entries(cobT).filter(([n]) => CON_LAB.includes(n)));
  let materiales = 0, laboratorio = 0, matSuelto = 0, labSuelto = 0;
  const real = {}; let varios = 0;
  const sinNombre = [], pagadoA = {}, pagosA = {}, aCargo = {};
  // quien cobra distinto por tratamiento puede pasar de % a monto fijo desde una fecha
  const conFijo = (id, f) => !!(porTrat[id] && porTrat[id].desde && f >= porTrat[id].desde);
  M.filter(m => m.tipo === 'egreso').forEach(m => {
    const v = +m.monto || 0, a = destino(m);
    if (a !== 'prof' && m.profesional_id && !conFijo(m.profesional_id, m.fecha)) aCargo[m.profesional_id] = (aCargo[m.profesional_id] || 0) + v;
    if (a === 'mat' || a === 'lab'){
      if (a === 'mat') materiales += v; else laboratorio += v;
      const t = m.turno_id && porId.get(m.turno_id);
      if (t) fam(t.fam).mat += v; else if (a === 'mat') matSuelto += v; else labSuelto += v;
    } else if (a === 'prof'){ if (m.profesional_id){ pagadoA[m.profesional_id] = (pagadoA[m.profesional_id] || 0) + v; (pagosA[m.profesional_id] ||= []).push(m); } else sinNombre.push(m); }
    else if (a === 'varios') varios += v;
    else if (a !== 'equipo'){ const k = a + '|' + m.fecha.slice(0, 7); real[k] = (real[k] || 0) + v; }
  });
  repartir(matSuelto, cobT, 'mat');
  repartir(labSuelto, suma(Object.values(cobLab), x => Math.max(0, x)) ? cobLab : cobT, 'mat');

  // gastos fijos: si ese mes hay algo cargado vale eso; si no, la estimación
  const fijos = FIJOS.map(f => {
    let cargado = 0, estimado = 0;
    meses.forEach(({ m, parte }) => { const r = real[f.k + '|' + m]; if (r) cargado += r; else estimado += num(est[f.k]) * parte; });
    return { ...f, cargado, estimado, total: cargado + estimado };
  });
  const sueldos = fijos.find(f => f.k === 'sueldos').total, gastos = suma(fijos, f => f.total) - sueldos + varios;
  // equipos: cada compra se descuenta de a poco (movs trae las compras anteriores)
  let equipos = 0;
  if (meses.length) movs.filter(m => m.tipo === 'egreso' && destino(m) === 'equipo' && m.fecha <= hasta).forEach(m => {
    const vida = vidas[m.id] || MES_VIDA_EQUIPO, c = dia(m.fecha), fin = new Date(c.getFullYear(), c.getMonth() + vida, c.getDate(), 12);
    const a = Math.max(+c, +dia(desde)), b = Math.min(+fin, +dia(hasta) + 864e5);
    if (b > a) equipos += (+m.monto || 0) * ((b - a) / 864e5 / 30.44) / vida;
  });

  // lo que se llevó cada profesional
  const ids = [...new Set([...TP.map(t => t.profesional_id), ...P.map(p => p.profesional_id), ...Object.keys(pagadoA)])].filter(Boolean);
  const profesionales = ids.map(id => {
    const pr = profs.find(p => p.id === id) || {}, suyos = P.filter(p => p.profesional_id === id), tur = TP.filter(t => t.profesional_id === id);
    const cobrado = suma(suyos, p => p.monto), esDueno = id === dueno, pct = pr.porcentaje == null ? null : +pr.porcentaje;
    const reglas = esDueno ? null : porTrat[id], falta = {};
    const modo = esDueno ? 'dueno' : reglas ? 'trat' : porTrabajo[id] ? 'trabajo' : pct != null ? 'pct' : 'falta';
    let llevo = 0;
    if (reglas){
      const valor = (lista, n) => { const v = (lista || {})[n] ?? (lista || {})[SIN]; if (v == null) falta[n] = 1; return num(v); };
      const anota = (n, v) => { llevo += v; fam(n).prof += v; };
      suyos.filter(p => !conFijo(id, p.fecha)).forEach(p => { const n = famPago(p); anota(n, (+p.monto || 0) * valor(reglas.pct, n) / 100); });
      tur.filter(t => conFijo(id, t.f)).forEach(t => anota(t.fam, valor(reglas.montos, t.fam)));
      if (aCargo[id]){ llevo -= aCargo[id]; repartir(-aCargo[id], pesoCobrado(suyos), 'prof'); }
    } else llevo = esDueno ? 0 : modo === 'pct' ? cobrado * pct / 100 - (aCargo[id] || 0) : (pagadoA[id] || 0);
    // cada pago va al tratamiento que dice su concepto o su turno; "cirugías" a secas, al que se eligió (por ejemplo, implantes que figuran a nombre del dueño)
    const de = modo === 'trabajo' && pagoDe[id];
    if (llevo && de){
      pagosA[id].forEach(m => { const t = m.turno_id && porId.get(m.turno_id), n = t ? t.fam : familia(m.concepto); fam(!n || n === SIN || n === 'Cirugía y extracciones' && !t ? de : n).prof += +m.monto || 0; });
    } else if (llevo && !reglas){
      const porCobro = pesoCobrado(suyos), porHoras = pesoHoras(tur), hay = o => suma(Object.values(o), x => Math.max(0, x)) > 0;
      const orden = modo === 'pct' ? [porCobro, porHoras] : [porHoras, porCobro];
      repartir(llevo, orden.find(hay) || cobT, 'prof');
    }
    return { id, modo, pct, ajeno: !!de && de !== SIN, falta: Object.keys(falta), fams: [...new Set([...tur.map(t => t.fam), ...suyos.map(famPago)])], cobrado, llevo, queda: cobrado - llevo, horas: horasUnidas(tur.map(t => [t.a, t.b])), turnos: tur.length };
  }).sort((a, b) => b.cobrado - a.cobrado);
  const pagoSinNombre = suma(sinNombre, m => m.monto);
  repartir(pagoSinNombre, cobT, 'prof');
  const aProfesionales = suma(profesionales, p => p.llevo) + pagoSinNombre;

  // sillón: todo lo que cuesta tener abierto, por hora atendida
  const abrir = sueldos + gastos + equipos, costoSillon = horas ? abrir / horas : 0;
  repartir(abrir, pesoHoras(TP), 'sillon');

  const cobrado = suma(P, p => p.monto), otros = suma(M.filter(m => m.tipo === 'ingreso'), m => m.monto), entro = cobrado + otros;
  const quedo = entro - materiales - laboratorio - aProfesionales - abrir;
  const yo = profesionales.find(p => p.id === dueno), misHoras = yo ? yo.horas : 0;

  // lo que suma cada uno: su parte para el consultorio menos lo que no se gastaría si ese trabajo se derivara
  // (materiales, y sueldos solo cuando se abre nada más que para esa persona)
  const jornada = {}, mios = TP.filter(t => t.profesional_id === dueno), tramo = t => [t.a, t.b];
  mios.forEach(t => { const j = jornada[t.f] ||= [t.a, t.b]; j[0] = Math.min(j[0], t.a); j[1] = Math.max(j[1], t.b); });
  const abierto = horasUnidas(TP.map(tramo)), sueldoHora = abierto ? sueldos / abierto : 0;
  if (dueno) profesionales.filter(p => p.id !== dueno).forEach(p => {
    const tur = TP.filter(t => t.profesional_id === p.id), l = tur.map(tramo);
    p.juntos = Math.max(0, p.horas + misHoras - horasUnidas(l.concat(mios.map(tramo))));
    p.solo = horasUnidas(tur.flatMap(t => { const j = jornada[t.f]; return j ? [[t.a, Math.min(t.b, j[0])], [Math.max(t.a, j[1]), t.b]].filter(([a, b]) => b > a) : [tramo(t)]; }));
    const mat = suma(P.filter(x => x.profesional_id === p.id), x => { const f = F[famPago(x)]; return f && f.cobrado > 0 ? (+x.monto || 0) * f.mat / f.cobrado : 0; });
    p.suma = p.queda - mat - p.solo * sueldoHora;
  });
  const tratamientos = Object.values(F).map(x => { const queda = x.cobrado - x.mat - x.prof - x.sillon; return { ...x, queda, porHora: x.horas ? queda / x.horas : 0, pocos: x.turnos < 5 || x.horas < 3 || x.n === SIN }; })
    .sort((a, b) => a.pocos - b.pocos || b.porHora - a.porHora);
  return {
    desde, hasta, meses: nMeses, horas, misHoras, cobrado, otros, entro, materiales, laboratorio, aProfesionales, sueldos, gastos, varios, equipos, abrir, quedo, costoSillon,
    horaReal: misHoras ? quedo / misHoras : 0, cobroHora: misHoras ? yo.cobrado / misHoras : 0,
    horaCasa: misHoras ? personal * nMeses / misHoras : 0,
    fijos, profesionales, sinNombre, pagoSinNombre, tratamientos,
    corregidos, turnos: TP.length, exactos: TP.filter(t => t.exacto).length,
    faltan: { pct: profesionales.filter(p => p.modo === 'falta' || p.falta.length).map(p => p.id), fijos: fijos.filter(f => f.k !== 'otros' && !f.total && !(f.k in est)).map(f => f.n) }
  };
}

/* ---------- pantalla ---------- */
// siempre de mayor a menor; por hora, los que tienen pocos datos van al final porque el número todavía no dice mucho
const ORDEN = {
  hora: (a, b) => a.pocos - b.pocos || b.porHora - a.porHora,
  queda: (a, b) => b.queda - a.queda,
  cantidad: (a, b) => b.turnos - a.turnos || b.horas - a.horas
};
export function montarRentabilidad(app){
  const { $, esc, q, toast, errMsg, plata, nombreProf, profById, todas, cargarMis, guardarMis, rango } = app;
  let ult = null, crudo = null, turno = 0, tPct = {};
  const signo = v => (v < 0 ? '− ' : '') + plata(Math.abs(v));
  const h1 = n => (Math.round(n * 10) / 10).toLocaleString('es-AR');
  const nombre = id => nombreProf(profById(id)) || 'Profesional';
  const datos = () => { const m = app.mis; if (!m.rent) m.rent = { fijos: fijosDesdeMis(m.fijos) }; m.rent.fijos ||= {}; m.rent.porTrabajo ||= {}; m.rent.porTrat ||= {}; m.rent.pagoDe ||= {}; return m.rent; };
  const dueno = () => { const propio = app.S.prof.some(p => p.id === app.perfil.profesional_id) ? app.perfil.profesional_id : null; const d = datos().dueno; return app.S.prof.some(p => p.id === d) ? d : propio; };
  const casa = () => suma(app.mis.pers || [], g => num(g.v)) + num(app.mis.ahorro);

  async function traer(d, h){
    const D = new Date(d + 'T00:00:00'), H = new Date(h + 'T23:59:59');
    const mas = (x, n) => { const y = new Date(x); y.setDate(y.getDate() + n); return y; };
    await cargarMis();
    const [pagos, movs, equipos, turnos] = await Promise.all([
      todas('pagos', 'id,fecha,monto,concepto,paciente_id,profesional_id,turno_id', x => x.gte('fecha', ymd(mas(D, -75))).lte('fecha', ymd(mas(H, 75))).order('id')),
      todas('movimientos', 'id,fecha,tipo,categoria,concepto,monto,profesional_id,turno_id', x => x.gte('fecha', d).lte('fecha', h).order('id')),
      todas('movimientos', 'id,fecha,tipo,categoria,concepto,monto,profesional_id,turno_id', x => x.eq('categoria', EQUIPO).lt('fecha', d).order('id')),
      todas('turnos', 'id,inicio,fin,estado,motivo,cierre,paciente_id,profesional_id', x => x.gte('inicio', mas(D, -75).toISOString()).lte('inicio', mas(H, 75).toISOString()).order('id'))
    ]);
    const eq = app.equipos(movs.concat(equipos));
    return { d, h, pagos, movs: movs.concat(equipos, eq.extra), turnos, vidas: eq.vidas };
  }
  const cuenta = c => calcular({ ...c, profs: app.S.prof, datos: { ...datos(), dueno: dueno() }, personal: casa() });
  // la misma cuenta que muestra la pantalla, para otro período (la usa el asesor)
  const resumen = async (d, h) => cuenta(await traer(d, h));

  async function pintar(){
    const yo = ++turno;
    if (!ult) $('#rt-diag').textContent = 'Haciendo las cuentas…';
    const c = await traer(...rango());
    if (yo !== turno) return;
    crudo = c;
    dibujar(true);
  }
  function dibujar(conDatos){
    if (!crudo) return;
    const r = ult = cuenta(crudo);
    resultados(r); if (conDatos) formulario(r);
  }

  function resultados(r){
    const cien = v => r.entro > 0 ? Math.round(v / r.entro * 100) : 0;
    $('#rt-res').innerHTML = `
      <div style="border-color:var(${r.quedo < 0 ? '--bad' : '--ok'})"><span>Te quedó limpio</span><b style="color:var(${r.quedo < 0 ? '--bad' : '--ok'})">${signo(r.quedo)}</b><span>${r.meses > 1.05 ? signo(r.quedo / r.meses) + ' por mes' : 'en el período'}</span></div>
      <div><span>Tu hora real</span><b>${r.misHoras ? signo(r.horaReal) : '—'}</b><span>lo que quedó, con lo que dejan los demás, ÷ tus ${h1(r.misHoras)} h</span></div>
      <div><span>Cobrás por hora</span><b>${r.misHoras ? signo(r.cobroHora) : '—'}</b><span>antes de descontar nada</span></div>
      <div><span>Cuesta cada hora de sillón</span><b>${r.horas ? signo(r.costoSillon) : '—'}</b><span>sueldos y gastos, sin materiales</span></div>`;

    const buenos = r.tratamientos.filter(t => !t.pocos), mejor = buenos[0], peor = buenos[buenos.length - 1], frases = [];
    if (r.entro > 0) frases.push(r.quedo >= 0 ? `De cada $ 100 que entran, te quedan <b>$ ${cien(r.quedo)}</b>.` : `Salió más de lo que entró: por cada $ 100 que entraron se fueron <b>$ ${100 - cien(r.quedo)}</b>.`);
    if (buenos.length > 1) frases.push(`Lo que más te deja por hora: <b>${esc(mejor.n)}</b> (${signo(mejor.porHora)}). Lo que menos: <b>${esc(peor.n)}</b> (${signo(peor.porHora)}).`);
    const completo = !r.faltan.pct.length && !r.faltan.fijos.length && !r.sinNombre.length;
    if (completo && r.horaCasa && r.misHoras) frases.push(r.horaReal >= r.horaCasa ? `Tu casa y tu ahorro necesitan ${plata(r.horaCasa)} por hora: <b style="color:var(--ok)">lo cubrís</b>.` : `Tu casa y tu ahorro necesitan ${plata(r.horaCasa)} por hora: <b style="color:var(--bad)">te faltan ${plata(r.horaCasa - r.horaReal)}</b>.`);
    if (!r.entro) frases.push('No hay cobros cargados en este período.');
    $('#rt-diag').innerHTML = frases.join(' ');
    const f = s => { const x = dia(s); return x.getDate() + '/' + (x.getMonth() + 1) + '/' + x.getFullYear(); };
    $('#rt-per').textContent = `Del ${f(r.desde)} al ${f(r.hasta)}. ` + (r.meses < 2.5 ? 'En períodos cortos los tratamientos pueden engañar, porque se cobran en cuotas: mirá "Últimos 12 meses".' : '');

    const falta = [];
    if (r.faltan.pct.length) falta.push('cuánto se lleva ' + r.faltan.pct.map(id => esc(nombre(id))).join(' y '));
    if (r.faltan.fijos.length) falta.push('gastos de todos los meses (' + r.faltan.fijos.map(x => esc(x.split(/,| \(/)[0].toLowerCase())).join(', ') + ')');
    if (r.sinNombre.length) falta.push('a quién fueron ' + plata(r.pagoSinNombre) + ' en pagos a profesionales');
    $('#rt-falta').hidden = !falta.length;
    $('#rt-falta').innerHTML = `<b>Faltan datos, así que el resultado todavía no es el real.</b> Falta: ${falta.join('; ')}. <button type="button" class="link" id="rt-ir">Completarlos</button>`;

    const fila = (n, v, det, c) => `<div style="margin:9px 0"><div style="display:flex;justify-content:space-between;gap:10px;font-size:14px"><span>${n}${det ? ` <span class="hint">${det}</span>` : ''}</span><b style="white-space:nowrap">${v < 0 && c !== 'res' ? '+ ' + plata(-v) : c === 'gasto' ? '− ' + plata(v) : signo(v)}</b></div><div style="height:6px;background:#efeee8;border-radius:4px;margin-top:3px"><div style="height:6px;border-radius:4px;width:${Math.max(0, Math.min(100, cien(v)))}%;background:${c === 'gasto' ? 'var(--bad)' : 'var(--ok)'};opacity:.75"></div></div></div>`;
    $('#rt-plata').innerHTML = fila('Entró', r.entro, r.otros ? plata(r.otros) + ' no son de pacientes' : '')
      + fila('Materiales y laboratorio', r.materiales + r.laboratorio, '', 'gasto') + fila('Profesionales', r.aProfesionales, '', 'gasto') + fila('Empleados', r.sueldos, '', 'gasto')
      + fila('Gastos del consultorio', r.gastos, '', 'gasto') + fila('Desgaste de equipos', r.equipos, 'cada compra repartida en su vida útil', 'gasto')
      + fila('<b>Te quedó</b>', r.quedo, '', 'res');

    $('#rt-prof').innerHTML = r.profesionales.map(p => `<tr><td><b>${esc(nombre(p.id))}</b>${p.modo === 'falta' || p.falta.length ? '<div class="hint" style="color:var(--bad)">falta cuánto se lleva</div>' : p.modo === 'trabajo' && !p.llevo ? '<div class="hint">sin pagos cargados</div>' : ''}${p.ajeno ? '<div class="hint">lo que le pagás incluye trabajos que cobrás vos</div>' : p.suma == null || p.modo === 'falta' || p.falta.length ? '' : `<div class="hint">Te suma <b style="color:var(${p.suma < 0 ? '--bad' : '--ok'})">${signo(p.suma)}</b>${p.horas ? ` · ${h1(p.juntos)} h mientras vos atendés, ${h1(p.solo)} h con el consultorio abierto solo para esa persona` : ''}</div>`}</td><td style="text-align:right" class="desk-only">${h1(p.horas)}</td><td style="text-align:right;white-space:nowrap" class="desk-only">${plata(p.cobrado)}</td><td style="text-align:right;white-space:nowrap">${p.modo === 'dueno' ? '—' : signo(p.llevo)}</td><td style="text-align:right;white-space:nowrap"><b>${signo(p.queda)}</b></td></tr>`).join('')
      || '<tr><td colspan="5" class="hint">Sin turnos ni cobros.</td></tr>';

    const orden = ORDEN[datos().orden] ? datos().orden : 'hora';
    $('#rt-orden').value = orden;
    $('#rt-trat').innerHTML = r.tratamientos.slice().sort((a, b) => (a.n === SIN) - (b.n === SIN) || ORDEN[orden](a, b)).map(t => `<tr${t.pocos ? ' style="opacity:.55"' : ''}><td><b>${esc(t.n)}</b><div class="hint">${t.turnos} ${t.turnos === 1 ? 'turno' : 'turnos'} · ${h1(t.horas)} h${t.pocos && t.n !== SIN ? ' · pocos datos' : ''}</div></td><td class="desk-only" style="text-align:right">${plata(t.cobrado)}</td><td style="text-align:right" class="desk-only">${signo(t.mat)}</td><td style="text-align:right" class="desk-only">${signo(t.prof)}</td><td style="text-align:right" class="desk-only">${signo(t.sillon)}</td><td style="text-align:right;white-space:nowrap">${signo(t.queda)}</td><td style="text-align:right;white-space:nowrap"><b style="color:var(${t.porHora < 0 ? '--bad' : '--ok'})">${t.horas ? signo(t.porHora) : '—'}</b></td></tr>`).join('')
      || '<tr><td colspan="7" class="hint">Sin datos en este período.</td></tr>';
    $('#rt-calidad').textContent = (r.turnos ? (r.exactos === r.turnos ? 'Todos los turnos tienen el tratamiento confirmado al cerrarlos.' : `Es aproximado: ${r.exactos} de ${r.turnos} turnos se cerraron en la app con su tratamiento. En el resto lo deduce del motivo del turno y del cobro. Los materiales sin turno se reparten según lo cobrado, y el laboratorio solo entre los trabajos que lo usan.`) : '')
      + (r.corregidos ? ` ${r.corregidos === 1 ? 'Un cobro copiado de Benty figuraba' : r.corregidos + ' cobros copiados de Benty figuraban'} a nombre de otro profesional: acá cuentan para quien atendió el tratamiento.` : '');
  }

  // una fila por tratamiento: % de lo cobrado y, si pasó a cobrar fijo, pesos por turno
  function filasTrat(p, reg, r){
    const x = r.profesionales.find(y => y.id === p.id) || { fams: [] };
    const fams = [...new Set([...x.fams, ...Object.keys(reg.pct || {}), ...Object.keys(reg.montos || {})])].filter(n => n !== SIN).sort().concat(SIN);
    const campo = (k, n, ph) => `<input data-regla="${k}" data-fam="${esc(n)}" type="number" min="0"${k === 'pct' ? ' max="100"' : ' step="500"'} inputmode="decimal" placeholder="${ph}" aria-label="${esc(n === SIN ? 'El resto' : n)}, ${ph}" value="${(reg[k] || {})[n] ?? ''}">`;
    return `<tr class="hint"><td></td><td>% de lo cobrado</td><td>${reg.desde ? '$ por turno' : ''}</td></tr>` + fams.map(n => `<tr data-id="${p.id}"><td style="padding-left:14px">${n === SIN ? 'El resto' : esc(n)}</td><td>${campo('pct', n, '% de lo cobrado')}</td><td>${reg.desde ? campo('montos', n, '$ por turno') : ''}</td></tr>`).join('')
      + `<tr data-id="${p.id}"><td style="padding-left:14px">¿Pasa a cobrar un monto fijo por turno? Desde:</td><td colspan="2"><input data-desde type="date" aria-label="Desde qué fecha cobra un monto fijo" value="${esc(reg.desde || '')}"></td></tr>`;
  }

  // de qué son los pagos de quien cobra por trabajo
  function filasPago(p, de){
    return `<tr data-id="${p.id}"><td style="padding-left:14px">Si el pago no dice de qué es, es por</td><td colspan="2"><select data-resto aria-label="De qué son los pagos sin detalle"><option value="">Según sus turnos</option>${FAMILIAS.map(n => `<option${n === de ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></td></tr>`;
  }

  function formulario(r){
    const dt = datos(), due = dueno();
    const otros = app.S.prof.filter(p => p.id !== due && r.profesionales.some(x => x.id === p.id));
    $('#rt-dueno').innerHTML = (due ? '' : '<option value="">Elegí…</option>') + app.S.prof.map(p => `<option value="${p.id}"${p.id === due ? ' selected' : ''}>${esc(nombreProf(p))}</option>`).join('');
    $('#rt-pcts').innerHTML = otros.map(p => { const reg = dt.porTrat[p.id], modo = reg ? 'trat' : dt.porTrabajo[p.id] ? 'trabajo' : p.porcentaje != null ? 'pct' : '';
      return `<tr data-id="${p.id}"><td>${esc(nombreProf(p))}</td><td><select data-modo aria-label="Cómo cobra ${esc(nombreProf(p))}"><option value=""${modo ? ' hidden' : ''}>Elegí…</option><option value="pct"${modo === 'pct' ? ' selected' : ''}>Un % de lo que cobra</option><option value="trabajo"${modo === 'trabajo' ? ' selected' : ''}>Lo que le pago por trabajo</option><option value="trat"${modo === 'trat' ? ' selected' : ''}>Distinto según el tratamiento</option></select></td><td style="width:90px"><input data-pct type="number" min="0" max="100" step="1" inputmode="decimal" placeholder="%" aria-label="Porcentaje" value="${p.porcentaje ?? ''}"${modo === 'pct' ? '' : ' hidden'}></td></tr>${reg ? filasTrat(p, reg, r) : modo === 'trabajo' ? filasPago(p, dt.pagoDe[p.id]) : ''}`; }).join('') || '<tr><td class="hint">No atendió nadie más en este período.</td></tr>';
    $('#rt-sin-w').hidden = !r.sinNombre.length;
    $('#rt-sin').innerHTML = r.sinNombre.map(m => { const f = dia(m.fecha); return `<tr data-mov="${m.id}"><td>${f.getDate()}/${f.getMonth() + 1} · ${esc(m.concepto || 'Pago')}<div class="hint">${plata(m.monto)}</div></td><td><select aria-label="A quién se le pagó"><option value="">¿A quién?</option>${app.S.prof.map(p => `<option value="${p.id}">${esc(nombreProf(p))}</option>`).join('')}</select></td></tr>`; }).join('');
    $('#rt-fijos').innerHTML = r.fijos.map(f => `<tr><td>${esc(f.n)}${f.cargado ? `<div class="hint">ya cargado en egresos: ${plata(f.cargado)}</div>` : ''}</td><td style="width:150px"><input data-fijo="${f.k}" type="number" min="0" step="1000" inputmode="numeric" placeholder="$ por mes" aria-label="${esc(f.n)}, pesos por mes" value="${dt.fijos[f.k] ?? ''}"></td></tr>`).join('');
  }

  const caja = $('#fn-rent');
  caja.addEventListener('click', e => { if (e.target.id === 'rt-ir') $('#rt-datos').scrollIntoView({ behavior:'smooth', block:'start' }); });
  caja.addEventListener('input', e => {
    const t = e.target;
    if (t.dataset.fijo){ if (t.value === '') delete datos().fijos[t.dataset.fijo]; else datos().fijos[t.dataset.fijo] = Math.max(0, num(t.value)); dibujar(); guardarMis(); }
    if (t.dataset.regla){
      const reg = datos().porTrat[t.closest('tr').dataset.id], l = reg[t.dataset.regla] ||= {};
      if (t.value === '') delete l[t.dataset.fam]; else l[t.dataset.fam] = Math.max(0, num(t.value));
      dibujar(); guardarMis();
    }
    if ('pct' in t.dataset){
      const id = t.closest('tr').dataset.id, p = profById(id), v = t.value === '' ? null : Math.max(0, Math.min(100, num(t.value)));
      p.porcentaje = v; dibujar(); clearTimeout(tPct[id]);
      tPct[id] = setTimeout(async () => { try{ await q(app.sb.from('profesionales').update({ porcentaje: v }).eq('id', id)); toast('Porcentaje guardado.'); }catch(err){ toast(errMsg(err), true); } }, 700);
    }
  });
  caja.addEventListener('change', async e => {
    const t = e.target, tr = t.closest('tr');
    if (t.id === 'rt-orden'){ datos().orden = t.value; guardarMis(); dibujar(); }
    if (t.id === 'rt-dueno'){ datos().dueno = t.value || null; guardarMis(); dibujar(true); }
    if ('modo' in t.dataset){
      const id = tr.dataset.id, dt = datos();
      delete dt.porTrabajo[id]; delete dt.porTrat[id];
      if (t.value === 'trabajo') dt.porTrabajo[id] = true;
      if (t.value === 'trat') dt.porTrat[id] = { pct: {}, montos: {}, desde: '' };
      guardarMis(); dibujar(true);
      const fila = document.querySelector(`#rt-pcts tr[data-id="${id}"]`), pct = fila.querySelector('[data-pct]');
      if (t.value === 'pct'){ fila.querySelector('select').value = 'pct'; pct.hidden = false; pct.focus(); }
    }
    if ('resto' in t.dataset){ const d = datos().pagoDe; if (t.value) d[tr.dataset.id] = t.value; else delete d[tr.dataset.id]; guardarMis(); dibujar(true); }
    if ('desde' in t.dataset){ datos().porTrat[tr.dataset.id].desde = t.value; guardarMis(); dibujar(true); }
    if (tr && tr.dataset.mov && t.value){
      try{ await q(app.sb.from('movimientos').update({ profesional_id: t.value }).eq('id', tr.dataset.mov)); crudo.movs.find(m => m.id === tr.dataset.mov).profesional_id = t.value; toast('Guardado.'); dibujar(true); }
      catch(err){ t.value = ''; toast(errMsg(err), true); }
    }
  });
  return { pintar, resumen, dueno, datos: () => ({ ...datos(), dueno: dueno() }) };
}

// Controles vencidos, lista de espera y huecos de la agenda.
// Todo es para uso interno del consultorio: los WhatsApp se abren para que los mande una persona, nada sale solo.

const MIN = 60000;
const aMin = s => { const [h, m] = String(s || '').split(':').map(Number); return h * 60 + (m || 0); };
const ocupa = t => t.estado !== 'cancelado';

/* ---------- cuentas (sin pantalla, para poder probarlas) ---------- */
// partes de un horario que siguen libres. Con sillón manda el sillón; sin sillón, el profesional.
export function partesLibres(h, turnos, minimo = 15){
  const mismo = t => h.sillon ? t.sillon === h.sillon : t.profesional_id === h.profesional_id;
  let libres = [[+new Date(h.inicio), +new Date(h.fin)]];
  turnos.filter(t => ocupa(t) && mismo(t)).forEach(t => {
    const a = +new Date(t.inicio), b = +new Date(t.fin);
    libres = libres.flatMap(([x, y]) => b <= x || a >= y ? [[x, y]] : [[x, a], [b, y]].filter(([i, f]) => f > i));
  });
  return libres.filter(([x, y]) => y - x >= minimo * MIN);
}
// huecos que dejaron los turnos cancelados de acá en adelante
export function huecosDe(turnos, ahora = Date.now()){
  const out = [];
  turnos.filter(t => t.estado === 'cancelado' && !t.no_cubrir && +new Date(t.inicio) > ahora)
    .sort((a, b) => new Date(a.inicio) - new Date(b.inicio))
    .forEach(t => partesLibres(t, turnos).forEach(([a, b]) => {
      const ya = out.find(h => h.sillon === (t.sillon || '') && h.profesional_id === (t.profesional_id || null) && a < h.fin && b > h.ini);
      if (ya){ ya.ini = Math.min(ya.ini, a); ya.fin = Math.max(ya.fin, b); ya.de.push(t.id); ya.pacs.push(t.paciente_id); return; }
      out.push({ ini: a, fin: b, sillon: t.sillon || '', profesional_id: t.profesional_id || null, motivo: t.motivo || '', de: [t.id], pacs: [t.paciente_id] });
    }));
  return out.sort((a, b) => a.ini - b.ini);
}
// a qué hora de ese hueco puede venir alguien de la lista (null = no le sirve)
export function horaEnHueco(e, h){
  const d = new Date(h.ini), dia = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const fecha = d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  if (e.profesional_id && h.profesional_id && e.profesional_id !== h.profesional_id) return null;
  if (e.sirve_hasta && fecha > e.sirve_hasta) return null;
  if ((e.dias || []).length && !e.dias.includes(d.getDay())) return null;
  const min = t => Math.round((t - dia) / MIN);
  const desde = Math.max(min(h.ini), e.desde ? aMin(e.desde) : 0), hasta = Math.min(min(h.fin), e.hasta ? aMin(e.hasta) : 1440);
  return desde + (+e.duracion || 30) <= hasta ? +dia + desde * MIN : null;
}
// urgentes primero, después a quien no se le ofreció, después el que espera hace más
export function candidatos(lista, h){
  return lista.filter(e => !(h.pacs || []).includes(e.paciente_id)).map(e => ({ e, hora: horaEnHueco(e, h) })).filter(x => x.hora !== null)
    .sort((a, b) => (b.e.urgente - a.e.urgente) || (!!a.e.ofrecido_en - !!b.e.ofrecido_en) || String(a.e.creado).localeCompare(String(b.e.creado)));
}

/* ---------- pantalla ---------- */
const FALTA_SQL10 = 'Falta actualizar la base de datos para esta parte: hay que correr el bloque "Etapa 10" de supabase.sql en Supabase → SQL Editor.';
const falta10 = e => /lista_espera|control_avisos|controles_vencidos|no_cubrir/i.test((e && e.message) || '');
export const TPL_HUECO = 'Hola {nombre}! Te escribimos de RN Odontología: se liberó un turno el {dia} a las {hora} con {profesional}. ¿Lo querés? Avisanos cuanto antes, porque se lo damos al primero que confirma.';
const TPL_CONTROL = 'Hola {nombre}! Ya pasaron 6 meses de tu última visita a RN Odontología. ¿Coordinamos tu control?';
const DIAS_HUECOS = 14, DIAS_REAVISO = 15, POR_PAGINA = 12;

const DIALOGOS = `
<dialog id="d-espera"><form id="f-espera">
  <h2 id="es-ttl">Lista de espera</h2>
  <div class="acwrap" id="es-pac-w"><label>Paciente<input id="es-pac-q" placeholder="Buscar paciente…" autocomplete="off"></label><div class="acl" id="es-pac-l" hidden></div></div>
  <div class="sel" id="es-pac-sel" hidden><span id="es-pac-n"></span><button type="button" class="link" id="es-pac-x">Cambiar</button></div>
  <div class="row"><label>Para qué<input name="motivo" list="dl-motivos" autocomplete="off" placeholder="Ej: control, limpieza"></label><label>Duración (min)<input name="duracion" type="number" min="5" step="5" required></label></div>
  <label>Profesional<select name="profesional_id"></select></label>
  <div><span class="hint">Qué días puede (sin marcar = cualquiera)</span><div id="es-dias" style="display:flex;gap:10px;flex-wrap:wrap;margin-top:6px"></div></div>
  <div class="row"><label>Puede desde las<input name="desde" type="time" step="900"></label><label>Hasta las<input name="hasta" type="time" step="900"></label></div>
  <label>Le sirve hasta el día (opcional)<input name="sirve_hasta" type="date"></label>
  <label class="chk"><input type="checkbox" name="urgente"> Prioridad: ofrecerle primero</label>
  <label>Nota<textarea name="nota" rows="2"></textarea></label>
  <div class="dacts"><span class="l"><button type="button" class="btn danger" id="es-del">Quitar de la lista</button></span><button type="button" class="btn ghost" id="es-cancel">Cerrar</button><button class="btn">Guardar</button></div>
</form></dialog>
<dialog id="d-hueco">
  <h2>¿A quién le ofrecemos este horario?</h2>
  <p style="margin:0 0 10px"><b id="hu-t"></b></p>
  <h3>De la lista de espera</h3><div id="hu-esp" style="margin:6px 0 14px"></div>
  <h3>Con el control vencido</h3><div id="hu-con" style="margin-top:6px"></div>
  <div class="dacts"><button type="button" class="btn ghost" id="hu-cancel">Cerrar</button></div>
</dialog>
<dialog id="d-adel">
  <h2>Ya tenía otro turno</h2>
  <p id="ad-t"></p>
  <div class="dacts"><button type="button" class="btn ghost" id="ad-no">Dejar los dos</button><button type="button" class="btn" id="ad-si">Cancelar el anterior</button></div>
</dialog>`;

export function montarEspera(x){
  const { $, esc, q, S, toast, errMsg, ymd, hm, addDays, startDay, DIAS, DIAS3, nombrePac, nombreProf, profById } = x;
  document.body.insertAdjacentHTML('beforeend', DIALOGOS);
  let lista = [], controles = [], huecos = [], prox = new Map(), hueco = null, edit = null, pac = null;
  let ctlT = 0, ctlSede = '', verPosp = false, nCtl = POR_PAGINA;
  const btn = 'style="padding:6px 10px"';
  const hoy = () => ymd(new Date());
  const fDM = f => { const d = new Date(String(f).length === 10 ? f + 'T12:00:00' : f); return d.getDate() + '/' + (d.getMonth() + 1); };
  const fDia = t => { const d = new Date(t); return DIAS[d.getDay()] + ' ' + d.getDate() + '/' + (d.getMonth() + 1); };
  const aviso = e => falta10(e) ? FALTA_SQL10 : errMsg(e);
  const pacDe = id => S.pacientes.get(id);
  const soloMio = () => x.perfil.rol === 'profesional' ? x.perfil.profesional_id : null;
  const txtHueco = h => fDia(h.ini) + ' de ' + hm(new Date(h.ini)) + ' a ' + hm(new Date(h.fin)) + [h.sillon ? 'Sillón ' + h.sillon : '', nombreProf(profById(h.profesional_id))].filter(Boolean).map(s => ' · ' + s).join('');

  /* ----- datos ----- */
  async function paginar(armar){ const all = []; for (let i = 0; ; i += 1000){ const p = await q(armar().range(i, i + 999)); all.push(...p); if (p.length < 1000) return all; } }
  async function cargarLista(){
    lista = await q(x.sb.from('lista_espera').select('*').eq('sede_id', x.sedeId).eq('activa', true).or('sirve_hasta.is.null,sirve_hasta.gte.' + hoy()).order('urgente', { ascending: false }).order('creado'));
    if (soloMio()) lista = lista.filter(e => !e.profesional_id || e.profesional_id === soloMio());
    prox = new Map(); const ids = [...new Set(lista.map(e => e.paciente_id))];
    for (let i = 0; i < ids.length; i += 100)
      (await q(x.sb.from('turnos').select('id,paciente_id,inicio').in('paciente_id', ids.slice(i, i + 100)).gte('inicio', new Date().toISOString()).in('estado', ['reservado', 'esperando', 'confirmado']).order('inicio'))).forEach(t => { if (!prox.has(t.paciente_id)) prox.set(t.paciente_id, t); });
  }
  async function cargarControles(fresco){
    if (!fresco && ctlSede === x.sedeId && Date.now() - ctlT < 10 * MIN) return;
    const sede = x.sedeId;
    const l = await paginar(() => x.sb.rpc('controles_vencidos', { p_sede: sede }).order('ultima', { ascending: false }).order('paciente_id'));
    controles = soloMio() ? l.filter(c => c.profesional_id === soloMio()) : l;
    ctlSede = sede; ctlT = Date.now();
  }
  const turnosEntre = (a, b) => paginar(() => x.sb.from('turnos').select('*').eq('sede_id', x.sedeId).lt('inicio', new Date(b).toISOString()).gt('fin', new Date(a).toISOString()).order('inicio').order('id'));
  async function cargarHuecos(){ const h0 = Date.now(); huecos = huecosDe(await turnosEntre(h0, +addDays(startDay(new Date()), DIAS_HUECOS + 1))); }
  const pospuesto = c => c.nunca || (c.posponer_hasta && c.posponer_hasta > hoy());
  const aAvisar = () => controles.filter(c => !pospuesto(c) && pacDe(c.paciente_id));

  /* ----- renglones ----- */
  const pillOfrecido = e => e.ofrecido_en ? `<span class="pill acc" title="${esc(e.ofrecido_txt || '')}">ofrecido ${fDM(e.ofrecido_en)}</span>` : '';
  function puede(e){
    const d = (e.dias || []).length ? e.dias.map(n => DIAS3[n]).join(', ') : 'cualquier día';
    return d + (e.desde || e.hasta ? (e.desde ? ' desde ' + e.desde : '') + (e.hasta ? ' hasta ' + e.hasta : '') : '');
  }
  function itemEspera(e){
    const p = pacDe(e.paciente_id), t = prox.get(e.paciente_id);
    const sub = [e.motivo, e.duracion + ' min', puede(e), e.profesional_id ? nombreProf(profById(e.profesional_id)) : '', e.sirve_hasta ? 'hasta el ' + fDM(e.sirve_hasta) : '', e.nota].filter(Boolean).join(' · ');
    return `<div class="item" data-esp="${e.id}"><div class="t" data-a="editar" style="cursor:pointer"><b>${esc(nombrePac(p))}</b><span title="${esc(sub)}">${esc(sub)}</span></div>${e.urgente ? '<span class="pill bad">prioridad</span>' : ''}${t ? `<span class="pill">tiene turno ${fDM(t.inicio)}</span>` : ''}${pillOfrecido(e)}<div class="acts"><button class="btn" data-a="dar" ${btn}>Dar turno</button></div></div>`;
  }
  function meses(f){ const a = new Date(f + 'T12:00:00'), b = new Date(); let m = (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth(); if (b.getDate() < a.getDate()) m--; return m; }
  const subControl = c => { const p = pacDe(c.paciente_id), pr = profById(c.profesional_id); const f = c.ultima.slice(8) + '/' + c.ultima.slice(5, 7) + '/' + c.ultima.slice(2, 4);
    return ['última visita ' + f + ' (hace ' + meses(c.ultima) + ' meses)', pr ? nombreProf(pr) : '', !p.telefono ? 'sin teléfono' : p.acepta_whatsapp ? '' : 'sin permiso de WhatsApp'].filter(Boolean).join(' · '); };
  function itemControl(c){
    const p = pacDe(c.paciente_id), posp = pospuesto(c);
    const pill = c.nunca ? '<span class="pill">no avisar</span>' : posp ? `<span class="pill">vuelve el ${fDM(c.posponer_hasta)}</span>` : c.avisado_en ? `<span class="pill acc">avisado ${fDM(c.avisado_en)}</span>` : '';
    const acts = posp ? `<button class="btn ghost" data-a="volver" ${btn}>Volver a la lista</button>`
      : `${p.telefono ? `<button class="btn wa" data-a="wa" ${btn}>WhatsApp</button>` : ''}<button class="btn" data-a="dar" ${btn}>Dar turno</button><select data-a="posponer" aria-label="Más tarde" style="width:128px;padding:6px;font-size:14px"><option value="">Más tarde…</option><option value="30">En 1 mes</option><option value="90">En 3 meses</option><option value="180">En 6 meses</option><option value="nunca">No avisarle más</option></select>`;
    return `<div class="item" data-ctl="${c.paciente_id}"><div class="t" data-a="ficha" style="cursor:pointer"><b>${esc(nombrePac(p))}</b><span title="${esc(subControl(c))}">${esc(subControl(c))}</span></div>${pill}<div class="acts">${acts}</div></div>`;
  }

  /* ----- Pendientes ----- */
  function pintarControles(){
    const posp = controles.filter(c => pospuesto(c) && pacDe(c.paciente_id)), l = verPosp ? posp : aAvisar();
    $('#pd-ctl-n').textContent = aAvisar().length ? '(' + aAvisar().length + ')' : '';
    $('#pd-ctl').innerHTML = (l.length ? l.slice(0, nCtl).map(itemControl).join('') : `<p class="hint">${verPosp ? 'No hay pospuestos.' : 'Nadie tiene el control vencido sin avisar.'}</p>`)
      + `<div style="display:flex;gap:12px;margin-top:8px">${l.length > nCtl ? `<button type="button" class="link" data-a="mas">Ver más (quedan ${l.length - nCtl})</button>` : ''}${verPosp || posp.length ? `<button type="button" class="link" data-a="posp">${verPosp ? 'Volver a los vencidos' : 'Ver avisados y pospuestos (' + posp.length + ')'}</button>` : ''}</div>`;
  }
  const pintarLista = () => { $('#pd-esp').innerHTML = lista.length ? lista.map(itemEspera).join('') : '<p class="hint">Nadie en lista de espera.</p>'; };
  const pintarHuecos = () => { $('#pd-huecos').innerHTML = huecos.length ? huecos.map((h, i) => { const n = candidatos(lista, h).length;
    return `<div class="item" data-hue="${i}"><div class="t"><b>${esc(fDia(h.ini) + ' · ' + hm(new Date(h.ini)) + ' a ' + hm(new Date(h.fin)))}</b><span>${esc([h.sillon ? 'Sillón ' + h.sillon : '', nombreProf(profById(h.profesional_id)), 'canceló ' + nombrePac(pacDe(h.pacs[0]))].filter(Boolean).join(' · '))}</span></div>${n ? `<span class="pill ok">${n} en espera ${n === 1 ? 'puede' : 'pueden'}</span>` : ''}<div class="acts"><button class="btn" data-a="cubrir" ${btn}>Ofrecer</button><button class="btn ghost" data-a="nocubrir" ${btn} title="No hace falta cubrirlo">✕</button></div></div>`; }).join('')
    : `<p class="hint">No hay turnos cancelados sin cubrir en los próximos ${DIAS_HUECOS} días.</p>`; };
  async function pintar(oculto){
    ['#pd-huecos', '#pd-esp', '#pd-ctl'].forEach(s => $(s).closest('.card').hidden = oculto);
    if (oculto) return;
    const mal = (sel, e) => { $(sel).innerHTML = `<p class="hint" style="color:var(--bad)">${esc(aviso(e))}</p>`; };
    let okLista = true;
    await Promise.all([
      cargarLista().catch(e => { lista = []; okLista = false; mal('#pd-esp', e); }),
      cargarControles(true).then(pintarControles).catch(e => mal('#pd-ctl', e)),
      cargarHuecos().catch(e => { huecos = []; mal('#pd-huecos', e); throw e; })
    ]).then(pintarHuecos, () => {});
    if (okLista) pintarLista();
  }
  // resumen en el panel de la agenda
  async function pintarLado(){
    const el = $('#ps-esp'), sede = x.sedeId;
    try{ await Promise.all([cargarLista(), cargarControles(), cargarHuecos()]); }catch(e){ el.innerHTML = ''; return; }
    if (sede !== x.sedeId) return;
    if (!S.pacTodos) await x.cargarPacientes();
    const n = aAvisar().length, r = [];
    if (huecos.length) r.push([huecos.length + (huecos.length === 1 ? ' hueco para cubrir' : ' huecos para cubrir'), lista.length ? lista.length + ' en lista de espera' : 'turnos cancelados', 'pd-huecos']);
    if (n) r.push([n + (n === 1 ? ' control vencido' : ' controles vencidos'), 'más de 6 meses sin venir', 'pd-ctl']);
    el.innerHTML = r.map(([b, s, id]) => `<div class="item"><div class="t"><b>${b}</b><span>${s}</span></div><button class="btn ghost" data-ir="${id}" ${btn}>Ver</button></div>`).join('');
  }
  $('#ps-esp').addEventListener('click', async e => { const id = e.target.dataset.ir; if (!id) return; await x.irA('pendientes'); $('#' + id).closest('.card').scrollIntoView({ block: 'start', behavior: 'smooth' }); });
  const refrescar = () => (x.vista === 'pendientes' ? pintar(false) : pintarLado()).catch(() => {});

  /* ----- acciones ----- */
  async function guardarAviso(id, cambios){
    await q(x.sb.from('control_avisos').upsert({ paciente_id: id, sede_id: x.sedeId, avisado_en: null, posponer_hasta: null, nunca: false, ...cambios }));
    const c = controles.find(k => k.paciente_id === id); if (c) Object.assign(c, { avisado_en: null, posponer_hasta: null, nunca: false }, cambios);
  }
  const avisado = id => guardarAviso(id, { avisado_en: new Date().toISOString(), posponer_hasta: ymd(addDays(new Date(), DIAS_REAVISO)) });
  $('#pd-ctl').addEventListener('click', async e => {
    const a = e.target.closest('[data-a]'); if (!a) return; const k = a.dataset.a;
    if (k === 'mas'){ nCtl += 30; pintarControles(); return; }
    if (k === 'posp'){ verPosp = !verPosp; nCtl = POR_PAGINA; pintarControles(); return; }
    const it = e.target.closest('[data-ctl]'); if (!it) return; const id = it.dataset.ctl, p = pacDe(id), c = controles.find(y => y.paciente_id === id);
    try{
      if (k === 'ficha') x.abrirFicha(p, 'evo');
      if (k === 'dar') x.abrirTurno(null, { paciente: p, fecha: hoy(), prof: profActivo(c.profesional_id), motivo: 'Control' });
      if (k === 'wa' && x.abrirWa(p, x.rellenar(S.tpl.control || TPL_CONTROL, p, null))){ await avisado(id); pintarControles(); toast('Anotado. Si no saca turno, vuelve a aparecer en ' + DIAS_REAVISO + ' días.'); }
      if (k === 'volver'){ await guardarAviso(id, {}); pintarControles(); toast('Volvió a la lista.'); }
    }catch(err){ toast(aviso(err), true); }
  });
  $('#pd-ctl').addEventListener('change', async e => {
    if (e.target.dataset.a !== 'posponer' || !e.target.value) return; const id = e.target.closest('[data-ctl]').dataset.ctl, v = e.target.value;
    try{ await guardarAviso(id, v === 'nunca' ? { nunca: true } : { posponer_hasta: ymd(addDays(new Date(), +v)) }); pintarControles(); toast(v === 'nunca' ? 'No se le avisa más.' : 'Vuelve a aparecer más adelante.'); }
    catch(err){ e.target.value = ''; toast(aviso(err), true); }
  });
  const profActivo = id => S.prof.some(p => p.id === id && p.activo) ? id : '';

  $('#pd-huecos').addEventListener('click', async e => {
    const it = e.target.closest('[data-hue]'), a = e.target.closest('[data-a]'); if (!it || !a) return; const h = huecos[+it.dataset.hue];
    if (a.dataset.a === 'cubrir') return abrirHueco(h);
    try{ await q(x.sb.from('turnos').update({ no_cubrir: true }).in('id', h.de)); huecos = huecos.filter(y => y !== h); pintarHuecos(); toast('Quitado de la lista.'); }catch(err){ toast(aviso(err), true); }
  });

  /* ----- a quién ofrecerle un horario ----- */
  function pintarHueco(){
    const h = hueco, cs = candidatos(lista, h);
    $('#hu-t').textContent = txtHueco(h).replace(/^./, c => c.toUpperCase());
    const wa = p => p && p.telefono ? `<button class="btn wa" data-a="wa" ${btn}>Ofrecer</button>` : '<span class="hint">sin teléfono</span>';
    $('#hu-esp').innerHTML = cs.length ? cs.map(({ e, hora }) => { const p = pacDe(e.paciente_id), t = prox.get(e.paciente_id);
      return `<div class="item" data-esp="${e.id}" data-hora="${hora}"><div class="t"><b>${esc(nombrePac(p))}</b><span>${esc([hm(new Date(hora)), e.duracion + ' min', e.motivo, t ? 'tiene turno ' + fDM(t.inicio) : '', e.nota].filter(Boolean).join(' · '))}</span></div>${e.urgente ? '<span class="pill bad">prioridad</span>' : ''}${pillOfrecido(e)}<div class="acts">${wa(p)}<button class="btn" data-a="dar" ${btn}>Dar turno</button></div></div>`; }).join('')
      : `<p class="hint">${lista.length ? 'A ninguno de los que esperan le sirve este horario.' : 'La lista de espera está vacía.'}</p>`;
    // de los controles, los del mismo profesional primero
    const con = aAvisar().filter(c => !h.pacs.includes(c.paciente_id)).sort((a, b) => (b.profesional_id === h.profesional_id) - (a.profesional_id === h.profesional_id)).slice(0, 8);
    $('#hu-con').innerHTML = con.length ? con.map(c => { const p = pacDe(c.paciente_id);
      return `<div class="item" data-ctl="${c.paciente_id}"><div class="t"><b>${esc(nombrePac(p))}</b><span>${esc(subControl(c))}</span></div><div class="acts">${p.telefono ? wa(p) : ''}<button class="btn" data-a="dar" ${btn}>Dar turno</button></div></div>`; }).join('')
      : '<p class="hint">No hay controles vencidos sin avisar.</p>';
  }
  async function abrirHueco(h){
    try{ if (!S.pacTodos) await x.cargarPacientes(); await Promise.all([cargarLista(), cargarControles()]); }catch(e){ toast(aviso(e), true); return; }
    hueco = h; pintarHueco(); if (!$('#d-hueco').open) $('#d-hueco').showModal();
  }
  $('#hu-cancel').onclick = () => $('#d-hueco').close();
  $('#d-hueco').addEventListener('close', () => { if (x.vista === 'pendientes') refrescar(); });
  $('#d-hueco').addEventListener('click', async ev => {
    const a = ev.target.closest('[data-a]'), it = ev.target.closest('[data-esp],[data-ctl]'); if (!a || !it) return;
    const h = hueco, e = it.dataset.esp ? lista.find(y => y.id === it.dataset.esp) : null, id = e ? e.paciente_id : it.dataset.ctl, p = pacDe(id);
    const hora = e ? +it.dataset.hora : h.ini, prof = h.profesional_id || (e && e.profesional_id) || null;
    try{
      if (a.dataset.a === 'wa'){
        let tpl = S.tpl.hueco || TPL_HUECO; if (!prof) tpl = tpl.replace(/ con \{profesional\}/g, '');
        if (!x.abrirWa(p, x.rellenar(tpl, p, { inicio: hora, profesional_id: prof }))) return;
        if (e){ const c = { ofrecido_en: new Date().toISOString(), ofrecido_txt: fDia(hora) + ' ' + hm(new Date(hora)) }; await q(x.sb.from('lista_espera').update(c).eq('id', e.id)); Object.assign(e, c); }
        else await avisado(id);
        // queda a la vista para poder darle el turno cuando conteste
        a.textContent = 'Ofrecido ✓'; a.disabled = true;
      }
      if (a.dataset.a === 'dar'){
        $('#d-hueco').close();
        await dar(p, { fecha: ymd(new Date(hora)), hora: hm(new Date(hora)), sillon: h.sillon, prof: prof || '', motivo: e ? e.motivo : 'Control' }, e);
        if (!e) $('#t-dur').value = Math.min(+S.cfg.duracion || 30, Math.round((h.fin - hora) / MIN));
      }
    }catch(err){ toast(aviso(err), true); }
  });
  async function dar(p, pre, e){
    if (e) x.alDarTurno({ espera: e.id, paciente: e.paciente_id });
    await x.abrirTurno(null, { paciente: p, ...pre });
    if (e) $('#t-dur').value = e.duracion;
  }

  /* ----- alta y edición de la lista ----- */
  function selPac(p){ pac = p; $('#es-pac-w').hidden = !!p; $('#es-pac-sel').hidden = !p; if (p) $('#es-pac-n').innerHTML = `<b>${esc(nombrePac(p))}</b> ${p.telefono ? '<small class="hint">' + esc(p.telefono) + '</small>' : ''}`; }
  async function abrirEspera(e, pre){
    if (!S.pacTodos){ try{ await x.cargarPacientes(); }catch(_){} }
    edit = e; const v = e || pre || {}, f = $('#f-espera'); f.reset();
    $('#es-ttl').textContent = e ? 'En lista de espera' : 'Sumar a la lista de espera';
    f.profesional_id.innerHTML = '<option value="">Cualquiera</option>' + S.prof.filter(p => p.activo || p.id === v.profesional_id).map(p => `<option value="${p.id}">${esc(nombreProf(p))}</option>`).join('');
    const dias = [...new Set([...(S.cfg.dias || []), ...(v.dias || [])])].sort((a, b) => ((a + 6) % 7) - ((b + 6) % 7));
    $('#es-dias').innerHTML = dias.map(d => `<label class="chk"><input type="checkbox" value="${d}" ${(v.dias || []).includes(d) ? 'checked' : ''}> ${DIAS3[d]}</label>`).join('');
    ['motivo', 'profesional_id', 'desde', 'hasta', 'sirve_hasta', 'nota'].forEach(k => f[k].value = v[k] || '');
    f.duracion.value = v.duracion || +S.cfg.duracion || 30; f.urgente.checked = !!v.urgente;
    selPac(v.paciente_id ? pacDe(v.paciente_id) || null : null); $('#es-pac-q').value = ''; $('#es-pac-l').hidden = true;
    $('#es-del').hidden = !e;
    $('#d-espera').showModal(); if (!pac) setTimeout(() => $('#es-pac-q').focus(), 50);
  }
  $('#pd-nesp').onclick = () => abrirEspera(null);
  $('#es-cancel').onclick = () => $('#d-espera').close();
  $('#es-pac-x').onclick = () => { selPac(null); $('#es-pac-q').value = ''; $('#es-pac-q').focus(); };
  $('#es-pac-q').addEventListener('input', () => {
    const v = $('#es-pac-q').value.trim(), l = $('#es-pac-l'); if (!v){ l.hidden = true; return; }
    l.innerHTML = x.buscarPac(v, 8).map(p => `<div data-id="${p.id}">${esc(nombrePac(p))}<small>${esc(p.telefono || p.dni || '')}</small></div>`).join('') + `<div data-new="1"><b>+ Paciente nuevo:</b> ${esc(v)}</div>`; l.hidden = false;
  });
  $('#es-pac-q').addEventListener('blur', () => setTimeout(() => $('#es-pac-l').hidden = true, 150));
  $('#es-pac-l').addEventListener('mousedown', ev => {
    const d = ev.target.closest('div[data-id],div[data-new]'); if (!d) return; ev.preventDefault(); $('#es-pac-l').hidden = true;
    if (d.dataset.id){ selPac(pacDe(d.dataset.id)); return; }
    const partes = $('#es-pac-q').value.trim().split(/\s+/); x.abrirPaciente(null, { nombre: partes.shift() || '', apellido: partes.join(' ') }, selPac);
  });
  $('#f-espera').onsubmit = async ev => {
    ev.preventDefault(); const f = ev.target;
    if (!pac){ toast('Elegí el paciente.', true); return; }
    const row = { sede_id: x.sedeId, paciente_id: pac.id, motivo: f.motivo.value.trim(), duracion: +f.duracion.value || 30, profesional_id: f.profesional_id.value || null,
      dias: [...f.querySelectorAll('#es-dias input:checked')].map(i => +i.value), desde: f.desde.value || null, hasta: f.hasta.value || null, sirve_hasta: f.sirve_hasta.value || null, urgente: f.urgente.checked, nota: f.nota.value.trim() };
    if (aMin(row.hasta || '24:00') - aMin(row.desde || '0:00') < row.duracion){ toast('El turno no entra entre esas horas. Revisá la duración y el horario.', true); return; }
    try{
      if (!edit && (await q(x.sb.from('lista_espera').select('id').eq('paciente_id', pac.id).eq('activa', true).or('sirve_hasta.is.null,sirve_hasta.gte.' + hoy()))).length){ toast(nombrePac(pac) + ' ya está en la lista de espera.', true); return; }
      if (edit) await q(x.sb.from('lista_espera').update(row).eq('id', edit.id)); else await q(x.sb.from('lista_espera').insert(row));
      $('#d-espera').close(); toast('Guardado en la lista de espera.'); ctlT = 0; refrescar();
    }catch(err){ toast(aviso(err), true); }
  };
  $('#es-del').onclick = async () => { try{ await q(x.sb.from('lista_espera').update({ activa: false }).eq('id', edit.id)); $('#d-espera').close(); toast('Quitado de la lista de espera.'); ctlT = 0; refrescar(); }catch(err){ toast(aviso(err), true); } };
  $('#pd-esp').addEventListener('click', e => {
    const it = e.target.closest('[data-esp]'), a = e.target.closest('[data-a]'); if (!it || !a) return; const l = lista.find(y => y.id === it.dataset.esp); if (!l) return;
    if (a.dataset.a === 'editar') abrirEspera(l);
    if (a.dataset.a === 'dar') dar(pacDe(l.paciente_id), { fecha: hoy(), prof: l.profesional_id || '', motivo: l.motivo }, l).catch(err => toast(aviso(err), true));
  });

  /* ----- enganches con el diálogo de turno ----- */
  // se llama al abrir un turno o cambiar el paciente
  function botonesTurno(t, conPaciente){
    $('#t-ofrecer').hidden = !!t || conPaciente;
    $('#t-adelantar').hidden = !(t && t.paciente_id && new Date(t.inicio) > new Date() && ['reservado', 'esperando', 'confirmado'].includes(t.estado));
  }
  $('#t-adelantar').onclick = () => { const t = x.turnoAbierto; $('#d-turno').close();
    abrirEspera(null, { paciente_id: t.paciente_id, profesional_id: t.profesional_id, motivo: t.motivo, duracion: Math.round((new Date(t.fin) - new Date(t.inicio)) / MIN), sirve_hasta: ymd(addDays(new Date(t.inicio), -1)) < hoy() ? hoy() : ymd(addDays(new Date(t.inicio), -1)) }); };
  // desde un lugar vacío de la agenda: el hueco llega hasta el próximo turno o el cierre
  $('#t-ofrecer').onclick = async () => {
    const f = $('#t-fecha').value, h = $('#t-hora').value; if (!f || !h){ toast('Elegí fecha y hora.', true); return; }
    const ini = +new Date(f + 'T' + h), cierre = +new Date(f + 'T' + (S.cfg.hora_hasta || '19:30'));
    const fin = Math.max(cierre, ini + (+$('#t-dur').value || 30) * MIN);
    const base = { inicio: ini, fin, sillon: $('#t-sillon').value, profesional_id: $('#t-prof').value || null };
    try{
      const libre = partesLibres(base, await turnosEntre(ini, fin), 5).find(([a]) => a === ini);
      if (!libre){ toast('Ese horario ya está ocupado.', true); return; }
      $('#d-turno').close(); abrirHueco({ ini, fin: libre[1], sillon: base.sillon, profesional_id: base.profesional_id, pacs: [] });
    }catch(err){ toast(aviso(err), true); }
  };
  // se liberó un horario (canceló, se borró o se movió): si alguien de la lista puede, se ofrece ahí mismo
  async function seLibero(t){
    ctlT = 0; if (!t || +new Date(t.fin) <= Date.now() || t.estado === 'cancelado') return;
    try{
      const partes = partesLibres(t, (await turnosEntre(t.inicio, t.fin)).filter(o => o.id !== t.id)); if (!partes.length) return;
      await cargarLista();
      const h = partes.filter(([a]) => a > Date.now()).map(([ini, fin]) => ({ ini, fin, sillon: t.sillon || '', profesional_id: t.profesional_id || null, pacs: [t.paciente_id] })).find(y => candidatos(lista, y).length);
      if (h && !document.querySelector('dialog[open]')) abrirHueco(h);
    }catch(e){ /* sin la etapa 10 no hay lista: el turno ya quedó guardado */ }
  }
  // se le dio turno a alguien de la lista
  async function turnoDado(d, nuevo){
    ctlT = 0;
    await q(x.sb.from('lista_espera').update({ activa: false, turno_id: nuevo.id }).eq('id', d.espera));
    if (nuevo.paciente_id !== d.paciente) return;
    const otros = await q(x.sb.from('turnos').select('*').eq('sede_id', x.sedeId).eq('paciente_id', nuevo.paciente_id).neq('id', nuevo.id).gt('inicio', nuevo.inicio).in('estado', ['reservado', 'esperando', 'confirmado']).order('inicio').limit(1));
    if (otros.length) setTimeout(() => preguntarAnterior(otros[0]), 600);
  }
  function preguntarAnterior(t){
    if (document.querySelector('dialog[open]')) return;
    $('#ad-t').innerHTML = `<b>${esc(nombrePac(pacDe(t.paciente_id)))}</b> también tiene turno el ${esc(fDia(t.inicio))} a las ${hm(new Date(t.inicio))}${t.motivo ? ' (' + esc(t.motivo) + ')' : ''}. ¿Lo cancelamos?`;
    $('#ad-no').onclick = () => $('#d-adel').close();
    $('#ad-si').onclick = async () => { try{ await q(x.sb.from('turnos').update({ estado: 'cancelado' }).eq('id', t.id)); x.gcalSync({ turno_id: t.id }); $('#d-adel').close(); toast('Turno anterior cancelado.'); await x.irA(x.vista); seLibero(t); }catch(err){ toast(errMsg(err), true); } };
    $('#d-adel').showModal();
  }
  return { pintar, pintarLado, botonesTurno, seLibero, turnoDado, invalidar: () => { ctlT = 0; } };
}

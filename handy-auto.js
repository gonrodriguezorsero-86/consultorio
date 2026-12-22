// Radiografías automáticas: mientras la app está abierta en la compu del sensor, mira la carpeta de HandyDentist
// y suma cada placa nueva a la ficha de su paciente. Solo LEE la carpeta: nunca escribe ni borra nada en HandyDentist.
const CADA = 15000, REINTENTO_PEND = 60000, EXTS = ['jpg','jpeg','png','bmp','tif','tiff','dcm'];
const MIME = { jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', bmp:'image/bmp', tif:'image/tiff', tiff:'image/tiff' };

/* ---------- guardar el permiso de la carpeta en este navegador ---------- */
function idb(){ return new Promise((ok,mal)=>{ const r=indexedDB.open('rn_handy',1); r.onupgradeneeded=()=>r.result.createObjectStore('kv'); r.onsuccess=()=>ok(r.result); r.onerror=()=>mal(r.error); }); }
async function kv(modo, fn){ const db=await idb(); try{ return await new Promise((ok,mal)=>{ const t=db.transaction('kv',modo), r=fn(t.objectStore('kv')); t.oncomplete=()=>ok(r.result); t.onerror=()=>mal(t.error); }); } finally{ db.close(); } }
const leer = () => kv('readonly', s=>s.get('conf')), guardar = v => kv('readwrite', s=>s.put(v,'conf')), olvidar = () => kv('readwrite', s=>s.delete('conf'));

/* ---------- a quién corresponde cada paciente de HandyDentist ---------- */
// Solo asigna sola si hay UN paciente con ese nombre en la app y UNO en HandyDentist. Ante cualquier duda, pregunta.
export function resolver({ pacsHD, pacsApp, vinculos, clave }){
  const app=new Map(), hd=new Map(), ids=new Set(pacsApp.map(p=>p.id));
  const nomA=p=>clave((p.nombre||'')+' '+(p.apellido||'')), nomH=p=>clave((p.FirstName||'')+' '+(p.LastName||''));
  pacsApp.forEach(p=>{ const k=nomA(p); if(k) app.set(k,[...(app.get(k)||[]),p.id]); });
  pacsHD.forEach(p=>{ const k=nomH(p); hd.set(k,(hd.get(k)||0)+1); });
  const out=new Map();
  pacsHD.forEach(p=>{ const k=nomH(p), v=vinculos.get(String(p.PatientID)), c=app.get(k)||[];
    out.set(p.PatientID, v&&ids.has(v) ? v : (k && c.length===1 && hd.get(k)===1) ? c[0] : null); });
  return out;
}
// parecidos: palabras en común o casi iguales (un error de tipeo)
function casi(a,b){ if(a===b) return 1; if(a.length<4||b.length<4||Math.abs(a.length-b.length)>1) return 0;
  let i=0; while(i<a.length&&a[i]===b[i]) i++; let j=0; while(j<Math.min(a.length,b.length)-i&&a[a.length-1-j]===b[b.length-1-j]) j++;
  return Math.max(a.length,b.length)-i-j<=1 ? .8 : 0; }
export function sugerir(p, pacsApp, clave){
  const t=clave((p.FirstName||'')+' '+(p.LastName||'')).split(' ').filter(Boolean);
  return pacsApp.map(a=>{ const u=clave((a.nombre||'')+' '+(a.apellido||'')).split(' ').filter(Boolean);
    return { a, s:t.reduce((n,x)=>n+Math.max(0,...u.map(y=>casi(x,y))),0) }; }).filter(x=>x.s>=.8).sort((x,y)=>y.s-x.s).slice(0,6).map(x=>x.a);
}
const horaAR = ms => new Date(ms-3*3600e3).toISOString().slice(0,19).replace('T',' ');
const fechaDe = t => { const d=new Date(String(t||'').replace(' ','T')+'-03:00'); return isNaN(d)?new Date():d; };
const RE_EVO = /^Radiografías \(HandyDentist\): \d+ im(agen|ágenes)\./;
const txtEvo = n => `Radiografías (HandyDentist): ${n} ${n===1?'imagen':'imágenes'}.`;

export function montarHandy({ sb, sedeId, sedeNombre, sqlJs, clave, esc, toast, errMsg, chip, caja, dialogo, alSumar }){
  let conf=null, estado='off', vista='', timer=null, corriendo=false, sucio=true, ultimo=0, ultimaRx='', error='', pend=[], pacsApp=[], cerrado=false;
  const puede = typeof window.showDirectoryPicker==='function';
  const q = async p => { const { data, error } = await p; if(error) throw error; return data; };
  const todo = async (tabla, cols, f=x=>x) => { const out=[]; for(let i=0;;i+=1000){ const r=await q(f(sb.from(tabla).select(cols).eq('sede_id',conf.sede)).order('id').range(i,i+999)); out.push(...r); if(r.length<1000) return out; } };

  /* ---------- lectura de la carpeta ---------- */
  async function abrirBase(){
    const data=await conf.dir.getDirectoryHandle('Data');
    try{ await data.getFileHandle('HData.db-journal'); return null; }catch(e){ if(e.name!=='NotFoundError') throw e; } // HandyDentist está escribiendo: esperar
    const f=await (await data.getFileHandle('HData.db')).getFile(), firma=f.lastModified+'-'+f.size;
    return { f, firma };
  }
  async function datos(f){
    const SQL=await sqlJs(), base=new SQL.Database(new Uint8Array(await f.arrayBuffer()));
    try{ const filas=s=>{ const r=base.exec(s); return r.length ? r[0].values.map(v=>Object.fromEntries(r[0].columns.map((c,i)=>[c,v[i]]))) : []; };
      return { pacs:filas('select PatientID,FirstName,LastName,PComments from Patient where coalesce(PDeleted,0)=0'),
        estudios:filas('select StudyID,PatientID,StudyDate,SComments from Study where coalesce(SDeleted,0)=0'),
        imgs:filas('select ImageID,StudyID,PatientID,ImageDate from Image where coalesce(IDeleted,0)=0 order by ImageID') }; }
    finally{ base.close(); }
  }
  async function archivoDe(i){
    let d; try{ d=await (await (await conf.dir.getDirectoryHandle('Images')).getDirectoryHandle(String(i.PatientID))).getDirectoryHandle(String(i.StudyID)); }catch(e){ if(e.name==='NotFoundError') return null; throw e; }
    for(const ext of EXTS){ try{ return { ext, f:await (await d.getFileHandle(`${i.PatientID}-${i.StudyID}-${i.ImageID}.${ext}`)).getFile() }; }catch(e){ if(e.name!=='NotFoundError') throw e; } }
    return null;
  }

  /* ---------- pasar lo nuevo ---------- */
  async function pasar(){
    const b=await abrirBase(); if(!b) return;
    if(!sucio && b.firma===vista && !(pend.length && Date.now()-ultimo>REINTENTO_PEND)) return;
    const { pacs, estudios, imgs }=await datos(b.f);
    const ex=await todo('archivos','id,nota,ruta,paciente_id', x=>x.like('nota','handy:%'));
    const ya=new Set(ex.map(x=>x.nota)), vinculos=new Map();
    ex.forEach(x=>{ const m=/\/handy-(\d+)-\d+-\d+-ok\.\w+$/.exec(x.ruta); if(m) vinculos.set(m[1],x.paciente_id); }); // asignados a mano una vez: quedan recordados
    const nuevas=imgs.filter(i=>!ya.has('handy:'+i.ImageID) && String(i.ImageDate||'')>=conf.desde);
    let espera=false; const sinPac=new Map(), sumadas=new Map();
    if(nuevas.length){
      pacsApp=await todo('pacientes','id,nombre,apellido,dni');
      const de=resolver({ pacsHD:pacs, pacsApp, vinculos, clave }), porId=new Map(pacs.map(p=>[p.PatientID,p]));
      for(const i of nuevas){
        if(cerrado) return;
        const p=porId.get(i.PatientID); if(!p) continue;
        const pac=de.get(i.PatientID);
        if(!pac){ const x=sinPac.get(i.PatientID)||{ p, imgs:[] }; x.imgs.push(i); sinPac.set(i.PatientID,x); continue; }
        const r=await subir(i, pac, vinculos.get(String(i.PatientID))===pac); if(r==='espera'){ espera=true; continue; }
        ya.add('handy:'+i.ImageID); sumadas.set(pac,(sumadas.get(pac)||0)+1);
        await anotar(i, pac, estudios, imgs, ya);
      }
    }
    pend=[...sinPac.values()]; vista=b.firma; sucio=espera; ultimo=Date.now();
    avisar(sumadas);
  }
  function avisar(sumadas){
    if(!sumadas.size) return; ultimaRx=horaAR(Date.now()).slice(11,16);
    const [id,n]=[...sumadas][0], p=pacsApp.find(x=>x.id===id), tot=[...sumadas.values()].reduce((a,c)=>a+c,0);
    toast(sumadas.size===1 ? `${n===1?'Radiografía sumada':n+' radiografías sumadas'} a ${p?((p.nombre||'')+' '+(p.apellido||'')).trim():'la ficha'}.` : `${tot} radiografías sumadas a ${sumadas.size} pacientes.`);
    alSumar([...sumadas.keys()]);
  }
  async function subir(i, pac, confirmado){
    const a=await archivoDe(i); if(!a || !a.f.size || Date.now()-a.f.lastModified<3000) return 'espera'; // todavía se está guardando
    const mime=MIME[a.ext]||'application/octet-stream', cuerpo=new Blob([await a.f.arrayBuffer()],{type:mime}), d=fechaDe(i.ImageDate);
    const ruta=`${conf.sede}/${pac}/handy-${i.PatientID}-${i.StudyID}-${i.ImageID}${confirmado?'-ok':''}.${a.ext}`;
    const { error }=await sb.storage.from('pacientes').upload(ruta, cuerpo, { contentType:mime, upsert:false });
    if(error && !(String(error.statusCode)==='409' || /already exists|duplicate/i.test(error.message||''))) throw error;
    const r=await sb.from('archivos').insert({ sede_id:conf.sede, paciente_id:pac, tipo:'rx', nombre:`RX ${d.toLocaleDateString('es-AR')} (${i.ImageID}).${a.ext}`, ruta, tamano:cuerpo.size, mime, nota:'handy:'+i.ImageID, creado:d.toISOString() });
    if(r.error && r.error.code!=='23505') throw r.error;
    return 'ok';
  }
  async function anotar(i, pac, estudios, imgs, ya){
    const st=estudios.find(s=>s.StudyID===i.StudyID)||{}, n=imgs.filter(x=>x.StudyID===i.StudyID && ya.has('handy:'+x.ImageID)).length;
    const ev=await q(sb.from('evoluciones').select('id,texto').eq('paciente_id',pac).eq('datos->>origen','handy').eq('datos->>study_id',String(i.StudyID)).limit(1));
    if(!ev.length){ await q(sb.from('evoluciones').insert({ sede_id:conf.sede, paciente_id:pac, profesional_id:null, fecha:String(st.StudyDate||i.ImageDate||horaAR(Date.now())).slice(0,10), tipo:'consulta',
      texto:txtEvo(n)+' Están en Archivos de la ficha.'+(st.SComments?'\n'+st.SComments:''), datos:{ origen:'handy', study_id:i.StudyID } })); return; }
    const t=ev[0].texto||''; if(RE_EVO.test(t)) await q(sb.from('evoluciones').update({ texto:t.replace(RE_EVO, txtEvo(n)) }).eq('id',ev[0].id)); // solo cambia el número; lo que hayan escrito queda
  }

  /* ---------- ciclo ---------- */
  async function conCandado(fn){ return navigator.locks ? navigator.locks.request('rn-handy',{ifAvailable:true},l=>l?fn():null) : fn(); }
  async function tick(){
    if(corriendo||cerrado||estado!=='on') return; corriendo=true;
    try{ if(await conf.dir.queryPermission({mode:'read'})!=='granted') estado='permiso'; else { await conCandado(pasar); error=''; } }
    catch(e){ sucio=true; error = e.name==='NotFoundError' ? 'No encuentro la carpeta de HandyDentist.' : e.name==='NotAllowedError' ? 'Falta el permiso para leer la carpeta.' : errMsg(e); console.warn('HandyDentist:', e); }
    corriendo=false; pintar();
  }
  function arrancar(){ clearInterval(timer); if(cerrado) return; estado='on'; sucio=true; timer=setInterval(tick,CADA); pintar(); return tick(); }

  async function activar(){
    let dir; try{ dir=await window.showDirectoryPicker({ id:'handydentist', mode:'read' }); }catch(e){ if(e.name==='AbortError') return; throw e; }
    try{ await (await dir.getDirectoryHandle('Data')).getFileHandle('HData.db'); }catch(e){ throw new Error('Esa no es la carpeta de HandyDentist. Elegí D:\\HandyDentist completa.'); }
    const u=await q(sb.from('archivos').select('creado').eq('sede_id',sedeId).like('nota','handy:%').order('creado',{ascending:false}).limit(1));
    const mes=horaAR(Date.now()-30*864e5), ult=u.length?horaAR(+new Date(u[0].creado)):mes;
    conf={ dir, sede:sedeId, sedeNombre, desde: ult<mes?ult:mes }; await guardar(conf); await arrancar();
  }
  async function reanudar(){ if(await conf.dir.requestPermission({mode:'read'})==='granted') await arrancar(); }
  async function desactivar(){ clearInterval(timer); await olvidar(); conf=null; estado='off'; pend=[]; error=''; pintar(); }

  /* ---------- pantalla ---------- */
  const nPend = () => pend.reduce((n,x)=>n+x.imgs.length,0);
  const boton = (txt, cls, fn) => { const b=document.createElement('button'); b.type='button'; b.className=cls; b.textContent=txt; b.onclick=async()=>{ b.disabled=true; try{ await fn(); }catch(e){ toast(e.message||errMsg(e), true); } b.disabled=false; }; return b; };
  function pintar(){
    if(cerrado) return;
    chip.hidden = !conf || (estado==='on' && !pend.length && !error);
    chip.textContent = estado==='permiso' ? 'Activar radiografías' : pend.length ? `${nPend()} RX sin asignar` : 'Radiografías: revisar';
    chip.title = error; chip.onclick = () => estado==='permiso' ? reanudar().catch(e=>toast(errMsg(e),true)) : pend.length ? abrirPend() : toast(error, true);
    caja.innerHTML='';
    const p=document.createElement('p'); p.className='hint'; caja.append(p);
    if(!puede){ p.textContent='Para que pasen solas, abrí la app con Chrome o Edge en la compu del sensor.'; return; }
    if(!conf){ p.textContent=`Que pasen solas: elegí una vez la carpeta D:\\HandyDentist en la compu del sensor. Mientras la app esté abierta ahí, cada placa nueva va a la ficha del paciente en la sede ${sedeNombre}.`; caja.append(boton('Activar en esta compu','btn acc',activar)); return; }
    p.innerHTML = estado==='permiso' ? 'Chrome necesita que confirmes el permiso de la carpeta. Si te lo ofrece, elegí <b>Permitir en cada visita</b>.'
      : error ? `<span style="color:var(--bad)">${esc(error)}</span> Vuelve a probar solo cada 15 segundos.`
      : `<b style="color:var(--ok)">Automático activado</b> en esta compu · sede ${esc(conf.sedeNombre)}${ultimaRx?` · última placa sumada a las ${ultimaRx}`:''}`;
    if(estado==='permiso') caja.append(boton('Permitir','btn acc',reanudar));
    if(pend.length) caja.append(boton(`Asignar ${nPend()} sin paciente`,'btn',async()=>abrirPend()));
    caja.append(boton('Desactivar','btn ghost',desactivar));
  }
  function abrirPend(){
    const nom=a=>((a.apellido||'')+' '+(a.nombre||'')).trim()+(a.dni?' · DNI '+a.dni:''), orden=[...pacsApp].sort((a,b)=>nom(a).localeCompare(nom(b),'es'));
    dialogo.innerHTML=`<div style="display:flex;flex-direction:column;gap:12px;min-width:min(460px,86vw)"><h2>Radiografías sin asignar</h2>
      <p class="hint">El nombre en HandyDentist no coincide con un único paciente de la app. Elegí a quién corresponde; la próxima vez va sola.</p>
      ${pend.map(x=>{ const s=sugerir(x.p,pacsApp,clave), op=a=>`<option value="${esc(a.id)}" ${a.id===x.creado?'selected':''}>${esc(nom(a))}</option>`;
        return `<div class="card" data-p="${x.p.PatientID}" style="display:flex;flex-direction:column;gap:8px"><b>${esc(((x.p.LastName||'')+' '+(x.p.FirstName||'')).trim())}</b>
        <span class="hint">${x.imgs.length} ${x.imgs.length===1?'placa':'placas'} · ${esc(fechaDe(x.imgs[x.imgs.length-1].ImageDate).toLocaleString('es-AR',{dateStyle:'short',timeStyle:'short'}))}</span>
        <select aria-label="Paciente"><option value="">Elegí el paciente…</option>${s.length?`<optgroup label="Parecidos">${s.map(op).join('')}</optgroup>`:''}<optgroup label="Todos">${orden.map(op).join('')}</optgroup></select>
        <div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="btn" data-h="asignar">Asignar</button>${x.creado?'':'<button type="button" class="btn ghost" data-h="crear">Es nuevo: crear paciente</button>'}</div></div>`; }).join('')}
      <button type="button" class="btn ghost" data-h="cerrar">Cerrar</button></div>`;
    dialogo.onclick=async e=>{ const b=e.target.closest('[data-h]'); if(!b) return; if(b.dataset.h==='cerrar'){ dialogo.close(); return; }
      const c=b.closest('[data-p]'), x=pend.find(y=>String(y.p.PatientID)===c.dataset.p); if(!x) return;
      let pac=c.querySelector('select').value; if(b.dataset.h==='asignar' && !pac){ toast('Elegí el paciente.', true); return; }
      if(corriendo){ toast('Estoy pasando radiografías. Probá en unos segundos.', true); return; }
      corriendo=true; c.querySelectorAll('button').forEach(z=>z.disabled=true);
      try{
        if(b.dataset.h==='crear'){ pac=crypto.randomUUID(); await q(sb.from('pacientes').insert({ id:pac, sede_id:conf.sede, nombre:x.p.FirstName||'(sin nombre)', apellido:x.p.LastName||'', notas:'Creado desde HandyDentist' })); pacsApp.push({ id:pac, nombre:x.p.FirstName, apellido:x.p.LastName, dni:'' }); x.creado=pac; } // si falla la subida, reintentar no crea otro
        const { f }=await abrirBase()||{}; if(!f) throw new Error('HandyDentist está guardando. Probá de nuevo en unos segundos.');
        const { estudios, imgs }=await datos(f), ya=new Set((await todo('archivos','id,nota',z=>z.like('nota','handy:%'))).map(z=>z.nota)); let n=0;
        for(const i of [...x.imgs]){ if(await subir(i,pac,true)==='espera') continue; ya.add('handy:'+i.ImageID); await anotar(i,pac,estudios,imgs,ya); x.imgs.splice(x.imgs.indexOf(i),1); n++; }
        if(!x.imgs.length) pend=pend.filter(y=>y!==x); if(n) avisar(new Map([[pac,n]])); else toast('No encuentro el archivo de esas placas todavía.', true);
      }catch(err){ toast(err.message||errMsg(err), true); }
      corriendo=false; sucio=true; pintar(); if(pend.length) abrirPend(); else dialogo.close(); };
    if(!dialogo.open) dialogo.showModal();
  }

  const listo=(async()=>{
    pintar(); if(!puede) return;
    conf=await leer().catch(()=>null)||null; if(!conf||cerrado){ pintar(); return; }
    if(await conf.dir.queryPermission({mode:'read'})==='granted') await arrancar(); else { estado='permiso'; pintar(); }
  })().catch(e=>console.warn('HandyDentist:',e));
  return { listo, tick, cerrar(){ cerrado=true; clearInterval(timer); chip.hidden=true; if(dialogo.open) dialogo.close(); } };
}

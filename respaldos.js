// Respaldos automáticos: tarjeta de Ajustes y aviso arriba si dejan de funcionar. Solo para administradores.
// La copia la hace la función "respaldo" de Supabase sola, aunque la app esté cerrada.
const HORAS_AVISO = 48;
const fecha = s => new Date(s).toLocaleString('es-AR', { day:'numeric', month:'long', hour:'2-digit', minute:'2-digit', hourCycle:'h23' });
const viejo = s => !s || Date.now()-new Date(s).getTime() > HORAS_AVISO*3600e3;

async function estado(sb){ const { data, error } = await sb.rpc('respaldo_estado'); if (error) throw error; return data; }
async function llamar(sb, body){
  const { data, error } = await sb.functions.invoke('respaldo', { body });
  if (error){ let m=error.message; try{ const j=await error.context.json(); m=j.error||m; }catch(e){} throw new Error(m); }
  return data;
}
// Qué anda mal, en una frase; vacío si está todo bien. Recién conectado se le da tiempo a la primera copia.
export function problema(e){
  if (!e.conectado) return 'Los respaldos automáticos todavía no están activados.';
  if (viejo(e.conectado_en)){
    if (viejo(e.ultimo)) return e.ultimo ? `El último respaldo bueno es del ${fecha(e.ultimo)}.` : 'Todavía no se pudo hacer ningún respaldo.';
    if (e.pendientes && viejo(e.pendiente_desde)) return `Hay ${e.pendientes} ${e.pendientes===1?'archivo':'archivos'} de pacientes sin respaldar.`;
  }
  return '';
}

export async function avisar({ sb, esc, admin, irAjustes }){
  const box=document.querySelector('#resp-aviso'); box.hidden=true;
  if (!admin) return;
  let e; try{ e=await estado(sb); }catch(err){ return; } // todavía sin instalar en Supabase
  const p=e && problema(e); if (!p) return;
  box.innerHTML=`<div class="card" style="margin:10px 14px 0;padding:10px 12px;border-color:var(--bad);display:flex;gap:10px;align-items:center;justify-content:space-between;flex-wrap:wrap"><span><b>Respaldos:</b> ${esc(p)}</span><button class="btn ghost" style="padding:6px 10px">Revisar</button></div>`;
  box.querySelector('button').onclick=()=>irAjustes();
  box.hidden=false;
}

let corriendo=false;
export async function pintar(ctx){
  const { sb, esc, toast, errMsg, admin }=ctx, box=document.querySelector('#resp-card');
  if (!admin) return;
  const cab='<h3>Respaldos automáticos</h3>';
  let e; try{ e=await estado(sb); }catch(err){ box.innerHTML=cab+'<p class="hint">Todavía no están instalados en Supabase.</p>'; return; }
  const p=problema(e), cuenta=`Google Drive: <b>${esc(e.email||'')}</b>`;
  box.innerHTML = cab + (!e.conectado
    ? `<p class="hint">Todas las noches se guarda una copia de la base en el Google Drive que elijas, y durante el día se suman las fotos, radiografías y escaneos nuevos. Se conecta una sola vez.</p>
       <button class="btn" data-a="conectar">Conectar Google Drive</button>`
    : `<div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><span class="hint">${cuenta}</span>${p?'<span class="pill bad">revisar</span>':e.ultimo?'<span class="pill ok">al día</span>':'<span class="pill">empezando</span>'}</div>
       ${p?`<p style="color:var(--bad);margin:0">${esc(p)}</p>`:''}
       <div class="hint">${e.ultimo?`Última copia de la base, con la recuperación probada: ${fecha(e.ultimo)}.`:'La primera copia todavía no terminó.'}<br>
       Archivos de pacientes copiados: ${e.archivos}${e.pendientes?` · faltan ${e.pendientes}`:''}.</div>
       ${e.error?`<div class="hint" style="color:var(--bad)">Último error (${fecha(e.error_en)}): ${esc(e.error)}</div>`:''}
       <div style="display:flex;gap:12px;flex-wrap:wrap;align-items:center"><button class="btn ghost" data-a="ahora">Respaldar ahora</button><button class="link" data-a="conectar">Cambiar o reconectar la cuenta</button></div>`)
    + '<div class="hint" data-k="prog"></div>';
  box.onclick=async ev=>{
    const a=ev.target.dataset.a; if (!a) return;
    ev.target.disabled=true;
    try{
      if (a==='conectar'){ location.href=(await llamar(sb,{ accion:'conectar' })).url; return; }
      if (corriendo) return;
      corriendo=true;
      const NOMBRE={ base:'Copia de la base hecha. Probando que se pueda recuperar…', prueba:'La copia se puede recuperar.', archivos:'Copiando archivos…', ocupado:'Ya hay un respaldo en marcha…' };
      const di=t=>{ const x=box.querySelector('[data-k=prog]'); if (x) x.textContent=t; };
      di('Respaldando… podés seguir usando la app.');
      for (let r={ sigue:true }; r.sigue;){
        r=await llamar(sb,{ accion:'avanzar' });
        di((NOMBRE[r.paso]||'')+(r.pendientes?` Faltan ${r.pendientes} archivos.`:''));
        if (r.paso==='ocupado') await new Promise(ok=>setTimeout(ok,10000));
      }
      toast('Respaldo al día.');
    }catch(err){ toast(errMsg(err), true); }
    finally{ if (a!=='conectar') corriendo=false; }
    pintar(ctx); avisar(ctx);
  };
}

// Puente con la ficha del paciente. sonrisa.js (en la app) deja estas funciones en el propio iframe.
export const ficha = window.frameElement?.rnFicha || null;

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Lista de fotos o escaneos del paciente. Devuelve el File elegido, o null si se cierra sin elegir.
export async function elegirDeFicha(tipo) {
  const d = document.createElement('dialog'); d.className = 'fic';
  d.innerHTML = `<h2>${tipo === 'foto' ? 'Fotos' : 'Escaneos'} de la ficha</h2><div class="l"><p>Cargando…</p></div><div class="r"><button type="button" data-x>Cerrar</button></div>`;
  document.body.append(d); d.showModal();
  const l = d.querySelector('.l');
  return new Promise(listo => {
    let elegido = null, ocupado = false;
    d.addEventListener('close', () => { d.remove(); listo(elegido); });
    d.addEventListener('click', async e => {
      if (e.target.closest('[data-x]')) return d.close();
      const b = e.target.closest('[data-id]'); if (!b || ocupado) return;
      ocupado = true; b.querySelector('b').textContent = 'Abriendo…';
      try { elegido = await ficha.bajar(b.dataset.id); d.close(); }
      catch (err) { l.innerHTML = `<p>No se pudo abrir: ${esc(err.message)}</p>`; }
    });
    ficha.archivos(tipo).then(a => {
      l.innerHTML = a.length ? a.map(x => `<button type="button" data-id="${esc(x.id)}">${x.url ? `<img src="${esc(x.url)}" alt="">` : ''}<b>${esc(x.nombre)}</b><span>${esc(x.fecha)}</span></button>`).join('')
        : `<p>${tipo === 'foto' ? 'Este paciente todavía no tiene fotos cargadas.' : 'Este paciente no tiene escaneos STL o PLY cargados.'}</p>`;
    }).catch(err => { l.innerHTML = `<p>No se pudo cargar la lista: ${esc(err.message)}</p>`; });
  });
}

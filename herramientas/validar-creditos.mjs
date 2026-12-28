// Revisa creditos.json antes de publicarlo: node herramientas/validar-creditos.mjs
import fs from 'node:fs';
const d = JSON.parse(fs.readFileSync(new URL('../creditos.json', import.meta.url))), mal = [], hoy = new Date().toISOString().slice(0, 10);
const fecha = f => /^\d{4}-\d{2}-\d{2}$/.test(f || '') && !isNaN(new Date(f)) && f <= hoy, https = u => /^https:\/\/[^\s"'<>]+$/.test(u || ''), tasa = v => v === null || (typeof v === 'number' && v > 0 && v < 5), monto = v => v === null || (typeof v === 'number' && v > 0);
if (!fecha(d.revisado)) mal.push('revisado');
if (d.novedad && !(d.novedad.id && fecha(d.novedad.fecha) && d.novedad.texto && d.novedad.texto.length <= 160)) mal.push('novedad');
if (!Array.isArray(d.lineas) || !d.lineas.length) mal.push('lineas');
for (const l of d.lineas || []){
  const e = [!l.n && 'n', !l.detalle && 'detalle', !tasa(l.tna) && 'tna (va en tanto por uno: 0.24 es 24%)', !tasa(l.cft) && 'cft', !monto(l.min) && 'min', !monto(l.max) && 'max', !https(l.url) && 'url', !fecha(l.visto) && 'visto',
    !(Array.isArray(l.cuotas) && l.cuotas.every(Number.isInteger) || Number.isInteger(l.maxCuotas)) && 'cuotas o maxCuotas', l.sugerir && l.cft === null && 'para sugerir hace falta el cft', l.cft !== null && l.tna !== null && l.cft < l.tna && 'cft menor que tna'].filter(Boolean);
  if (e.length) mal.push(`${l.n || '?'}: ${e.join(', ')}`);
}
for (const x of d.noSirven || []) if (!x.n || !x.motivo || !https(x.url)) mal.push('noSirven: ' + (x.n || '?'));
if (mal.length){ console.error('Hay que corregir:\n- ' + mal.join('\n- ')); process.exit(1); }
console.log(`Bien: ${d.lineas.length} líneas.`);

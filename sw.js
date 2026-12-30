const C="rnconsultorio-v56";
const FILES=["./","index.html","estilo.css","fuentes/figtree.woff2","config.js","manifest.webmanifest","icon-192.png","icon-512.png","apple-touch-icon.png","odontograma.js","visor3d.js","estratificacion.js","registro-lab.js","handy-auto.js","respaldos.js","espera.js","rentabilidad.js","amortizacion.js","asesor.js","creditos.json"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(C).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:"reload"})))));self.skipWaiting()});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(k=>Promise.all(k.filter(x=>x!==C&&x.startsWith("rnconsultorio")).map(x=>caches.delete(x)))));self.clients.claim()});
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET"||new URL(e.request.url).origin!==location.origin)return;
  e.respondWith(fetch(e.request,{cache:"no-cache"}).then(r=>{const cp=r.clone();caches.open(C).then(c=>c.put(e.request,cp));return r}).catch(()=>caches.match(e.request).then(r=>r||caches.match("index.html"))));
});
// diseño de sonrisa (ficha)
FILES.push("sonrisa.js","sonrisa/index.html","sonrisa/ficha.js","sonrisa/motor.js","sonrisa/anatomia.js","sonrisa/malla.js","sonrisa/tresd.js");

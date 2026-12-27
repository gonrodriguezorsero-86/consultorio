// Motor clínico: color, proporciones, decisión, recetas y pasos. Sin pantalla: se puede usar igual en otra app.

/* ---------- color ---------- */
// Diferencias entre tabs VITA Classical (Acta Odontol Latinoam 2022;35:67, tabla 2). Se usan solo en forma relativa a un tab fotografiado.
export const VITA={B1:[59.85,4.24,7.34],A1:[63.46,5.05,9.11],B2:[61.9,6.09,12.55],D2:[59.42,5.59,8.59],A2:[60.55,6.99,12.46],C1:[55.87,5.15,8.81],C2:[54.83,6.87,13.4],D4:[55.57,6.18,14.4],D3:[55.65,7.19,11.69],A3:[56.16,7.96,14.58],B3:[49.28,7.97,16.83],'A3.5':[48.94,8.49,15.7],B4:[50.02,8.17,18.33],C3:[46.29,6.78,12.88],A4:[43.05,8.34,14.95],C4:[34.92,7.23,12.87]};
export const COLORES=['BL','A1','A2','A3','A3.5','A4','B1','B2','B3','B4','C1','C2','C3','C4','D2','D3','D4'];
export function rgbLab([r,g,b]){ const f=v=>{ v/=255; return v<=.04045?v/12.92:((v+.055)/1.055)**2.4; }; r=f(r);g=f(g);b=f(b);
  const h=t=>t>216/24389?Math.cbrt(t):(24389/27*t+16)/116, x=h((.4124564*r+.3575761*g+.1804375*b)/.95047), y=h(.2126729*r+.7151522*g+.072175*b), z=h((.0193339*r+.119192*g+.9503041*b)/1.08883);
  return [116*y-16,500*(x-y),200*(y-z)]; }
export function de00([L1,a1,b1],[L2,a2,b2]){ const R=Math.PI/180, C=(Math.hypot(a1,b1)+Math.hypot(a2,b2))/2, G=.5*(1-Math.sqrt(C**7/(C**7+25**7))), p1=a1*(1+G), p2=a2*(1+G), C1=Math.hypot(p1,b1), C2=Math.hypot(p2,b2);
  const an=(a,b)=>a||b?(Math.atan2(b,a)/R+360)%360:0, h1=an(p1,b1), h2=an(p2,b2), cc=C1*C2; let dh=cc?h2-h1:0; if(dh>180)dh-=360; if(dh<-180)dh+=360;
  const dL=L2-L1,dC=C2-C1,dH=2*Math.sqrt(cc)*Math.sin(dh/2*R),L=(L1+L2)/2,Cm=(C1+C2)/2; let H=h1+h2; if(cc) H=Math.abs(h1-h2)<=180?H/2:(H<360?H+360:H-360)/2;
  const T=1-.17*Math.cos((H-30)*R)+.24*Math.cos(2*H*R)+.32*Math.cos((3*H+6)*R)-.2*Math.cos((4*H-63)*R), sL=1+.015*(L-50)**2/Math.sqrt(20+(L-50)**2), sC=1+.045*Cm, sH=1+.015*Cm*T, rT=-Math.sin(60*Math.exp(-(((H-275)/25)**2))*R)*2*Math.sqrt(Cm**7/(Cm**7+25**7));
  return Math.sqrt((dL/sL)**2+(dC/sC)**2+(dH/sH)**2+rT*dC/sC*dH/sH); }
export function parecidos(lab, tab, labTab){ const v=VITA[tab]; if(!v) return []; const x=lab.map((c,i)=>c-labTab[i]+v[i]); return Object.entries(VITA).map(([k,l])=>({k,d:de00(x,l)})).sort((a,b)=>a.d-b.d).slice(0,3); }
const cerca=(c,lista)=> lista.includes(c)?{c,ok:true}: VITA[c]?{c:lista.filter(x=>VITA[x]).sort((a,b)=>de00(VITA[c],VITA[a])-de00(VITA[c],VITA[b]))[0],ok:false}:{c:lista[0],ok:false};
const MAS={A1:'A2',A2:'A3',A3:'A3.5','A3.5':'A4',B1:'B2',B2:'B3',B3:'B4',C1:'C2',C2:'C3',C3:'C4',D2:'D3',D3:'D4'};

/* ---------- proporciones ---------- */
export const SEIS=['13','12','11','21','22','23'];
const r1=n=>Math.round(n*10)/10, w=t=>t.x1-t.x0, h=t=>t.y1-t.y0;
export function medidas(T, mm){ return Object.fromEntries(Object.entries(T).map(([k,t])=>[k,{ancho:r1(w(t)*mm),alto:r1(h(t)*mm),wh:Math.round(w(t)/h(t)*100)}])); }
export function proponer(T, mm, o){ // px de la foto; mm por px
  if(!T['11']||!T['21']||!mm) return null; const seis=SEIS.every(k=>T[k]), r=o.red/100, out={}, m=o.media??(T['11'].x1+T['21'].x0)/2;
  const c3=r*Math.max(r,.82), C=seis?(T['23'].x1-T['13'].x0)/(2*(1+r+c3)):(w(T['11'])+w(T['21']))/2, H=C/(o.wh/100), lat=o.lat/mm;
  const g=o.ancla==='encia', top=(T['11'].y0+T['21'].y0)/2, inc=(T['11'].y1+T['21'].y1)/2, yi=g?top+H:inc, yg=g?top:inc-H;
  for(const [k,n] of [['11',0],['12',1],['13',2],['21',0],['22',1],['23',2]]){ if(!T[k]) continue; const a=[0,C,C*(1+r)][n], b=[C,C*(1+r),C*(1+r+c3)][n], s=k[0]==='1'?-1:1;
    out[k]={x0:m+(s<0?-b:a),x1:m+(s<0?-a:b),y0:g?T[k].y0:yg+(n===1?lat:0),y1:yi-(n===1?lat:0),...(T[k].inc!=null?{inc:T[k].inc}:{})}; }
  return out; }
export function avisosDiseno(T,mm){ const a=[],M=medidas(T,mm),d=(x,y,t)=>{ if(M[x]&&M[y]&&Math.abs(M[x][t]-M[y][t])>=.4) a.push(`${x} y ${y}: ${r1(Math.abs(M[x][t]-M[y][t]))} mm de diferencia de ${t}.`); };
  for(const [x,y] of [['11','21'],['12','22'],['13','23']]){ d(x,y,'ancho'); d(x,y,'alto'); if(T[x]&&T[y]&&Math.abs(T[x].y0-T[y].y0)*mm>=.5) a.push(`Margen gingival de ${x} y ${y} desnivelado ${r1(Math.abs(T[x].y0-T[y].y0)*mm)} mm. Evaluá periodonto y sondaje antes de tocar el diente.`); }
  for(const k of ['11','21']) if(M[k]){ if(M[k].wh>85) a.push(`${k} corto y ancho (${M[k].wh}%): buscá desgaste, erupción pasiva o exceso de encía.`); if(M[k].wh<70) a.push(`${k} largo y angosto (${M[k].wh}%): cuidado con recesión y troneras.`); }
  return a; }

/* ---------- cara ---------- */
export const CARA={pupD:['Pupila derecha',.38,.4],pupI:['Pupila izquierda',.62,.4],glabela:['Entrecejo',.5,.36],subnasal:['Base de la nariz',.5,.58],comD:['Comisura derecha',.4,.7],comI:['Comisura izquierda',.6,.7],labioSup:['Labio superior, borde libre al centro',.5,.672],labioInf:['Labio inferior, borde libre al centro',.5,.735],dental:['Línea media dental, en el borde incisal',.5,.708],d11:['Distal del 11',.472,.706],cen11:['Cenit gingival del 11',.486,.68],p13:['Punta del 13',.45,.703],p23:['Punta del 23',.55,.703],visD:['Último diente visible, derecha',.425,.697],visI:['Último diente visible, izquierda',.575,.697]};
export function analizarCara(C,ancho11,arco){ const f=[], g=n=>r1(Math.abs(n)).toString().replace('.',','); if(!C.pupD||!C.pupI) return {f,desv:null};
  const a=Math.atan2(C.pupI[1]-C.pupD[1],C.pupI[0]-C.pupD[0]), L=p=>{ const x=p[0]-C.pupD[0],y=p[1]-C.pupD[1]; return [x*Math.cos(a)+y*Math.sin(a),-x*Math.sin(a)+y*Math.cos(a)]; }, P=Object.fromEntries(Object.entries(C).map(([k,p])=>[k,L(p)])), hay=(...k)=>k.every(x=>P[x]);
  const mm=ancho11>0&&hay('dental','d11')&&Math.abs(P.dental[0]-P.d11[0])>1?ancho11/Math.abs(P.dental[0]-P.d11[0]):0, ang=(x,y)=>Math.atan2(P[y][1]-P[x][1],P[y][0]-P[x][0])*180/Math.PI; let desv=null, encia=null;
  const inc=(t,n,x)=>f.push([t,Math.abs(n)<1?'Paralela a la línea de las pupilas':`${g(n)}° inclinada; baja hacia la ${n>0?'izquierda':'derecha'} del paciente`,Math.abs(n)>=2?x:'']);
  if(hay('comD','comI')) inc('Comisuras',ang('comD','comI'),'La inclinación es del labio: no la copies en los dientes sin mirarla con la cara en reposo.');
  if(hay('p13','p23')) inc('Plano incisal',ang('p13','p23'),'Corregí el plano en el encerado y confirmalo con el mock-up, de frente.');
  if(hay('glabela','subnasal','dental')&&Math.abs(P.subnasal[1]-P.glabela[1])>1){ const x=P.glabela[0]+(P.subnasal[0]-P.glabela[0])*(P.dental[1]-P.glabela[1])/(P.subnasal[1]-P.glabela[1]), d=P.dental[0]-x; desv=mm?d*mm:null; const c=mm?Math.abs(d*mm)<.5:Math.abs(d)<Math.abs(P.pupI[0])*.01;
    f.push(['Línea media dental',c?'Coincide con la facial':`${mm?g(d*mm)+' mm corrida':'Corrida'} hacia la ${d>0?'izquierda':'derecha'} del paciente`,mm&&Math.abs(d*mm)>=2?'Desvío de 2 mm o más: evaluá ortodoncia. Cuidá sobre todo que la línea quede vertical.':'']); }
  if(hay('cen11','labioSup')){ const d=P.cen11[1]-P.labioSup[1]; encia=mm?Math.max(0,d*mm):null; f.push(['Encía al sonreír',d<=0?'El labio cubre el margen del 11: sonrisa baja o media':mm?`${g(d*mm)} mm de encía visible`:'Encía visible sobre el 11',d>0&&mm&&d*mm>=3?'3 mm o más: buscá la causa (labio, erupción pasiva, maxilar) antes de alargar dientes.':d>0?'El margen se ve: cuidá la altura gingival y la terminación.':'El margen queda oculto: hay más libertad para ubicarlo.']); }
  if(hay('dental','labioInf')&&mm){ const d=(P.labioInf[1]-P.dental[1])*mm; f.push(['Borde incisal y labio inferior',d>=0?`Quedan ${g(d)} mm de espacio`:`El borde pasa ${g(d)} mm por debajo del labio`,d<0?'No alargues sin controlar F y V.':'']); }
  if(hay('comD','comI','visD','visI')){ const t=P.comI[0]-P.comD[0], c=Math.round((t-(P.visI[0]-P.visD[0]))/t*100); if(t>0) f.push(['Corredores bucales',`${Math.max(0,c)}% del ancho de la sonrisa`,c>15?'Amplios: evaluá sumar premolares al plan, no solo de 13 a 23.':'']); }
  if(arco&&arco!=='no se ve') f.push(['Arco de sonrisa',arco[0].toUpperCase()+arco.slice(1),arco==='consonante'?'Acompaña al labio inferior: conservalo.':'Evaluá alargar centrales para recuperar la curva, si la guía lo permite.']);
  return {f,desv,mm,encia}; }

/* ---------- forma del diente ---------- */
export {contorno,lineas,maqueta} from './anatomia.js';

/* ---------- análisis por capas: cara, labios, fonética, dientes, encía y función (orden del protocolo de Fradeani y Barducci) ---------- */
// [clave, nombre, opciones, se ve en foto, {opción: qué implica}]
export const ANALISIS=[
 ['Cara',[['perfil','Perfil',['recto','convexo','cóncavo'],0,{convexo:'No sumes volumen vestibular: empuja más el labio.','cóncavo':'Un poco más de volumen vestibular puede dar soporte al labio.'}],['labios','Labios',['finos','medios','gruesos'],1,{}]]],
 ['Dientes y labios',[['reposo','Incisivo visible en reposo',['nada','1 a 2 mm','3 mm o más'],1,{nada:'Hay margen para alargar el borde. Confirmalo con el mock-up.','3 mm o más':'No alargues por incisal sin una razón clara.'}],['linea','Línea de sonrisa',['baja','media','alta'],1,{alta:'Se ven margen y papilas: la encía entra en el diseño.',baja:'El margen queda tapado: no agrandes el plan por algo que no se ve.'}],['ancho','Dientes que muestra',['6 a 8','10','12 a 14'],1,{'10':'Incluí primeros premolares en el plan de color y forma.','12 a 14':'Muestra hasta molares: tratar solo de 13 a 23 deja un escalón.'}]]],
 ['Fonética',[['m','Diga “M” y afloje',['espacio normal','sin espacio','espacio amplio'],0,{'sin espacio':'No aumentes la dimensión vertical sin probarla.','espacio amplio':'Puede haber lugar para alargar o recuperar altura.'}],['e','Diga “E”',['ocupa menos del 80%','ocupa 80% o más'],0,{'ocupa menos del 80%':'El diente puede ganar largo, si la guía lo permite.','ocupa 80% o más':'Los dientes ya llenan el espacio entre labios: no alargues.'}],['fv','Diga “F” y “V”',['toca el borde interno del labio','pasa hacia afuera'],0,{'pasa hacia afuera':'Borde largo o muy vestibular: acortá o llevalo hacia palatino.'}],['s','Diga “S”',['clara','silba o choca'],0,{'silba o choca':'Revisá largo, resalte y dimensión vertical antes de seguir.'}]]],
 ['Dientes',[['macro','Textura grande (lóbulos)',['ninguna','leve','marcada'],1,{}],['micro','Textura fina (periquimatías)',['ninguna','leve','marcada'],1,{marcada:'Copiala antes del brillo: un diente liso al lado se nota.'}],['ejes','Ejes',['normales','desviados'],1,{desviados:'Ortodoncia o más desgaste de un lado: decidilo antes de tallar.'}],['tron','Troneras incisales',['progresivas','cerradas','muy abiertas'],1,{cerradas:'Abrilas de mesial a distal: rejuvenecen la forma.'}],['borde','Borde incisal',['con mamelones','recto','irregular o gastado'],1,{'irregular o gastado':'Buscá la causa del desgaste antes de reponer el borde.'}]]],
 ['Encía',[['marg','Márgenes',['simétricos','asimétricos'],1,{'asimétricos':'Resolvé los niveles antes de definir el largo de los dientes.'}],['pap','Papilas',['completas','faltan'],1,{faltan:'Bajá y alargá el punto de contacto para cerrar el triángulo negro.'}],['bio','Biotipo',['grueso','fino'],0,{fino:'Margen supragingival si se puede: más riesgo de recesión y de que se vea el fondo.'}],['salud','Estado',['sana','inflamada','con recesión'],1,{inflamada:'Tratá la encía primero.','con recesión':'Evaluá cubrir la raíz antes de alargar la restauración.'}]]],
 ['Función',[['mord','Relación de los bordes',['con resalte normal','borde a borde','cruzada','abierta'],1,{'borde a borde':'No hay lugar para alargar por incisal. Confirmá que no sea protrusión; si es la mordida habitual, el largo sale de aumentar la dimensión vertical, de ortodoncia o de las dos.','cruzada':'Ortodoncia antes de restaurar.','abierta':'Buscá la causa antes de cerrarla con restauraciones.'}],['sop','Apoyo posterior',['completo','reducido','perdido'],1,{'reducido':'Recuperalo antes o junto con los anteriores: si no, vuelven a gastarse o fracturarse.','perdido':'Primero el sector posterior, aunque sea con provisorios. Los anteriores solos no aguantan la carga.'}],['desg','Desgaste',['no hay','leve','severo'],1,{severo:'Reponé lo perdido antes que tallar. Puede hacer falta aumentar la dimensión vertical.'}],['guia','Guía anterior y canina',['presente','perdida'],0,{perdida:'Devolvela en el mock-up y controlala unas semanas antes de lo definitivo.'}],['dvo','Dimensión vertical',['conservada','perdida'],0,{perdida:'Montá en articulador y probala con provisorios adheridos.'}]]]];
export const items=()=>ANALISIS.flatMap(x=>x[1]);

/* ---------- encía: ¿hace falta cirugía? ---------- */
// d: medidas en boca (mm) · x: {wh, encia, sector, ferrule, perdida}. Nunca indica cirugía solo por la foto.
export const nro=v=>{ const n=parseFloat(String(v??'').replace(',','.')); return isFinite(n)&&n>=0&&n<30?n:null; };
export function periodonto(d,x){ const L=[], P=(n,t,q)=>L.push({n,t,q}), so=nro(d.sonda), kt=nro(d.kt), ga=nro(d.ganar), lc=nro(d.lac), mc=nro(d.margen), en=nro(d.encia)??x.encia, est=x.sector!=='posterior', falta=[];
  if(so==null) falta.push('sondaje'); else if(so>=6) P('Primero',`Bolsa de ${d.sonda} mm.`,'Terapia periodontal y reevaluación. Si sigue en 6 mm o más, evaluar cirugía con periodoncista. Nada definitivo antes.'); else if(so>=4&&d.sangra) P('Primero',`Sondaje de ${d.sonda} mm con sangrado.`,'Repetí la instrumentación subgingival y reevaluá antes de restaurar.'); else if(d.sangra) P('Primero','Sangrado al sondaje.','Controlá la inflamación antes de tomar color, impresión o margen.');
  if(d.lacpos==='cubierto'){ if(kt==null||lc==null) falta.push('encía queratinizada y distancia LAC a cresta');
      else { const t=(kt-(ga??0)<3?'2':'1')+(lc>1?'A':'B'); P('Cirugía',`Compatible con erupción pasiva alterada tipo ${t}.`,{ '1A':'Gingivectomía: hay encía y la cresta está separada del límite amelocementario.','1B':'Colgajo con osteotomía: la cresta está muy cerca del límite amelocementario.','2A':'Colgajo de reposición apical: cortar dejaría poca encía queratinizada.','2B':'Reposición apical con osteotomía: poca encía y cresta alta.' }[t]); } }
  else if(d.lacpos==='visible'&&(x.wh>85||d.corto)) P('No operar','Diente corto con el límite amelocementario en su lugar.','Es desgaste o forma, no exceso de encía. Cortar descubre raíz: reponé, intruí o evaluá dimensión vertical.');
  else if(!d.lacpos&&(x.wh>85||d.corto)) P('Medir','El diente se ve corto.','Buscá el límite amelocementario con la sonda dentro del surco. Si no aparece, la encía está cubriendo corona.');
  if(en!=null&&en>=3) P('Medir',`Muestra ${String(Math.round(en*10)/10).replace('.',',')} mm de encía.`,d.lacpos==='cubierto'?'Parte puede resolverse con el alargamiento. Descartá también labio corto o muy móvil y exceso maxilar.':'Buscá la causa: labio corto o muy móvil, extrusión o exceso maxilar. Alargar coronas no sirve si el diente no está cubierto.');
  if(mc!=null){ if(mc<3){ const ok=d.aisla&&d.matriz&&mc>=2; P(ok?'Alternativa':'Cirugía',`Margen a ${d.margen} mm de la cresta.`,ok?'Se puede evaluar elevación de margen con resina: se aísla y la matriz sella. Tiene que quedar fuera del conectivo.':'Sin lugar para la inserción: alargamiento coronario o extrusión. La elevación de margen no corresponde si no se aísla, no sella o llega al conectivo.'); } }
  if(d.rec==='RT1') P('Evaluar','Recesión RT1, sin pérdida interproximal.','Cobertura radicular con colgajo, con o sin injerto conectivo. Definila antes de restaurar el cuello.'); if(d.rec==='RT2'||d.rec==='RT3') P('Evaluar',`Recesión ${d.rec}, con pérdida interproximal.`,'Cobertura menos predecible: derivá y ajustá las expectativas del paciente.');
  if(x.perdida>=75&&x.ferrule==='no') P('Cirugía','Sin 2 mm de ferrule.',est?'En anteriores, mirá primero la extrusión: conserva hueso y nivel de encía. Después, alargamiento o extracción.':'Alargamiento o extrusión, si la raíz y las furcas lo permiten. Si no, extracción.');
  const cir=L.some(l=>l.n==='Cirugía'); if(cir) P('Esperar',est?'De 3 a 6 meses antes de lo definitivo.':'Al menos 3 meses antes de lo definitivo.','Trabajá con provisorio y volvé a medir el margen.'+(d.fino?' Con encía fina, más riesgo de recesión.':''));
  if(cir&&(est||d.fino||nro(d.sonda)>=6)) P('Derivar','Conviene interconsulta con periodoncia.','Llevá mock-up o guía quirúrgica con el margen final marcado.');
  return {L,falta,cir}; }

/* ---------- evidencia ---------- */
export const EVID={resina:'En desgaste, resina directa: falla anual cercana al 3% a 3,5 años (Radboud).',carillaC:'580 carillas, hasta 12 años: 99% con tallado en esmalte y 86% global (Gürel).',onlay:'103 onlays de disilicato en 7 pacientes con desgaste, hasta 11 años (Edelhoff). Muestra chica.',resinaP:'Elevación de margen: 95,9% a 12 años en 197 restauraciones indirectas. Sin ensayos aleatorizados.'};

/* ---------- tipos de Magne y Belser ---------- */
export const MAGNE={IA:'I-A: tinción por tetraciclinas',IB:'I-B: color que no responde al blanqueamiento',IIA:'II-A: dientes conoides',IIB:'II-B: diastemas o triángulos negros',IIC:'II-C: aumentar largo o volumen',IIIA:'III-A: fractura coronaria extensa',IIIB:'III-B: pérdida extensa de esmalte por erosión o desgaste',IIIC:'III-C: malformación congénita generalizada'};
const PRE={IA:['carillaC',2,'Tipo I: color interno. Pide cerámica con más opacidad y más espesor.'],IB:['carillaC',2,'Tipo I: ya se probó blanquear; pide enmascarar.'],IIA:['carillaC',1,'Tipo II: se resuelve agregando, casi sin tallar.'],IIB:['carillaC',1,'Tipo II: se resuelve agregando, casi sin tallar.'],IIC:['carillaC',1,'Tipo II: se resuelve agregando, casi sin tallar.'],IIIA:['carillaC',2,'Tipo III: la porcelana adherida es una alternativa a la corona si queda esmalte.'],IIIB:['carillaC',3,'Tipo III: reponer esmalte con cerámica adherida, sellando la dentina expuesta.'],IIIC:['carillaC',2,'Tipo III: rehabilitación adhesiva, planificada en conjunto.']};

/* ---------- decisión ---------- */
export const OPC={resina:'Resina directa',carillaR:'Carilla directa de resina',carillaC:'Carilla cerámica',coronaA:'Corona cerámica',resinaP:'Resina directa posterior',onlay:'Incrustación u overlay cerámico',coronaP:'Corona cerámica posterior'};
export function decidir(c){ const post=c.sector==='posterior', L=post?['resinaP','onlay','coronaP']:['resina','carillaR','carillaC','coronaA'], O=Object.fromEntries(L.map(k=>[k,{k,s:0,pro:[],con:[],no:false}]));
  const P=(k,s,t)=>{ if(O[k]){ O[k].s+=s; (s>0?O[k].pro:O[k].con).push(t); } }, N=(k,t)=>{ if(O[k]){ O[k].no=true; O[k].con.unshift(t); } }, per=+c.perdida;
  if(post){ const cus=c.cuspide===''||c.cuspide==null?null:+c.cuspide, endo=c.pulpa==='endo', lim=endo?3:(c.funcional?2.5:2), mod=+c.rebordes===2, debil=cus!=null&&cus<lim;
    if(per<=25){ P('resinaP',3,'Pérdida chica o mediana: es la opción más conservadora.'); P('coronaP',-3,'Obliga a tallar mucho tejido sano.'); }
    if(per===50){ P('resinaP',1,'Posible si las cúspides son gruesas y hay buen control de contactos.'); P('onlay',2,'Restaura contactos y anatomía con menos contracción en boca.'); }
    if(per>=75){ P('resinaP',-2,'Mucho volumen en boca: más difícil controlar contactos, anatomía y contracción.'); P('onlay',2,'Cubre lo débil y conserva el tercio cervical.'); P('coronaP',2,'Indicada si ya no queda estructura para un overlay.'); }
    if(debil){ N('resinaP',`Cúspide de ${cus} mm, por debajo de los ${lim} mm de referencia: sin recubrimiento hay riesgo de fractura.`); P('onlay',3,'Permite recubrir la cúspide débil.'); P('coronaP',1,'También protege las cúspides, con más desgaste.'); }
    if(endo&&mod){ P('onlay',2,'Endodoncia con los dos rebordes perdidos: necesita recubrimiento cuspídeo.'); P('coronaP',1,'Alternativa si falta altura o esmalte.'); P('resinaP',-3,'Endodoncia con los dos rebordes perdidos: evitá dejar cúspides sin cubrir.'); }
    if(c.esmalte==='poco'){ P('onlay',-2,'Poco esmalte en el margen: la adhesión es menos predecible.'); P('coronaP',1,'La retención no depende solo de la adhesión.'); }
  } else { const obj=c.objetivo;
    if(per<=25){ P('resina',3,'Conserva tejido, es reparable y se hace en una sesión.'); P('coronaA',-4,'Demasiado desgaste para una pérdida chica.'); }
    if(per===50){ P('resina',1,'Posible, con estratificación y buen soporte de esmalte.'); P('carillaC',2,'Buena estabilidad de color y forma si el margen queda en esmalte.'); P('carillaR',1,'Más conservadora y económica; necesita más mantenimiento.'); P('coronaA',-1,'Suele desgastar más tejido del necesario para esta pérdida.'); }
    if(per>=75){ P('resina',-2,'Poco soporte para una resina extensa a largo plazo.'); P('carillaR',-2,'Queda poco diente para adherir.'); P('carillaC',-1,'Revisá si alcanza el esmalte periférico.'); P('coronaA',3,'Mucha pérdida coronaria: la cobertura total es razonable.'); }
    if(obj==='reparar'&&c.pulpa==='vital'&&per<=50) P('resina',2,'Diente vital fracturado o cariado: resolvé agregando antes que tallando.');
    if(obj==='forma'){ P('resina',2,'Sirve para cerrar diastemas y alargar bordes sin tallar.'); P('carillaR',1,'Útil si hay que modificar toda la cara vestibular.'); P('carillaC',1,'Conviene si se tratan varios dientes a la vez.'); }
    if(obj==='color'){ P('resina',-1,'Una resina parcial no resuelve un cambio de color general.'); P('carillaR',1,'Cambia el color con poco desgaste.'); P('carillaC',2,'Color más estable en el tiempo.'); }
    if(PRE[c.magne]){ const [k,s,t]=PRE[c.magne]; P(k,s,t); if(/^II[ABC]$/.test(c.magne)) P('resina',2,'Tipo II: la resina también agrega sin tallar, y se puede ajustar.'); if(/^III[AB]$/.test(c.magne)&&c.esmalte==='mucho') P('coronaA',-1,'Con esmalte periférico, una carilla extensa conserva más diente.'); }
    if(obj==='desgaste'){ P('carillaC',1,'Repone largo y esmalte perdidos.'); P('resina',1,'Buena para probar largo y altura antes de lo definitivo.'); P('coronaA',-1,'Tallar para corona quita el esmalte que quedó.'); }
    if(obj==='sonrisa'){ P('carillaC',2,'Mejor control de varios dientes a la vez, con encerado y mock-up.'); P('carillaR',1,'Alternativa reversible o de transición.'); }
    if(c.esmalte==='poco'){ P('carillaC',-3,'Menos de la mitad del margen en esmalte: baja la predictibilidad adhesiva.'); P('carillaR',-2,'Poco esmalte para adherir.'); P('coronaA',1,'Suma retención por preparación.'); }
    if(c.pulpa==='endo'&&per>=50) P('coronaA',1,'Diente endodonciado con pérdida importante.');
    if(c.sustrato!=='normal'){ P('resina',-1,'El fondo oscuro se trasluce si no hay espacio para opacar.'); P('carillaC',c.sustrato==='metal'?-3:-1,'Necesita más espesor o un bloque más opaco.'); P('coronaA',1,'Da más espesor para enmascarar.'); }
  }
  const cor=post?'coronaP':'coronaA'; if(per>=75&&c.ferrule==='no') N(cor,'Sin 2 mm de ferrule: primero evaluá alargamiento coronario, extrusión o extracción.');
  if(c.bruxismo){ for(const k of ['carillaC','onlay','coronaA','coronaP']) P(k,-2,'Bruxismo: Ivoclar lo indica como contraindicación de IPS e.max CAD. Considerá zirconia y placa.'); P('resina',0,'Con bruxismo, esperá más reparaciones; indicá placa.'); P('resinaP',0,'Con bruxismo, esperá más desgaste; indicá placa.'); }
  const l=Object.values(O).sort((a,b)=>a.no-b.no||b.s-a.s); l.forEach((x,i)=>x.nivel=x.no||x.s<0?'Desaconsejada':i===0?'Más indicada':'Posible'); return l; }
export function antes(c){ const a=[]; if(c.perio) a.push('Encía inflamada o sangrante: tratala primero. Un margen inflamado cambia de lugar y contamina la adhesión.');
  if(c.objetivo==='color'||c.blanqueo) a.push('Si va a blanquear, hacelo antes y esperá unas 2 semanas para adherir y tomar el color.');
  if(c.apinado) a.push('Dientes apiñados o girados: ofrecé alineación previa. Suele ahorrar tallado.');
  if(c.sustrato==='oscuro'&&c.pulpa==='endo') a.push('Diente oscuro con endodoncia: evaluá blanqueamiento interno antes de enmascarar.');
  if(c.bruxismo) a.push('Registrá guía anterior y contactos. Dejá indicada la placa desde el presupuesto.');
  if(c.objetivo==='desgaste'||c.magne==='IIIB') a.push(c.molesta==='no'?'Desgaste sin quejas del paciente: la escuela de Radboud propone vigilar, con fotos o escaneos comparables, antes que restaurar.':'Desgaste: hay dos rutas. Resina directa, reparable y menos costosa, o cerámica fina adherida, con más laboratorio. Mostrale las dos al paciente.'); if(c.objetivo==='desgaste'||c.magne==='IIIB') a.push('Desgaste: identificá la causa (ácido, bruxismo o las dos). Planificá si aumentar la dimensión vertical da el espacio sin tallar.');
  if(c.magne==='IA'||c.magne==='IB') a.push('Tipo I: dejá registrado que el blanqueamiento no alcanzó antes de pasar a cerámica.');
  if(c.sector!=='posterior') a.push('Probá la forma en boca con un mock-up antes de tallar o adherir.'); return a; }

/* ---------- recetas ---------- */
const A=['A1','A2','A3','A3.5','A4'];
export const RESINAS={
  filtek:{n:'3M Filtek Z350 XT',esp:'0,5 mm de esmalte: medida fija de la receta',f:c=>({BL:['Dentina W','Body XW'],A1:['A1 Dentina','A3 Esmalte'],A2:['A2 Dentina','A3 Esmalte'],A3:['A3 Dentina','A3 Esmalte'],'A3.5':['A4 Dentina','A3 Esmalte'],A4:['A4 Dentina','A4 Body'],B1:['A1 Dentina','B2 Esmalte'],B2:['A2 Dentina','B2 Esmalte'],B3:['A3 Dentina','B2 Esmalte']})[c],pal:e=>e,inc:()=>'Translúcido de la línea',ocl:e=>e,fu:'receta publicada por 3M (StyleItaliano)'},
  harmonize:{n:'Kerr Harmonize',esp:'Esmalte 0,3 a 0,7 mm; dentina 1 a 3 mm',f:c=>{ const d={BL:'XL',B1:'A1',A1:'A1',B2:'A2',D2:'A2',A2:'A2',C1:'A1',C2:'A2',D4:'A4',A3:'A3',D3:'A3',B3:'B3','A3.5':'A3.5',B4:'B3',C3:'C4',A4:'A4',C4:'C4'}[c]; return [d+'D',(c==='BL'?'XL':c)+'E']; },pal:e=>e,inc:t=>({alta:'Incisal Blue',media:'Incisal Clear',baja:'Incisal Amber'})[t],ocl:e=>e,fu:'tabla de colores de Kerr'},
  asteria:{n:'Tokuyama Estelite Asteria',esp:'El Body cubre los márgenes, salvo en incisal',f:(c,t)=>{ const x=c==='BL'?{c:'BL',ok:true}:cerca(c,[...A,'B3']); return [x.c==='BL'?'BL':x.c+'B',({alta:'TE',media:'NE',baja:'YE'})[t],x.ok]; },pal:()=>'NE',inc:()=>'TE',ocl:()=>'OcE',prox:'WE',fu:'instrucciones de Tokuyama'},
  vittra:{n:'FGM Vittra APS',esp:'Incrementos finos; esmalte final cerca de 0,5 mm',f:c=>{ if(c==='BL') return ['DA0','E-Bleach',true]; const d=cerca(c,A), e=cerca(c,['A1','A2','A3','B1']); return ['D'+d.c,'E'+e.c,d.ok&&e.ok]; },pal:()=>'Trans N',inc:()=>'Trans OPL',ocl:e=>e,fu:'carta de colores de FGM'},
  empress:{n:'Ivoclar IPS Empress Direct',esp:'Esmalte fino sobre el núcleo de dentina',f:c=>{ if(c==='BL') return ['Dentin Bleach L','Enamel Bleach L',true]; const d=cerca(c,[...A,'B1','B2','C3','D2']), e=cerca(c,[...A,'B1','B2','B3','B4','C1','C2','C3','D2','D3']); return ['Dentin '+d.c,'Enamel '+e.c,d.ok&&e.ok]; },pal:()=>'Trans 30',inc:()=>'Trans Opal',ocl:e=>e,fu:'carta y guía clínica de Ivoclar'}};
export function recetaResina(m,c){ const R=RESINAS[m], r=R.f(c.color,c.trans); if(!r) return {sin:`3M no publica receta para ${c.color} con esta técnica. Elegí el Body más cercano y probalo con un botón de resina sin adherir.`};
  const [d,e]=r, aprox=r[2]===false, cv=c.cervical||MAS[c.color], rc=cv&&R.f(cv,c.trans), cap=[], post=c.sector==='posterior', osc=c.sustrato!=='normal';
  if(osc) cap.push(['Opacador',c.sustrato==='metal'?'Opacador fluido':'Opacador fluido o dentina opaca','0,2 a 0,5 mm','Solo sobre la zona oscura. Confirmá que ya no se vea antes de seguir.','#d9c9a8']);
  if(post){ cap.push(['Pared proximal',R.prox||e,'0,5 a 1 mm','Con matriz seccional y anillo. Convertí la clase II en clase I.','#dfe7ea']); cap.push(['Dentina',d,'hasta 2 mm por incremento','Incrementos oblicuos; no unas paredes opuestas en la misma capa.','#e8b96a']); cap.push(['Esmalte oclusal',R.ocl(e),'1 a 1,5 mm','Cúspide por cúspide, siguiendo la anatomía remanente.','#f1ede0']); }
  else { if(c.opcion!=='carillaR'){ cap.push(['Pared palatina',R.pal(e),'0,3 a 0,5 mm','Con llave de silicona del encerado o mock-up.','#cfdfe8']); cap.push(['Pared proximal',R.prox||R.pal(e),'0,3 a 0,5 mm','Con matriz; deja definido el marco y el punto de contacto.','#dfe7ea']); }
    if(rc) cap.push(['Dentina cervical',rc[0],'0,5 a 1 mm','Un tono más saturado, solo en el tercio cervical. Omitila si no hay espacio.','#d99a45']);
    cap.push(['Dentina y mamelones',d,c.opcion==='carillaR'?'0,3 a 0,7 mm, según espacio':'1 a 3 mm','Tapá el bisel y terminá 1 a 1,5 mm antes del borde. Dejá 0,5 mm para el esmalte.','#e8b96a']);
    if(c.trans!=='baja') cap.push(['Efecto incisal',R.inc(c.trans),'0,1 a 0,3 mm','Entre los mamelones y el borde. Copiá el diente vecino.','#a9c6dc']);
    cap.push(['Esmalte vestibular',e,m==='filtek'?'0,5 mm':'0,3 a 0,5 mm','En una sola capa. Más espesor agrisa y baja el valor.','#f1ede0']); }
  return {cap:c.corta?cap.filter(x=>/^(Opacador|Dentina$|Dentina y|Esmalte)/.test(x[0])):cap,aprox,fu:R.fu,esp:R.esp}; }
function tonos(c){ const a=c.fondo,b=c.color; if(!a) return 'Cargá el color del muñón para estimar el espesor.'; if(a[0]!==b[0]||b==='BL') return `De ${a} a ${b}: cambia la familia de color. Definilo con pasta de prueba y el laboratorio.`; const L=COLORES.filter(x=>x[0]===a[0]&&x!=='BL'), n=L.indexOf(a)-L.indexOf(b); if(n<=0) return `De ${a} a ${b}: no hace falta aclarar.`; const f=x=>(Math.round(x*10)/10).toString().replace('.',','); return `De ${a} a ${b} son ${n} ${n===1?'tono':'tonos'}: calculá entre ${f(n*.2)} y ${f(n*.3)} mm de cerámica solo para el cambio de color${n>=3?'. Es mucho: blanqueá o pensá en un bloque más opaco':''}.`; }
export const CERAMICAS={emax:'Ivoclar IPS e.max CAD',cameo:'Aidite Cameo'};
export function recetaCeramica(m,c){ const car=c.opcion==='carillaC', dark=c.sustrato, e=m==='emax'; let tr,por;
  if(dark==='metal'){ tr=e?'MO':'LT'; por=e?'Bloque opaco que se estratifica encima. No va como carilla fina.':'Cameo LT no alcanza para tapar metal: opacá el muñón o cambiá de material.'; }
  else if(dark==='oscuro'){ tr='LT'; por='Tapa más. Sumá espesor y probá con pasta de prueba.'; }
  else if(car){ tr='HT'; por='Fondo de buen color y poco espesor: deja pasar el color del diente. Si baja el valor, pasá a '+(e?'MT':'LT')+'.'; }
  else { tr=e?'MT':'LT'; por='Equilibrio entre valor y naturalidad para este espesor.'; if(c.sector==='posterior'&&c.opcion==='onlay'){ tr='HT'; por='Se mimetiza mejor en el margen con esmalte.'; } }
  const esp=car?'0,6 mm vestibular y 0,7 mm incisal':c.opcion==='onlay'?'1 mm como mínimo en istmo, y 1 a 1,5 mm en cúspides':c.sector==='posterior'?'1,5 mm oclusal y 1 a 1,5 mm en paredes':'1 a 1,2 mm en paredes y 1,5 mm incisal';
  return {bloque:tr==='MO'?'MO (elegí MO 0 a 4 según el muñón)':tr+' '+c.color,por,esp:esp+(e?'':' (medidas de e.max; confirmalas en las instrucciones de Cameo)'),horno:e?'Cristalizá con el programa de IPS e.max CAD de tu horno.':'Usá el programa de cristalización de Aidite para Cameo. No copies el de e.max.',borde:'Borde incisal de la preparación de 1 mm como mínimo, para que la fresa lo copie.',munon:'Registrá el color del muñón ya tallado y mandalo con la foto.',
    tono:car?tonos(c):'',prep:car?'Orientativa, medida desde el mock-up: 0,1 mm cervical, 0,2 a 0,5 mm medio y 0,7 a 1 mm incisal. Si el mock-up ya agrega volumen, tallás menos.':'',cemento:car?'Hasta 0,7 mm de cerámica, fotocurado (por ejemplo Variolink Esthetic LC). Por encima, dual. Elegí el tono con pasta de prueba. Buscá que la cerámica sea al menos 3 veces más gruesa que el cemento.':'Cemento resinoso dual (por ejemplo Variolink Esthetic DC). Con preparación mínima, la cementación adhesiva es obligatoria.'}; }

/* ---------- pasos ---------- */
export function pasos(c){ const res=['resina','carillaR','resinaP'].includes(c.opcion), post=c.sector==='posterior', p=[];
  p.push(['Registro','Fotos y color con el diente húmedo, antes de aislar: seco se ve más claro y opaco. Leé el tono en cervical, donde el esmalte es fino, y el valor en el tercio medio.']);
  if(!post) p.push(['Prueba de forma','Mock-up directo o con encerado. Controlá labios, fonética y guía. Hacé la llave de silicona.']);
  if(res){ p.push(['Prueba de color','Botón de dentina y esmalte sobre el diente, sin adhesivo. Polimerizalo y miralo húmedo.']);
    p.push(['Aislamiento','Dique absoluto, invaginado. '+(post?'Matriz seccional, cuña y anillo.':'Tomá de premolar a premolar.')]);
    p.push(['Preparación',post?'Quitá caries y esmalte sin soporte. Medí el espesor de las cúspides.':c.opcion==='carillaR'?'Desgaste solo donde falte espacio. Quedate en esmalte.':'Bisel vestibular de 1 a 2 mm, irregular. En palatino, sin bisel largo.']);
    p.push(['Adhesión','Arenado con óxido de aluminio de 50 µm, si tenés. Fosfórico al 37% en esmalte por 15 a 30 s. En dentina, según tu adhesivo. Frotá, evaporá y polimerizá.']);
    p.push(['Capas','Seguí la receta. Polimerizá cada incremento según el fabricante y la potencia de tu lámpara.']);
    p.push(['Última luz','Glicerina en gel y 20 a 40 s más por cara.']);
    p.push(['Terminación',post?'Ajustá oclusión, después discos y gomas de pulir.':'Primero líneas ángulo y forma, después textura, al final brillo.']);
  } else { p.push(['Preparación',c.opcion==='carillaC'?'Tallá a través del mock-up, con surcos guía: se desgasta lo que falta para la forma final, no el diente original. Margen en esmalte. Si aparece dentina, sellala en el momento (IDS), antes de escanear.':c.opcion==='onlay'?'Ángulos internos redondeados, paredes expulsivas y margen en esmalte. Sellá la dentina en el momento y elevá margen si hace falta.':'Reducción anatómica y chamfer profundo u hombro redondeado. Confirmá 2 mm de ferrule.']);
    p.push(['Escaneo y provisorio','Escaneá con separación gingival. Provisorio desde el mock-up.']);
    p.push(['Diseño y fresado','Cargá los espesores mínimos en el CAD. Revisá contactos en estado azul, antes de cristalizar.']);
    p.push(['Prueba en boca','Ajuste, contactos y color con pasta de prueba. No controles la oclusión antes de cementar.']);
    p.push(['Cerámica','Fluorhídrico al 5% por 20 s (disilicato), lavado, secado y silano 60 s. El fluorhídrico, siempre fuera de la boca.']);
    p.push(['Diente','Dique. Arenado suave, fosfórico en esmalte y adhesivo.']);
    p.push(['Cementación','Asentá, retirá excesos, polimerizá cada cara y repetí con glicerina.']);
    p.push(['Oclusión','Ajustá recién ahora, con spray y grano fino. Pulí lo que toques.']); }
  p.push(['Control','A los 7 a 14 días: color ya rehidratado, encía y contactos. Foto final'+(c.bruxismo?' y entrega de placa.':'.')]); return p; }

/* ---------- pedido a la IA ---------- */
const VER=()=>items().filter(x=>x[3]);
export const PEDIDO=(c,fotos)=>`Sos un odontólogo restaurador con experiencia en estética, asistiendo a un colega. Analizá ${fotos.length>1?'las fotos clínicas adjuntas, del mismo paciente':'la foto clínica adjunta'}. ${fotos.map((f,i)=>`Foto ${i+1}: ${f==='cara'?'CARA sonriendo':f==='boca'?'BOCA, dientes de cerca':'COMPLEMENTARIA (reposo, lateral u oclusal; puede estar invertida o en espejo: orientate por la anatomía)'}`).join('. ')}. Escribí en español rioplatense, claro y breve.
Datos que cargó el colega: ${JSON.stringify(c)}
Reglas:
- Describí solo lo que se ve. Si algo no se distingue, decilo. No inventes piezas ni medidas en mm.
- No identifiques a la persona ni opines sobre su aspecto, edad, origen o salud general: de la cara interesan solo las referencias para el diseño dental.
${fotos.includes('cara')?'- Con la cara, relacioná dientes, labios y líneas faciales, y usalo en la decisión.':''}
- Numeración FDI. En una foto frontal sin espejo, la izquierda de la imagen es la derecha del paciente (13, 12, 11 | 21, 22, 23).
${fotos.includes('boca')?'- "dientes" se mide SOLO en la foto de BOCA.':'- No hay foto de boca: devolvé "dientes":[] y sé prudente con color, forma y pérdida.'}
- Cajas de cada diente en fracción de esa imagen (0 a 1): x0 izquierda, x1 derecha, y0 arriba, y1 abajo, ajustadas a la corona visible (en superiores, y0 es el cenit gingival e y1 el borde incisal actual, aunque esté fracturado).
- Analizá en este orden, de afuera hacia adentro: cara, labios y dientes, dientes, encía, desgaste. Después elegí la opción que conserve más esmalte y resuelva el caso; justificala con lo que viste.
- "magne" es el tipo de Magne y Belser: ${Object.values(MAGNE).join('; ')}. Vacío si no corresponde.
- Encía: marcá solo sospechas visibles. No indiques cirugía por la foto: eso se decide con sondaje.
- Con fotos complementarias, revisá dientes ausentes, apoyo posterior, facetas y dentina expuesta, y cuánto diente se ve en reposo.
- El color es orientativo: una foto sin guía de color no lo mide.
- No es un diagnóstico; el odontólogo decide.
Respondé SOLO con JSON:
{"vista":"frontal|oclusal|lateral|otra","calidad":"buena|regular|mala","dientes":[{"fdi":"11","x0":0,"x1":0,"y0":0,"y1":0}],"tratar":["11"],"color":"${COLORES.join('|')}","translucidez":"alta|media|baja","forma":"ovoide|cuadrada|triangular","sector":"anterior|posterior","objetivo":"reparar|forma|color|desgaste|sonrisa","magne":"${Object.keys(MAGNE).join('|')}|","analisis":{${VER().map(x=>`"${x[0]}":"${x[2].join('|')}|no se ve"`).join(',')}},"perdida":25,"hallazgos":["frase corta"],"opcion":"${Object.keys(OPC).join('|')}","por_que":"dos frases","cuando_no":"una frase","detalles_a_copiar":["textura, manchas, mamelones, halo, etc."],"encia":{"inflamada":true|false,"dientes_cortos":true|false,"margenes_desnivelados":true|false,"recesion":true|false,"nota":"una frase"},"falta":["foto o dato que cambiaría la decisión"]${fotos.includes('cara')?`,"arco":"consonante|plano|invertido|no se ve","cara":{${Object.entries(CARA).map(([k,v])=>`"${k}":[x,y] /* ${v[0]} */`).join(',')}}`:''}}
${fotos.includes('cara')?'"cara": puntos en fracción de la foto de CARA (x de izquierda a derecha, y de arriba hacia abajo). Derecha e izquierda son las del paciente: en la imagen, su derecha está a la izquierda. Omití los puntos que no se vean. No incluyas los comentarios.\n':''}"perdida" es 25, 50, 75 o 90 (porcentaje aproximado de corona perdida o a reemplazar en la pieza más comprometida).`;

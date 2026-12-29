// Formas dentales propias, dibujadas según anatomía descriptiva. No copian mallas ni fotos de terceros.
// Puntos: x 0 = mesial, 1 = distal; y 0 = cenit gingival, 1 = borde incisal. Sentido: cenit → distal → incisal → mesial.
const F={
 1:{cuadrada:[[.55,0],[.72,.018],[.86,.075],[.935,.19],[.975,.38],[1,.62],[.992,.8],[.955,.915],[.87,.98],[.72,1],[.5,.993],[.3,1],[.13,.997],[.045,.968],[.012,.89],[0,.74],[.012,.52],[.045,.3],[.1,.145],[.21,.045],[.37,.006]],
    ovoide:[[.56,0],[.71,.022],[.83,.085],[.915,.21],[.972,.41],[1,.62],[.985,.78],[.93,.905],[.83,.973],[.68,1],[.48,.996],[.28,.999],[.13,.978],[.045,.92],[.008,.82],[0,.67],[.02,.46],[.07,.265],[.145,.125],[.26,.038],[.41,.005]],
    triangular:[[.56,0],[.68,.024],[.775,.09],[.845,.22],[.91,.43],[.97,.67],[1,.82],[.98,.925],[.905,.984],[.74,1],[.5,.993],[.28,1],[.12,.998],[.038,.968],[0,.885],[.012,.74],[.055,.52],[.115,.3],[.185,.135],[.29,.035],[.43,.004]]},
 2:{cuadrada:[[.55,0],[.72,.024],[.85,.1],[.93,.25],[.98,.45],[1,.62],[.975,.79],[.9,.905],[.77,.97],[.6,.997],[.4,1],[.2,.985],[.07,.93],[.012,.83],[0,.68],[.02,.47],[.065,.27],[.14,.12],[.25,.034],[.4,.003]],
    ovoide:[[.55,0],[.7,.028],[.82,.115],[.915,.28],[.98,.48],[1,.62],[.965,.775],[.875,.895],[.73,.97],[.55,1],[.35,.992],[.17,.95],[.055,.87],[.008,.75],[0,.62],[.03,.43],[.09,.245],[.17,.108],[.28,.03],[.41,.003]],
    triangular:[[.55,0],[.67,.03],[.77,.12],[.86,.31],[.95,.54],[1,.7],[.975,.83],[.89,.925],[.75,.98],[.56,1],[.35,.997],[.16,.965],[.045,.895],[0,.78],[.02,.6],[.08,.38],[.15,.2],[.23,.08],[.33,.02],[.44,.002]]},
 3:{cuadrada:[[.53,0],[.7,.026],[.84,.1],[.93,.25],[.985,.45],[1,.62],[.985,.765],[.915,.865],[.78,.932],[.61,.98],[.47,1],[.33,.985],[.17,.945],[.06,.885],[.012,.79],[0,.65],[.018,.46],[.065,.26],[.145,.11],[.26,.03],[.4,.003]],
    ovoide:[[.53,0],[.69,.028],[.815,.115],[.91,.28],[.98,.47],[1,.62],[.975,.765],[.895,.868],[.755,.94],[.59,.985],[.465,1],[.335,.982],[.185,.932],[.072,.862],[.015,.76],[0,.62],[.025,.43],[.08,.24],[.165,.1],[.28,.027],[.41,.003]],
    triangular:[[.53,0],[.67,.03],[.785,.125],[.88,.31],[.965,.52],[1,.67],[.98,.79],[.895,.882],[.75,.948],[.585,.988],[.465,1],[.335,.985],[.18,.938],[.065,.87],[.008,.775],[.006,.63],[.05,.42],[.12,.22],[.205,.09],[.31,.024],[.42,.002]]},
 4:{ovoide:[[.5,0],[.67,.026],[.82,.11],[.92,.27],[.985,.46],[1,.62],[.98,.775],[.91,.875],[.78,.935],[.62,.982],[.49,1],[.36,.985],[.2,.945],[.075,.88],[.015,.77],[0,.61],[.025,.43],[.08,.24],[.17,.1],[.3,.025],[.4,.003]]}};
const pts=(k,f)=>{ const n=Math.min(+k[1],4); return F[n][f]||F[n].ovoide; };
const mesDer=k=>k[0]==='1'||k[0]==='4'; // en la imagen, mesial queda a la derecha
// inclinación: cuánto se corre el cuello hacia distal, en anchos de diente
const INC={1:.03,2:.05,3:.06,4:.04};
export function poli(t,k,forma='ovoide',paso=10){ const W=t.x1-t.x0,H=t.y1-t.y0,inf=+k[0]>2,md=mesDer(k),inc=t.inc??INC[Math.min(+k[1],4)], P=pts(k,forma), n=P.length, o=[];
  for(let i=0;i<n;i++){ const [a,b,c,d]=[P[(i+n-1)%n],P[i],P[(i+1)%n],P[(i+2)%n]]; for(let j=0;j<paso;j++){ const s=j/paso,q=z=>.5*(2*b[z]+(c[z]-a[z])*s+(2*a[z]-5*b[z]+4*c[z]-d[z])*s*s+(3*b[z]-a[z]-3*c[z]+d[z])*s*s*s); const y=q(1); o.push([q(0)+inc*(1-y),y]); } }
  const x0=Math.min(...o.map(p=>p[0])),x1=Math.max(...o.map(p=>p[0])),y0=Math.min(...o.map(p=>p[1])),y1=Math.max(...o.map(p=>p[1]));
  return o.map(([x,y])=>{ x=(x-x0)/(x1-x0); y=(y-y0)/(y1-y0); return [md?t.x1-x*W:t.x0+x*W, inf?t.y1-y*H:t.y0+y*H]; }); }
const d=p=>p.map((q,i)=>(i?'L':'M')+q[0].toFixed(1)+' '+q[1].toFixed(1)).join('');
export const contorno=(t,k,forma='ovoide')=>d(poli(t,k,forma,8))+'Z';
// ancho del diente a cada altura (0 cuello, 1 borde)
function anchos(P,t,k){ const inf=+k[0]>2,H=t.y1-t.y0; return v=>{ const y=inf?t.y1-v*H:t.y0+v*H; let a=1e9,b=-1e9; for(let i=0;i<P.length;i++){ const p=P[i],q=P[(i+1)%P.length]; if((p[1]<=y)!==(q[1]<=y)){ const x=p[0]+(y-p[1])/(q[1]-p[1])*(q[0]-p[0]); a=Math.min(a,x); b=Math.max(b,x); } } return a<b?[a,b,y]:null; }; }
// líneas ángulo y surcos de desarrollo
export function lineas(t,k,forma='ovoide'){ const f=anchos(poli(t,k,forma,8),t,k), md=mesDer(k), L=(s,a,b)=>{ const o=[]; for(let v=a;v<=b+.001;v+=.05){ const r=f(v); if(!r) continue; const u=typeof s==='function'?s(v):s; o.push([md?r[1]-u*(r[1]-r[0]):r[0]+u*(r[1]-r[0]),r[2]]); } return d(o); }, n=+k[1];
  return {angulo:[L(v=>.17-.05*Math.sin(v*3),.14,.9),L(v=>.83+.04*Math.sin(v*3),.16,.86)], surco:n<3?[L(.37,.5,.9),L(.65,.5,.88)]:[L(v=>.47-.02*v,.2,.94)]}; }

/* ---- volumen: relieve calculado y luz de estudio ---- */
function edt(m,W,H){ const I=1e9,D=new Float32Array(W*H).map((_,i)=>m[i]?I:0), uno=(n,g,s)=>{ const v=new Int32Array(n),z=new Float32Array(n+1),q=new Float32Array(n); let k=0; for(let i=0;i<n;i++) q[i]=g(i); v[0]=0; z[0]=-I; z[1]=I; for(let i=1;i<n;i++){ let r; do{ r=((q[i]+i*i)-(q[v[k]]+v[k]*v[k]))/(2*i-2*v[k]); }while(r<=z[k]&&--k>-1); k++; v[k]=i; z[k]=r; z[k+1]=I; } k=0; for(let i=0;i<n;i++){ while(z[k+1]<i) k++; s(i,(i-v[k])**2+q[v[k]]); } };
  for(let x=0;x<W;x++){ const c=new Float32Array(H); uno(H,i=>D[i*W+x],(i,v)=>c[i]=v); for(let i=0;i<H;i++) D[i*W+x]=c[i]; } for(let y=0;y<H;y++){ const c=new Float32Array(W); uno(W,i=>D[y*W+i],(i,v)=>c[i]=v); D.set(c,y*W); } return D.map(Math.sqrt); }
const G=(x,m,s)=>Math.exp(-((x-m)**2)/(2*s*s)), mez=(a,b,t)=>a.map((x,i)=>x+(b[i]-x)*t), sua=(a,b,x)=>{ x=Math.max(0,Math.min(1,(x-a)/(b-a))); return x*x*(3-2*x); };
export function pintarDiente(cx,t,k,o={}){ const esc=o.esc||1, m=4, W=Math.ceil((t.x1-t.x0)*esc)+m*2, H=Math.ceil((t.y1-t.y0)*esc)+m*2, tt={x0:m,x1:W-m,y0:m,y1:H-m,inc:t.inc}, P=poli(tt,k,o.forma,10), c=document.createElement('canvas'); c.width=W; c.height=H; const x=c.getContext('2d',{willReadFrequently:true}); x.beginPath(); P.forEach((p,i)=>i?x.lineTo(...p):x.moveTo(...p)); x.closePath(); x.fill();
  const im=x.getImageData(0,0,W,H),A=im.data,mk=new Uint8Array(W*H); for(let i=0;i<W*H;i++) mk[i]=A[i*4+3]>127?1:0; const D=edt(mk,W,H), f=anchos(P,tt,k), md=mesDer(k), inf=+k[0]>2, n=Math.min(+k[1],4), w=W-2*m, Z=new Float32Array(W*H), U=new Float32Array(W*H), tx=o.textura??1, sem=(+k)*7.3;
  for(let y=0;y<H;y++){ const v=Math.max(0,Math.min(1,(y-m)/(H-2*m))), vv=inf?1-v:v, r=f(Math.max(.004,Math.min(.996,vv))); if(!r) continue; for(let X=0;X<W;X++){ const i=y*W+X; if(!mk[i]) continue; let u=(X-r[0])/(r[1]-r[0]); u=Math.max(0,Math.min(1,md?1-u:u)); U[i]=u; const s=u*2-1, R=w*(n===1?.2:.26), e=Math.min(1,D[i]/R), borde=Math.sqrt(1-(1-e)**2);
      let z=.17*borde+(n===1?.085*(1-Math.abs(s)**2.6):n===2?.115*(1-Math.abs(s)**2.2):.165*(1-s*s)+.03*G(u,.45,.2)); z+=.075*G(vv,.24,.24)-.05*vv*vv;
      const b=sua(.22,.62,vv)*(1-.35*sua(.9,1,vv)); if(n<3) z+=b*.02*(G(u,.18,.09)+.75*G(u,.51,.09)+.9*G(u,.82,.09)); else z-=.012*b*(G(u,.2,.07)+G(u,.72,.07));
      z+=tx*(.00022*Math.sin(vv*(88+9*Math.sin(vv*9+sem))+2.2*Math.sin(u*3+sem)+sem)*(1-sua(.4,.75,vv))*e+.0022*Math.sin(u*17+sem+1.6*Math.sin(vv*5))*Math.sin(vv*7+sem)*e); Z[i]=z*w; } }
  for(let a=0;a<2;a++){ const q=Math.max(1,Math.round(w*.012)); for(const st of [1,W]){ const B=Z.slice(); for(let i=0;i<W*H;i++){ if(!mk[i]) continue; let t=0,c=0; for(let e=-q;e<=q;e++){ const j=i+e*st; if(j>=0&&j<W*H&&mk[j]){ t+=B[j]; c++; } } Z[i]=t/c; } } }
  // color: cuello con más croma, borde translúcido con halo
  const cu=o.cuello||[222,190,146], me=o.medio||[238,221,190], bo=o.borde||[203,209,212], h1=[-.42,-.5,.76], h2=[.55,-.22,.8], nl=a=>{ const q=Math.hypot(...a); return a.map(z=>z/q); }, L1=nl(h1),L2=nl(h2);
  for(let y=1;y<H-1;y++) for(let X=1;X<W-1;X++){ const i=y*W+X; if(!mk[i]) continue; const g=(a,b)=>mk[a]&&mk[b]?(Z[a]-Z[b])/2:mk[a]?(Z[a]-Z[i]):mk[b]?(Z[i]-Z[b]):0, nx=-g(i+1,i-1),ny=-g(i+W,i-W),q=Math.hypot(nx,ny,1), N=[nx/q,ny/q,1/q]; const v=(y-m)/(H-2*m), vv=inf?1-v:v,u=U[i];
    let C=mez(cu,me,sua(.02,.42,vv)); const mam=n<3?.06*(G(u,.2,.08)+G(u,.5,.08)+G(u,.8,.08)):0, tr=sua(.74+mam,.95+mam*.5,vv)*(n<3?.62:.34); C=mez(C,bo,tr); const lat=sua(.36,.5,Math.abs(u-.5)); C=mez(C,bo,lat*sua(.35,.7,vv)*.3); if(n<3) C=mez(C,[240,226,200],sua(.968,.99,vv)*.6);
    const dif=.6+.32*Math.max(0,N[0]*L1[0]+N[1]*L1[1]+N[2]*L1[2])+.17*Math.max(0,N[0]*L2[0]+N[1]*L2[1]+N[2]*L2[2]), oc=.86+.14*sua(0,w*.05,D[i]); const rf=(l,p)=>{ const hv=nl([l[0],l[1],l[2]+1]); return Math.max(0,N[0]*hv[0]+N[1]*hv[1]+N[2]*hv[2])**p; }; const sp=(.42*rf([-.62,-.25,.72],70)+.26*rf([.66,-.2,.7],80))*sua(.03,.2,vv)*(1-.5*sua(.86,1,vv));
    for(let j=0;j<3;j++) A[i*4+j]=Math.min(255,C[j]*Math.min(1.06,dif)*oc*(o.luz||1)+255*sp); }
  // el borde conserva el suavizado original del recorte
  for(let y=1;y<H-1;y++) for(let X=1;X<W-1;X++){ const i=y*W+X; if(mk[i]||!A[i*4+3]) continue; const j=[i-1,i+1,i-W,i+W].find(z=>mk[z]); if(j!==undefined) for(let q=0;q<3;q++) A[i*4+q]=A[j*4+q]; }
  x.putImageData(im,0,0); cx.save(); cx.imageSmoothingQuality='high'; cx.drawImage(c,t.x0-m/esc,t.y0-m/esc,W/esc,H/esc); cx.restore(); }

// Maqueta: seis anteriores y premolares sobre encía genérica. mms: {ancho, alto} del central; red en %.
export function maqueta(cv,{ancho=8.6,alto=10.6,red=75,lat=.7,forma='ovoide'}={}){ const C=cv.getContext('2d'),W=cv.width,H=cv.height, r=red/100, ca=r*.82, medio=ancho*(1+r+ca+ca*.84+ca*.66), s=Math.min(W*.47/medio,H*.6/alto), cx=W/2, y0=H*.27, T={};
  C.fillStyle='#0b0b0b'; C.fillRect(0,0,W,H); const an=[ancho,ancho*r,ancho*ca,ancho*ca*.84,ancho*ca*.66], arr=[0,.55,-.1,.35,.75], aba=[0,lat,.1,1,1.6]; let x=0; an.forEach((a,i)=>{ const A=x*s,B=(x+a)*s,u=y0+arr[i]*s,v=y0+(alto-aba[i])*s; T['2'+(i+1)]={x0:cx+A+.6,x1:cx+B-.6,y0:u,y1:v}; T['1'+(i+1)]={x0:cx-B+.6,x1:cx-A-.6,y0:u,y1:v}; x+=a; });
  const or=['15','14','13','12','11','21','22','23','24','25'], con={1:.5,2:.47,3:.45,4:.44,5:.44}; const g=C.createLinearGradient(0,0,0,H*.62); g.addColorStop(0,'#8f3f45'); g.addColorStop(.35,'#c8767a'); g.addColorStop(1,'#d98f8e'); C.beginPath(); C.moveTo(T['15'].x0-6*s,-5); C.lineTo(T['15'].x0-5*s,y0+3*s); C.quadraticCurveTo(T['15'].x0-1.4*s,y0+3*s,T['15'].x0,y0+4*s);
  or.forEach((k,i)=>{ const t=T[k],h=t.y1-t.y0; C.lineTo(t.x0+(t.x1-t.x0)*.5,t.y0+h*.12); const z=or[i+1]?Math.max(+k[1],+or[i+1][1]):5, yy=t.y0+h*(con[z]+.02); C.quadraticCurveTo(t.x1-(t.x1-t.x0)*.1,yy-h*.12,t.x1,yy); }); C.lineTo(T['25'].x1+5*s,y0+3*s); C.lineTo(T['25'].x1+6*s,-5); C.closePath(); C.fillStyle=g; C.fill();
  C.save(); C.clip(); for(let i=0;i<W*1.1;i++){ const a=(i*97.13)%W,b=(i*61.7+Math.sin(i)*40)%(y0+2*s); C.fillStyle=i%2?'rgba(255,225,220,.10)':'rgba(90,20,25,.08)'; C.beginPath(); C.arc(a,Math.abs(b),s*.09,0,7); C.fill(); }
  or.forEach(k=>{ const t=T[k],q=C.createRadialGradient((t.x0+t.x1)/2,t.y0-3.4*s,0,(t.x0+t.x1)/2,t.y0-3.4*s,3.6*s); q.addColorStop(0,'rgba(255,205,200,.26)'); q.addColorStop(1,'rgba(255,205,200,0)'); C.fillStyle=q; C.fillRect(t.x0-3*s,0,t.x1-t.x0+6*s,t.y0+s); C.beginPath(); poli(t,k,forma,8).forEach((p,i)=>i?C.lineTo(...p):C.moveTo(...p)); C.closePath(); C.shadowColor='rgba(70,10,15,.75)'; C.shadowBlur=s*.7; C.fillStyle='#5a2024'; C.fill(); C.shadowBlur=0; }); C.restore();
  ['15','25','14','24','13','23','12','22','11','21'].forEach(k=>pintarDiente(C,T[k],k,{forma,esc:Math.max(1,1),luz:[0,1,.985,.95,.86,.72][+k[1]]})); return T; }

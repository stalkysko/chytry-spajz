(function(root){
'use strict';
// Match the central print separately: a bottle can occupy only 1/5 of the frame.
// Compare at several distances and offsets. Keep no photos outside the existing cache.
const N=64,cache=new WeakMap();
function signature(r){
 if(cache.has(r))return cache.get(r);
 const d=root.WideVision.resize(r,N,N).data,light=new Float32Array(N*N),u=new Float32Array(N*N),v=new Float32Array(N*N);
 for(let i=0;i<light.length;i++){
  const j=i*4,a=d[j],b=d[j+1],c=d[j+2],z=a+2*b+c;
  light[i]=Math.log(40+z);u[i]=(a-b)/(65+z);v[i]=(c-b)/(65+z);
  if(z<45||z>976)light[i]=0;
 }
 const model={light,u,v};cache.set(r,model);return model;
}
const grids=[.70,.8,.9,1,1.1,1.22,1.36].map(scale=>{
 const a=[],b=[];
 for(let y=-18;y<=18;y+=3)for(let x=-5;x<=5;x+=2){
  a.push((32+y)*N+32+x);b.push((32+Math.round(y*scale))*N+32+Math.round(x*scale));
 }
 return {a,b};
});
function compare(q,m){
 let best=0;
 for(const {a,b} of grids)for(let dx=-4;dx<=4;dx++)for(let dy=-6;dy<=6;dy+=2){
  let n=0,x=0,y=0,xx=0,yy=0,xy=0,err=0,uv=0,uu=0,vv=0;
  const offset=dy*N+dx;
  for(let k=0;k<a.length;k++){
   const i=a[k],j=b[k]+offset,l=q.light[i],h=m.light[j];
   if(!l||!h)continue;
   n++;x+=l;y+=h;xx+=l*l;yy+=h*h;xy+=l*h;
   const du=q.u[i]-m.u[j],dv=q.v[i]-m.v[j];
   err+=Math.min(.18,Math.abs(du)+Math.abs(dv));uu+=q.u[i];vv+=q.v[i];uv+=q.u[i]*q.u[i]+q.v[i]*q.v[i];
  }
  if(n<57)continue;
  const vx=xx-x*x/n,vy=yy-y*y/n;
  if(vx<n*.026||vy<n*.026||uv-(uu*uu+vv*vv)/n<n*.00065)continue;
  const corr=(xy-x*y/n)/Math.sqrt(vx*vy);
  if(corr<.68||err/n>.055)continue;
  best=Math.max(best,.72*corr+.28*(1-err/n*5));
 }
 return best;
}
function printMatch(r,products){
 if(!r?.data)return null;
 const q=signature(r),ranked=[];
 for(const item of products){
  let score=0,second=0;
  for(const ref of item.refs||[]){
   if(!ref.wide?.r)continue;
   const s=compare(q,signature(ref.wide.r));
   if(s>score){second=score;score=s;}else if(s>second)second=s;
  }
  ranked.push({item,score,second});
 }
 ranked.sort((a,b)=>b.score-a.score);
 const best=ranked[0];if(!best)return null;
 const margin=best.score-(ranked[1]?.score||0);
 const accepted=margin>=.075&&(best.score>=.89||best.score>=.815&&best.second>=.77);
 return {...best,margin,accepted};
}
// Local colour and edge distributions tolerate a bent bag or a partly covered label.
// Sharing one dominant colour is insufficient. Compare independent parts of the print.
const regions=new WeakMap(),bins=24;
function layout(r,side=48){
 if(!regions.has(r))regions.set(r,new Map());
 const cached=regions.get(r);
 if(cached.has(side))return cached.get(side);
 const {light,u,v}=signature(r),tiles=new Float32Array(16*bins),global=new Float32Array(bins);
 let edges=0,usable=0;
 for(let y=8;y<56;y++)for(let x=8;x<56;x++){
  const i=(32+Math.floor((y-31.5)*side/48))*N+32+Math.floor((x-31.5)*side/48);if(!light[i])continue;
  const off=(Math.floor((y-8)/12)*4+Math.floor((x-8)/12))*bins;
  const sat=Math.min(1,Math.max(0,Math.hypot(u[i],v[i])*13-.38));
  const hue=(Math.atan2(v[i],u[i])/Math.PI+1)*6,b=Math.floor(hue),d=hue-b;
  tiles[off+b%12]+=sat*(1-d);tiles[off+(b+1)%12]+=sat*d;
  const tone=Math.max(0,Math.min(2.999,(light[i]-4.9)*1.6)),t=Math.floor(tone);
  tiles[off+12+t]+=(1-sat)*(1-tone+t);tiles[off+13+t]+=(1-sat)*(tone-t);
  usable++;
  if(!light[i-1]||!light[i+1]||!light[i-N]||!light[i+N])continue;
  const dx=light[i+1]-light[i-1],dy=light[i+N]-light[i-N],mag=Math.min(1,Math.hypot(dx,dy)*3);
  const a=(Math.atan2(dy,dx)/Math.PI+1)*8,k=Math.floor(a);
  tiles[off+16+k%8]+=mag*(1-a+k);tiles[off+16+(k+1)%8]+=mag*(a-k);
  edges+=mag;
 }
 for(let i=0;i<tiles.length;i++)global[i%bins]+=tiles[i];
 for(let h of [tiles,global])for(let i=0;i<h.length;i++)h[i]=Math.sqrt(h[i]/Math.max(1,i%bins<16?usable:edges));
 const model={tiles,global,ok:usable>=1450&&edges>=200};
 cached.set(side,model);return model;
}
function similarity(a,b){
 if(!a.ok||!b.ok)return 0;
 let whole=0,local=0,shape=0,edge=0;
 for(let i=0;i<16;i++)whole+=a.global[i]*b.global[i];
 for(let i=0;i<a.tiles.length;i+=bins){
  for(let j=i;j<i+16;j++)local+=a.tiles[j]*b.tiles[j];
  for(let j=i+16;j<i+bins;j++)edge+=a.tiles[j]*b.tiles[j];
 }
 // Penalize differences in the dominant colours even when edge densities agree.
 for(let i=0;i<16;i++)shape+=a.global[i]*b.global[i]*(1-Math.abs(a.global[i]-b.global[i]));
 return .40*local+.21*whole+.24*edge+.15*shape;
}
function regionMatch(r,products){
 if(!r?.data)return null;
 const q=layout(r),center=layout(r,32),rows=[];
 if(!q.ok)return null;
 for(const item of products){
  const scores=[];
  for(const ref of item.refs||[])if(ref.wide?.r){
   const full=layout(ref.wide.r),inner=layout(ref.wide.r,32);
   const zoom=Math.max(similarity(center,full),similarity(q,inner))-.018;
   // Enlarging the centre loses context. Require a solid match before using it.
   scores.push(Math.max(similarity(q,full),zoom>=.89?zoom:0));
  }
  scores.sort((a,b)=>b-a);
  if(scores.length)rows.push({item,score:scores[0],second:scores[1]||0});
 }
 rows.sort((a,b)=>b.score-a.score);
 if(!rows.length)return null;
 const best=rows[0];return {...best,margin:best.score-(rows[1]?.score||0),rows};
}
// These are independent image comparisons. A close runner-up or a conflict must
// not be turned into a product by averaging unrelated confidence scores.
function evidence(r,products,cfg={},threshold=.8){
 const region=regionMatch(r,products);
 const gap=Math.max(.06,(cfg.margin||6)/100);
 const clear=region&&region.margin>=gap&&region.score>=Math.max(.935,threshold)&&region.second>=.87;
 // Reuse the low-cost layout ranking on large libraries. Always search
 // the full library if the spatial distribution is too weak to shortlist.
 const shortlist=region?.score>=.83&&region.rows.length>8
    ?region.rows.filter((x,i)=>i<6||x.score>=region.score-.16).map(x=>x.item):products;
 const print=printMatch(r,shortlist);
 const label=print?.accepted&&print.margin>=gap&&print.score>=threshold;
 const conflict=clear&&label&&region.item.id!==print.item.id;
 const fast=conflict?null:label?print:clear?region:null;
 return {region,print,conflict,fast,gap,threshold};
}
function combine(e,m){
 if(!e)return m;
 const {region:r,print:t,fast,conflict,gap,threshold}=e;
 const hit=(x,source)=>({match:x.item,candidate:x.item,score:x.score,margin:x.margin,detailSuggested:true,source,
   reason:source==='label'?'Shoda etikety':'Shoda částí obalu'});
 const wait=()=>({...m,match:null,verified:false,detailSuggested:false,reason:'Obrazové shody se liší'});
 if(conflict)return wait();
 if(fast)return hit(fast,fast===t?'label':'regions');
 if(m.match&&(m.verified||m.detailSuggested))return m;
 const agrees=x=>x&&m.candidate?.id===x.item.id&&m.score>=.60&&m.margin>=.04;
 const label=t&&t.score>=Math.max(.78,threshold-.02)&&t.margin>=Math.max(.08,gap)&&agrees(t)&&m.score>=.65;
 const distinct=r&&r.score>=Math.max(.85,threshold)&&r.margin>=Math.max(.09,gap);
 const region=distinct&&(r.second>=.79&&agrees(r)||r.second>=.83&&r.margin>=.13&&r.rows.length>1||
      r.second>=.90&&r.score>=.93&&m.candidate?.id===r.item.id||
      r.rows.length>1&&r.margin>=.18&&r.score>=.89&&agrees(r));
 if(region&&label&&t.item.id!==r.item.id)return wait();
 if(label)return hit(t,'label');
 if(region)return hit(r,'regions');
 return m;
}
function labelled(p){return p.type==='container'&&!![p.barcode,...(Array.isArray(p.barcodes)?p.barcodes:[])].some(c=>root.PantryCatalog.valid(c));}
function route(p,m,strong){
 if(!p||!m?.match||m.match.id!==p.id)return 'wait';
 if(m.barcode)return 'product';
 const print=(m.source==='label'||m.source==='regions')&&m.detailSuggested;
 const verifiedDetail=m.detailSuggested&&(m.source==='details'||m.source==='local-robust');
 if(p.type==='container'&&!labelled(p)){
  return strong&&m.score>=.88&&m.margin>=.075?'jar':'wait';
 }
 if(strong||print||verifiedDetail||m.textVerified)return 'product';
 if(m.plausible&&m.score>=.82&&m.margin>=.06)return 'product';
 return 'wait';
}
root.PantryRecognition={regionMatch,printMatch,evidence,combine,labelled,route};
})(typeof window==='undefined'?globalThis:window);

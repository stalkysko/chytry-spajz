(function photometry(root){
'use strict';
const clamp=(v,lo=0,hi=255)=>Math.max(lo,Math.min(hi,v));
const luma=(r,g,b)=>(77*r+150*g+29*b)/256;
const modes=[
 {id:'auto',name:'Automatický rozsah'},
 {id:'shadow',name:'Projasnění stínů'},
 {id:'dark',name:'Ztmavení / světla'},
 {id:'local',name:'Lokální kontrast'},
 {id:'glare',name:'Potlačení odlesků'},
 {id:'deep',name:'Silné projasnění'},
 {id:'contrast',name:'Zvýraznění potisku'}
];
function analyze(data,w,h){
 const hist=new Uint32Array(256);let sum=0,n=0,clipped=0,black=0,texture=0,edges=0;
 const x0=Math.floor(w*.12),x1=Math.ceil(w*.88),y0=Math.floor(h*.12),y1=Math.ceil(h*.88);
 for(let y=y0;y<y1;y++)for(let x=x0;x<x1;x++){const i=4*(y*w+x),r=data[i],g=data[i+1],b=data[i+2],v=Math.round(luma(r,g,b));hist[v]++;sum+=v;n++;if(Math.min(r,g,b)>=238&&Math.max(r,g,b)>=250)clipped++;if(v<=12)black++;if(x>x0){texture+=Math.abs(v-luma(data[i-4],data[i-3],data[i-2]));edges++;}}
 const q=p=>{let count=0;for(let i=0;i<256;i++){count+=hist[i];if(count>=n*p)return i;}return 255};
 return {mean:sum/Math.max(1,n),p03:q(.03),p10:q(.10),p50:q(.50),p90:q(.90),p97:q(.97),clipped:clipped/Math.max(1,n),black:black/Math.max(1,n),texture:texture/Math.max(1,edges)};
}
function luminanceMap(data,w,h){const y=new Uint8Array(w*h);for(let i=0,j=0;i<y.length;i++,j+=4)y[i]=Math.round(luma(data[j],data[j+1],data[j+2]));return y;}
function glareMask(data,w,h){
 // Mark only compact, near-neutral clipped highlights. White paper that
 // occupies a large region is not treated as missing evidence.
 const n=w*h,raw=new Uint8Array(n),out=new Uint8Array(n),seen=new Uint8Array(n),queue=new Int32Array(n);
 for(let j=0,i=0;j<n;j++,i+=4){const a=Math.min(data[i],data[i+1],data[i+2]),b=Math.max(data[i],data[i+1],data[i+2]);if(a>=234&&b>=250&&b-a<=23)raw[j]=1;}
 for(let j=0;j<n;j++){if(!raw[j]||seen[j])continue;let head=0,tail=1;queue[0]=j;seen[j]=1;let x0=w,x1=0,y0=h,y1=0,edge=0;
 while(head<tail){const k=queue[head++],x=k%w,y=(k/w)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);if(x===0||x===w-1||y===0||y===h-1)edge++;for(const z of [x>0?k-1:-1,x<w-1?k+1:-1,y>0?k-w:-1,y<h-1?k+w:-1])if(z>=0&&raw[z]&&!seen[z]){seen[z]=1;queue[tail++]=z;}}
 const bw=x1-x0+1,bh=y1-y0+1,aspect=Math.max(bw/bh,bh/bw);
 if(tail>=3&&tail<=n*.09&&!edge&&(aspect>=1.8||tail<=n*.016)){for(let i=0;i<tail;i++)out[queue[i]]=1;}
 }
 // Never remove more than a modest part of the image.
 const count=out.reduce((s,v)=>s+v,0);if(count>n*.13)out.fill(0);
 return out;
}
function mapped(data,y,map,w,h){
 const out=new Uint8ClampedArray(data.length);
 for(let j=0,i=0;j<y.length;j++,i+=4){const target=map(y[j],j%w,(j/w)|0),d=target-y[j],spread=Math.max(data[i],data[i+1],data[i+2])-Math.min(data[i],data[i+1],data[i+2]);const gain=clamp(1-Math.max(0,Math.abs(d)-36)/230,.68,1);out[i]=target+(data[i]-y[j])*gain;out[i+1]=target+(data[i+1]-y[j])*gain;out[i+2]=target+(data[i+2]-y[j])*gain;out[i+3]=255;}
 return out;
}
function manual(data,w,h,cfg={}){
 const b=Number(cfg.brightness)||0,c=(Number(cfg.contrast)||100)/100,g=100/(Number(cfg.gamma)||100),sat=Number.isFinite(Number(cfg.saturation))?Number(cfg.saturation)/100:1;
 if(!b&&c===1&&g===1&&sat===1)return data;
 const lut=new Uint8ClampedArray(256);for(let i=0;i<256;i++)lut[i]=255*Math.pow(clamp((i-128)*c+128+b)/255,g);
 const out=new Uint8ClampedArray(data.length);for(let i=0;i<data.length;i+=4){const r=lut[data[i]],g=lut[data[i+1]],b=lut[data[i+2]],y=luma(r,g,b);out[i]=y+(r-y)*sat;out[i+1]=y+(g-y)*sat;out[i+2]=y+(b-y)*sat;out[i+3]=255;}return out;
}
function stretch(data,w,h){
 const stats=analyze(data,w,h),y=luminanceMap(data,w,h);
 // Robust stretch with headroom; don't amplify nearly uniform surfaces.
 const lo=stats.p03,hi=stats.p97,range=hi-lo,gain=clamp(220/Math.max(90,range),.88,2.4);
 const mid=clamp(120-stats.p50*.12,87,120);
 return mapped(data,y,v=>clamp((v-(lo+hi)/2)*gain+128)*.86+v*.14,w,h);
}
function localContrast(data,w,h){
 const y=luminanceMap(data,w,h),tiles=4, maps=[];
 for(let ty=0;ty<tiles;ty++)for(let tx=0;tx<tiles;tx++){
  const hst=new Uint32Array(256);const x0=Math.floor(tx*w/tiles),x1=Math.floor((tx+1)*w/tiles),y0=Math.floor(ty*h/tiles),y1=Math.floor((ty+1)*h/tiles),n=(x1-x0)*(y1-y0);if(!n){maps.push(Uint8Array.from({length:256},(_,i)=>i));continue;}
  for(let yy=y0;yy<y1;yy++)for(let xx=x0;xx<x1;xx++)hst[y[yy*w+xx]]++;
  const cap=Math.max(2,Math.ceil(n*3/256));let excess=0;for(let k=0;k<256;k++)if(hst[k]>cap){excess+=hst[k]-cap;hst[k]=cap;}
  const extra=Math.floor(excess/256),rest=excess%256;let total=0;const m=new Uint8Array(256);for(let k=0;k<256;k++){total+=hst[k]+extra+(k<rest?1:0);m[k]=clamp(Math.round(total/n*255));}maps.push(m);
 }
 return mapped(data,y,(v,x,yy)=>{const a=clamp((x+.5)*tiles/w-.5,0,tiles-1),b=clamp((yy+.5)*tiles/h-.5,0,tiles-1),ix=a|0,iy=b|0,jx=Math.min(tiles-1,ix+1),jy=Math.min(tiles-1,iy+1),fx=a-ix,fy=b-iy;const top=maps[iy*tiles+ix][v]*(1-fx)+maps[iy*tiles+jx][v]*fx,bot=maps[jy*tiles+ix][v]*(1-fx)+maps[jy*tiles+jx][v]*fx;return .58*v+.42*(top*(1-fy)+bot*fy);},w,h);
}
function profile(data,w,h,id,cfg={}){
 const original=manual(data,w,h,cfg);
 if(id==='manual'||id==='original')return id==='original'?data:original;
 if(id==='auto')return stretch(original,w,h);
 if(id==='local')return localContrast(stretch(original,w,h),w,h);
 const y=luminanceMap(original,w,h),lut=new Float32Array(256);
 for(let i=0;i<256;i++){
  const v=i/255;
  if(id==='shadow')lut[i]=255*Math.pow(v,.72);
  else if(id==='deep')lut[i]=255*Math.pow(v,.50);
  else if(id==='dark')lut[i]=255*Math.pow(v,1.43);
  else if(id==='glare')lut[i]=i<145?i*1.07:155+(i-145)*.58;
  else if(id==='contrast')lut[i]=clamp((i-128)*1.30+128);
  else lut[i]=i;
 }
 return mapped(original,y,v=>lut[v],w,h);
}
function order(stats,cycle=0,last=null){
 let list=stats.p50<95?['shadow','auto','deep','local','contrast','glare','dark']:stats.p50>166||stats.clipped>.08?['dark','glare','auto','local','contrast','shadow','deep']:['auto','local','glare','shadow','dark','contrast','deep'];
 // Rotate through all profiles on weak successive frames, but prioritize
 // the last verified profile once to keep temporal decisions consistent.
 const n=list.length,shift=((cycle%n)+n)%n;list=list.slice(shift).concat(list.slice(0,shift));
 if(last&&list.includes(last))list=[last,...list.filter(x=>x!==last)];
 return list;
}
const neutral=cfg=>({...cfg,brightness:0,contrast:100,gamma:100,saturation:100});
const strong=(m,threshold,cfg)=>!!(m?.match&&m.verified&&m.score>=Math.max(.87,threshold)&&m.margin>=Math.max(.06,(cfg.margin||6)/100));
function fuse(results,cfg,threshold){
 const rows=new Map();
 for(const r of results){for(const item of r.match.ranked||[]){const old=rows.get(item.item.id);if(!old||item.score>old.score)rows.set(item.item.id,{...item,profile:r.profile});}}
 const ranked=[...rows.values()].sort((a,b)=>b.score-a.score);if(!ranked.length)return results[0].match;
 const verified=results.filter(r=>strong(r.match,threshold,cfg)).sort((a,b)=>b.match.score-a.match.score);
 const first=verified[0],marginFloor=Math.max(.06,(cfg.margin||6)/100);
 if(first){
  const best=ranked.find(r=>r.item.id===first.match.match.id),runner=ranked.find(r=>r.item.id!==best.item.id);
  const conflict=verified.some(r=>r.match.match.id!==best.item.id);
  if(!conflict&&(!runner||first.match.score-runner.score>=marginFloor)){
   return {...first.match,ranked,margin:runner?Math.min(first.match.margin,first.match.score-runner.score):first.match.margin,profile:first.profile};
  }
  return {...results[0].match,match:null,verified:false,ranked,candidate:ranked[0].item,score:ranked[0].score,margin:ranked[0].score-(ranked[1]?.score||0),reason:'Různé úpravy obrazu dávají rozdílné výsledky'};
 }
 const best=results.slice().sort((a,b)=>(b.match.match?1:0)-(a.match.match?1:0)||b.match.score-a.match.score)[0];
 // A different plausible label in another exposure is ambiguous, not a match.
 if(best.match.match&&ranked.some(r=>r.item.id!==best.match.match.id&&r.score>=best.match.score-marginFloor))return {...best.match,match:null,verified:false,ranked,reason:'Podobné produkty po změně osvětlení',profile:best.profile};
 return {...best.match,ranked,profile:best.profile};
}
function match(data,w,h,products,cfg,threshold,options={}){
 const V=root.Vision,stats=analyze(data,w,h),base=options.live||V.viewsV5(data,cfg,options.bg),m=options.baseMatch||V.classifyV5(base,products,cfg,threshold,{limit:options.limit??16,groups:options.groups??8});
 const results=[{match:m,profile:'manual'}];
 if(options.auto===false||strong(m,threshold,cfg)||!products.length||!m.candidate||stats.texture<2.5)return {match:{...m,profile:'manual'},live:base,stats,attempted:['manual']};
 const start=Date.now(),profiles=order(stats,options.cycle||0,options.lastProfile),max=options.maxProfiles??2,attempted=['manual'];let last='manual';
 const normalized=neutral(cfg);
 for(const id of profiles.slice(0,max)){
  if(id==='glare'&&options.antiGlare===false)continue;
  if(attempted.length>1&&Date.now()-start>(options.budget??145))break;
  const pixels=profile(data,w,h,id,cfg),bg=options.bg?profile(options.bg,w,h,id,cfg):null;
  const live=V.viewsV5(pixels,normalized,bg,data,options.antiGlare!==false);
  // Normalized photos are compared to a normalized view of the references;
  // for other profiles retain the original photograph's identity evidence.
  const refMode=id==='auto'||id==='local';
  const catalog=refMode?products.map(p=>({...p,refs:(p.refs||[]).map(r=>({...r,v5:id==='local'?(r.local||r.v5):(r.normalized||r.v5)}))})):products;
  const alt=V.classifyV5(live,catalog,normalized,threshold,{limit:8,groups:5,glare:options.antiGlare!==false});
  results.push({match:alt,profile:id});attempted.push(id);last=id;
 }
 return {match:fuse(results,cfg,threshold),live:base,stats,attempted,last};
}
root.Photometry={modes,analyze,glareMask,manual,profile,order,neutral,strong,fuse,match};
if(typeof module!=='undefined')module.exports=root.Photometry;
})(typeof window!=='undefined'?window:globalThis);

(function levelModule(root){
'use strict';
const W=48,H=64,N=W*H,clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
const valid=a=>!!a&&a.length===N*4;
const med=a=>{if(!a.length)return 0;const b=a.slice().sort((x,y)=>x-y);return b[Math.floor(b.length/2)]};
const luma=(a,i)=>.299*a[i]+.587*a[i+1]+.114*a[i+2];
const diff=(a,b,i)=> (Math.abs(a[i]-b[i])+Math.abs(a[i+1]-b[i+1])+Math.abs(a[i+2]-b[i+2]))/3;
const calibrations=new WeakMap();
function prepare(empty,full){
 if(!valid(empty)||!valid(full))return null;
 const rows=[],stable=[],edges=[];
 for(let y=3;y<H-3;y++){
  const row=[];
  for(let x=3;x<W-3;x++){
   const i=(y*W+x)*4,d=diff(empty,full,i);
   if(x>=Math.floor(W*.22)&&x<=Math.ceil(W*.78)&&d>=22){
    row.push({x,y,i,d,e:[empty[i],empty[i+1],empty[i+2]],f:[full[i],full[i+1],full[i+2]]});
   }else if(d<=13&&x%2===0&&y%2===0){
    const ge=Math.abs(luma(empty,i+4)-luma(empty,i-4))+Math.abs(luma(empty,i+W*4)-luma(empty,i-W*4));
    const gf=Math.abs(luma(full,i+4)-luma(full,i-4))+Math.abs(luma(full,i+W*4)-luma(full,i-W*4));
    const q={x,y,i,base:[(empty[i]+full[i])/2,(empty[i+1]+full[i+1])/2,(empty[i+2]+full[i+2])/2],gradient:Math.min(ge,gf)};
    stable.push(q);if(q.gradient>=18)edges.push(q);
   }
  }
  if(row.length>=Math.max(4,Math.floor(W*.10)))rows.push({y,points:row});
 }
 if(rows.length<12||rows[rows.length-1].y-rows[0].y<13)return null;
 // Stable edge distribution is identity evidence, not the content itself.
 const interior=edges.filter(p=>p.x>W*.12&&p.x<W*.88&&p.y>H*.08&&p.y<H*.92);
 const pose=stable.filter(p=>p.gradient>=12).concat(stable.filter(p=>p.gradient<12).filter((_,i)=>i%4===0)).slice(0,420);
 const points=pose.length>=24?pose:stable.filter((_,i)=>i%2===0).slice(0,360);
 return {rows,stable:points,edges:interior,top:rows[0].y,bottom:rows[rows.length-1].y,empty,full};
}
function calibrationModel(cal,wide=false){
 if(!cal||typeof cal!=='object')return null;
 let entry=calibrations.get(cal);if(!entry){entry={};calibrations.set(cal,entry);}
 const key=wide?'wide':'legacy';const e=cal.empty,f=cal.full;
 const ea=wide?e?.wideData:e?.data,fa=wide?f?.wideData:f?.data;
 if(entry[key]?.e!==ea||entry[key]?.f!==fa||!entry[key]){
  entry[key]={e:ea,f:fa,model:prepare(ea,fa)};
 }
 return entry[key].model;
}
function sample(a,x,y){
 if(x<0||x>W-1||y<0||y>H-1)return null;
 const x0=Math.floor(x),y0=Math.floor(y),x1=Math.min(W-1,x0+1),y1=Math.min(H-1,y0+1),dx=x-x0,dy=y-y0;
 const i=(y0*W+x0)*4,j=(y0*W+x1)*4,k=(y1*W+x0)*4,l=(y1*W+x1)*4;
 return [0,1,2].map(c=>(a[i+c]*(1-dx)+a[j+c]*dx)*(1-dy)+(a[k+c]*(1-dx)+a[l+c]*dx)*dy);
}
function atPose(a,p,pose){return sample(a,(p.x-(W-1)/2)*pose.s+(W-1)/2+pose.x,(p.y-(H-1)/2)*pose.s+(H-1)/2+pose.y);}
function fitPose(a,model){
 const list=model.stable;
 if(list.length<16)return {s:1,x:0,y:0,offset:[0,0,0],score:.42,identity:.35,coverage:0};
 let best=null;
 function evaluate(s,x,y){
  const pose={s,x,y};const values=[];
  for(let j=0;j<list.length;j+=2){
   const p=list[j],cur=atPose(a,p,pose);if(!cur)continue;
   values.push({p,cur});
  }
  if(values.length<list.length*.37)return;
  // Robust per-channel correction on regions unchanged by filling.
  const offset=[0,1,2].map(k=>clamp(med(values.map(o=>o.cur[k]-o.p.base[k])),-65,65));
  let sum=0,weight=0,edgeSum=0,edgeWeight=0;
  for(const {p,cur} of values){
   const d=(Math.abs(cur[0]-offset[0]-p.base[0])+Math.abs(cur[1]-offset[1]-p.base[1])+Math.abs(cur[2]-offset[2]-p.base[2]))/3;
   const w=p.gradient>=12?2.3:1;
   sum+=Math.min(100,d)*w;weight+=w;
   if(p.gradient>=18){edgeSum+=Math.min(100,d);edgeWeight++;}
  }
  const error=sum/Math.max(1,weight),edgeError=edgeSum/Math.max(1,edgeWeight);
  const cost=error+.22*edgeError+.28*(Math.abs(x)+Math.abs(y))+Math.abs(s-1)*11;
  if(!best||cost<best.cost)best={s,x,y,offset,cost,error,edgeError,identity:clamp(1-(.64*error+.36*edgeError)/65),coverage:values.length/(list.length/2)};
 }
 evaluate(1,0,0);
 if(best&&best.cost<2.2)return best;
 for(const s of [.88,1,1.12])for(const x of [-4,-2,0,2,4])for(const y of [-4,-2,0,2,4])evaluate(s,x,y);
 if(best){const start={...best};for(const s of [start.s-.04,start.s,start.s+.04])for(const x of [start.x-1,start.x,start.x+1])for(const y of [start.y-1,start.y,start.y+1])evaluate(s,x,y);}
 return best||{s:1,x:0,y:0,offset:[0,0,0],identity:.35,coverage:0};
}
function evaluate(a,model,pose){
 const rows=[];let residual=0,used=0,all=0;
 for(const row of model.rows){
  const fractions=[],errors=[];
  for(const p of row.points){
   all++;const v=atPose(a,p,pose);if(!v)continue;
   // Clipped neutral highlight on a darker expected surface is missing data.
   if(Math.min(...v)>242&&Math.max(...p.e)<230&&Math.max(...p.f)<230)continue;
   const c=v.map((x,i)=>clamp(x-pose.offset[i],0,255)),d=p.f.map((x,i)=>x-p.e[i]);
   const dd=d.reduce((s,x)=>s+x*x,0);
   if(dd<500)continue;
   const t=clamp(d.reduce((s,x,i)=>s+x*(c[i]-p.e[i]),0)/dd);
   const err=Math.sqrt(d.reduce((s,x,i)=>s+(c[i]-p.e[i]-t*x)**2,0)/3);
   fractions.push(t);errors.push(err/Math.max(24,p.d));used++;
  }
  if(fractions.length<Math.max(4,row.points.length*.42))continue;
  const t=med(fractions),err=med(errors);residual+=err;
  rows.push({y:row.y,t,err,weight:Math.max(.25,1-Math.min(.75,err))});
 }
 if(rows.length<Math.max(10,model.rows.length*.65)||used<all*.60)return null;
 // Use the calibrated vertical span instead of the full camera crop.
 const first=model.top,last=model.bottom,span=last-first+1;
 let best=null,alternatives=[];
 for(let split=first;split<=last+1;split++){
  let cost=0,weights=0;
  for(const row of rows){const expect=row.y<split?0:1;cost+=Math.abs(row.t-expect)*row.weight;weights+=row.weight;}
  const err=cost/Math.max(1,weights),f=clamp((last+1-split)/span);
  alternatives.push({err,split});
  if(!best||err<best.err)best={err,split,fraction:f};
 }
 const residualMean=residual/rows.length,coverage=used/Math.max(1,all);
 const remote=Math.min(...alternatives.filter(x=>Math.abs(x.split-best.split)>Math.max(3,span*.1)).map(x=>x.err),1);
 const uniqueness=clamp((remote-best.err)/.11,0,1);
 const quality=clamp(1-best.err*1.7-residualMean*.45-(1-coverage)*.35);
 if(best.err>.32||residualMean>.85||quality<.44)return null;
 return {...best,quality,coverage,residual:residualMean,uniqueness,rows:rows.length};
}
function rawMeasure(data,model){
 if(!model||!valid(data))return null;
 const pose=fitPose(data,model),result=evaluate(data,model,pose);if(!result)return null;
 const quality=clamp(result.quality*(.76+.24*pose.identity));
 // A plain identical jar cannot be distinguished reliably by fill level.
 const edgeCount=model.edges.length,edgeSpread=edgeCount?Math.hypot((Math.max(...model.edges.map(p=>p.x))-Math.min(...model.edges.map(p=>p.x)))/W,(Math.max(...model.edges.map(p=>p.y))-Math.min(...model.edges.map(p=>p.y)))/H):0;
 const distinct=clamp(edgeCount/32)*clamp(edgeSpread/.48);
 return {...result,quality,identity:pose.identity,distinct,pose:{s:pose.s,x:pose.x,y:pose.y},automatic:quality>=.80&&pose.identity>=.89&&distinct>=.58&&result.coverage>=.79&&result.uniqueness>=.25};
}
function mapHalf(f,mid){
 if(!Number.isFinite(mid)||mid<.15||mid>.85)return f;
 return f<=mid?f*.5/mid:.5+(f-mid)*.5/(1-mid);
}
const midpointCache=new WeakMap();
function measure(data,cal,{wide=false}={}){
 const model=calibrationModel(cal,wide),m=rawMeasure(data,model);if(!m)return null;
 const half=wide?cal.half?.wideData:cal.half?.data;let halfPoint=null;
 if(valid(half)){
  let cached=midpointCache.get(model);if(!cached||cached.source!==half){cached={source:half,value:rawMeasure(half,model)};midpointCache.set(model,cached);}
  const mid=cached.value;if(mid&&mid.quality>=.68&&mid.fraction>=.15&&mid.fraction<=.85)halfPoint=mid.fraction;
 }
 return {...m,rawFraction:m.fraction,fraction:mapHalf(m.fraction,halfPoint),halfPoint,mode:wide?'object':'legacy'};
}
function compatibleWide(cal,box){
 if(!box||box.clipped||!valid(cal?.empty?.wideData)||!valid(cal?.full?.wideData))return false;
 const a=cal.empty.wideAspect,b=cal.full.wideAspect,c=box.w/box.h;
 return [a,b,c].every(x=>Number.isFinite(x)&&x>0)&&Math.abs(Math.log(a/b))<.24&&Math.abs(Math.log(c/Math.sqrt(a*b)))<.27;
}
function measureFrame(legacyData,wide,cal,box){
 const result=measure(legacyData,cal);
 if(!wide||!compatibleWide(cal,box)||!root.WideVision)return result;
 const data=root.WideVision.resize(wide,W,H,box).data,other=measure(data,cal,{wide:true});
 if(!other)return result;
 if(result&&result.quality>=.72&&Math.abs(result.fraction-other.fraction)>.13){
  return {...(other.quality>=result.quality?other:result),automatic:false,quality:Math.min(.70,Math.max(other.quality,result.quality)),reason:'Nesouhlasí dva způsoby měření'};
 }
 return !result||other.quality>result.quality-.02?other:result;
}
function identify(data,wide,box,products){
 const eligible=products.filter(p=>p.type==='container'&&p.calibration?.empty&&p.calibration?.full);
 const rows=eligible.slice(0,8).map(p=>{const level=measureFrame(data,wide,p.calibration,box);return level?{p,level,score:.58*level.identity+.34*level.quality+.08*level.distinct}:null;}).filter(Boolean).sort((a,b)=>b.score-a.score);
 const first=rows[0],runner=rows[1],margin=runner?first.score-runner.score:1;
 if(!first||first.level.identity<.78||first.level.quality<.67||first.score<.73)return null;
 // Even two visually similar containers need a distinguishing mark or an explicit selection.
 return {...first,margin,ambiguous:margin<.085||eligible.length>8,automatic:false,rows};
}
function aggregate(samples){
 const good=samples.filter(x=>x&&x.quality>=.58);
 if(!good.length)return null;
 const sorted=good.map(x=>x.fraction).sort((a,b)=>a-b),f=med(sorted),deviation=Math.max(...sorted)-Math.min(...sorted),best=good.slice().sort((a,b)=>b.quality-a.quality)[0];
 return {...best,fraction:f,quality:Math.min(best.quality,good.reduce((s,v)=>s+v.quality,0)/good.length),stable:good.length>=2&&deviation<=.07,samples:good.length,automatic:good.length>=2&&deviation<=.055&&good.every(x=>x.automatic)};
}
root.LevelVision={prepare,measure,measureFrame,identify,aggregate,compatibleWide,mapHalf};
if(typeof module!=='undefined')module.exports=root.LevelVision;
})(typeof window!=='undefined'?window:globalThis);

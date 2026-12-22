(function(root){
'use strict';
const clamp=x=>Math.max(0,Math.min(1,x));
// Estimate a visible contents boundary, not the shape/volume of the bag.
// Texture change supports coloured pasta; reject weak or clipped windows.
function detect(r,b){
 if(!r?.data||!b||b.clipped||b.h<r.h*.23||b.w<r.w*.13)return null;
 const rows=[],w=r.w,h=r.h,lum=(x,y)=>{const a=(y*w+x)*4;return (r.data[a]+2*r.data[a+1]+r.data[a+2])/4;};
 for(let j=0;j<64;j++){
  const y=Math.min(h-2,Math.max(1,Math.floor(b.y+b.h*(.08+.84*(j+.5)/64))));let n=0,edge=0;
  for(let k=0;k<32;k++){
   const x=Math.min(w-2,Math.max(1,Math.floor(b.x+b.w*(.18+.64*(k+.5)/32)))),v=lum(x,y);
   if(v>245||v<12)continue;
   edge+=Math.min(75,Math.abs(lum(x+1,y)-lum(x-1,y))+Math.abs(lum(x,y+1)-lum(x,y-1)));n++;
  }
  rows.push(n>=12?edge/n:NaN);
 }
 const avg=(a,b)=>{const z=rows.slice(a,b).filter(Number.isFinite);return z.length>=(b-a)*.75?z.reduce((s,v)=>s+v,0)/z.length:NaN;};
 let best=null;for(let j=7;j<57;j++){
  const top=avg(0,j),bottom=avg(j,64),nearTop=avg(j-6,j),nearBottom=avg(j,j+6),s=(bottom-top)*.65+(nearBottom-nearTop)*.35;
  if(Number.isFinite(s)&&bottom>9&&s>5&&(!best||s>best.score))best={j,score:s};
 }
 if(!best)return null;
 return {fraction:clamp(1-best.j/64),quality:clamp(best.score/24),line:(b.y+b.h*(.08+.84*best.j/64))/h,top:(b.y+b.h*.08)/h,bottom:(b.y+b.h*.92)/h,left:b.x/w,right:(b.x+b.w)/w};
}
function estimate(frames){const a=frames.map(f=>detect(f.inputs?.wide,f.inputs?.box)).filter(x=>x&&x.quality>=.35);if(!a.length)return null;const mid=a.map(x=>x.fraction).sort((a,b)=>a-b)[Math.floor(a.length/2)];if(a.length>1&&a.some(x=>Math.abs(x.fraction-mid)>.20))return null;return {...a.reduce((a,b)=>a.quality>b.quality?a:b),fraction:mid};}
function learned(p,raw,cap,code){const near=(p.packLevelSamples||[]).filter(s=>s.capacity===cap&&s.code===(code||'')&&Number.isFinite(s.raw)&&Number.isFinite(s.confirmed)&&Math.abs(s.raw-raw)<.2);return clamp(raw+(near.length?near.reduce((a,b)=>a+b.confirmed-b.raw,0)/near.length:0));}
root.PackLevel={detect,estimate,learned};if(typeof module!=='undefined')module.exports=root.PackLevel;
})(typeof window!=='undefined'?window:globalThis);

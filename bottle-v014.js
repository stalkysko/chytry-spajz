(function(root){
'use strict';
const clamp=x=>Math.max(0,Math.min(1,x));
function median(a){return a.sort((x,y)=>x-y)[Math.floor(a.length/2)]||0}
function outline({w,h,data:d}){
 const step=Math.max(1,Math.round(w/180)),dy=Math.max(1,Math.floor(h/140));
 const diff=(i,j)=>Math.max(...[0,1,2].map(k=>Math.abs(d[4*i+k]-d[4*j+k])));
 const sides=[];
 for(const sign of [-1,1]){
  let best=null;
  for(let off=Math.floor(w*.10);off<w*.4;off+=step)for(let slope=-.12;slope<=.125;slope+=.02){
   const x=y=>Math.round(w/2+sign*off+(y-h*.5)*slope);
   let score=0,rows=[];
   for(let y=Math.floor(h*.12);y<h*.91;y+=dy){
    const i=y*w+x(y),v=diff(i-step,i+step);
    if(v>27){score+=Math.min(90,v);rows.push(y);}
   }
   if(!best||score>best.score)best={score,x,rows};
  }
  if(best.rows.length<h/dy*.21)return null;
  sides.push(best);
 }
 const [l,r]=sides,mid=(l.x(h/2)+r.x(h/2))/2,width=r.x(h/2)-l.x(h/2);
 if(Math.abs(mid-w/2)>w*.13)return null;
 function edge(a,b){
  let high=0,pos=0;const peaks=[];
  for(let y=Math.floor(a);y<b;y++){
   let score=0;
   for(let k=1;k<16;k++){
    const i=y*w+Math.round(mid+width*(k/16-.5)*.8);
    score+=Math.min(80,diff(i-step*w,i+step*w));
   }
   peaks.push({score,y});if(score>high){high=score;pos=y;}
  }
  if(a<h*.5){const rim=peaks.find(v=>v.y<pos-h*.025&&v.y>pos-h*.12&&v.score>high*.72);if(rim)pos=rim.y;}
  return high>380?pos:null;
 }
 const y=edge(.04*h,.34*h),end=edge(.67*h,.97*h);
 if(!y||!end||width/(end-y)>1.4||width/(end-y)<.15)return null;
 return {x:mid-width/2,y,w:width,h:end-y};
}
function detect(r,b,profile){
 if(!r?.data||!r.w||!r.h)return null;
 const {w,h,data:d}=r;
 if(!b||b.clipped)b=outline(r);
 const good=b&&!b.clipped&&b.h>h*.3&&b.w>w*.09&&b.w<w*.9;
 const box=good?b:{x:w*.23,y:h*.08,w:w*.54,h:h*.85};
 const top=(box.y+box.h*(profile?.top??.13))/h,bottom=(box.y+box.h*(profile?.bottom??.94))/h;
 const left=box.x/w,right=(box.x+box.w)/w,span=bottom-top;
 const rows=[];
 for(let j=0;j<=100;j++){
  const y=Math.min(h-1,Math.max(0,Math.round(h*(top+j*span/100))));
  const bands=[];
  for(let k=0;k<7;k++){
   const light=[],color=[];
   for(let i=0;i<9;i++){
    const x=Math.floor(box.x+box.w*(.14+.72*(k+i/9)/7)),u=(y*w+x)*4;
    const a=d[u],g=d[u+1],c=d[u+2],v=(a+2*g+c)/4;
    if(v<12||v>244||!Number.isFinite(v))continue;
    light.push(Math.log(v+15));color.push((a+g-2*c)/(a+g+c+50));
   }
   bands.push(light.length>=3?[median(light),median(color)]:null);
  }
  rows.push(bands);
 }
 let scores=[];
 for(let j=5;j<=95;j++){
  const diffs=[];
  for(let k=0;k<7;k++){
   const a=rows.slice(j-5,j-1).map(x=>x[k]).filter(Boolean),b=rows.slice(j+1,j+5).map(x=>x[k]).filter(Boolean);
   if(a.length<3||b.length<3)continue;
   const delta=i=>median(b.map(x=>x[i]))-median(a.map(x=>x[i]));
   diffs.push([delta(0),delta(1)]);
  }
  if(diffs.length<5)continue;
  const l=median(diffs.map(x=>x[0])),c=median(diffs.map(x=>x[1]));
  const score=Math.hypot(l,2*c)*diffs.filter(([a,b])=>a*l+4*b*c>0).length/7;
  scores.push({j,score});
 }
 scores.sort((a,b)=>b.score-a.score);
 const first=scores[0],other=scores.find(x=>Math.abs(x.j-first.j)>9);
 const found=!!first&&first.score>.07&&first.score>1.17*(other?.score||0);
 const line=found?top+span*first.j/100:(top+bottom)/2;
 return {left,right,top,bottom,line,found,manual:!good,quality:first?.score||0,box};
}
function fraction(m,y,profile){
 const f=clamp((m.bottom-y)/Math.max(.01,m.bottom-m.top)),x=profile?.raw,t=profile?.known;
 if(!(x>0&&x<1&&t>0&&t<1))return f;
 return clamp(f<x?f*t/x:t+(f-x)*(1-t)/(1-x));
}
root.BottleLevel={detect,fraction};
})(typeof window==='undefined'?globalThis:window);

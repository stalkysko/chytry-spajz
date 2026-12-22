(function(root){
'use strict';
// Local illumination-invariant evidence. Keep real pixels; unusable highlights
// and black areas contribute no votes, rather than inventing the missing print.
const N=64,clamp=(v,a=0,b=1)=>Math.max(a,Math.min(b,v));
function model(r,box){
 const d=root.WideVision.resize(r,N,N,box).data,n=N*N,g=new Float32Array(n),u=new Float32Array(n),v=new Float32Array(n),ok=new Uint8Array(n),z=new Float32Array(n);
 const integral=new Float32Array((N+1)*(N+1)),stride=N+1;
 for(let y=0;y<N;y++){let sum=0;for(let x=0;x<N;x++){const i=y*N+x,k=i*4,a=d[k],b=d[k+1],c=d[k+2],hi=Math.max(a,b,c),lo=Math.min(a,b,c);
  g[i]=Math.log(8+.299*a+.587*b+.114*c);u[i]=(a-b)/(24+a+b+c);v[i]=(c-b)/(24+a+b+c);
  ok[i]=!(lo>=235&&hi>=249&&hi-lo<24||hi<=12);sum+=g[i];integral[(y+1)*stride+x+1]=integral[y*stride+x+1]+sum;
 }}
 for(let y=0;y<N;y++)for(let x=0;x<N;x++){const l=Math.max(0,x-3),r=Math.min(N,x+4),t=Math.max(0,y-3),b=Math.min(N,y+4);z[y*N+x]=g[y*N+x]-(integral[b*stride+r]-integral[b*stride+l]-integral[t*stride+r]+integral[t*stride+l])/((r-l)*(b-t));}
 // Exclude the fringe around clipped areas as well: it creates false edges.
 const mask=ok.slice();for(let y=1;y<N-1;y++)for(let x=1;x<N-1;x++){const i=y*N+x;if(!ok[i-1]||!ok[i+1]||!ok[i-N]||!ok[i+N])mask[i]=0;}
 return {z,u,v,ok:mask};
}
const shifts=[[0,0],[-3,0],[3,0],[0,-3],[0,3],[-3,-3],[3,3],[-3,3],[3,-3]];
function compare(a,b){
 let best={score:0,patches:0,coverage:0,structure:0,color:0};
 for(const [dx,dy] of shifts){
 const parts=[];
 for(let ty=0;ty<4;ty++)for(let tx=0;tx<4;tx++){
  let n=0,aa=0,bb=0,ab=0,cd=0;
  for(let y=ty*16+3;y<ty*16+14;y+=2)for(let x=tx*16+3;x<tx*16+14;x+=2){
    const xx=x+dx,yy=y+dy;if(xx<0||yy<0||xx>=N||yy>=N)continue;
    const i=y*N+x,j=yy*N+xx;if(!a.ok[i]||!b.ok[j])continue;
    const p=a.z[i],q=b.z[j];aa+=p*p;bb+=q*q;ab+=p*q;cd+=Math.abs(a.u[i]-b.u[j])+Math.abs(a.v[i]-b.v[j]);n++;
  }
  if(n<15||aa/n<.0010||bb/n<.0010)continue;
  const corr=clamp(ab/Math.sqrt(aa*bb)),color=clamp(1-cd/n*3.1),score=.88*corr+.12*color;
  parts.push({score,corr,color,tx,ty,n});
 }
 parts.sort((a,b)=>b.score-a.score);
 const good=parts.filter(p=>p.corr>=.57&&p.score>=.59);
 if(good.length<3)continue;
 const take=good.slice(0,Math.max(3,Math.ceil(good.length*.8))),avg=k=>take.reduce((s,p)=>s+p[k],0)/take.length;
 const spanX=Math.max(...take.map(p=>p.tx))-Math.min(...take.map(p=>p.tx)),spanY=Math.max(...take.map(p=>p.ty))-Math.min(...take.map(p=>p.ty));
 const coverage=good.reduce((s,p)=>s+p.n,0)/(16*36),structure=avg('corr'),color=avg('color');
 // Three isolated patches or a single line of text are useful suggestions,
 // not yet evidence for a high-confidence recognition.
 const agreement=good.length/parts.length;
 const score=clamp(avg('score')*.60+agreement*.30+Math.min(1,good.length/9)*.05+Math.min(1,(spanX+spanY)/4)*.05);
 if(score>best.score)best={score,patches:good.length,coverage,structure,color,spanX,spanY};
 }
 return best;
}
function prepare(p){return p.robust||(p.robust=model(p.r,p.box));}
function match(prep,products,cfg,threshold){
 const q=prepare(prep),ranked=[];
 for(const item of products){let best=null;
  for(const r of item.refs||[]){if(!r.wide)continue;const hit=compare(q,prepare(r.wide));if(!best||hit.score>best.score)best=hit;}
  if(best)ranked.push({item,...best});
 }
 ranked.sort((a,b)=>b.score-a.score);const a=ranked[0],b=ranked[1],margin=(a?.score||0)-(b?.score||0);
 if(!a)return null;
 const accepted=a.patches>=5&&a.coverage>=.18&&a.spanX>=1&&a.spanY>=1&&a.structure>=.70&&a.score>=Math.max(.70,threshold-.08)&&margin>=Math.max(.065,(cfg.margin||6)/100);
 return {match:accepted?a.item:null,candidate:a.item,score:a.score,margin,ranked,structure:a.structure,color:a.color,verified:false,detailSuggested:accepted,plausible:accepted,source:'local-robust',reason:accepted?'Shoda nezakrytých částí potisku':'Lokální shoda není jednoznačná'};
}
root.RobustVision={model,compare,prepare,match};if(typeof module!=='undefined')module.exports=root.RobustVision;
})(typeof window!=='undefined'?window:globalThis);

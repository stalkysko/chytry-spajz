(function wideModule(root){
'use strict';
const clamp=(v,a,b)=>Math.max(a,Math.min(b,v));
const luminance=(d,i)=>(77*d[i]+150*d[i+1]+29*d[i+2])/256;
function resize(r,w,h,box=null){
 const b=box||{x:0,y:0,w:r.w,h:r.h},out=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++){const fy=clamp(b.y+(y+.5)*b.h/h-.5,0,r.h-1),y0=fy|0,y1=Math.min(r.h-1,y0+1),dy=fy-y0;
 for(let x=0;x<w;x++){const fx=clamp(b.x+(x+.5)*b.w/w-.5,0,r.w-1),x0=fx|0,x1=Math.min(r.w-1,x0+1),dx=fx-x0,k=(y*w+x)*4,i=(y0*r.w+x0)*4,j=(y0*r.w+x1)*4,l=(y1*r.w+x0)*4,m=(y1*r.w+x1)*4;
 for(let c=0;c<3;c++)out[k+c]=(r.data[i+c]*(1-dx)+r.data[j+c]*dx)*(1-dy)+(r.data[l+c]*(1-dx)+r.data[m+c]*dx)*dy;out[k+3]=255;}}
 return {data:out,w,h};
}
function fromCanvas(c){return {data:c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height).data,w:c.width,h:c.height};}
function canvasOf(source,w,h){
 const c=document.createElement('canvas'),s=Math.min(1,384/Math.max(w,h));c.width=Math.max(1,Math.round(w*s));c.height=Math.max(1,Math.round(h*s));
 c.getContext('2d',{willReadFrequently:true}).drawImage(source,0,0,w,h,0,0,c.width,c.height);return c;
}
function capture(video){if(!video.videoWidth||!video.videoHeight)throw Error('Kamera ještě nedává obraz.');return canvasOf(video,video.videoWidth,video.videoHeight);}
function decode(url){return new Promise((ok,no)=>{const im=new Image();im.onload=()=>ok(canvasOf(im,im.naturalWidth||im.width,im.naturalHeight||im.height));im.onerror=()=>no(Error('Fotografii nelze otevřít.'));im.src=url;});}
async function fromFile(file){const url=URL.createObjectURL(file);try{return await decode(url);}finally{URL.revokeObjectURL(url);}}
function median(xs){xs.sort((a,b)=>a-b);return xs[xs.length>>1]||0;}
function objectBox(r,bg=null){
 // Segment on a small grid; no object shape assumptions. Uniform background
 // or a learned empty scene can isolate the whole package even near a border.
 const w=80,h=Math.max(32,Math.round(80*r.h/r.w)),d=resize(r,w,h).data,n=w*h;
 const back=bg?resize(bg,w,h).data:null,border=[];
 for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(x<3||x>=w-3||y<3||y>=h-3)border.push((y*w+x)*4);
 const base=[0,1,2].map(c=>median(border.map(i=>d[i+c])));
 const delta=(i,b)=>Math.max(Math.abs(d[i]-b[0]),Math.abs(d[i+1]-b[1]),Math.abs(d[i+2]-b[2]));
 const uniform=border.filter(i=>delta(i,base)<27).length/border.length;
 let offsets=[0,0,0];
 if(back){offsets=[0,1,2].map(c=>clamp(median(border.map(i=>d[i+c]-back[i+c])),-45,45));}
 if(!back&&uniform<.73)return null;
 const mask=new Uint8Array(n),expanded=new Uint8Array(n);let total=0;
 for(let i=0;i<n;i++){const j=i*4,b=back?[back[j]+offsets[0],back[j+1]+offsets[1],back[j+2]+offsets[2]]:base;if(delta(j,b)>(back?29:30)){mask[i]=1;total++;}}
 if(total<n*.035||total>n*.94)return null;
 // Close small gaps between printing, transparent areas and package seams.
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){let k=y*w+x;expanded[k]=mask[k]||mask[k-1]&&x>0||mask[k+1]&&x<w-1||mask[k-w]||mask[k+w]?1:0;}
 const seen=new Uint8Array(n),queue=new Int32Array(n);let best=null;
 for(let k=0;k<n;k++){if(!expanded[k]||seen[k])continue;let head=0,tail=1,x0=w,x1=0,y0=h,y1=0,real=0;queue[0]=k;seen[k]=1;
 while(head<tail){const i=queue[head++],x=i%w,y=(i/w)|0;x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=Math.max(y1,y);real+=mask[i];for(const z of [x>0?i-1:-1,x<w-1?i+1:-1,y>0?i-w:-1,y<h-1?i+w:-1])if(z>=0&&expanded[z]&&!seen[z]){seen[z]=1;queue[tail++]=z;}}
 if(!best||real>best.real)best={x0,x1,y0,y1,real,tail};
 }
 if(!best||best.real<n*.045||best.real<total*.50)return null;
 let {x0,x1,y0,y1}=best;
 // Dilation was just for joining the mask. Trim to real foreground extents.
 let xx0=w,xx1=-1,yy0=h,yy1=-1;
 for(let y=y0;y<=y1;y++)for(let x=x0;x<=x1;x++)if(mask[y*w+x]){xx0=Math.min(xx0,x);xx1=Math.max(xx1,x);yy0=Math.min(yy0,y);yy1=Math.max(yy1,y);}
 if(xx1-xx0<7||yy1-yy0<7)return null;
 const clipped=xx0<=1||xx1>=w-2||yy0<=1||yy1>=h-2;
 const px=Math.max(1,Math.round((xx1-xx0+1)*.025)),py=Math.max(1,Math.round((yy1-yy0+1)*.025));
 xx0=Math.max(0,xx0-px);xx1=Math.min(w-1,xx1+px);yy0=Math.max(0,yy0-py);yy1=Math.min(h-1,yy1+py);
 return {x:Math.floor(xx0*r.w/w),y:Math.floor(yy0*r.h/h),w:Math.min(r.w,Math.ceil((xx1-xx0+1)*r.w/w)),h:Math.min(r.h,Math.ceil((yy1-yy0+1)*r.h/h)),clipped,coverage:best.real/n};
}
const pairs=[];let seed=87654321;
function random(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;}
while(pairs.length<128){const p=Array.from({length:4},()=>Math.round(random()*16)-8);if(p[0]**2+p[1]**2<=81&&p[2]**2+p[3]**2<=81&&(p[0]-p[2])**2+(p[1]-p[3])**2>=9)pairs.push(p);}
const rotations=[0,-.22,.22].map(a=>pairs.map(([x,y,u,v])=>[Math.round(x*Math.cos(a)-y*Math.sin(a)),Math.round(x*Math.sin(a)+y*Math.cos(a)),Math.round(u*Math.cos(a)-v*Math.sin(a)),Math.round(u*Math.sin(a)+v*Math.cos(a))]));
function corners(r,box=null,query=false){
 const crop=box||{x:0,y:0,w:r.w,h:r.h},all=[];
 for(const n of [200,140,100]){
  const scale=n/Math.max(crop.w,crop.h),w=Math.max(28,Math.round(crop.w*scale)),h=Math.max(28,Math.round(crop.h*scale)),d=resize(r,w,h,crop).data;
  const g=new Float32Array(w*h),valid=new Uint8Array(w*h),s=new Float32Array(w*h),a=new Float32Array((w+1)*(h+1)),b=new Float32Array(a.length),c=new Float32Array(a.length),strength=new Float32Array(g.length),stride=w+1;
  for(let i=0;i<g.length;i++){const j=i*4,lo=Math.min(d[j],d[j+1],d[j+2]),hi=Math.max(d[j],d[j+1],d[j+2]);valid[i]=!(lo>=235&&hi>=249&&hi-lo<24||hi<=12);g[i]=Math.log(10+luminance(d,j))*54;}
  // Local mean subtraction reduces uneven illumination and restores weak print.
  const ii=new Float32Array((w+1)*(h+1));
  for(let y=0;y<h;y++){let sum=0;for(let x=0;x<w;x++){sum+=g[y*w+x];ii[(y+1)*stride+x+1]=ii[y*stride+x+1]+sum;}}
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){const l=Math.max(0,x-7),r=Math.min(w,x+8),t=Math.max(0,y-7),b=Math.min(h,y+8);const mean=(ii[b*stride+r]-ii[b*stride+l]-ii[t*stride+r]+ii[t*stride+l])/((r-l)*(b-t));g[y*w+x]=(g[y*w+x]-mean)*1.6;}
  for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){const i=y*w+x;s[i]=(g[i]*4+g[i-1]+g[i+1]+g[i-w]+g[i+w])/8;}
  for(let y=1;y<h-1;y++){let ra=0,rb=0,rc=0;for(let x=1;x<w-1;x++){const i=y*w+x,j=(y+1)*stride+x+1,dx=s[i+1]-s[i-1],dy=s[i+w]-s[i-w];ra+=dx*dx;rb+=dy*dy;rc+=dx*dy;a[j]=a[j-stride]+ra;b[j]=b[j-stride]+rb;c[j]=c[j-stride]+rc;}}
  const sum=(m,x,y)=>m[(y+3)*stride+x+3]-m[(y-2)*stride+x+3]-m[(y+3)*stride+x-2]+m[(y-2)*stride+x-2];
  for(let y=11;y<h-11;y++)for(let x=11;x<w-11;x++){const aa=sum(a,x,y),bb=sum(b,x,y),ab=sum(c,x,y);strength[y*w+x]=(aa*bb-ab*ab)/(aa+bb+1);}
  const candidates=[];
  for(let y=12;y<h-12;y++)for(let x=12;x<w-12;x++){const i=y*w+x,v=strength[i];if(v<95||!valid[i])continue;let usable=0;for(let dy=-6;dy<=6;dy+=3)for(let dx=-6;dx<=6;dx+=3)usable+=valid[i+dy*w+dx];if(usable<21)continue;let ok=true;for(let dy=-1;dy<=1;dy++)for(let dx=-1;dx<=1;dx++)if(strength[i+dy*w+dx]>v)ok=false;if(ok)candidates.push({x,y,v});}
  candidates.sort((a,b)=>b.v-a.v);const kept=[],bins=new Uint8Array(16);
  for(const p of candidates){
   if(kept.some(q=>(q.x-p.x)**2+(q.y-p.y)**2<32))continue;
   const bin=Math.min(3,Math.floor(p.x*4/w))+4*Math.min(3,Math.floor(p.y*4/h));if(bins[bin]>=5)continue;bins[bin]++;kept.push(p);const i=p.y*w+p.x;
   const desc=(query?rotations:rotations.slice(0,1)).map(pattern=>{const bits=[0,0,0,0];for(let j=0;j<128;j++){const [x,y,u,v]=pattern[j];if(s[i+y*w+x]>s[i+v*w+u])bits[j>>>5]|=1<<(j&31);}return bits;});
   // Coordinates in a common aspect-preserving space. RANSAC can estimate scale.
   all.push({x:p.x/Math.max(w,h),y:p.y/Math.max(w,h),desc,scale:n});
   if(kept.length>=48)break;
  }
 }
 return all;
}
function pop(v){v=v-((v>>>1)&0x55555555);v=(v&0x33333333)+((v>>>2)&0x33333333);return Math.imul((v+(v>>>4))&0x0F0F0F0F,0x01010101)>>>24;}
function hamming(a,b){return pop(a[0]^b[0])+pop(a[1]^b[1])+pop(a[2]^b[2])+pop(a[3]^b[3]);}
function pointDistance(a,b){let min=128;for(const d of a.desc)for(const e of b.desc)min=Math.min(min,hamming(d,e));return min;}
function geometric(a,b){
 if(!a?.length||!b?.length)return {inliers:0,spread:0,quality:0,mean:128,ratio:0};
 const matches=[];
 for(const p of a){let best=null,bd=129,second=129;for(const q of b){const d=pointDistance(p,q);if(d<bd){if(best&&Math.hypot(best.x-q.x,best.y-q.y)>.032)second=bd;best=q;bd=d;}else if(!best||Math.hypot(best.x-q.x,best.y-q.y)>.032)second=Math.min(second,d);}
 if(best&&bd<=31&&bd<second*.86&&bd+3<second)matches.push({a:p,b:best,d:bd});}
 matches.sort((a,b)=>a.d-b.d);const unique=[];
 for(const p of matches){if(unique.some(q=>Math.hypot(q.b.x-p.b.x,q.b.y-p.b.y)<.027||Math.hypot(q.a.x-p.a.x,q.a.y-p.a.y)<.027))continue;unique.push(p);if(unique.length>=48)break;}
 let best={inliers:0,spread:0,quality:0,mean:128,ratio:0};
 function check(cx,sx,sy,cy,dx,dy){
  const kx=Math.hypot(cx,sy),ky=Math.hypot(sx,cy);if(kx<.34||ky<.34||kx>3||ky>3)return;
  let n=0,x0=Infinity,x1=-Infinity,y0=Infinity,y1=-Infinity,d=0;
  for(const p of unique){if(Math.hypot(cx*p.a.x+sx*p.a.y+dx-p.b.x,sy*p.a.x+cy*p.a.y+dy-p.b.y)>.033)continue;n++;d+=p.d;x0=Math.min(x0,p.a.x);x1=Math.max(x1,p.a.x);y0=Math.min(y0,p.a.y);y1=Math.max(y1,p.a.y);}
  if(n<2)return;const spread=Math.sqrt(Math.max(0,(x1-x0)*(y1-y0))),mean=d/n,ratio=n/Math.max(1,unique.length),quality=clamp(n/16,0,1)*clamp(spread/.33,0,1)*clamp(1-mean/70,0,1)*clamp(ratio/.65,0,1);
  if(n>best.inliers||n===best.inliers&&quality>best.quality)best={inliers:n,spread,quality,mean,ratio,width:x1-x0,height:y1-y0};
 }
 const n=Math.min(30,unique.length);
 for(let i=0;i<n;i++){const p=unique[i];for(let j=i+1;j<n;j++){const q=unique[j],x=q.a.x-p.a.x,y=q.a.y-p.a.y,u=q.b.x-p.b.x,v=q.b.y-p.b.y,den=x*x+y*y;if(den<.012)continue;
 const c=(x*u+y*v)/den,s=(x*v-y*u)/den;
 check(c,-s,s,c,p.b.x-c*p.a.x+s*p.a.y,p.b.y-s*p.a.x-c*p.a.y);
 // Legacy photos were stretched to a square. Accept a bounded anisotropic pose.
 if(Math.abs(x)>.10&&Math.abs(y)>.10){const sx=u/x,sy=v/y;if(sx>0&&sy>0&&sx/sy>.55&&sx/sy<1.8)check(sx,0,0,sy,p.b.x-sx*p.a.x,p.b.y-sy*p.a.y);}
 }}
 return best;
}
function prepare(r,cfg,bg=null){
 const V=root.Vision,P=root.Photometry,box=objectBox(r,bg),region=box||null,square=resize(r,96,96,region).data;
 const neutral=P.neutral(cfg),views=V.viewsV5(square,cfg);
 return {r,box,square,views,normalized:null,points:null,neutral};
}
function refModel(r,cfg){
 const size=Math.min(1,240/Math.max(r.w,r.h)),small=size===1?r:resize(r,Math.round(r.w*size),Math.round(r.h*size));
 const p=prepare(small,root.Photometry.neutral(cfg));
 p.normalized=root.Vision.viewsV5(root.Photometry.profile(p.square,96,96,'auto',p.neutral),p.neutral);
 return p;
}
function normalizedModel(p){return p.normalized||(p.normalized=root.Vision.viewsV5(root.Photometry.profile(p.square,96,96,'auto',p.neutral),p.neutral));}
function points(p,query){return p.points||(p.points=corners(p.r,p.box,query));}
function match(r,products,cfg,threshold=.80,options={}){
 const V=root.Vision,P=root.Photometry,live=options.prepared||prepare(r,cfg,options.bg||null),catalog=products.map(item=>({...item,refs:(item.refs||[]).filter(r=>r.wide).map(r=>({v5:r.wide.views,model:r.wide}))})).filter(p=>p.refs.length);
 if(!catalog.length)return {match:null,score:0,margin:0,reason:'Chybí fotografie',view:live};
 const raw=options.rawMatch||V.classifyV5(live.views,catalog,cfg,threshold,{limit:options.limit??6,groups:Math.min(4,options.limit??6)});
 let best={...raw,source:'wide',view:live};
 if(P.strong(raw,threshold,cfg)&&!live.box?.clipped)return best;
 if(options.normalize!==false){
  const normalized=V.classifyV5(normalizedModel(live),catalog.map(p=>({...p,refs:p.refs.map(r=>({v5:normalizedModel(r.model)}))})),live.neutral,threshold,{limit:4,groups:3});
  const fused=P.fuse([{match:raw,profile:'manual'},{match:normalized,profile:'auto'}],cfg,threshold);
  if(fused.score>=best.score||fused.match)best={...fused,source:'wide',view:live};
  // A contradictory product from a different normalization must remain uncertain.
  if(raw.match&&normalized.match&&raw.match.id!==normalized.match.id)best={...best,match:null,verified:false,reason:'Rozdílné obrazové shody'};
  if(P.strong(best,threshold,cfg)&&!live.box?.clipped)return best;
 }
 if(live.box?.clipped)best={...best,verified:false,detailSuggested:!!best.match,reason:'Obal není celý v obraze – potvrď výrobek'};
 if(options.details===false)return best;
 // The keypoint stage is for difficult distance, aspect, or partially visible
 // packaging. Its result is a suggestion, not permission to change stock.
 const shortlist=catalog.map(item=>({item,refs:item.refs.map(r=>({r,score:Math.max(V.compareV3(live.views[0],r.v5[0],cfg).score,root.RobustVision?root.RobustVision.compare(root.RobustVision.prepare(live),root.RobustVision.prepare(r.model)).score:0)})).sort((a,b)=>b.score-a.score).slice(0,2)})).sort((a,b)=>b.refs[0].score-a.refs[0].score).slice(0,4);
 const query=points(live,true),ranked=[];
 for(const c of shortlist){let g=null;for(const {r} of c.refs){const hit=geometric(query,points(r.model,false));if(!g||hit.quality>g.quality)g=hit;}
 ranked.push({item:c.item,...g});}
 ranked.sort((a,b)=>b.quality-a.quality);const a=ranked[0],b=ranked[1];
 if(a&&a.inliers>=8&&a.spread>=.19&&a.mean<=24&&a.ratio>=.45&&(!b||a.inliers>=b.inliers+4||a.quality-b.quality>=.15)){
  const score=Math.min(.89,.71+a.quality*.22),row=best.ranked?.find(x=>x.item.id===a.item.id);
  if(!best.match||!P.strong(best,threshold,cfg))return {...best,match:a.item,candidate:a.item,score,margin:b?Math.max(0,a.quality-b.quality):1,verified:false,detailSuggested:true,detail:a,source:'details',structure:row?.structure??.6,color:row?.color??.7,reason:'Shoda detailů – potvrď výrobek',view:live};
 }
 return best;
}
function background(r){const b=resize(r,80,Math.max(32,Math.round(80*r.h/r.w)));return {w:b.w,h:b.h,data:Array.from(b.data)};}
root.WideVision={resize,fromCanvas,capture,decode,fromFile,objectBox,corners,geometric,prepare,refModel,match,background};
if(typeof module!=='undefined')module.exports=root.WideVision;
})(typeof window!=='undefined'?window:globalThis);


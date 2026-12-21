/* Local image matching. No network, external model, or remote processing. */
(function(root){'use strict';const W=96,H=96; const clamp=(v,a=0,b=1)=>Math.min(b,Math.max(a,v));
function hsv(r,g,b){r/=255;g/=255;b/=255;const max=Math.max(r,g,b),min=Math.min(r,g,b),d=max-min;let h=0;if(d){h=max===r?(g-b)/d+(g<b?6:0):max===g?(b-r)/d+2:(r-g)/d+4;h/=6;}return[h,max?d/max:0,max];}
function descriptor(data,w=W,h=H){const hist=new Array(24).fill(0), grid=new Array(5*5*4).fill(0),counts=new Array(25).fill(0),edges=new Array(8).fill(0),gray=new Float32Array(w*h);let total=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){let i=(y*w+x)*4;let [hue,s,v]=hsv(data[i],data[i+1],data[i+2]);const weight=(x>w*.15&&x<w*.85&&y>h*.1&&y<h*.9)?1:0.35;let bin=s<.18?12+Math.min(11,Math.floor(v*12)):Math.min(11,Math.floor(hue*12));hist[bin]+=weight;total+=weight;let cell=Math.min(4,Math.floor(y*5/h))*5+Math.min(4,Math.floor(x*5/w)),k=cell*4;grid[k]+=Math.cos(hue*2*Math.PI)*s;grid[k+1]+=Math.sin(hue*2*Math.PI)*s;grid[k+2]+=s;grid[k+3]+=v;counts[cell]++;gray[y*w+x]=(.299*data[i]+.587*data[i+1]+.114*data[i+2])/255;}let es=0;for(let y=1;y<h-1;y++)for(let x=1;x<w-1;x++){let j=y*w+x,dx=gray[j+1]-gray[j-1],dy=gray[j+w]-gray[j-w],mag=Math.sqrt(dx*dx+dy*dy);let bin=Math.min(7,Math.floor(((Math.atan2(dy,dx)+Math.PI)%Math.PI)/Math.PI*8));edges[bin]+=mag;es+=mag;}return {hist:hist.map(x=>x/total),grid:grid.map((v,i)=>v/(counts[i>>2]||1)),edges:edges.map(v=>v/(es||1)),texture:es/(w*h)};}
function l1(x,y){let s=0;for(let i=0;i<x.length;i++)s+=Math.abs(x[i]-y[i]);return s;}
function distance(a,b){if(!a||!b)return 1;const hist=l1(a.hist,b.hist)/2;const grid=l1(a.grid,b.grid)/a.grid.length;const edge=l1(a.edges,b.edges)/2;return clamp(.48*hist+.37*grid+.07*edge+.08*Math.min(1,Math.abs(a.texture-b.texture)*4));}
function classify(desc,products,threshold=.75){const ranked=products.map(p=>({p,score:Math.max(-1,...(p.refs||[]).map(r=>1-distance(desc,r.feature)))})).filter(r=>r.score>=0).sort((a,b)=>b.score-a.score);if(!ranked.length)return{match:null,score:0,margin:0};const first=ranked[0],margin=ranked[1]?first.score-ranked[1].score:1;return{match:first.score>=threshold&&margin>=.035?first.p:null,candidate:first.p,score:first.score,margin};}
function frame(video,box){if(!video.videoWidth)throw Error('Kamera ještě není připravena.');const vw=video.videoWidth,vh=video.videoHeight,bw=box.clientWidth,bh=box.clientHeight,scale=Math.max(bw/vw,bh/vh);const shownW=bw/scale,shownH=bh/scale;const sx=(vw-shownW)/2+shownW*.15,sy=(vh-shownH)/2+shownH*.12;const c=document.createElement('canvas');c.width=240;c.height=240;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(video,sx,sy,shownW*.7,shownH*.76,0,0,240,240);return c;}
function pixels(canvas,w=W,h=H){const c=document.createElement('canvas');c.width=w;c.height=h;const x=c.getContext('2d',{willReadFrequently:true});x.drawImage(canvas,0,0,w,h);return x.getImageData(0,0,w,h).data;}
function fromFile(file){return new Promise((resolve,reject)=>{const reader=new FileReader();reader.onerror=reject;reader.onload=()=>{const image=new Image();image.onerror=()=>reject(Error('Soubor nelze otevřít jako obrázek.'));image.onload=()=>{const c=document.createElement('canvas');c.width=240;c.height=240;const s=Math.min(image.width,image.height);const ctx=c.getContext('2d');ctx.drawImage(image,(image.width-s)/2,(image.height-s)/2,s,s,0,0,240,240);resolve(c);};image.src=reader.result;};reader.readAsDataURL(file);});}
function fromDataURL(url){return new Promise((resolve,reject)=>{const image=new Image();image.onerror=reject;image.onload=()=>{const c=document.createElement('canvas');c.width=240;c.height=240;c.getContext('2d').drawImage(image,0,0,240,240);resolve(c);};image.src=url;});}
function reference(canvas){return{photo:canvas.toDataURL('image/jpeg',.78),feature:descriptor(pixels(canvas))};}
function calibrationData(canvas){return Array.from(pixels(canvas,48,64));}
/* Compare each row to the calibrated EMPTY and FULL appearance. Fit contiguous bottom-filled region. */
function estimate(current,empty,full,w=48,h=64){if(!current||!empty||!full||current.length!==w*h*4||empty.length!==current.length||full.length!==current.length)return null;let rows=[];for(let y=5;y<h-5;y++){let e=0,f=0,contrast=0,n=0;for(let x=Math.floor(w*.22);x<Math.floor(w*.78);x++){let i=(y*w+x)*4;for(let k=0;k<3;k++){e+=Math.abs(current[i+k]-empty[i+k]);f+=Math.abs(current[i+k]-full[i+k]);contrast+=Math.abs(empty[i+k]-full[i+k]);n++;}}rows.push({e:e/n,f:f/n,c:contrast/n});}const useful=rows.filter(r=>r.c>=10);if(useful.length<rows.length*.35)return null;const costs=[];for(let split=0;split<=rows.length;split++){let cost=0,weight=0;for(let i=0;i<rows.length;i++){const r=rows[i],q=clamp(r.c/24,.1,1);cost+=(i<split?r.e:r.f)*q;weight+=q;}costs.push(cost/weight);}let split=costs.indexOf(Math.min(...costs));let best=costs[split],alternative=Math.min(...costs.filter((_,i)=>Math.abs(i-split)>5));const contrast=useful.reduce((s,r)=>s+r.c,0)/useful.length;const quality=clamp(1-best/Math.max(14,contrast*.9));if(quality<.35||alternative-best<.5 && split>2&&split<rows.length-2)return null;return{fraction:clamp(1-split/rows.length),quality};}
const L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];const G=L.map(x=>x.split('').reverse().map(c=>c==='0'?'1':'0').join(''));const R=L.map(x=>x.replace(/[01]/g,c=>c==='0'?'1':'0'));const P=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
function validEAN(s){if(!/^\d{8}$|^\d{12}$|^\d{13}$|^\d{14}$/.test(s))return false;let sum=0;for(let i=s.length-2,j=0;i>=0;i--,j++)sum+=Number(s[i])*(j%2?1:3);return(10-sum%10)%10===Number(s.at(-1));}
function decodeBits(bits){if(bits.length===67){if(bits.slice(0,3)!=='101'||bits.slice(31,36)!=='01010'||bits.slice(64)!=='101')return null;let code='';for(let i=0;i<4;i++){const n=L.indexOf(bits.slice(3+i*7,10+i*7));if(n<0)return null;code+=n;}for(let i=0;i<4;i++){const n=R.indexOf(bits.slice(36+i*7,43+i*7));if(n<0)return null;code+=n;}return validEAN(code)?code:null;}if(bits.length!==95||bits.slice(0,3)!=='101'||bits.slice(45,50)!=='01010'||bits.slice(92)!=='101')return null;let a='',b='',par='';for(let i=0;i<6;i++){let x=bits.slice(3+i*7,10+i*7),l=L.indexOf(x),g=G.indexOf(x);if(l<0&&g<0)return null;a+=l>=0?l:g;par+=l>=0?'L':'G';let r=R.indexOf(bits.slice(50+i*7,57+i*7));if(r<0)return null;b+=r;}let first=P.indexOf(par);if(first<0)return null;const s=first+a+b;return validEAN(s)?s:null;}
// Decode each digit using its own 7-module width, allowing curvature and perspective.
function widths(bits){const out=[];let n=1;for(let i=1;i<bits.length;i++){if(bits[i]===bits[i-1])n++;else{out.push(n);n=1;}}out.push(n);return out;}
const tables=[L,G,R].map(t=>t.map(bits=>({bits,w:widths(bits)})));
function digitRuns(runs,start,sets){const w=runs.slice(start,start+4).map(r=>r.end-r.start),total=w.reduce((a,b)=>a+b,0);if(w.length!==4||total<9)return null;let best=null;for(const set of sets)for(const d of tables[set]){const e=w.map((v,i)=>Math.abs(v*7/total-d.w[i]));const cost=e.reduce((a,b)=>a+b,0);if(Math.max(...e)>.85||cost>1.9)continue;if(!best||cost<best.cost)best={bits:d.bits,cost};}return best;}
function guardRuns(runs,start,count,unit){const w=runs.slice(start,start+count).map(r=>r.end-r.start);return w.length===count&&w.every(x=>x/unit>.42&&x/unit<1.85);}
function decodeRuns(runs,j,n){const last=n===6?58:42,mid=3+n*4,end=mid+5+n*4,unit=(runs[j+last].end-runs[j].start)/(n===6?95:67);if(unit<1.25||runs[j].v!==1)return null;if(!guardRuns(runs,j,3,unit)||!guardRuns(runs,j+mid,5,unit)||!guardRuns(runs,j+end,3,unit))return null;if(j>0&&(runs[j-1].end-runs[j-1].start)<unit*2.5)return null;if(j+last+1<runs.length&&(runs[j+last+1].end-runs[j+last+1].start)<unit*2.5)return null;let bits='101',cost=0;for(let k=0;k<n;k++){const d=digitRuns(runs,j+3+k*4,n===6?[0,1]:[0]);if(!d)return null;bits+=d.bits;cost+=d.cost;}bits+='01010';for(let k=0;k<n;k++){const d=digitRuns(runs,j+mid+5+k*4,[2]);if(!d)return null;bits+=d.bits;cost+=d.cost;}if(cost>n*2*1.05)return null;return decodeBits(bits+'101');}
function decodeLine(gray){let min=Math.min(...gray),max=Math.max(...gray);if(max-min<32)return null;const thresholds=[.38,.5,.62].map(t=>gray.map(x=>x<min+(max-min)*t?1:0));for(const radius of [18,36]){thresholds.push(gray.map((v,i)=>{let lo=255,hi=0;for(let k=Math.max(0,i-radius);k<=Math.min(gray.length-1,i+radius);k+=2){lo=Math.min(lo,gray[k]);hi=Math.max(hi,gray[k]);}return hi-lo>24&&v<(lo+hi)/2?1:0;}));}for(const bits of thresholds){for(const arr of [bits,bits.slice().reverse()]){const runs=[];let start=0;for(let i=1;i<=arr.length;i++)if(i===arr.length||arr[i]!==arr[start]){runs.push({start,end:i,v:arr[start]});start=i;}for(const [modules,last,n] of [[95,58,6],[67,42,4]])for(let j=0;j+last<runs.length;j++){if(runs[j].v!==1)continue;const a=runs[j].start,b=runs[j+last].end,width=(b-a)/modules;if(width<1.15)continue;const guard=[runs[j],runs[j+1],runs[j+2],runs[j+last-2],runs[j+last-1],runs[j+last]];if(guard.every(r=>Math.abs((r.end-r.start)/width-1)<=.65)){let code='';for(let k=0;k<modules;k++)code+=arr[Math.min(arr.length-1,Math.floor(a+(k+.5)*width))];const result=decodeBits(code);if(result)return result;}const result=decodeRuns(runs,j,n);if(result)return result;}}}return null;}
let barcodeCanvas=null;
function eanFromSource(source,w,h,fast=false){if(!w||!h)return null;const c=barcodeCanvas||(barcodeCanvas=document.createElement('canvas'));const scale=Math.min(1,1600/Math.max(w,h));c.width=Math.round(w*scale);c.height=Math.round(h*scale);const ctx=c.getContext('2d',{willReadFrequently:true});ctx.drawImage(source,0,0,c.width,c.height);const {data}=ctx.getImageData(0,0,c.width,c.height);const pix=(x,y)=>{const i=(y*c.width+x)*4;return(data[i]+data[i+1]+data[i+2])/3;};const hits=new Map();for(const vertical of [false,true])for(const angle of (fast?[0,.16,-.16]:[0,.16,-.16,.33,-.33]))for(const ratio of (fast?[.5,.34,.66]:[.5,.32,.68,.2,.8,.42,.58])){const cross=vertical?c.width:c.height,len=vertical?c.height:c.width,row=Math.floor(cross*ratio),line=[];for(let x=0;x<len;x++){const y=Math.round(row+(x-len/2)*angle);if(y<0||y>=cross)continue;line.push(vertical?pix(y,x):pix(x,y));}const hit=decodeLine(line);if(hit){const n=(hits.get(hit)||0)+1;hits.set(hit,n);if(n>=2)return hit;}}return hits.size===1?[...hits.keys()][0]:null;}
function eanFromVideo(video){return video.readyState>=2?eanFromSource(video,video.videoWidth,video.videoHeight,true):null;}
async function eanFromFile(file){const url=URL.createObjectURL(file);try{const img=new Image();await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error('Fotografii nelze otevřít.'));img.src=url;});return eanFromSource(img,img.naturalWidth,img.naturalHeight);}finally{URL.revokeObjectURL(url);}}
// V003: contrast-normalized spatial texture and silhouette; no network/model.
const visionDefaults={brightness:0,contrast:100,gamma:100,saturation:100,structureWeight:45,minStructure:62,margin:6,stability:2,backgroundThreshold:32};
function correct(data,config={}){const p={...visionDefaults,...config},out=new Uint8ClampedArray(data.length),lut=Array.from({length:256},(_,i)=>255*Math.pow(clamp(((i-128)*p.contrast/100+128+p.brightness)/255),100/p.gamma));for(let i=0;i<data.length;i+=4){const r=lut[data[i]],g=lut[data[i+1]],b=lut[data[i+2]],y=.299*r+.587*g+.114*b;out[i]=y+(r-y)*p.saturation/100;out[i+1]=y+(g-y)*p.saturation/100;out[i+2]=y+(b-y)*p.saturation/100;out[i+3]=255;}return out;}
function applySettings(data,cfg) {
  const {brightness,contrast,gamma,saturation} = {...visionDefaults,...cfg};
  if (!brightness && contrast===100 && gamma===100 && saturation===100) return data;
  return correct(data,cfg);
}
function silhouette(data,w,h,bg=null,threshold=32){const size=w*h,mask=new Uint8Array(size),border=[];for(let y=0;y<h;y++)for(let x=0;x<w;x++)if(x<4||x>=w-4||y<4||y>=h-4)border.push((y*w+x)*4);const median=k=>{const a=border.map(i=>data[i+k]).sort((a,b)=>a-b);return a[a.length>>1];};const base=[median(0),median(1),median(2)];const delta=(i,b)=>Math.max(Math.abs(data[i]-b[0]),Math.abs(data[i+1]-b[1]),Math.abs(data[i+2]-b[2]));if(!bg&&border.filter(i=>delta(i,base)<threshold).length<border.length*.76)return null;for(let j=0;j<size;j++){const i=j*4;mask[j]=delta(i,bg?[bg[i],bg[i+1],bg[i+2]]:base)>threshold?1:0;}const seen=new Uint8Array(size);let best=[];for(let j=0;j<size;j++){if(!mask[j]||seen[j])continue;const q=[j];seen[j]=1;for(let k=0;k<q.length;k++){const a=q[k],x=a%w;for(const b of [x>0?a-1:-1,x<w-1?a+1:-1,a-w,a+w])if(b>=0&&b<size&&mask[b]&&!seen[b]){seen[b]=1;q.push(b);}}if(q.length>best.length)best=q;}if(best.length<size*.10||best.length>size*.88)return null;let x0=w,y0=h,x1=0,y1=0;for(const j of best){const x=j%w,y=Math.floor(j/w);x0=Math.min(x0,x);y0=Math.min(y0,y);x1=Math.max(x1,x);y1=Math.max(y1,y);}const bw=x1-x0+1,bh=y1-y0+1;if(bw<16||bh<18||x0<1||x1>=w-1||y0<1||y1>=h-1)return null;const rows=new Array(12).fill(0),counts=new Array(12).fill(0);for(let y=y0;y<=y1;y++)counts[Math.min(11,Math.floor((y-y0)*12/bh))]++;for(const j of best){const y=Math.floor(j/w);rows[Math.min(11,Math.floor((y-y0)*12/bh))]++;}return {x0,y0,bw,bh,aspect:bw/bh,profile:rows.map((n,i)=>n/(bw*Math.max(1,counts[i]))),fill:best.length/(bw*bh)};}
function cropData(data,w,h,b){if(!b)return data;const out=new Uint8ClampedArray(w*h*4);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const sx=Math.min(w-1,b.x0+Math.floor(x*b.bw/w)),sy=Math.min(h-1,b.y0+Math.floor(y*b.bh/h));const i=(sy*w+sx)*4,k=(y*w+x)*4;out[k]=data[i];out[k+1]=data[i+1];out[k+2]=data[i+2];out[k+3]=255;}return out;}
function featureV3(data,config={},bg=null,w=W,h=H){const p={...visionDefaults,...config},shape=silhouette(data,w,h,bg,p.backgroundThreshold),rgb=cropData(applySettings(data,p),w,h,shape),legacy=descriptor(rgb,w,h),gray=new Float32Array(w*h);let mean=0;for(let i=0;i<gray.length;i++){gray[i]=(.299*rgb[i*4]+.587*rgb[i*4+1]+.114*rgb[i*4+2])/255;mean+=gray[i];}mean/=gray.length;let sd=Math.sqrt(gray.reduce((a,v)=>a+(v-mean)**2,0)/gray.length),pattern=new Array(144).fill(0),pc=new Array(144).fill(0),hog=new Array(6*6*8).fill(0);let strength=0;for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=y*w+x,cell=Math.min(11,Math.floor(y*12/h))*12+Math.min(11,Math.floor(x*12/w));pattern[cell]+=clamp((gray[i]-mean)/Math.max(sd,.08),-2,2)/4+.5;pc[cell]++;if(x<1||y<1||x>=w-1||y>=h-1)continue;const dx=gray[i+1]-gray[i-1],dy=gray[i+w]-gray[i-w],mag=Math.sqrt(dx*dx+dy*dy),bin=Math.min(7,Math.floor((Math.atan2(dy,dx)+Math.PI)/(2*Math.PI)*8)),c=(Math.min(5,Math.floor(y*6/h))*6+Math.min(5,Math.floor(x*6/w)))*8;hog[c+bin]+=mag;strength+=mag;}for(let i=0;i<hog.length;i+=8){const sum=hog.slice(i,i+8).reduce((a,b)=>a+b,0);for(let k=0;k<8;k++)hog[i+k]/=Math.max(sum,1.8);}return {legacy,pattern:pattern.map((v,i)=>v/(pc[i]||1)),hog,shape,sharpness:strength/(w*h),brightness:mean,contrast:sd};}
function compareV3(a,b,config={}){const p={...visionDefaults,...config},avg=(x,y)=>l1(x,y)/x.length;const pattern=clamp(1-avg(a.pattern,b.pattern)*2.8),hog=clamp(1-avg(a.hog,b.hog)*4.3),color=1-distance(a.legacy,b.legacy);let shape=null;if(a.shape&&b.shape){const aspect=clamp(1-Math.abs(Math.log(a.shape.aspect/b.shape.aspect))*1.65),profile=clamp(1-avg(a.shape.profile,b.shape.profile)*3);shape=.62*aspect+.38*profile;}let structure=.56*pattern+.44*hog;if(shape!==null)structure=.67*structure+.33*shape;const score=color*(1-p.structureWeight/100)+structure*p.structureWeight/100;return{score,structure,color,shape,pattern,hog};}
function classifyV3(desc,products,config={},threshold=.86){const p={...visionDefaults,...config};const ranked=products.map(item=>{const matches=(item.refs||[]).filter(r=>r.v3).map(r=>compareV3(desc,r.v3,p)).sort((a,b)=>b.score-a.score);return matches.length?{item,...matches[0]}:null;}).filter(Boolean).sort((a,b)=>b.score-a.score);if(!ranked.length)return{match:null,score:0,margin:0,reason:'Chybí obrazové reference'};const best=ranked[0],margin=ranked[1]?best.score-ranked[1].score:1;const good=best.score>=threshold&&best.structure>=p.minStructure/100&&(best.shape===null||best.shape>=.62)&&margin>=p.margin/100&&desc.sharpness>.012;return{...best,candidate:best.item,match:good?best.item:null,margin,reason:good?'':desc.sharpness<=.012?'Málo detailů / rozmazaný obraz':best.shape!==null&&best.shape<.62?'Nesouhlasí tvar':best.structure<p.minStructure/100?'Nesouhlasí struktura':margin<p.margin/100?'Příliš podobné produkty':'Nízká podobnost'};}
function centerCrop(data,w,h,f){const out=new Uint8ClampedArray(data.length),cw=Math.round(w*f),ch=Math.round(h*f),x0=Math.floor((w-cw)/2),y0=Math.floor((h-ch)/2);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=((y0+Math.min(ch-1,Math.floor(y*ch/h)))*w+x0+Math.min(cw-1,Math.floor(x*cw/w)))*4;const k=(y*w+x)*4;out[k]=data[i];out[k+1]=data[i+1];out[k+2]=data[i+2];out[k+3]=255;}return out;}
// A small, in-memory label pyramid. References are rebuilt from the same
// photos as before, so no database migration or network model is required.
// 48 x 48. One pixel here corresponds to two pixels in the recognition ROI.
const N = W / 2, SIZE = N * N, HALF = (N - 1) / 2;
function labelMap(data, cfg) {
  const img = applySettings(data,cfg), lum = new Uint8Array(SIZE);
  const u = new Int8Array(SIZE), v = new Int8Array(SIZE);
  const sum = new Int32Array((N + 1) ** 2);
  for (let y = 0; y < N; y++) {
    let line = 0;
    for (let x = 0; x < N; x++) {
      const i = y * N + x, k = 8 * (y * W + x), j = k + 4 * W;
      const r = (img[k] + img[k+4] + img[j] + img[j+4]) / 4;
      const g = (img[k+1] + img[k+5] + img[j+1] + img[j+5]) / 4;
      const b = (img[k+2] + img[k+6] + img[j+2] + img[j+6]) / 4;
      lum[i] = (r*77 + g*150 + b*29) / 256;
      u[i] = (r - g) / 2;
      v[i] = (b - g) / 2;
      line += lum[i];
      sum[(y+1)*(N+1)+x+1] = sum[y*(N+1)+x+1] + line;
    }
  }
  function mean(x, y, d) {
    const l = Math.max(0, x-d), r = Math.min(N, x+d+1);
    const t = Math.max(0, y-d), b = Math.min(N, y+d+1);
    return (sum[b*(N+1)+r] + sum[t*(N+1)+l] -
      sum[b*(N+1)+l] - sum[t*(N+1)+r]) / ((r-l)*(b-t));
  }
  const coarse = new Int8Array(SIZE), detail = new Int8Array(SIZE);
  let texture = 0;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = N*y + x;
    // Band-pass filtering removes lighting gradients. Soft clipping keeps a
    // bright reflection or a black border from dominating printed details.
    const a = mean(x,y,1) - mean(x,y,6), b = lum[i] - mean(x,y,2);
    coarse[i] = 127 * a / (30 + Math.abs(a));
    detail[i] = 127 * b / (24 + Math.abs(b));
    if (x >= 14 && x < 34 && y >= 12 && y < 36) texture += Math.abs(b);
  }
  return {lum, u, v, coarse, detail, texture:texture / 480};
}
// The coarse retrieval grids are at most 12 x 12. Antialias first, then
// compute those grids from 48 x 48; keep the public silhouette in ROI units.
function halfSize(data) {
  const out = new Uint8ClampedArray(SIZE * 4);
  for (let y=0;y<N;y++) for(let x=0;x<N;x++) {
    const i=8*(y*W+x), j=i+W*4, k=(y*N+x)*4;
    for (let c=0;c<3;c++)
      out[k+c]=(data[i+c]+data[i+c+4]+data[j+c]+data[j+c+4])/4;
    out[k+3]=255;
  }
  return out;
}
function viewsV5(data,cfg,bg=null,raw=null,antiGlare=false) {
  const small=halfSize(data);
  const full = featureV3(small,cfg,bg && halfSize(bg),N,N);
  const center = featureV3(centerCrop(small,N,N,.72),cfg,null,N,N);
  for (const view of [full,center]) {
    if(view.shape) for(const key of ['x0','y0','bw','bh']) view.shape[key]*=2;
  }
  // Never serialize the working maps into shared inventory snapshots.
  const label=labelMap(data,cfg);
  if(raw&&antiGlare&&root.Photometry){
    const mask=root.Photometry.glareMask(raw,W,H),smallMask=new Uint8Array(SIZE);
    for(let y=0;y<N;y++)for(let x=0;x<N;x++){const i=2*(y*W+x);smallMask[y*N+x]=mask[i]+mask[i+1]+mask[i+W]+mask[i+W+1]>=2?1:0;}
    if(smallMask.some(x=>x))label.glare=smallMask;
  }
  Object.defineProperty(full, 'label', {value:label});
  return [full,center];
}

// Search translation, zoom and in-plane rotation of the label. Offset tables
// amortize the search over all references and frames. Restrict samples to
// the central area, where the user's product should cover the background.
const poses = [];
for (const scale of [1,.8,1.22]) for (const angle of [0,.16,-.16]) {
  const c = Math.cos(angle) * scale, s = Math.sin(angle) * scale;
  const src = [], dst = [];
  for (let y = -10; y <= 10; y += 2.5) for (let x = -9; x <= 9; x += 3) {
    src.push(Math.round(HALF+y)*N + Math.round(HALF+x));
    const dx = Math.round(HALF+x)-HALF, dy = Math.round(HALF+y)-HALF;
    dst.push(Math.round(HALF+dx*s+dy*c)*N + Math.round(HALF+dx*c-dy*s));
  }
  poses.push({scale,angle,src,dst});
}
function seedPose(ref, live) {
  const a = ref.coarse, b = live.coarse;
  const best = {score:-Infinity};
  for (const pose of poses) {
    const {src,dst} = pose;
    for (let y = -8; y <= 8; y += 2) for (let x = -8; x <= 8; x += 2) {
      const d = y*N + x;
      let dot = 0, aa = 1, bb = 1;
      for (let k = 0; k < src.length; k++) {
        const p = a[src[k]], q = b[dst[k]+d];
        dot += p*q;
        aa += p*p;
        bb += q*q;
      }
      const score = dot / Math.sqrt(aa*bb) - .0003*(x*x+y*y);
      if (score > best.score) {
        best.score = score;
        best.x = x;
        best.y = y;
        best.scale = pose.scale;
        best.angle = pose.angle;
      }
    }
  }
  return best;
}
function sample(arr,x,y) {
  const i = (y|0)*N + (x|0), fx = x-(x|0), fy = y-(y|0);
  return (arr[i]*(1-fx) + arr[i+1]*fx)*(1-fy) + (arr[i+N]*(1-fx) + arr[i+N+1]*fx)*fy;
}
// Subpixel refinement. The second pass uses the actual printing detail to
// disambiguate packages with the same dominant color and label layout.
function refine(a,b,base,step) {
  const best = {score:-Infinity};
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const angle = base.angle + i*step*.08, scale = base.scale + j*step*.10;
    const c = Math.cos(angle)*scale, s = Math.sin(angle)*scale;
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
      const x = base.x + u*step, y = base.y + v*step;
      let dot = 0, aa = 1, bb = 1;
      for (let dy = -10.5; dy <= 10.5; dy += 2) {
        let bx = HALF + x - 8.5*c - dy*s, by = HALF + y - 8.5*s + dy*c;
        for (let dx = -8.5; dx <= 8.5; dx += 2, bx+=2*c, by+=2*s) {
          if (bx<0 || bx>=N-1 || by<0 || by>=N-1) continue;
          const p = a[(HALF+dy)*N + HALF+dx], q = sample(b,bx,by);
          dot += p*q;
          aa += p*p;
          bb += q*q;
        }
      }
      const score = dot/Math.sqrt(aa*bb);
      if (score > best.score) Object.assign(best,{x,y,angle,scale,score});
    }
  }
  return best;
}
function agreement(ref,live,pose,ignoreGlare=false) {
  const {x,y,angle,scale} = pose, c = Math.cos(angle)*scale, s = Math.sin(angle)*scale;
  let n=0, total=0, masked=0, centralTotal=0, centralMasked=0, chroma=0, light=0, aa=1, bb=1, ab=0, dd=1, ee=1, de=0;
  let middle=0, midA=1, midB=1;
  const patches = new Float32Array(16*3); let flip=0, power=1;
  for (let dy=-13.5; dy<=13.5; dy++) for (let dx=-10.5; dx<=10.5; dx++) {
    const i = (HALF+dy)*N + HALF+dx;
    const bx=HALF+x+dx*c-dy*s, by=HALF+y+dx*s+dy*c;
    if (bx<0 || bx>=N-1 || by<0 || by>=N-1) continue;
    const central=Math.abs(dx)<8&&Math.abs(dy)<10;
    total++;if(central)centralTotal++;
    if(ignoreGlare&&live.glare&&ref.lum[i]<204&&live.glare[Math.round(by)*N+Math.round(bx)]){
      masked++;if(central)centralMasked++;continue;
    }
    const a=ref.coarse[i], b=sample(live.coarse,bx,by);
    const d=ref.detail[i], e=sample(live.detail,bx,by);
    aa+=a*a; bb+=b*b; ab+=a*b;
    dd+=d*d; ee+=e*e; de+=d*e;
    if (Math.abs(dx)<8 && Math.abs(dy)<10) {
      middle+=d*e; midA+=d*d; midB+=e*e;
      const k=(Math.floor((dy+10)/5)*4+Math.floor((dx+8)/4))*3;
      power+=Math.abs(d*e);
      if(d*e<0) flip-=d*e;
      patches[k]+=d*e; patches[k+1]+=d*d; patches[k+2]+=e*e;
    }
    const du=Math.abs(ref.u[i]-sample(live.u,bx,by)), dv=Math.abs(ref.v[i]-sample(live.v,bx,by));
    chroma+=Math.min(1,Math.max(0,du+dv-9)/70);
    light+=Math.min(1,Math.max(0,Math.abs(ref.lum[i]-sample(live.lum,bx,by))-30)/100);
    n++;
  }
  const broad=clamp(ab/Math.sqrt(aa*bb)), fine=clamp(de/Math.sqrt(dd*ee));
  const center=clamp(middle/Math.sqrt(midA*midB));
  let worst=1, next=1;
  for(let k=0;k<patches.length;k+=3) {
    const score=(patches[k]+3000)/Math.sqrt((patches[k+1]+3000)*(patches[k+2]+3000));
    if(score<worst) {next=worst; worst=score;}
    else next=Math.min(next,score);
  }
  const local=(worst+next)/2;
  return {broad, fine, center, local,flip:flip/power, pigment:1-(.77*chroma+.23*light)/Math.max(1,n),masked:masked/Math.max(1,total),centralMasked:centralMasked/Math.max(1,centralTotal),coverage:n/616};
}
function coarseComparison(a,b,cfg) {
  let best=null, shape=null;
  for(let i=0;i<a.length;i++) for(let j=0;j<b.length;j++) {
    const v=compareV3(a[i],b[j],cfg);
    v.score-=i===j?0:.018;
    if(i||j) v.score-=.025;
    else shape=v.shape;
    if(!best||v.score>best.score) best=v;
  }
  best.shape=shape;
  if(shape!==null && shape<.70) best.score-=.11;
  return best;
}
function verify(live,reference,base,cfg) {
  const ref = reference[0].label, target = live[0].label;
  if (!ref || !target || ref.texture<2.8 || target.texture<2.8)
    return {...base,score:Math.min(.69,base.score),verified:false,alignment:0};
  const seed = seedPose(ref,target);
  const approx = refine(ref.coarse,target.coarse,seed,1);
  const pose = refine(ref.detail,target.detail,approx,.5);
  const original=agreement(ref,target,pose);
  const alignmentOf=a=>.32*a.broad+.35*a.fine+.33*a.center;
  let evidence=original,glareUsed=false;
  if(target.glare&&alignmentOf(original)>=.72&&original.pigment>=.78){
    const alt=agreement(ref,target,pose,true);
    if(alt.masked>0&&alt.masked<=.12&&alt.centralMasked<=.15&&alt.coverage>=.79&&alignmentOf(alt)>alignmentOf(original)+.015){
      evidence=alt;glareUsed=true;
    }
  }
  const {broad,fine,center,local,flip,pigment}=evidence;
  const alignment = .32*broad + .35*fine + .33*center;
  const shapeOK = base.shape===null || base.shape>=.70;
  const plausible = shapeOK && broad>=.53 && fine>=.43 && center>=.43 &&
    pigment>=.73 && alignment>=.58 && local>.10;
  // Writing without confirmation is a stricter decision than suggesting
  // a product. Inverted edges on a label are evidence of different print.
  const verified = plausible && alignment>=(glareUsed?.87:.84) && local>=.46 && flip<.035 && pigment>=.82 && (!glareUsed || alignmentOf(original)>=.84&&original.local>=.46&&original.flip<.035);
  const structure = .82*alignment + .18*base.structure;
  const color = .86*pigment + .14*base.color;
  const weight = clamp((cfg?.structureWeight ?? visionDefaults.structureWeight)/100,.30,.80);
  const mixed = color*(1-weight)+structure*weight;
  const score = .25*alignment + .75*mixed;
  return {...base,score:clamp(plausible?score:Math.min(.76,score)),structure,color,alignment,verified,plausible,glareUsed,coverage:evidence.coverage,local,flip,rawAlignment:alignmentOf(original)};
}
function compareViewsV5(a,b,cfg={}) {
  return verify(a,b,coarseComparison(a,b,cfg),cfg);
}
function classifyV5(live,products,cfg={},threshold=.80,limits={}) {
  const p={...visionDefaults,...cfg}, groups=[];
  for(const item of products) {
    const hits=[];
    for (const r of item.refs||[]) if (r.v5) {
      const base = coarseComparison(live,r.v5,p);
      hits.push({v5:r.v5,base});
    }
    if (hits.length) groups.push({item,hits:hits.sort((a,b)=>b.base.score-a.base.score)});
  }
  if(!groups.length) return {match:null,score:0,margin:0,reason:'Chybí fotografie'};
  groups.sort((a,b)=>b.hits[0].base.score-a.hits[0].base.score);
  // Give distinct products priority over repeated pictures of a single item.
  // Limit work on large inventories; unverified results can only assist OCR.
  const shortlist = new Set(groups.slice(0,limits.groups??8).map(group=>group.hits[0]));
  const pool = groups.flatMap(group=>group.hits).sort((a,b)=>b.base.score-a.base.score);
  for(const h of pool) {
    if(shortlist.size>=(limits.limit??16)) break;
    shortlist.add(h);
  }
  const ranked=groups.map(({item,hits})=>{
    let best=null;
    for (const hit of hits) {
      const m = shortlist.has(hit) ? verify(live,hit.v5,hit.base,p) :
        {...hit.base,verified:false,alignment:0,score:Math.min(.71,hit.base.score)};
      if (!best || m.score>best.score) best=m;
    }
    return {item,...best};
  }).sort((a,b)=>b.score-a.score);
  const best=ranked[0],margin=ranked[1]?best.score-ranked[1].score:1;
  const reason=live[0].sharpness<=.009?'Málo detailů':
    best.shape!==null && best.shape<.70?'Nesouhlasí tvar':
    !best.plausible || best.structure<p.minStructure/100?'Nesouhlasí struktura':
    best.score<threshold || best.color<.73?'Nízká podobnost':
    margin<Math.max(.025,p.margin/100)?'Podobné produkty':'';
  return {...best,ranked,candidate:best.item,match:reason?null:best.item,margin,reason};
}
root.Vision={viewsV5,classifyV5,compareViewsV5,visionDefaults,correct,silhouette,featureV3,compareV3,classifyV3,descriptor,distance,classify,frame,pixels,fromFile,fromDataURL,reference,calibrationData,estimate,validEAN,decodeBits,decodeLine,eanFromVideo,eanFromFile};if(typeof module!=='undefined')module.exports=root.Vision;
})(typeof window!=='undefined'?window:globalThis);

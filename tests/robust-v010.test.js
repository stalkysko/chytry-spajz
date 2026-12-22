'use strict';
const assert=require('node:assert/strict');
require('../wide-v010.js');const R=require('../robust-v010.js');
function image(seed,mode='normal'){
 const w=128,h=128,data=new Uint8ClampedArray(w*h*4);
 const rand=(x,y)=>{let n=Math.imul(x+seed*3,374761393)+Math.imul(y+seed*17,668265263);n=Math.imul(n^(n>>>13),1274126177);return (n^(n>>>16))>>>0;};
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const i=(y*w+x)*4,t=rand(x>>2,y>>2)%100,base=55+t*1.6;
  let a=base+20,b=base,c=base-18;
  if(mode==='glare'){const gain=.42+1.00*x/w;a*=gain;b*=gain;c*=gain;if(x>49&&x<80&&y>5&&y<120)a=b=c=255;}
  if(mode==='shadow'){a*=.42;b*=.42;c*=.42;}
  if(mode==='bright'){a=a*1.18+18;b=b*1.18+18;c=c*1.18+18;}
  data[i]=a;data[i+1]=b;data[i+2]=c;data[i+3]=255;
 }
 return {w,h,data};
}
const catalog=[1,2,3,4].map(id=>({id:String(id),refs:[{wide:{r:image(id),box:null}}]}));
for(const mode of ['normal','shadow','bright','glare']){
 const hit=R.match({r:image(1,mode),box:null},catalog,{margin:6},.8);
 console.log(mode,hit.candidate.id,hit.score.toFixed(3),hit.margin.toFixed(3),hit.ranked[0].patches);
 assert.equal(hit.match?.id,'1');assert.equal(hit.verified,false);
}
const wrong=R.match({r:image(10),box:null},catalog,{margin:6},.8);assert.equal(wrong.match,null);
const duplicate=R.match({r:image(1,'glare'),box:null},[catalog[0],{...catalog[0],id:'duplicate'}],{margin:6},.8);assert.equal(duplicate.match,null);
const glare=R.match({r:image(1,'glare'),box:null},catalog,{margin:6},.8);
const t=performance.now();for(let i=0;i<20;i++)R.match({r:image(1,'glare'),box:null},catalog,{margin:6},.8);console.log('4 refs, average ms',((performance.now()-t)/20).toFixed(2));
console.log('PASS illumination, clipped glare, unknown and duplicate rejection');
// Similar packaging: same graphics in 3/4 of the frame, distinct label.
function shared(seed,mode='normal'){
 const a=image(1,mode),b=image(seed,mode);
 for(let y=37;y<79;y++)for(let x=0;x<a.w;x++){const i=(y*a.w+x)*4;a.data.set(b.data.slice(i,i+4),i);}
 return a;
}
const siblings=[5,6,7].map(id=>({id,refs:[{wide:{r:shared(id)}}]}));
for(const mode of ['shadow','glare','bright']){
 const h=R.match({r:shared(5,mode)},siblings,{margin:6},.8);
 console.log('shared layout',mode,h.match?.id,h.margin.toFixed(3));assert.equal(h.match?.id,5);
}

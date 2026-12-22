'use strict';
const assert=require('node:assert/strict');
const P=require('../photo-v008.js');const V=require('../vision-v007.js');const W=require('../wide-v008.js');const L=require('../level-v008.js');
function wideImage(label,opts={}){
 const w=320,h=240,d=new Uint8ClampedArray(w*h*4),cx=opts.x??160,cy=opts.y??120,bw=opts.w??172,bh=opts.h??65;
 let seed=119+label*789;const rnd=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
 const print=Array.from({length:76},()=>({x:rnd()*.82+.08,y:rnd()*.78+.11,w:rnd()*.065+.014,h:rnd()*.08+.02,ink:rnd()>.45}));
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){const u=(x-cx)/bw+.5,v=(y-cy)/bh+.5,i=(y*w+x)*4;let c=[208,199,177];
 if(u>=0&&u<1&&v>=0&&v<1){c=[215,177,73];if(v<.12||v>.88)c=[139,80,36];if(u>.10&&u<.90&&v>.25&&v<.74)c=[247,222,167];for(const p of print)if(u>=p.x&&u<p.x+p.w&&v>=p.y&&v<p.y+p.h)c=p.ink?[105,50,24]:[247,244,198];}
 for(let k=0;k<3;k++)d[i+k]=c[k]+(opts.light||0);d[i+3]=255;}
 return {data:d,w,h};
}
function jar(fill,{dx=0,dy=0,light=0,different=false}={}){
 const a=new Uint8ClampedArray(48*64*4);
 for(let y=0;y<64;y++)for(let x=0;x<48;x++){const X=x-dx,Y=y-dy;let c=[108,123,136];
 if(X>=9&&X<=39&&Y>=5&&Y<=58){c=[95,108,121];if(X<=11||X>=37)c=[157,170,181];if(Y<10||Y>54)c=different?[62,89,116]:[170,142,88];else if(X>=12&&X<=36&&Y>=54-44*fill)c=[222,214,187];if(Y>=11&&Y<=14&&X>=14&&X<=33)c=different?[80,55,40]:[162,135,79];if((X===10||X===38)&&Y%6===0)c=[200,203,204];}
 const i=(y*48+x)*4;for(let k=0;k<3;k++)a[i+k]=c[k]+light;a[i+3]=255;}return Array.from(a);
}
const cfg=V.visionDefaults,products=[0,1,2].map(id=>({id,refs:[{wide:W.refModel(wideImage(id),cfg)}]}));
const cases=[{w:270,h:106,x:161,y:115},{w:126,h:46,x:196,y:100},{w:195,h:74,x:140,y:144,light:-24},{w:340,h:126,x:160,y:120}];
let correct=0,wrong=0,strong=0,unknown=0,clippedAuto=0;const timings=[];
for(const id of [0,1,2,3,4])for(const opt of cases){const r=wideImage(id,opt),start=Date.now(),m=W.match(r,products,cfg,.8),ms=Date.now()-start,verified=P.strong(m,.8,cfg);if(id<3){if(m.match?.id===id)correct++;if(verified&&m.match.id===id){strong++;timings.push(ms)}if(verified&&m.match.id!==id)wrong++;if(opt.w>320&&verified)clippedAuto++;}else if(verified)unknown++;}
assert.equal(wrong,0);assert.equal(unknown,0);assert.equal(clippedAuto,0);assert.ok(correct>=11,'wide product candidate regression');assert.ok(strong>=5,'wide verified regression');
const cal={empty:{data:jar(0)},full:{data:jar(1)}},levels=[];for(const f of [0,.25,.5,.75,1])for(const [dx,dy,light] of [[0,0,0],[2,-2,20],[-2,2,-18]]){const m=L.measure(jar(f,{dx,dy,light}),cal);assert.ok(m&&Math.abs(m.fraction-f)<=.085,'level error');levels.push(m.fraction);}
const other=L.measure(jar(.5,{different:true}),cal);assert.ok(!other?.automatic,'different container automatic');
const first=L.identify(jar(.5),null,null,[{id:'one',type:'container',calibration:cal},{id:'two',type:'container',calibration:cal}]);assert.ok(first?.ambiguous&&!first.automatic,'identical containers must be confirmed');
const midpoint=L.measure(jar(.5),{...cal,half:{data:jar(.5)}});assert.ok(Math.abs(midpoint.fraction-.5)<.01);
const inconsistent=L.aggregate([L.measure(jar(.2),cal),L.measure(jar(.8),cal)]);assert.ok(!inconsistent.stable&&!inconsistent.automatic,'unstable measurements');
timings.sort((a,b)=>a-b);console.log({correctWideCandidates:correct,totalKnown:12,strongWide:strong,wrongAuto:wrong,unknownAuto:unknown,clippedAuto,levelTests:levels.length,verifiedWideMedianMs:timings[Math.floor(timings.length/2)]});

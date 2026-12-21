'use strict';
// Deterministic generated labels and shelf backgrounds. These measure
// regressions in matching, not real-world accuracy or camera latency.
const assert = require('node:assert/strict');
const V = require('../vision-v006.js');

function render(label, {x=0,y=0,zoom=1,angle=0,light=0,shelf=1,blur=0,glare=0}={}) {
  const img = new Uint8ClampedArray(96*96*4);
  const c=Math.cos(angle)/zoom, s=Math.sin(angle)/zoom;
  for (let j=0;j<96;j++) for (let i=0;i<96;i++) {
    const ix=i-47.5-x, iy=j-47.5-y, u=ix*c+iy*s, v=iy*c-ix*s;
    const px=Math.floor(u+24), py=Math.floor(v+32);
    const shadow=20*Math.sin(i/9+j/5+shelf*8);
    const wall = shelf===0 ? [240,240,240] :
      (i+13*shelf)%44<22 ? [80+shadow,105+shadow,45] : [175,115+shadow,75+shadow];
    let color=wall;
    if (label!==null && Math.abs(u)<24 && Math.abs(v)<33) {
      // Printed mock packages with similar red and cream colors, different
      // logos, text, illustrations, and metallic seams.
      const red=[180,30,27], cream=[246,217,180], green=[43,70,26];
      color = Math.abs(v)>30 ? [118,127,116] : red;
      if (Math.abs(v)<25) {
        const a = Math.floor(px/3), b = Math.floor(py/3);
        const ink = Math.sin(a*143+b*7+label*30)>.1;
        switch (label%4) {
          case 0:
            color = Math.abs(u)<19 && Math.abs(v+13)<9 ? cream : red;
            if (Math.abs(v+13)<6 && ink && Math.abs(u)<15) color=green;
            if (u*u+(v-10)**2<105 || (py===51 && Math.abs(u)<18)) color=cream;
            break;
          case 1:
            color = Math.abs(u+v*.5)<8 || Math.abs(v-12)<7 ? cream : red;
            if (Math.abs(v-12)<5 && ink) color=green;
            if ((u+8)**2+(v+9)**2<64) color=green;
            break;
          case 2:
            color = Math.abs(u)<12 && Math.abs(v)<21 ? cream : red;
            if (ink || Math.abs(v)<4) color=green;
            break;
          default:
            color = Math.abs(v)<21 ? cream : red;
            if (Math.abs(u)<18 && Math.abs(v)<11 && ink) color=red;
            if (Math.abs(v+14)<2) color=green;
        }
      }
    }
    const p=(j*96+i)*4;
    for(let k=0;k<3;k++) img[p+k]=color[k]+light+Math.sin(i*.06)*9+
      glare*Math.exp(-((u-12)**2)/6)+Math.sin(i*12+j*23+light)*3;
    img[p+3]=255;
  }
  if (!blur) return img;
  const out=img.slice();
  for(let i=blur*4;i<img.length-blur*4;i++) out[i]=(img[i-4*blur]+img[i]+img[i+4*blur])/3;
  return out;
}
const product=(id,photo)=>({id,refs:[{v5:V.viewsV5(photo)}]});
const library=[0,1,2].map(n=>product(n,render(n)));
const trials=[
  {x:9,y:-6,shelf:2},
  {x:-11,y:7,light:23,shelf:3},
  {angle:.14,light:-24,shelf:2,glare:50},
  {angle:-.13,light:13,x:-7,y:6,zoom:1.13,shelf:3},
  {x:8,y:4,angle:.09,zoom:.83,shelf:4},
  {x:4,y:-3,zoom:1.2,blur:1,shelf:2},
  {x:10,y:2,light:-12,angle:.08,blur:2,shelf:2},
];
let hits=0, wrong=0, rejected=0, trialsCount=0, strong=0;
for(const label of [0,1,2,3,null]) for(const trial of trials) {
  const live=V.viewsV5(render(label,trial));
  const result=V.classifyV5(live,library);
  if (process.env.DEBUG) console.log(label,trials.indexOf(trial),result.match?.id ?? '-',result.candidate.id,
    ['score','alignment','structure','color','margin'].map(k=>result[k]?.toFixed(2)).join(' '));
  if(label===null || label===3) {
    if (!result.match) rejected++;
    else wrong++;
  } else {
    trialsCount++;
    if (result.match?.id===label) {hits++; if (result.verified) strong++;}
    else if(result.match) wrong++;
  }
}
console.log('Synthetic label tests: %d/%d identified, %d/%d unknown or empty rejected, %d wrong matches',
  hits,trialsCount,rejected,trials.length*2,wrong);
// Alternate print in the same design may be suggested for manual review,
// but should not authorize hands-free changes.
for(const label of [4,5,6]) for(const trial of trials) {
  const match=V.classifyV5(V.viewsV5(render(label,trial)),library);
  assert.ok(!match.match || !match.verified,'Alternative print passed verification');
}
console.log('Strict visual verification: %d/%d same-label, 0/%d alternate-print accepted',
  strong,trialsCount,3*trials.length);
assert.ok(strong>=trialsCount*.8);
// Same printing and colors, different width and shoulders on a plain wall.
const tin=render(1,{shelf:0}), jar=tin.slice();
for (let i=0;i<96;i++) for(let j=0;j<96;j++) {
  if(Math.abs(i-47.5)>=17 || (j<28 && Math.abs(i-47.5)>=12))
    jar.fill(246, (j*96+i)*4,(j*96+i)*4+3);
}
const jarResult=V.classifyV5(V.viewsV5(jar),[product('tin',tin)]);
assert.ok(jarResult.shape!==null && jarResult.shape<.70);
assert.equal(jarResult.match?.id,undefined);
assert.equal(jarResult.verified,false);
const live=V.viewsV5(render(0,trials[0]));
const duplicate={...library[0],id:5};
assert.equal(V.classifyV5(live,[...library,duplicate]).match?.id,undefined);
assert.equal(V.classifyV5(V.viewsV5(new Uint8ClampedArray(96*96*4)),library).match?.id,undefined);
// Repeated features simulate a warm cache and force a tie even when
// the number of pictures exceeds the bounded verification shortlist.
const large=Array.from({length:50},(_,i)=>({id:i,refs:Array(8).fill(library[i%3].refs[0])}));
assert.equal(V.classifyV5(live,large).match?.id,undefined);
assert.equal(V.classifyV5(live,[]).match,null);
assert.equal(JSON.stringify(live).includes('"label"'),false);
const tuned={brightness:12,contrast:105,gamma:90,saturation:97};
const ref=V.viewsV5(render(0),tuned);
const tunedLive=V.viewsV5(render(0,trials[0]),tuned,render(null,trials[0]));
assert.equal(V.classifyV5(tunedLive,[{id:1,refs:[{v5:ref}]}],tuned).match?.id,1);
const photo=render(0,trials[0]), elapsed=[];
for(let i=0;i<24;i++) {
  const start=performance.now();
  V.classifyV5(V.viewsV5(photo),large);
  if (i>=4) elapsed.push(performance.now()-start);
}
elapsed.sort((a,b)=>a-b);
console.log('400 cached references, generated frame, extraction + matching median %s ms, p95 %s ms',
  elapsed[9].toFixed(1), elapsed[18].toFixed(1));
assert.equal(wrong,0);
assert.ok(hits>=trialsCount*.90);

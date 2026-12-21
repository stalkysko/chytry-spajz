'use strict';
const assert=require('node:assert/strict');
const P=require('../photo-v007.js');const V=require('../vision-v007.js');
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

function relight(d,m,gamma,spot=false){const a=d.slice();for(let i=0;i<a.length;i+=4){for(let k=0;k<3;k++)a[i+k]=Math.min(255,Math.pow(a[i+k]/255,gamma)*255*m);}if(spot)for(let y=30;y<65;y++)for(let x=57;x<60;x++)a.set([255,255,255,255],4*(y*96+x));return a}
const cfg=V.visionDefaults,neutral=P.neutral(cfg),lib=[0,1,2].map(n=>{const data=render(n,{shelf:0});return{id:n,refs:[{v5:V.viewsV5(data,cfg),normalized:V.viewsV5(P.profile(data,96,96,'auto',cfg),neutral),local:V.viewsV5(P.profile(data,96,96,'local',cfg),neutral)}]}});
const cases=[{m:.62,g:1.28},{m:.8,g:1.7},{m:1.15,g:.58},{m:1.1,g:.77,spot:true},{m:.8,g:1.12,spot:true},{m:1,g:1,spot:true}];
let b=0,a=0,bs=0,as=0,wrong=0,unk=0,unknownStrong=0;
for(const id of [0,1,2,3,4,5,6,null])for(const c of cases){const raw=relight(render(id,{shelf:2,x:4,y:-3}),c.m,c.g,c.spot),before=V.classifyV5(V.viewsV5(raw,cfg),lib,cfg,.8);const after=P.match(raw,96,96,lib,cfg,.8,{maxProfiles:7,budget:2000,auto:true,antiGlare:true}).match;const known=id!==null&&id<3;
if(known){if(before.match?.id===id)b++;if(after.match?.id===id)a++;if(before.match?.id===id&&P.strong(before,.8,cfg))bs++;if(after.match?.id===id&&P.strong(after,.8,cfg))as++;if(after.match&&after.match.id!==id)wrong++;}
else {if(after.match)unk++;if(P.strong(after,.8,cfg))unknownStrong++;}}
const results={known:18,baseMatches:b,adaptiveMatches:a,baseVerified:bs,adaptiveVerified:as,wrong,unknownWeakCandidates:unk,unknownAutomatic:unknownStrong};
assert.equal(wrong,0);assert.equal(unknownStrong,0);assert.ok(as>bs);assert.ok(a>=b);
console.log(results);

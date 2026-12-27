const assert=require('node:assert/strict');
require('../bottle-v014.js');
const w=240,h=400,box={x:40,y:20,w:160,h:350};
for(const pct of [25,50,70,85]){
 const data=new Uint8ClampedArray(w*h*4);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const fill=y>box.y+box.h*(.94-.81*pct/100);
  data.set(x>90&&x<102?[255,255,255,255]:fill?[188,156,45,255]:[164,167,160,255],4*(y*w+x));
 }
 const m=BottleLevel.detect({data,w,h},box);
 assert(m.found);assert(Math.abs(BottleLevel.fraction(m,m.line)-pct/100)<.04);
 assert(Math.abs(BottleLevel.fraction(m,m.line,{raw:BottleLevel.fraction(m,m.line),known:.7})-.7)<.001);
}
assert.equal(BottleLevel.detect({w,h,data:new Uint8ClampedArray(w*h*4)},box).found,false);
console.log('PASS 25/50/70/85%, glare stripe, single-point calibration and blank rejection');

const assert=require('node:assert/strict'),{decode}=require('../codes-v012.js');
const L=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const parity=['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const invert=s=>[...s].map(x=>x==='0'?'1':'0').join('');
const code='3017620422003';
const bits='101'+[...code.slice(1,7)].map((d,i)=>parity[+code[0]][i]==='L'?L[d]:[...invert(L[d])].reverse().join('')).join('')+'01010'+[...code.slice(7)].map(d=>invert(L[d])).join('')+'101';
function generate(angle,cx=320,cy=240,perspective=0,glare=false){
 const w=640,h=480,d=new Uint8ClampedArray(w*h*4),a=angle*Math.PI/180,cs=Math.cos(a),sn=Math.sin(a);
 for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  const u=(x-cx)*cs+(y-cy)*sn,v=-(x-cx)*sn+(y-cy)*cs;
  const z=u/(1+perspective*v/55),b=Math.floor(z/2.5+47.5);
  let val=Math.abs(v)<55&&Math.abs(z)<140?(b>=0&&b<bits.length&&bits[b]==='1'?25:230):170;
  if(glare&&Math.abs(v-30)<7)val=245;
  val=Math.min(255,Math.max(0,val+20*Math.sin(x/90)+10*Math.sin(y/75)));
  const i=(y*w+x)*4;d[i]=d[i+1]=d[i+2]=val;d[i+3]=255;
 }
 return [d,w,h];
}
for(let a=0;a<180;a+=7){const x=decode(...generate(a));assert.equal(x,code,'angle '+a);}
for(const a of [13,33,57,79,103,127,149,171]){assert.equal(decode(...generate(a,250,195,.10,true)),code,'off-center perspective/glare '+a);}
assert.equal(decode(new Uint8ClampedArray(640*480*4).fill(180),640,480),null);
console.log('PASS 26 rotation angles + 8 off-center perspective/glare + blank rejection');

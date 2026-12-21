'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const {decode, valid} = require('../codes-v006.js');

// Independent bit-pattern encoder, including bad check digits for rejection tests.
const l = ['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
const parity = ['LLLLLL','LLGLGG','LLGGLG','LLGGGL','LGLLGG','LGGLLG','LGGGLL','LGLGLG','LGLGGL','LGGLGL'];
const inverse = bits => bits.replace(/[01]/g,b => b === '1' ? '0' : '1');
function encode(code) {
  if (code.length === 12) code = '0'+code;
  const n = code.length === 8 ? 4 : 6;
  const mask = n === 4 ? 'LLLL' : parity[+code[0]];
  return '101' + Array.from(code.slice(-2*n,-n),(digit,i) =>
    mask[i] === 'L' ? l[digit] : inverse([...l[digit]].reverse().join(''))).join('') +
    '01010' + Array.from(code.slice(-n),digit => inverse(l[digit])).join('') + '101';
}

// Rasterize an independent synthetic label at a non-integral scale with
// antialiasing, rotation, illumination gradient, cylindrical wrap and noise.
function render(code, {angle = 0, unit = 3.2, reverse = false, contrast = 180, curve = 0,
  x = .5, y = .5, barHeight = 75, width = 640, height = 480, noise = 2} = {}) {
  const pixels = new Uint8ClampedArray(width*height*4);
  const pattern = encode(code);
  const sine = Math.sin(angle), cosine = Math.cos(angle);
  const span = pattern.length*unit;
  let seed = 7;
  for (let j = 0, p = 0; j < height; j++) for (let i = 0; i < width; i++, p += 4) {
    const u = i-width*x, v = j-height*y;
    const a = (u*cosine + v*sine)*(reverse ? -1 : 1);
    const b = v*cosine - u*sine;
    let density = 0;
    if (Math.abs(b) < barHeight/2 && Math.abs(a) <= span/2 + 1) {
      for (let d = -.4; d <= .41; d += .2) {
        const pos = (a+d)/span;
        const t = pos + curve*pos*(4*pos*pos-1);
        if (pattern[Math.floor((t+.5)*pattern.length)] === '1') density += .2;
      }
    }
    seed = Math.imul(seed,1664525) + 1013904223 | 0;
    const gray = 195 + 52*i/width - contrast*density + noise*seed/2147483648;
    pixels[p] = pixels[p+1] = pixels[p+2] = gray;
    pixels[p+3] = 255;
  }
  return {pixels, width, height};
}
function scan({pixels,width,height},light = false) { return decode(pixels,width,height,light); }

const jar = '20199876', box = '4006381333931', upc = '036000291452';
assert.equal(valid(jar),true);
assert.equal(valid(box),true);
assert.equal(valid(upc),true);
for (const invalid of ['4006381333930','20199875','036000291450','123','',undefined]) assert.equal(valid(invalid),false);
const clean = render(jar);
assert.equal(scan(clean,true),jar);
assert.equal(scan(render(upc,{unit:2.05})), '0'+upc);
assert.equal(scan(render('4006381333930')),null);
assert.equal(scan(render('20199875',{reverse:true})),null);
assert.equal(scan(render(box,{contrast:0,noise:50})),null);
assert.equal(scan(render(box,{x:.1})),null);
assert.equal(scan(render(box,{barHeight:1})),null);
for (const code of [jar, box]) {
  for (const opts of [
    {angle:.17,reverse:true,unit:2.45},
    {angle:.49,contrast:38,noise:3},
    {angle:-.56,reverse:true,curve:.13},
    {angle:.73,curve:.12},
    {angle:1.55,reverse:true},
    {angle:1.87,x:.65,unit:2.2},
    {angle:2.74,y:.27},
    {angle:-2.2,unit:1.93},
    {unit:4.7,curve:.20},
    {unit:1.66,angle:.025},
    {y:.8,x:.29,unit:2.3,contrast:25}
  ]) {
    assert.equal(scan(render(code,opts)),code,code+' '+JSON.stringify(opts));
  }
}
console.log('Software decoder passed');

const script = fs.readFileSync(require.resolve('../codes-v006.js'),'utf8');
const video = {videoWidth:clean.width, videoHeight:clean.height, readyState:2};
let workers = 0;
class TestWorker {
  constructor(url) {
    assert.equal(url,'codes-v006.js');
    ++workers;
    this.scope = {postMessage: data => { if (!this.closed) this.onmessage({data}); }};
    vm.runInNewContext(script,{self:this.scope});
  }
  postMessage(data, transfer) {
    const event = {data:structuredClone(data,{transfer})};
    setTimeout(() => this.scope.onmessage(event),1);
  }
  terminate() { this.closed = true; }
}
function browser(Worker, detect) {
  const frame = {
    drawImage() {},
    getImageData() { return {data:clean.pixels.slice()}; }
  };
  const page = {Worker,setTimeout,clearTimeout, document:{
    currentScript:{src:'codes-v006.js'},
    createElement() { return {getContext() {return frame;}}; }
  }};
  page.window = page;
  if (detect) page.BarcodeDetector = class { detect(input) { return detect(input); } };
  vm.runInNewContext(script,page);
  return page.PantryCodes;
}
(async function() {
  const api = browser(TestWorker);
  assert.equal(await api.read({...video,readyState:0}),null);
  const started = api.read(video);
  assert.equal(await api.read(video),null);
  assert.equal(await started,jar);
  assert.equal(await api.read(video),jar);
  assert.equal(workers,1);
  const cancelled = api.read(video);
  api.close();
  assert.equal(await cancelled,null);
  assert.equal(await api.read(video),jar);
  assert.equal(workers,2);
  api.close();
  for (const [worker,detector,expected] of [
    [undefined,undefined,jar],
    [class {constructor(){throw Error('blocked');}},undefined,jar],
    [TestWorker,async () => [{rawValue:upc}],upc],
    [TestWorker,async () => [{rawValue:upc},{rawValue:jar}],null],
    [TestWorker,async () => [{rawValue:'4006381333930'}],jar],
    [TestWorker,async () => {throw Error('unavailable');},jar],
    [TestWorker,() => new Promise(()=>{}),jar]
  ]) {
    const b = browser(worker,detector);
    assert.equal(await b.read(video),expected);
    b.close();
  }
  console.log('Worker, native, cancellation and fallback paths passed');
})().catch(err => {console.error(err); process.exitCode = 1;});

const {boot,paint,assert}=require('./harness.cjs');
const src=process.argv[2]||'.';
function renderEAN(canvas,code){
  const g=canvas.getContext('2d');
  const left=['0001101','0011001','0010011','0111101','0100011','0110001','0101111','0111011','0110111','0001011'];
  const right=left.map(s=>s.replace(/[01]/g,v=>v==='1'?'0':'1'));
  const bits='101'+Array.from(code.slice(0,4),n=>left[n]).join('')+'01010'+Array.from(code.slice(4),n=>right[n]).join('')+'101';
  g.fillStyle='white';g.fillRect(0,0,640,480);g.fillStyle='black';
  for(let i=0;i<bits.length;i++) if(bits[i]==='1')g.fillRect(186+4*i,160,4,160);
}
async function main(){
  const h=await boot(src),{run,$,act,tick,flush}=h;
  const code='20199876';
  await act('button[data-nav=library]');
  await act('addProduct');
  $('name').value='Sušená rajčata';
  await act('scanEAN');
  assert(run('cameraReady'),$('editorCameraMessage').textContent);
  renderEAN($('editorVideo'),'20199875');
  for(let i=0; i<3;i++){await run('scanEANTick()');await flush(350)}
  assert.equal($('barcode').value,'','invalid EAN rejected');
  renderEAN($('editorVideo'),code);
  for(let i=0; i<3;i++){await run('scanEANTick()');await flush(350)}
  assert.equal($('barcode').value,code,$('editorCameraMessage').textContent);
  await act('productForm','submit');
  assert(!$('editor').open,$('editorError').textContent);
  assert.equal(run('state.products[0].barcode'),code);
  console.log('PASS editor rejects invalid checksum, scans EAN-8, saves a product without reference photos');
  await act('button[data-nav=scan]');
  const op='button[data-mode=add]';
  const v5=$(op).disabled;
  if(!v5) await act(op);
  paint($('video'));
  await tick(2);
  renderEAN($('video'),code);
  await tick(6,350);
  if(process.env.DEBUG)console.log($('detectStatus').textContent,$('visionDiagnostic')?.textContent,$('scanScore').textContent);
  if(v5)await act(op);
  assert.equal(run('state.products[0].qty'),1,$('detectStatus').textContent+' '+$('visionDiagnostic')?.textContent);
  await tick(8,350);
  assert.equal(run('state.products[0].qty'),1,'continuous sighting must not duplicate');
  console.log('PASS live EAN-only scan + add exactly once using JS fallback on generated camera frames');
}
main().catch(e=>{console.error(e);process.exitCode=1});

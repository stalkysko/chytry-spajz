'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const run=(ctx,src)=>vm.runInContext(src,ctx);
const makeEl=()=>({_value:'',get value(){return this._value},set value(x){this._value=String(x)},textContent:'',innerHTML:'',open:false,disabled:false,srcObject:null,style:{},dataset:{},classList:{toggle(){},add(){},remove(){}},setAttribute(){},removeAttribute(){},showModal(){this.open=true},close(){this.open=false},play(){return Promise.resolve()},pause(){},currentTime:0,readyState:2});
const els=new Map();
const el=id=>{if(!els.has(id))els.set(id,makeEl());return els.get(id);};
const ctx=vm.createContext({console,window:{},document:{getElementById:el,querySelectorAll:()=>[],visibilityState:'visible',body:{classList:{toggle(){}}}},location:{hash:''},navigator:{onLine:true},URLSearchParams,URL,AbortController,structuredClone,crypto:require('node:crypto').webcrypto,Date,Map,Set,clearTimeout(){},setTimeout(fn,ms){if(ms===150){el('video').currentTime+=1;Promise.resolve().then(fn)}return 1},setInterval(){},CloudClient:class{get active(){return false}get writer(){return false}},Vision:{visionDefaults:{},reference:()=>({photo:'data:image/jpeg;base64,DA==',feature:{}}),frame:()=>({}),calibrationData:()=>[]},WideVision:{capture:()=>({}),fromCanvas:()=>({}),objectBox:()=>({clipped:false})},LevelVision:{measureFrame:()=>({fraction:.48,quality:.88,automatic:true}),aggregate:s=>({fraction:.48,quality:.88,stable:s.length>=2})},PantryCodes:{},Photometry:{},Intl});
run(ctx,fs.readFileSync('store-v0142.js','utf8'));ctx.Store=ctx.window.Store;ctx.Store.write=async()=>{};
ctx.Amounts=require('../amounts-v016.js');let src=fs.readFileSync('app-v016.js','utf8');src=src.slice(0,src.lastIndexOf('(async()=>{try{state=await Store.read'));run(ctx,src);ctx.PantryCatalog=require('../catalog-v012.js');ctx.PackLevel=require('../pack-level-v013.js');ctx.SurfaceLevel={detect:()=>null};
ctx.window.PantryCatalog=ctx.PantryCatalog;run(ctx,fs.readFileSync('recognition-v015.js','utf8'));ctx.PantryRecognition=ctx.window.PantryRecognition;
run(ctx,`clearOCR=()=>{};clearPhotoCycle=()=>{};restoreExposure=()=>{};render=()=>{};renderReceipt=()=>{};modelProducts=()=>Promise.resolve([]);beep=()=>{};scheduleSync=()=>{};state.products=['Hladká mouka','Polohrubá mouka','Cukr'].map((name,i)=>({id:String(i),name,type:'container',qty:900,capacity:1000,unit:'g',step:1,minimum:100,refs:[],calibration:{empty:{},full:{}}}));cameraReady=true;activeVideo=$('video');stream={};armed='remove';`);
(async()=>{
 // A strong match is never allowed to identify the contents of an ordinary jar.
 run(ctx,`frozenFrames=[{generation:scanGeneration,epoch:cameraEpoch,at:Date.now(),canvas:{},inputs:{}},{generation:scanGeneration,epoch:cameraEpoch,at:Date.now(),canvas:{},inputs:{}}];confirmOnce(state.products[0],{fraction:.1,quality:1},true)`);
 assert.equal(el('scanReview').open,true);assert.equal(el('reviewProduct').value,'');
 assert.match(el('reviewProduct').innerHTML,/Cukr/);assert.match(el('reviewProduct').innerHTML,/Polohrubá mouka/);
 assert.equal(run(ctx,'state.products[0].qty'),900);
 el('reviewProduct').value='2';run(ctx,'updateReview()');
 assert.equal(el('reviewSubmit').disabled,false);
 assert.equal(el('reviewAmount').value,'480');
 assert.equal(el('reviewAmount').value,'480');assert.equal(el('reviewSubmit').disabled,false);
 await run(ctx,'submitReview({preventDefault(){}})');
 assert.deepEqual(JSON.parse(run(ctx,'JSON.stringify(state.products.map(p=>p.qty))')),[900,900,480]);
 assert.equal(run(ctx,'state.products[2].refs.length'),1);
 assert.ok(run(ctx,'state.products[2].mediaVersion'));
 assert.equal(run(ctx,'state.history.length'),1);
 assert.equal(run(ctx,'state.history[0].mode'),'set');
 assert.equal(el('scanReview').open,false);
 console.log('PASS container choose content, capture, remaining amount on remove, reference + stock atomic');
 run(ctx,`locked=false;armed='add';confirmOnce(state.products[1],null,false)`);
 el('reviewProduct').value='1';run(ctx,'updateReview()');
 el('reviewAmount').value='400';run(ctx,'refreshReview()');
 ctx.Store.write=async()=>{throw Error('disk error')};
 await run(ctx,'submitReview({preventDefault(){}})');
 assert.equal(run(ctx,'state.products[1].qty'),900);assert.equal(run(ctx,'state.history.length'),1);
 assert.equal(el('scanReview').open,true);assert.match(el('reviewPhotoInfo').textContent,/Uložení selhalo/);
 console.log('PASS failed write preserves quantity');
 // Verify same-revision local photo repair detector.
 run(ctx,`state.products[0].mediaVersion='m1';state.mediaVerified={'0':{version:'m1',refs:1,cal:''}};state.products[0].calibration={};`);
 assert.equal(run(ctx,`needsMedia({payload:{products:[{id:'0',mediaVersion:'m1'}]}})`),true);
 console.log('PASS missing local photos detected even with equal revision/version');
 // Viewer media is version-qualified, cached, reloaded and not writable.
 const cloudCtx=vm.createContext({window:{},Store:{read:async()=>null,write:async()=>{}},console,URL,AbortController,Date,Map,Set});
 run(cloudCtx,fs.readFileSync('cloud-v009.js','utf8'));
 const Client=cloudCtx.window.CloudClient,c=new Client();
 c.config={url:'https://test.supabase.co'};c.session={};c.role='viewer';c.cached={revision:1,payload:{products:[{id:'x',mediaVersion:'v1'}]}};
 let reads=0;c.request=async()=>{reads++;return[{product_id:'x',version_id:c.cached.payload.products[0].mediaVersion,media:{refs:[{photo:'image'}],calibration:{}}}]};
 await c.syncMedia(c.cached,()=>true);
 assert.equal(c.cachedMedia(c.cached.payload.products[0]).refs.length,1);assert.equal(reads,1);
 await c.syncMedia(c.cached,()=>true);assert.equal(reads,1);
 c.cached={revision:2,payload:{products:[{id:'x',mediaVersion:'v2'}]}};
 assert.equal(c.cachedMedia(c.cached.payload.products[0]).refs,undefined);
 await c.syncMedia(c.cached,()=>true);assert.equal(reads,2);assert.equal(c.cachedMedia(c.cached.payload.products[0]).refs.length,1);
 await assert.rejects(c.push({},2),/nemá oprávnění/);
 console.log('PASS viewer downloads media, caches by version, refreshes and cannot push');
 ctx.Store.write=async()=>{};
 run(ctx,`review=null;$('scanReview').close();locked=false;state.products.push({id:'bag',name:'Piškoty',type:'pack',qty:4,unit:'ks',step:1,minimum:0,capacity:1000,refs:[],barcode:'1234567890128',barcodes:['1234567890128','012345678905']});armed='add';confirmOnce(state.products[3],null,false)`);
 assert.equal(el('scanReview').open,true);assert.equal(el('reviewAmount').value,'1');assert.equal(run(ctx,"state.products[3].qty"),4);
 await run(ctx,'submitReview({preventDefault(){}})');assert.equal(run(ctx,"state.products[3].qty"),5);
 assert.equal(run(ctx,"codeResult('0012345678905').match.id"),'bag');assert.equal(run(ctx,"Store.snapshot(state).products[3].barcodes.length"),2);
 console.log('PASS pack confirmation, single stock change, multiple EANs persisted');
 assert.equal(run(ctx,"state.products[3].packages.length"),1);
 run(ctx,"locked=false;armed='set';confirmOnce(state.products[3],null,false)");
 assert.equal(el('reviewSubmit').disabled,true);
 el('reviewPackTarget').value=run(ctx,"state.products[3].packages[0].id");run(ctx,"packTargetChanged();setPackFraction(.5)");
 assert.equal(el('reviewAmount').value,'0.5');await run(ctx,'submitReview({preventDefault(){}})');
 assert.equal(run(ctx,"state.products[3].qty"),4.5);assert.equal(run(ctx,"state.products[3].packages[0].remaining"),.5);
 await run(ctx,'submitReview({preventDefault(){}})');assert.equal(run(ctx,"state.products[3].qty"),4.5);
 console.log('PASS partial-package review, disambiguation, duplicate submit guard');
 run(ctx,"locked=false;armed='add';confirmOnce(state.products[3],null,false)");
 el('reviewPackCount').value='2';run(ctx,'refreshReview()');
 assert.match(el('reviewDetail').textContent,/6,5|6\.5/);
 await run(ctx,'submitReview({preventDefault(){}})');
 assert.equal(run(ctx,"state.products[3].qty"),6.5);
 assert.equal(run(ctx,"state.products[3].packages.length"),3);
 assert.match(run(ctx,"packSummary(state.products[3])"),/Plná: 2 · Rozdělaná: 1/);
 await run(ctx,'submitReview({preventDefault(){}})');assert.equal(run(ctx,"state.products[3].qty"),6.5);
 console.log('PASS scan adds two separate packages, correct stock label and duplicate protection');
 run(ctx,fs.readFileSync('bottle-v014.js','utf8'));ctx.BottleLevel=ctx.window.BottleLevel;
 run(ctx,"state.products.push({...makeDraft(null),id:'oil',name:'Olej'});Store.packChange(state,'oil',{target:'new',count:2,capacity:1,remaining:1});openReview('set',state.products[4])");
 el('reviewPackTarget').value=run(ctx,'state.products[4].packages[1].id');run(ctx,'packTargetChanged()');
 assert.equal(run(ctx,'review.bottle'),true);el('scanMl').value=750;
 run(ctx,'setPackFraction(.5)');assert.equal(el('exactMl').value,'375');
 await run(ctx,'submitReview({preventDefault(){}})');
 assert.equal(run(ctx,'stockLabel(state.products[4])').replace(/\s/g,''),'1125ml');
 assert.equal(run(ctx,'state.products[4].packages[0].remaining'),1);
 assert.equal(run(ctx,'Store.snapshot(state).products[4].levelProfile.ml'),750);
 run(ctx,"state.products.push({...makeDraft(null),unit:'g',step:1000,id:'salt',name:'Sůl'});openReview('set',state.products[5]);bottleScan();setPackFraction(.7)");
 await run(ctx,'submitReview({preventDefault(){}})');assert.equal(run(ctx,'state.products[5].qty'),700);
 console.log('PASS 2 × 750 ml, one half-empty, profile snapshot and first salt measurement');
 // A rejected candidate is not a recognition. Neither a shared storage type nor a weak
 // level hint should ever count as evidence for the contents.
 const R=ctx.PantryRecognition, jar={id:'a',type:'container'}, pack={id:'b',type:'pack'};
 const named={...jar,barcode:'4006381333931'};
 const good={match:jar,score:.91,margin:.1,verified:true};
 assert.equal(R.route(jar,{...good,match:null,candidate:jar,score:.69},false),'wait');
 assert.equal(R.route(jar,{...good,margin:.012},true),'wait');
 assert.equal(R.route(jar,good,true),'jar');
 assert.equal(R.route(named,good,true),'product');
 assert.equal(R.route({...jar,barcodes:[named.barcode]},good,true),'product');
 assert.equal(R.route(jar,{...good,barcode:true},false),'product');
 assert.equal(R.route(pack,{...good,match:pack,source:'regions',detailSuggested:true},false),'product');
 assert.equal(R.combine({conflict:true},good).match,null);
 console.log('PASS reject weak and conflicting evidence, keep labelled products distinct from jars');
 // Exercise the new image descriptors on generated packaging. Equal-looking
 // cards must remain undecided even if one card has more photographs.
 ctx.window.WideVision=require('../wide-v010.js');
 function image(seed,exposure=1,glare=false){
   const data=new Uint8ClampedArray(64*64*4);
   const ink=[[230,30,30],[20,120,240],[200,220,10],[25,44,77],[218,205,182]];
   for(let y=0;y<64;y++)for(let x=0;x<64;x++){
     const n=(Math.floor(y/7)+Math.floor(x/9)*seed+seed)%ink.length;
     const c=glare&&x>=30&&x<34?[255,255,255]:ink[n];
     data.set([...c.map(v=>v*exposure),255],4*(y*64+x));
   }
   return {w:64,h:64,data};
 }
 const a={id:'a',refs:[{wide:{r:image(1)}},{wide:{r:image(1,.95)}}]};
 const b={id:'b',refs:[{wide:{r:image(3,.52)}}]};
 const match=R.evidence(image(1,.85,true),[b,a]);
 assert.equal(match.fast?.item.id,a.id);
 assert.equal(R.evidence(image(1),[a,{...a,id:'copy'}]).fast,null);
 assert.equal(R.evidence(image(1,0),[a,b]).fast,null);
 assert.equal(R.evidence(image(1),[]).fast,null);
 console.log('PASS print under changed exposure and glare, ties, dark frame and empty library');
 // Exercise the real scan loop with a controllable clock, independent camera frames,
 // and a fake decoder. No network, camera, or personal photographs required.
 let clock=50000;
 ctx.Date=class extends Date {static now(){return clock;}};
 ctx.Vision.pixels=()=>new Uint8Array(4);ctx.Vision.viewsV5=()=>[{}];
 ctx.Photometry.strong=m=>m.verified;ctx.PantryCodes.read=async()=>null;
 ctx.Vision.compareV3=()=>({score:0});
 ctx.Vision.visionDefaults={stability:2};
 el('video').videoWidth=640;
 run(ctx,`resetScan();stream={getVideoTracks:()=>[]};cameraReady=true;activeVideo=$('video');
 state.ocrEnabled=false;state.sensitivity=80;state.vision={stability:2};state.products=[
 {...makeDraft(null),id:'j1',name:'Dóza 1',type:'container',unit:'g'},
 {...makeDraft(null),id:'j2',name:'Dóza 2',type:'container',unit:'g'},
 {...makeDraft(null),id:'label',name:'Láhev',type:'container',unit:'ml',barcode:'4006381333931',qty:200}];
 recognizeFrame=()=>({match:stubMatch,box:null});acquireWake=()=>{};clearPhotoCycle=()=>{codeEvidence=null};`);
 const start=op=>run(ctx,"resetScan();beginScan('"+op+"')");
 const next=async (id,ok=true,dt=450)=>{
   clock+=dt;el('video').currentTime++;
   const item=run(ctx,'state.products['+id+']');
   ctx.stubMatch={match:ok?item:null,candidate:item,verified:ok,score:ok?.91:.71,margin:.13};
   await run(ctx,'tick()');assert.notEqual(el('detectStatus').textContent,'Snímání selhalo',el('visionDiagnostic').textContent);
 };
 await start('add');
 for(let i=0;i<5;i++)await next(0,false);
 assert.equal(el('scanReview').open,false);
 for(let i=0;i<6;i++)await next(i%2);
 assert.equal(el('scanReview').open,false);
 await next(1); await next(1);
 assert.equal(el('scanReview').open,true);assert.equal(el('reviewProduct').value,'');
 for(const op of ['add','remove','set']){
   await start(op);await next(2);assert.equal(el('scanReview').open,false);
   await next(2);assert.equal(el('scanReview').open,true);
   assert.equal(el('reviewProduct').value,'label');assert.equal(run(ctx,'review.op'),op);
   assert.equal(run(ctx,'state.products[2].qty'),200);
 }
 await start('set');ctx.PantryCodes.read=async()=>'4006381333931';
 await next(0);assert.equal(el('reviewProduct').value,'label');assert.equal(run(ctx,'review.code'),'4006381333931');
 await start('add');ctx.PantryCodes.read=async()=>'3017620422003';
 run(ctx,"openCatalogFromScan=(code,op)=>{catalogContext={code,op};disarm()}");
 await next(0);
 assert.equal(el('scanReview').open,false);
 assert.equal(run(ctx,'catalogContext.code'),'3017620422003');assert.equal(run(ctx,'catalogContext.op'),'add');
 assert.equal(run(ctx,'state.products[2].qty'),200);
 console.log('PASS stable identity required across frames, add/remove/set preview, EAN takes priority, no stock change');
 // Edit the existing bag, leave the second intact, then create a manual total.
 run(ctx,`resetScan();state=Store.blank();state.products=[{...makeDraft(null),id:'weighed',name:'Čočka',step:1000,unit:'g'}];
 Store.packChange(state,'weighed',{target:'new',capacity:1000,remaining:1000,count:2});
 openReview('remove',state.products[0]);`);
 const firstBag=run(ctx,'state.products[0].packages[0].id');
 el('reviewPackTarget').value=firstBag;
 run(ctx,'packTargetChanged()');
 el('massTaken').value='350';run(ctx,"massInput('massTaken')");
 assert.equal(el('reviewAmount').value,'650');assert.equal(el('massLeft').value,'650');
 assert.equal(run(ctx,'state.products[0].qty'),2000);
 await run(ctx,'submitReview({preventDefault(){}})');
 assert.equal(run(ctx,'state.products[0].qty'),1650);
 assert.equal(run(ctx,'state.products[0].packages[1].remaining'),1000);
 run(ctx,"resetScan();openReview('set',state.products[0]);");
 el('reviewPackTarget').value=firstBag;run(ctx,'packTargetChanged()');
 el('massUnit').value='kg';el('massLeft').value='0,45';run(ctx,"massInput('massLeft')");
 assert.equal(el('massTaken').value,'0,2');
 await run(ctx,'submitReview({preventDefault(){}})');
 assert.equal(run(ctx,'state.products[0].qty'),1450);
 assert.equal(run(ctx,'planPackages(state.products[0],3450).length'),4);
 assert.equal(run(ctx,'state.products[0].packages.length'),2);
 console.log('PASS individual bag, decimal kg, exact removal, manual count and no mutations before confirmation');
})().catch(err=>{console.error(err);process.exitCode=1});

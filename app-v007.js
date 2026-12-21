'use strict';
const $=id=>document.getElementById(id), q=(sel,root=document)=>Array.from(root.querySelectorAll(sel));const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>new Intl.NumberFormat('cs-CZ',{maximumFractionDigits:2}).format(n||0),fmt=(n,u)=>`${num(n)} ${u}`;const dateLabel=s=>s?new Date(s+'T12:00:00').toLocaleDateString('cs-CZ'):'bez data';const cloud=new CloudClient();let state=Store.blank(),page='scan',mode='add',draft=null,quantityId=null,stream=null,activeVideo=null,wake=null,tickTimer=null,tickBusy=false,selection=null,manual=false,streak=0,lastHit=null,emptyStreak=0,locked=false,toastTimer,editSeq=0,syncBusy=false,conflict=null,saveChain=Promise.resolve(),audio=null,barcodeDetector=null;let facing="user",cameraEpoch=0,cameraReady=false,scanningEAN=false,eanBusy=false,eanLast=null,eanHits=0,eanMiss=0,mirrorFront=false,mirrorBack=false,confirmBusy=false,scanGeneration=0,stationPaused=false,wakePending=false,lastFrameTime=-1,lastFrameAt=0,lastRecovery=0,modelCache=new Map(),modelKey="",ocrResult=null,ocrBusy=false,ocrLastAt=0,ocrRequest=0,ocrSuggestedId=null,quantityFromScan=false,lastEanAt=0,eanLive=null,ocrCandidate=null,ocrCandidateCount=0;
let familyEntry=new URLSearchParams(location.hash.slice(1)).has('nahled');
const familyLogin=()=>familyEntry&&!cloud.active;
const readonly=()=>familyLogin()||(cloud.active&&!cloud.writer);const view=()=>readonly()?(cloud.cached?.payload||{products:[],shopping:[],history:[]}):state;const canEdit=()=>!readonly();
function toast(msg,error=false){if($('editor').open){$('editorError').textContent=msg;show('editorError');$('editorError').classList.toggle('warn',error);return;}$('toast').textContent=msg;$('toast').className='show'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='',3500);}
function show(id,on=true){$(id).classList.toggle('hidden',!on)}
function status(msg){$('cloudStatus').textContent=msg;updateHeader();}
function updateHeader(){
  $('status').textContent=!cloud.active?'● Lokálně':!navigator.onLine?'○ Offline':
    conflict?'● Konflikt':cloudError?'○ Chyba spojení':!cloudReady?'○ Připojuji':
    !cloud.writer?'● Náhled':state.dirty?'○ Odesílám':'● Cloud';
}
let pendingSync;
function persist(dirty=false){
  if(dirty){state.dirty=true;editSeq++;updateHeader();}
  const copy=structuredClone(state);
  saveChain=saveChain.catch(()=>{}).then(()=>Store.write('state',copy)).catch(e=>{
    toast('Uložení selhalo. '+e.message,true);throw e;
  });
  if(dirty&&cloud.writer){
    clearTimeout(pendingSync);
    pendingSync=setTimeout(()=>{if(state.dirty&&!conflict)sync();},180);
  }
  return saveChain;
}
function guard(){if(!canEdit())throw Error('Toto zařízení je pouze pro čtení.');}
function go(next){if(readonly()&&['scan','library'].includes(next))next='stock';if(page==='settings'&&next!=='settings'){photoWanted=false;if(activeVideo===$('photoVideo'))stopCamera();}if(page==='scan'&&next!=='scan')stopCamera();page=next;q('.screen').forEach(x=>x.classList.toggle('hidden',x.id!==next));q('.bottom button').forEach(b=>b.classList.toggle('active',b.dataset.nav===next));render();window.scrollTo(0,0);if(next==='scan'){modelProducts(visionConfig());setScanButtons();}if(next==='settings')renderPhotoControls();if(next==='scan'&&stationOn()){lastRecovery=0;streamRetryAt=0;stationWatch();}}
function thumb(p){const photo=p.refs?.[0]?.photo;return `<div class="thumb">${safePhoto(photo)?`<img alt="" src="${esc(photo)}">`:'▣'}</div>`;}
function safePhoto(s){return typeof s==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);}
function render(){document.body.classList.toggle('family-login',familyLogin());document.body.classList.toggle('viewer',cloud.role==='viewer');document.body.classList.toggle('readonly',readonly());updateHeader();if(page==='stock')renderStock();if(page==='library')renderLibrary();if(page==='shopping')renderShopping();if(page==='history')renderHistory();if(page==='scan')renderManual();renderCloud();}
function renderManual(){$('captureBackground').textContent=state.background?'↻ Přeučit prázdné pozadí':'Naučit prázdné pozadí';const sel=$('manualProduct');const old=sel.value;sel.innerHTML='<option value="">Vyber potravinu</option>'+state.products.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');if(state.products.some(p=>p.id===old))sel.value=old;}
function renderStock(){$('stockSync').textContent=readonly()?(cloud.cached?'Data z cloudu · poslední úprava '+new Date(cloud.cached.updated_at).toLocaleString('cs-CZ')+(navigator.onLine?'':' · offline'):'Čeká na načtení rodinných zásob.'):(cloud.writer&&state.dirty?'Místní změny čekají na synchronizaci.':'');const items=view().products,filter=$('stockFilter').value,query=$('searchStock').value.trim().toLocaleLowerCase('cs');$('metrics').innerHTML=`<div class="metric"><small>Potraviny</small><strong>${items.filter(p=>p.qty>0).length}</strong></div><div class="metric warn"><small>Dochází</small><strong>${items.filter(Store.low).length}</strong></div><div class="metric warn"><small>Expirace do 7 dní</small><strong>${items.filter(Store.expiring).length}</strong></div>`;let filtered=items.filter(p=>`${p.name} ${p.category||''} ${p.location||''}`.toLocaleLowerCase('cs').includes(query)&&(filter==='all'||filter==='low'&&Store.low(p)||filter==='expiry'&&Store.expiring(p))).sort((a,b)=>a.name.localeCompare(b.name,'cs'));$('stockList').innerHTML=filtered.length?filtered.map(p=>`<article class="list-row">${thumb(p)}<div class="info"><b>${esc(p.name)}</b><small>${esc([p.category,p.location,p.expiry?`Exp. ${dateLabel(p.expiry)}`:''].filter(Boolean).join(' · '))}</small>${p.type==='container'?`<div class="bar"><div class="${Store.low(p)?'low':''}" style="width:${Math.max(0,Math.min(100,p.qty/p.capacity*100))}%"></div></div>`:''}</div><span class="qty ${Store.low(p)?'low':''}">${esc(fmt(p.qty,p.unit))}</span>${canEdit()?`<button class="secondary" data-qty="${esc(p.id)}">Upravit</button>`:''}</article>`).join(''):'<div class="empty">'+(items.length?'Žádná odpovídající položka.':readonly()?'V databázi zatím nejsou žádné zásoby.':'Zatím nemáš žádné potraviny. Přidej první v knihovně.')+'</div>';}
function renderLibrary(){const items=state.products;$('libraryList').innerHTML=items.length?items.map(p=>`<article class="list-row">${thumb(p)}<div class="info"><b>${esc(p.name)}</b><small>${(p.refs||[]).length} referencí · ${p.type==='container'?(p.calibration?.empty&&p.calibration?.full?'kalibrováno':'bez kalibrace'):'balení'}${p.barcode?' · EAN':''}</small></div><button data-edit="${esc(p.id)}" class="secondary">Upravit</button></article>`).join(''):'<div class="empty">Knihovna je prázdná. Nauč první produkt pomocí přední kamery nebo fotografií.</div>';}
function renderShopping(){const data=view();const low=data.products.filter(Store.low);const custom=data.shopping;const rows=[...low.map(p=>({auto:true,id:p.id,name:p.name,detail:`Zbývá ${fmt(p.qty,p.unit)} · minimum ${fmt(p.minimum,p.unit)}`,done:custom.some(s=>s.id==='auto:'+p.id&&s.done)})),...custom.filter(s=>!s.id.startsWith('auto:')).map(s=>({...s,detail:'Vlastní položka'}))];$('shoppingList').innerHTML=rows.length?rows.map(s=>`<article class="list-row ${s.done?'done':''}"><input type="checkbox" aria-label="Nakoupeno: ${esc(s.name)}" data-shop="${esc(s.auto?'auto:'+s.id:s.id)}" ${s.done?'checked':''} ${readonly()?'disabled':''}><div class="info"><b>${esc(s.name)}</b><small>${esc(s.detail)}</small></div>${!s.auto&&canEdit()?`<button class="danger" data-dshop="${esc(s.id)}">Smazat</button>`:''}</article>`).join(''):'<div class="empty">Nic nedochází. Nákupní seznam je prázdný.</div>';}
function renderHistory(){const names={add:'Vloženo',remove:'Odebráno',set:'Aktualizováno',undo:'Vráceno'};$('historyList').innerHTML=view().history.length?view().history.map(h=>`<article class="list-row"><div class="thumb">${h.mode==='add'?'+':h.mode==='remove'?'−':'↻'}</div><div class="info"><b>${esc(h.name)}</b><small>${names[h.mode]||'Změna'} · ${esc(new Date(h.at).toLocaleString('cs-CZ'))}${h.undone?' · vráceno':''}</small></div><span class="qty">${esc(fmt(h.before,h.unit))} → ${esc(fmt(h.after,h.unit))}</span></article>`).join(''):'<div class="empty">Historie je zatím prázdná.</div>';}
async function record(p,operation,amount,expiry){guard();const entry=Store.change(state,p.id,operation,amount,expiry);if(!Store.low(p))state.shopping=state.shopping.filter(s=>s.id!=='auto:'+p.id);await persist(true);render();if(page!=='scan')toast(`${p.name}: ${fmt(entry.after,p.unit)}`);$('jumpResult').textContent='Zobrazit uložený výsledek';beep();if(cloud.writer&&navigator.onLine&&!conflict)sync();return entry;}
function beep(){try{if(!audio)return;const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.value=740;g.gain.setValueAtTime(.12,audio.currentTime);g.gain.exponentialRampToValueAtTime(.001,audio.currentTime+.18);o.connect(g);g.connect(audio.destination);o.start();o.stop(audio.currentTime+.2);navigator.vibrate?.(60);}catch{}}
async function unlockAudio(){try{const A=window.AudioContext||window.webkitAudioContext;if(A){audio??=new A();await audio.resume();}}catch{}}
let suspended=false, streamRetryAt=0, wakeRetryAt=0, retryCount=0, playRetryAt=0;
const inForeground=()=>!suspended&&document.visibilityState==='visible';
function stationOn(){return state.stationMode!==false&&!stationPaused&&canEdit()&&page==='scan'&&!$('editor').open;}
function wantsWake(){
  return inForeground()&&canEdit()&&((state.stationMode!==false&&!stationPaused)||!!stream);
}
function releaseWake(){
  const current=wake;wake=null;
  if(current&&!current.released)current.release().catch(()=>{});
}
function renderStation(){
  $('cameraToggle').textContent=stationOn()||activeVideo===$('video')||(state.stationMode!==false&&!stationPaused&&canEdit())?'Pozastavit kameru':'Spustit kameru';
}
function stationLabel(msg){$('stationStatus').textContent=msg;}
async function acquireWake(){
  if(!wantsWake()){releaseWake();return;}
  if(wakePending||(wake&&!wake.released)||Date.now()<wakeRetryAt)return;
  if(!navigator.wakeLock?.request){
    stationLabel('Pro trvalé rozsvícení nastav na telefonu automatický zámek na Nikdy.');
    wakeRetryAt=Date.now()+60000;return;
  }
  wakePending=true;
  try{
    const lock=await navigator.wakeLock.request('screen');
    if(!wantsWake()){lock.release().catch(()=>{});return;}
    wake=lock;
    lock.addEventListener('release',()=>{
      if(wake!==lock)return;
      wake=null;
      if(wantsWake()){
        stationLabel('Obnovuji udržování displeje…');
        wakeRetryAt=Date.now()+1200;
        setTimeout(acquireWake,1250);
      }
    },{once:true});
    stationLabel('Displej zůstává rozsvícený, dokud je aplikace v popředí.');
  }catch{
    wakeRetryAt=Date.now()+30000;
    stationLabel('Telefon udržování displeje nepovolil. Nastav automatický zámek na Nikdy.');
  }finally{wakePending=false;}
}
function stationWatch(){
  if(!inForeground())return;
  if(!canEdit()){
    if(activeVideo)stopCamera();
    releaseWake();return;
  }
  renderStation();
  acquireWake();
  const lab=page==='settings'&&photoWanted&&canEdit(),video=$(lab?'photoVideo':'video'),box=$(lab?'photoBox':'cameraBox'),now=Date.now();
  if(!stationOn()&&!lab)return;
  if(!activeVideo){
    if(now>=streamRetryAt)startCamera(video,box,false,true);
    return;
  }
  if(activeVideo!==video||!cameraReady)return;
  const track=stream?.getVideoTracks()[0];
  const ended=!track||track.readyState==='ended';
  if(!ended&&!track.muted&&video.readyState>=2&&video.currentTime!==lastFrameTime){
    lastFrameTime=video.currentTime;lastFrameAt=now;
    if(now-lastRecovery>6500)retryCount=0;
  }
  if(!ended&&video.paused&&now>=playRetryAt){
    playRetryAt=now+2000;video.play()?.catch(()=>{});
  }
  if((ended||now-lastFrameAt>5000)&&now>=streamRetryAt){
    resetScan();
    retryCount=Math.min(5,retryCount+1);
    stationLabel('Obnovuji spojení s kamerou…');
    startCamera(video,box,false,true);
  }
}
function hideStation(){
  suspended=true;
  if(activeVideo)stopCamera();
  else resetScan();
  releaseWake();
}
function resumeStation(){
  if(document.visibilityState!=='visible')return;
  suspended=false;wakeRetryAt=0;streamRetryAt=0;
  stationWatch();
}
function bindStation(){
  mirrorFront=state.mirrorFront===true;
  mirrorBack=state.mirrorBack===true;
  document.addEventListener('visibilitychange',()=>document.visibilityState==='visible'?resumeStation():hideStation());
  window.addEventListener('pagehide',hideStation);
  window.addEventListener('pageshow',resumeStation);
  window.addEventListener('focus',stationWatch);
  document.addEventListener('pointerdown',()=>{
    if(!wake&&wantsWake()){wakeRetryAt=0;acquireWake();}
  },{passive:true});
  $('editor').addEventListener('close',stationWatch);
  setInterval(stationWatch,2000);
  renderStation();
}
let photoWanted=false,photoBusy=false,photoLast=0,photoPaintAt=0,photoLastStamp=-1,photoCycle=0,photoLastProfile=null,photoMisses=0,photoMatchLabel='manual',photoFrameResult=null,photoSaveTimer=null;
let hardware=null,codePending=null,codeEvidence=null,photoShownStats=null;
const autoPhoto=()=>state.autoPhoto!==false,antiGlare=()=>state.antiGlare!==false;
function visionConfig(){return {...Vision.visionDefaults,...state.vision};}
function photoOptions(){return {auto:autoPhoto(),antiGlare:antiGlare(),cycle:photoCycle,lastProfile:photoLastProfile,maxProfiles:2,budget:125};}
function clearPhotoCycle(){photoCycle=0;photoLastProfile=null;photoMisses=0;photoMatchLabel='manual';codeEvidence=null;}
function photoLabel(id){return id==='manual'?'Ruční nastavení':id==='original'?'Bez úprav':Photometry.modes.find(x=>x.id===id)?.name||'Automaticky';}
function hardwareInfo(){
 const r=hardware?.range,box=$('photoEVControls');
 box.classList.toggle('hidden',!r);
 if(!r){$('photoHardware').textContent='Fyzická expozice není přes prohlížeč dostupná. Používám softwarové úpravy obrazu.';return;}
 const sl=$('photoEV');sl.min=r.min;sl.max=r.max;sl.step=r.step||.1;sl.value=hardware.base;
 $('photoEVValue').textContent=Number(hardware.actual??hardware.base).toFixed(2)+' EV';
 $('photoHardware').textContent='Kamera zpřístupňuje kompenzaci expozice; automatika ji může měnit v povoleném rozsahu.';
}
function initHardware(track){
 let caps={},settings={};try{caps=track?.getCapabilities?.()||{};settings=track?.getSettings?.()||{};}catch{}
 const r=caps.exposureCompensation;
 const range=r&&Number.isFinite(r.min)&&Number.isFinite(r.max)&&r.max>r.min&&typeof track.applyConstraints==='function'?{min:r.min,max:r.max,step:r.step||.1}:null;
 const initial=Number.isFinite(settings.exposureCompensation)?settings.exposureCompensation:0;
 const wanted=Number(state.hardwareEV?.[facing]);
 const base=range?Math.min(range.max,Math.max(range.min,Number.isFinite(wanted)?wanted:initial)):initial;
 hardware={track,epoch:cameraEpoch,range,base,actual:initial,busy:false,last:0,index:0,restore:false,unsupported:false};
 hardwareInfo();
 const advanced={};for(const k of ['focusMode','exposureMode','whiteBalanceMode'])if(Array.isArray(caps[k])&&caps[k].includes('continuous'))advanced[k]='continuous';
 const h=hardware;
 if(Object.keys(advanced).length&&typeof track.applyConstraints==='function'){
   h.busy=true;Promise.resolve().then(()=>track.applyConstraints({advanced:[advanced]})).catch(()=>{}).finally(()=>{if(hardware===h){h.busy=false;if(h.range&&Math.abs(h.base-h.actual)>.02)setExposure(h.base);}});
 }else if(range&&Math.abs(base-initial)>.02)setExposure(base);
}
function setExposure(value){
 const h=hardware;if(!h?.range||h.unsupported||h.epoch!==cameraEpoch||h.busy)return false;
 const r=h.range,raw=Math.min(r.max,Math.max(r.min,value)),val=Math.min(r.max,Math.max(r.min,r.min+Math.round((raw-r.min)/r.step)*r.step));
 if(Math.abs(val-h.actual)<Math.max(.025,r.step/2))return false;
 h.busy=true;h.last=Date.now();
 Promise.resolve().then(()=>h.track.applyConstraints({advanced:[{exposureCompensation:val}]})).then(()=>{
  if(hardware!==h)return;
  const actual=h.track.getSettings?.().exposureCompensation;
  if(!Number.isFinite(actual)||Math.abs(actual-val)>Math.max(.08,r.step*1.1)){h.unsupported=true;$('photoHardware').textContent='Prohlížeč neprovedl změnu expozice; používám softwarové úpravy.';show('photoEVControls',false);}
  else {h.actual=actual;h.last=Date.now();$('photoEVValue').textContent=actual.toFixed(2)+' EV';}
 }).catch(()=>{if(hardware===h){h.unsupported=true;show('photoEVControls',false);$('photoHardware').textContent='Změna fyzické expozice není dostupná.';}}).finally(()=>{if(hardware===h){h.busy=false;if(h.restore){h.restore=false;setExposure(h.base);}}});
 return true;
}
function restoreExposure(){const h=hardware;if(!h?.range||h.unsupported)return;h.index=0;if(h.busy){h.restore=true;return;}setExposure(h.base);}
function bracketExposure(stats){
 const h=hardware;if(!autoPhoto()||!h?.range||h.unsupported||h.busy||Date.now()-h.last<650||photoMisses<3)return;
 const offsets=stats.p50<95?[.7,1.4,-.7,-1.4,0]:[-.7,-1.4,.7,1.4,0];
 for(let i=0;i<offsets.length;i++){const value=h.base+offsets[h.index++%offsets.length];if(setExposure(value))break;}
}
function updatePhotoStatus(stats,result){
 $('photoMetrics').textContent='Jas '+Math.round(stats.mean)+(photoShownStats?' → '+Math.round(photoShownStats.mean):'')+' / 255 · kontrast '+(stats.p90-stats.p10)+(photoShownStats?' → '+(photoShownStats.p90-photoShownStats.p10):'')+' · přesvětlení zdroje '+Math.round(stats.clipped*100)+' %';
 const m=result?.match;
 $('photoResult').textContent=m?.match?((Photometry.strong(m,state.sensitivity/100,visionConfig())?'Shoda: ':'Kandidát: ')+m.match.name+' · '+Math.round(m.score*100)+' %'):m?.candidate?'Nejbližší: '+m.candidate.name+' · '+Math.round(m.score*100)+' %':'Připraveno k testu';
 $('photoTried').textContent=result?'Profily: '+result.attempted.map(photoLabel).join(' · '):'';
}
function paintPhoto(canvas,profile,cfg){
 const c=$('photoCanvas'),ctx=c.getContext('2d',{willReadFrequently:true}),w=canvas.width,h=canvas.height;
 if(c.width!==w)c.width=w;if(c.height!==h)c.height=h;
 const raw=canvas.getContext('2d',{willReadFrequently:true}).getImageData(0,0,w,h),data=Photometry.profile(raw.data,w,h,profile,cfg);
 if(data!==raw.data)raw.data.set(data);
 photoShownStats=Photometry.analyze(raw.data,w,h);ctx.putImageData(raw,0,0);show('photoCanvas');
}
async function photoTick(){
 const video=$('photoVideo'),now=Date.now();
 if(!photoWanted||page!=='settings'||!canEdit()||activeVideo!==video||!cameraReady||video.readyState<2||!video.videoWidth||!inForeground())return;
 if(now-photoPaintAt>=110&&video.currentTime!==photoLastStamp){
  photoLastStamp=video.currentTime;photoPaintAt=now;
  try{const c=Vision.frame(video,{clientWidth:360,clientHeight:270}),mode=$('photoView').value,id=mode==='best'?photoMatchLabel:mode;paintPhoto(c,id,visionConfig());}catch(e){$('photoMessage').textContent=e.message;}
 }
 if(photoBusy||now-photoLast<500)return;
 photoLast=now;photoBusy=true;const epoch=cameraEpoch,cfg=visionConfig();
 try{
  const c=Vision.frame(video,{clientWidth:360,clientHeight:270}),raw=Vision.pixels(c),products=await modelProducts(cfg);
  if(epoch!==cameraEpoch||!photoWanted||page!=='settings')return;
  const bg=state.backgroundFacing===facing?state.backgroundPixels:null;
  const result=Photometry.match(raw,96,96,products,cfg,state.sensitivity/100,{...photoOptions(),bg});
  if(epoch!==cameraEpoch||!photoWanted||page!=='settings')return;
  photoFrameResult=result;photoMatchLabel=result.match.profile||'manual';
  photoCycle+=Math.max(1,result.attempted.length-1);
  if(Photometry.strong(result.match,state.sensitivity/100,cfg)){photoLastProfile=photoMatchLabel;photoMisses=0;restoreExposure();}else{photoMisses++;bracketExposure(result.stats);}
  updatePhotoStatus(result.stats,result);
 }catch(e){$('photoMessage').textContent='Náhled: '+e.message;}finally{photoBusy=false;}
}
function renderPhotoControls(){
 $('photoAuto').checked=autoPhoto();$('photoGlare').checked=antiGlare();
 $('photoToggle').textContent=photoWanted?'Vypnout živý náhled':'Zapnout živý náhled';
 $('photoView').value=['original','manual','best','auto','shadow','dark','local','glare','deep','contrast'].includes(state.photoView)?state.photoView:'best';
}
function startPhotoLab(){
 guard();if(page!=='settings')return;
 photoWanted=true;photoLast=0;photoPaintAt=0;photoLastStamp=-1;clearPhotoCycle();renderPhotoControls();
 if(activeVideo!==$('photoVideo'))return startCamera($('photoVideo'),$('photoBox'));
}
function savePhotoSettings(){clearTimeout(photoSaveTimer);photoSaveTimer=setTimeout(()=>persist().catch(()=>{}),220);}
function currentCode(video,live,epoch,generation,stamp,at){
 if(!state.products.some(p=>p.barcode))return null;
 if(codePending&&codePending.epoch===epoch&&codePending.generation===generation)return codePending;
 const job={epoch,generation,stamp,at,feature:live[0],done:false,code:null};codePending=job;
 job.promise=Promise.resolve(readEAN(video)).catch(()=>null).then(code=>{
  job.done=true;job.code=code;
  if(codePending===job)codePending=null;
  if(scanCurrent(epoch,generation))codeEvidence=job;
  return code;
 });
 return job;
}
function relevantCode(live,cfg,epoch,generation,now,stamp){
 const e=codeEvidence;
 if(!e||!e.done||e.epoch!==epoch||e.generation!==generation||now-e.at>1800)return null;
 if(e.stamp===stamp)return e;
 return Vision.compareV3(live[0],e.feature,cfg).score>=.88?e:null;
}
function updateVisionControls(){const c=visionConfig();for(const k of Object.keys(Vision.visionDefaults)){$(k).value=c[k];$(k+'Value').textContent=c[k];}$('sensitivity').value=state.sensitivity;$('sensitivityLabel').textContent=state.sensitivity+' %';$('stationMode').checked=state.stationMode!==false;$('ocrEnabled').checked=state.ocrEnabled===true;renderPhotoControls();}
let prepared=null;
function modelProducts(config){
  const referenceConfig=Photometry.neutral(config),key=JSON.stringify(referenceConfig);
  if(modelKey!==key){modelKey=key;modelCache.clear();prepared=null;}
  const products=state.products;
  if(prepared?.key===key&&prepared.sources.length===products.length&&
    prepared.sources.every((p,i)=>p===products[i]))return prepared.job;
  const sources=products.slice(),needed=new Set();
  for(const p of sources)for(const r of p.refs||[])if(safePhoto(r.photo))needed.add(r.photo);
  for(const photo of modelCache.keys())if(!needed.has(photo))modelCache.delete(photo);
  const items=sources.map(p=>({id:p.id,name:p.name,refs:[]}));
  const tasks=[];
  sources.forEach((p,i)=>{
    for(const ref of p.refs||[])if(needed.has(ref.photo)){
      const slot={v5:null,normalized:null,local:null};items[i].refs.push(slot);
      tasks.push(async()=>{
        if(prepared?.sources!==sources)return;
        let job=modelCache.get(ref.photo);
        if(!job){
          job=Vision.fromDataURL(ref.photo).then(c=>{const data=Vision.pixels(c);return {
            v5:Vision.viewsV5(data,referenceConfig),
            normalized:Vision.viewsV5(Photometry.profile(data,96,96,'auto',referenceConfig),referenceConfig),
            local:Vision.viewsV5(Photometry.profile(data,96,96,'local',referenceConfig),referenceConfig)
          };}).catch(()=>({v5:null,normalized:null,local:null}));
          modelCache.set(ref.photo,job);
        }
        Object.assign(slot,await job);
      });
    }
  });
  // Bound simultaneous JPEG decodes on iOS. Only the compact model is used per frame.
  const worker=async()=>{while(tasks.length)await tasks.pop()();};
  const job=Promise.resolve().then(()=>Promise.all([worker(),worker(),worker()])).then(()=>items);
  prepared={key,sources,job};
  return job;
}

function cameraLabel(){return facing==='user'?'Přední kamera':'Zadní kamera';}
function renderFacing(){for(const id of ['cameraSwitch','editorCameraSwitch','photoSwitch']){$(id).textContent='⇄ '+(facing==='user'?'Zadní kamera':'Přední kamera');$(id).setAttribute('aria-label','Přepnout na '+(facing==='user'?'zadní':'přední')+' kameru');}const flip=facing==='user'?mirrorFront:mirrorBack;for(const id of ['mirrorMain','mirrorEditor']){$(id).setAttribute('aria-pressed',String(flip));}for(const id of ['video','editorVideo','photoVideo'])$(id).classList.toggle('flipped',flip);}
function cameraMessage(video,msg,error=false){const el=$(video===$('editorVideo')?'editorCameraMessage':video===$('photoVideo')?'photoMessage':'cameraMessage');el.textContent=msg;el.classList.toggle('warn',error);}
function cameraError(e){return e.name==='NotAllowedError'?'Povol přístup ke kameře v nastavení webu Safari a zkus znovu.':e.name==='NotReadableError'?'Kameru používá jiná aplikace. Zavři ji a zkus znovu.':e.name==='NotFoundError'?'Kamera nebyla nalezena.':e.message||String(e);}
function stopEAN(){scanningEAN=false;eanLast=null;eanHits=0;show('cancelEAN',false);$('editorRoiLabel').textContent='Stejný výřez pro učení i měření';if(cameraReady&&activeVideo===$('editorVideo'))show('captureRef');}
function stopCamera(preserveArm=false){
  hardware=null;codePending=null;codeEvidence=null;show('photoCanvas',false);show('photoPlaceholder');
  if(activeVideo)cameraMessage(activeVideo,'Kamera vypnuta.');
  ++cameraEpoch;clearInterval(tickTimer);tickTimer=null;stopEAN();
  window.PantryCodes?.close();cameraReady=false;
  if(stream){stream.getTracks().forEach(t=>t.stop());stream=null;}
  if(activeVideo){activeVideo.pause();activeVideo.srcObject=null;activeVideo=null;}
  if(!wantsWake()){
    releaseWake();
    stationLabel(stationPaused?'Stanice pozastavena.':'Udržování displeje není aktivní.');
  }
  q('.camera').forEach(x=>x.classList.remove('live'));
  show('cameraPlaceholder');show('editorCameraBox',false);show('captureRef',false);
  renderStation();
  $('editorCameraToggle').textContent='Zapnout kameru';
  $('cameraBadge').textContent='KAMERA VYPNUTA';
  if(!preserveArm)resetScan();
  setScanButtons();
  $('detectDot').classList.remove('ok');
}
async function readEAN(video){return PantryCodes.read(video);}
async function scanEANTick(){if(!scanningEAN||!cameraReady||eanBusy)return;const epoch=cameraEpoch;eanBusy=true;try{const code=await readEAN($('editorVideo'));if(epoch!==cameraEpoch||!scanningEAN)return;if(!code){eanLast=null;eanHits=0;if(++eanMiss===6)cameraMessage($('editorVideo'),'EAN zatím nerozpoznán. Použij zadní kameru, dobré světlo a celý ostrý kód. Můžeš také vyfotit EAN tlačítkem v kartě.');return;}eanMiss=0;if(code===eanLast)eanHits++;else{eanLast=code;eanHits=1;}if(eanHits>=2){$('barcode').value=code;stopEAN();cameraMessage($('editorVideo'),'EAN načten: '+code+' · můžeš pokračovat focením.');$('barcode').scrollIntoView({block:'center',behavior:'smooth'});}}catch(e){if(epoch===cameraEpoch)cameraMessage($('editorVideo'),'EAN: '+e.message,true);}finally{eanBusy=false;}}
async function startCamera(video,box,ean=false,recovery=false){
  guard();if(!inForeground())return;
  const editor=video===$('editorVideo'),lab=video===$('photoVideo');
  if(lab?(page!=='settings'||!photoWanted):!editor&&page!=='scan')return;
  if(!editor&&!lab&&!recovery){stationPaused=false;retryCount=0;wakeRetryAt=0;}
  // A new scan may already be armed while Safari asks for camera permission.
  stopCamera(!editor&&!lab);
  const epoch=cameraEpoch;
  activeVideo=video;scanningEAN=ean;renderFacing();renderStation();
  if(editor){
    show('editorCameraBox');show('cancelEAN',ean);
    $('editorCameraToggle').textContent='Vypnout kameru';
    $('editorRoiLabel').textContent=ean?'Drž čárový kód vodorovně':'Stejný výřez pro učení i měření';
    box.scrollIntoView({block:'center'});
  }else{
    lastRecovery=Date.now();
    streamRetryAt=lastRecovery+Math.min(30000,2000*2**Math.min(4,retryCount));
    if(!lab)$('cameraBadge').textContent='SPOUŠTÍM KAMERU';
  }
  cameraMessage(video,'Spouštím kameru… Pokud se telefon zeptá, povol přístup.');
  try{
    if(!navigator.mediaDevices?.getUserMedia){
      const err=Error('Kamera vyžaduje HTTPS a podporovaný prohlížeč.');err.name='NotSupportedError';throw err;
    }
    video.muted=true;video.defaultMuted=true;video.playsInline=true;
    const pending=navigator.mediaDevices.getUserMedia({video:{
      facingMode:{ideal:facing},width:{ideal:1280},height:{ideal:960},frameRate:{ideal:30}
    },audio:false});
    // A previous permission request may resolve after a tab switch or timeout.
    pending.then(s=>{if(epoch!==cameraEpoch)s.getTracks().forEach(t=>t.stop());}).catch(()=>{});
    let timeout;
    try{
      const received=await Promise.race([pending,new Promise((_,reject)=>{
        timeout=setTimeout(()=>reject(Error('Kamera neodpověděla. Zkontroluj oprávnění.')),25000);
      })]);
      if(epoch!==cameraEpoch){received.getTracks().forEach(t=>t.stop());return;}
      stream=received;
    }finally{clearTimeout(timeout);}
    const track=stream.getVideoTracks()[0],actual=track?.getSettings?.().facingMode;
    if(actual==='user'||actual==='environment')facing=actual;
    renderFacing();
    const recheck=()=>{if(epoch===cameraEpoch&&inForeground())stationWatch();};
    track?.addEventListener?.('ended',()=>{
      if(epoch!==cameraEpoch)return;
      resetScan();recheck();
    },{once:true});
    track?.addEventListener?.('mute',()=>{if(epoch===cameraEpoch)setTimeout(recheck,5200);});
    track?.addEventListener?.('unmute',recheck);
    video.srcObject=stream;
    if(lab)show('photoPlaceholder',false);else if(!editor)show('cameraPlaceholder',false);
    box.classList.add('live');
    let playError=null;
    video.play()?.catch(err=>{playError=err;});
    const started=Date.now();
    while(epoch===cameraEpoch&&(!video.videoWidth||video.readyState<2||video.paused)){
      if(playError)throw playError;
      if(Date.now()-started>10000)throw Error('Kamera neposílá obraz. Zkus ji znovu zapnout.');
      await new Promise(r=>setTimeout(r,80));
    }
    if(epoch!==cameraEpoch)return;
    cameraReady=true;lastFrameTime=video.currentTime;lastFrameAt=Date.now();
    cameraMessage(video,scanningEAN?'Namiř vodorovný čárový kód do středu. Pokud je rozmazaný, použij zadní kameru.':cameraLabel()+' aktivní.');
    
    initHardware(track);
    if(editor){show('captureRef',!scanningEAN);tickTimer=setInterval(scanEANTick,190);}
    else if(lab){photoLast=0;photoLastStamp=-1;tickTimer=setInterval(photoTick,120);photoTick();renderPhotoControls();}
    else{
      $('cameraBadge').textContent=cameraLabel().toUpperCase()+' · AKTIVNÍ';
      tickTimer=setInterval(tick,70);tick();
    }
    acquireWake();unlockAudio();
  }catch(e){
    if(epoch!==cameraEpoch)return;
    if(!editor){
      if(lab&&['NotAllowedError','NotFoundError','NotSupportedError','SecurityError'].includes(e.name))photoWanted=false;
      if(!lab&&['NotAllowedError','NotFoundError','NotSupportedError','SecurityError'].includes(e.name))stationPaused=true;
      retryCount=Math.min(5,retryCount+1);
      streamRetryAt=Date.now()+Math.min(30000,1000*2**retryCount);
    }
    stopCamera();cameraMessage(video,cameraError(e),true);
    if(editor)$('editorCameraMessage').scrollIntoView({block:'center'});
    else if(lab){renderPhotoControls();$('photoMessage').textContent=cameraError(e);}
    else{
      $('cameraBadge').textContent='KAMERA NENÍ AKTIVNÍ';
      $('detectStatus').textContent=stationPaused?(e.name==='NotAllowedError'?'Povol kameru a klepni na Skenovat':cameraError(e)):'Obnovuji kameru…';
      if(stationPaused||retryCount===1)toast(cameraError(e),true);
    }
  }
}
function toggleMirror(){
  if(facing==='user')mirrorFront=!mirrorFront;else mirrorBack=!mirrorBack;
  state.mirrorFront=mirrorFront;state.mirrorBack=mirrorBack;
  renderFacing();return persist();
}
function switchCamera(video,box){
  if(confirmBusy)return;
  const wasEAN=scanningEAN;
  resetScan();
  facing=facing==='user'?'environment':'user';
  return startCamera(video,box,wasEAN);
}
function startEAN(){eanMiss=0;$('eanInfo').textContent='';if(cameraReady&&activeVideo===$('editorVideo')){scanningEAN=true;eanLast=null;eanHits=0;show('cancelEAN');show('captureRef',false);$('editorRoiLabel').textContent='Drž čárový kód vodorovně';cameraMessage($('editorVideo'),'Namiř čárový kód do středu. Pokud je rozmazaný, zkus zadní kameru.');$('editorCameraBox').scrollIntoView({block:'center'});return;}return startCamera($('editorVideo'),$('editorCameraBox'),true);}

function clearOCR(){ocrRequest++;ocrResult=null;ocrLastAt=0;ocrSuggestedId=null;ocrCandidate=null;ocrCandidateCount=0;show('ocrSuggestion',false);$('ocrDiagnostic').textContent=state.ocrEnabled!==true?'OCR vypnuto.':'OCR čeká na etiketu.';}
async function readLiveOCR(video,live,cfg,epoch,generation){if(state.ocrEnabled!==true||ocrBusy||Date.now()-ocrLastAt<1600||live.sharpness<.009)return;ocrBusy=true;ocrLastAt=Date.now();const request=++ocrRequest;$('ocrDiagnostic').textContent='OCR: čtu text etikety…';try{const capturedAt=Date.now(),capture=PantryOCR.crop(video,$('cameraBox')),cx=capture.getContext('2d',{willReadFrequently:true}),image=cx.getImageData(0,0,capture.width,capture.height);
const stats=Photometry.analyze(image.data,capture.width,capture.height),profile=autoPhoto()?(stats.p50<95?'shadow':stats.clipped>.08&&antiGlare()?'glare':'local'):'manual';
const enhanced=Photometry.profile(image.data,capture.width,capture.height,profile,cfg);if(enhanced!==image.data)image.data.set(enhanced);cx.putImageData(image,0,0);
const result=await PantryOCR.recognize(capture);if(request!==ocrRequest||epoch!==cameraEpoch||generation!==scanGeneration)return;ocrResult={...result,feature:live,at:capturedAt};$('ocrDiagnostic').textContent=PantryOCR.reliable(result)?'OCR: '+PantryOCR.acceptedText(result).replace(/\s+/g,' ').slice(0,200)+' · čitelnost '+Math.round(result.confidence)+' %':'OCR: text nebyl čitelný.';}catch(err){if(request===ocrRequest){$('ocrDiagnostic').textContent='OCR: '+err.message;ocrResult=null;ocrLastAt=Date.now()+15000;}}finally{ocrBusy=false;}}
async function readEditorOCR(file=null){if(!draft)return;if(ocrBusy){$('labelOCR').textContent='OCR právě čte text. Zkus znovu za chvíli.';return;}const opened=draft;ocrBusy=true;$('labelOCR').textContent='Čtu etiketu…';try{let canvas;if(file)canvas=await PantryOCR.fromPhoto(file);else if(cameraReady&&activeVideo===$('editorVideo'))canvas=PantryOCR.crop($('editorVideo'),$('editorCameraBox'));else if(draft.refs.length)canvas=await Vision.fromDataURL(draft.refs[draft.refs.length-1].photo);else throw Error('Nejdříve vyfoť ostrý text etikety.');const result=await PantryOCR.recognize(canvas);if(draft!==opened)return;if(!PantryOCR.reliable(result)){$('labelOCR').textContent='Text není dostatečně čitelný ('+Math.round(result.confidence)+' %). Nic se neuložilo. Vyfoť velký ostrý nápis zadní kamerou nebo jej zadej ručně.';return;}$('labelOCR').textContent='Přečteno ('+Math.round(result.confidence)+' %): '+PantryOCR.acceptedText(result).replace(/\s+/g,' ').slice(0,500);if(!$('keywords').value.trim())$('keywords').value=PantryOCR.acceptedText(result).replace(/\s+/g,' ').slice(0,500);}catch(err){if(draft===opened)$('labelOCR').textContent=err.message;}finally{ocrBusy=false;}}
let armed=null,armTimer=null,lastSample=-1,lastPassAt=0,previousLevel=null;
const operations={add:'Přidat',remove:'Odebrat',set:'Aktualizovat'};
const normalizeCode=value=>value?.length===12?'0'+value:value;
function setScanButtons(){
  for(const b of q('#mode button')){
    const chosen=b.dataset.mode===armed;
    b.disabled=confirmBusy||!canEdit();
    b.setAttribute('aria-pressed',String(chosen));
    b.classList.toggle('primary',chosen);
    b.classList.toggle('secondary',!chosen);
  }
  $('newScan').disabled=confirmBusy;
  $('cameraSwitch').disabled=confirmBusy;
  $('cameraBox').classList.toggle('armed',!!armed);
}
function disarm(){
  clearTimeout(armTimer);armed=null;scanGeneration++;clearOCR();clearPhotoCycle();restoreExposure();
  lastEanAt=0;eanLive=null;previousLevel=null;streak=0;lastHit=null;lastPassAt=0;
  setScanButtons();
}
function resetScan(){
  disarm();locked=false;manual=false;lastSample=-1;
  $('visionDiagnostic').textContent='';$('manualProduct').value='';
  selectProduct(null);$('detectStatus').textContent=cameraReady?'Skenuji…':'Připraveno';
}
function beginScan(operation=null){
  if(confirmBusy||page!=='scan'||!canEdit()||$('quantityDialog').open)return;
  resetScan();previewUntil=Date.now()+10000;transientUntil=0;
  if(operation&&Object.hasOwn(operations,operation)){
    armed=operation;
    $('toast').className='';
    // Do not approve a match or buffered frame from before the tap.
    lastSample=$('video').currentTime;
    $('detectStatus').textContent=operations[armed]+' · ukaž obal';
    armTimer=setTimeout(()=>{
      if(!armed)return;
      resetScan();toast('Čas vypršel. Zásoba se nezměnila.');
    },18000);
    unlockAudio();
  }
  setScanButtons();
  modelProducts(visionConfig());
  if(activeVideo!==$('video'))return startCamera($('video'),$('cameraBox'));
  acquireWake();
}
function selectProduct(p,match=null,estimate=null,isManual=false){
  selection=p?{id:p.id,match,estimate}:null;manual=isManual;
  $('detectStatus').textContent=p?p.name:armed?operations[armed]+' · ukaž obal':'Připraveno';
  $('scanScore').textContent=match?.barcode?'EAN':match?Math.round(match.score*100)+' %':'';
}
function receipt(p){
  const generation=scanGeneration;
  locked=true;
  $('detectStatus').textContent='✓ '+p.name;
  $('scanScore').textContent=fmt(p.qty,p.unit);
  setTimeout(()=>{
    if(locked&&scanGeneration===generation)resetScan();
  },2300);
}
function confirmOnce(p,estimate,stableLevel){
  if(!armed||confirmBusy||locked||!canEdit()||!inForeground()||page!=='scan')return;
  const op=armed;
  disarm();
  if((p.type==='pack'&&op==='set')||(p.type==='container'&&op!=='remove'&&!stableLevel)){
    quantityFromScan=true;openQuantity(p.id);
    if(estimate)$('quantityValue').value=Math.round(p.capacity*estimate.fraction*100)/100;
    return;
  }
  if(op==='remove'&&p.qty<=0){toast('Zásoba je už nulová.');return;}
  if(p.type==='pack'&&op==='remove'&&p.qty<p.step){
    quantityFromScan=true;openQuantity(p.id);$('quantityValue').value=0;return;
  }
  const amount=p.type==='container'?(op==='remove'?0:Math.round(p.capacity*estimate.fraction*100)/100):p.step;
  confirmBusy=true;locked=true;setScanButtons();
  const generation=scanGeneration;
  return record(p,p.type==='container'?'set':op,amount).then(()=>{
    if(generation===scanGeneration)receipt(p);
  }).catch(e=>{locked=false;toast(e.message,true);}).finally(()=>{confirmBusy=false;setScanButtons();});
}
function codeResult(code){
  const found=state.products.filter(p=>p.barcode&&normalizeCode(p.barcode)===normalizeCode(code));
  return found.length===1?{match:found[0],barcode:true,score:1,margin:1}:null;
}
function assistWithText(match,video,live,cfg,epoch,generation){
  if(!state.ocrEnabled||match.barcode||match.verified&&match.match&&match.score>=.87)return match;
  const id=match.candidate?.id;
  if(!id||match.score<.60){ocrCandidate=null;ocrCandidateCount=0;return match;}
  if(ocrCandidate===id)ocrCandidateCount++;
  else {ocrCandidate=id;ocrCandidateCount=1;}
  const fresh=ocrResult&&Date.now()-ocrResult.at<2800&&Vision.compareV3(live[0],ocrResult.feature,cfg).score>=.86;
  if((armed||Date.now()<previewUntil)&&!fresh&&ocrCandidateCount>=2)readLiveOCR(video,live[0],cfg,epoch,generation);
  if(!fresh||!PantryOCR.reliable(ocrResult))return match;
  const clue=PantryOCR.matchText(PantryOCR.acceptedText(ocrResult),state.products);
  if(!clue)return match;
  const row=match.ranked?.find(r=>r.item.id===clue.product.id);
  if(!row||row.score<.68||row.structure<.55||row.color<.7||(row.shape!=null&&row.shape<.7)||row.score<match.score-.08)
    return {...match,match:null,reason:'Text a obraz se neshodují'};
  return {...row,match:row.item,candidate:row.item,textVerified:true,margin:match.margin,reason:'Shoda textu a obalu'};
}
function scanCurrent(epoch,generation){
  return generation===scanGeneration&&epoch===cameraEpoch&&cameraReady&&activeVideo===$('video')&&
    page==='scan'&&inForeground()&&!$('quantityDialog').open&&!$('editor').open&&!locked&&!confirmBusy;
}
let lastTick=0,previewUntil=0,transientUntil=0;
function noMatch(message){
  lastHit=null;streak=0;previousLevel=null;
  if(armed||Date.now()>=transientUntil){
    selectProduct(null);
    if(message)$('detectStatus').textContent=message;
  }
}
async function tick(){
  const generation=scanGeneration,epoch=cameraEpoch,video=$('video'),now=Date.now();
  if(tickBusy||!scanCurrent(epoch,generation)||!video.videoWidth||video.paused||
     video.readyState<2||video.currentTime===lastSample||stream?.getVideoTracks()[0]?.muted)return;
  // Throttle idle preview. Arming or tapping Scan restores full capture cadence.
  if(!armed&&now>previewUntil&&now-lastTick<480)return;
  lastSample=video.currentTime;lastTick=now;tickBusy=true;
  try{
    if(!state.products.length){noMatch('Nejdřív přidej potravinu v Knihovně');return;}
    const canvas=Vision.frame(video,$('cameraBox')),pixels=Vision.pixels(canvas),cfg=visionConfig();
    const bg=(state.backgroundFacing||'user')===facing?state.backgroundPixels:null;
    if(bg?.length===pixels.length){
      let diff=0;
      for(let i=0;i<pixels.length;i+=4)for(let k=0;k<3;k++)diff+=Math.abs(pixels[i+k]-bg[i+k]);
      if(diff<pixels.length*.75*7){noMatch();return;}
    }
    const rawLive=Vision.viewsV5(pixels,cfg,bg);
    const codeJob=currentCode(video,rawLive,epoch,generation,lastSample,now);
    const products=await modelProducts(cfg);
    if(!scanCurrent(epoch,generation))return;
    const result=Photometry.match(pixels,96,96,products,cfg,state.sensitivity/100,{...photoOptions(),bg,live:rawLive});
    let match=result.match,live=result.live;
    photoCycle+=Math.max(1,result.attempted.length-1);
    photoMatchLabel=match.profile||'manual';
    if(Photometry.strong(match,state.sensitivity/100,cfg)){photoLastProfile=photoMatchLabel;photoMisses=0;}
    else if(armed||now<previewUntil){photoMisses++;bracketExposure(result.stats);}
    // EAN decoding runs alongside the visual pass. A pending worker may
    // delay writing, but never blocks preview or drops a good visual frame.
    if(codeJob&&!codeJob.done)await Promise.race([codeJob.promise,new Promise(resolve=>setTimeout(resolve,110))]);
    if(!scanCurrent(epoch,generation))return;
    const e=relevantCode(live,cfg,epoch,generation,Date.now(),lastSample);
    const code=e?.code;
    let codeChecked=!codeJob||!!e;
    if(code){
      const byCode=codeResult(code);
      if(!byCode){if(armed)disarm();transientUntil=0;noMatch('Neznámý EAN');return;}
      if(e.stamp===lastSample||match.match?.id===byCode.match.id)match=byCode;
      else codeChecked=false; // Never attach an old barcode to a new ambiguous frame.
    }else match=assistWithText(match,video,live,cfg,epoch,generation);

    $('visionDiagnostic').textContent=match.barcode?'Ověřeno přes EAN':match.candidate?
      match.candidate.name+' · '+Math.round(match.score*100)+' % · '+(match.reason||'Shoda'):match.reason||'';
    const p=match.match&&state.products.find(p=>p.id===match.match.id);
    if(!p){noMatch(armed&&match.candidate&&match.score>.65?'Otoč obal nebo ukaž EAN':'');return;}
    const safeImage=Photometry.strong(match,state.sensitivity/100,cfg)&&!match.textVerified;
    const hit=p.id+(match.barcode?'/code':safeImage?'/visual':match.textVerified?'/text':'/weak');
    if(lastHit===hit&&now-lastPassAt<1400)streak++;
    else {lastHit=hit;streak=1;previousLevel=null;}
    lastPassAt=now;
    let estimate=null;
    if(p.type==='container'&&p.calibration?.empty&&p.calibration?.full)
      estimate=Vision.estimate(Vision.calibrationData(canvas),p.calibration.empty.data,p.calibration.full.data);
    const stableLevel=estimate?.quality>=.72&&previousLevel?.quality>=.72&&
      Math.abs(previousLevel.fraction-estimate.fraction)<.045;
    previousLevel=estimate;
    if(!match.barcode&&streak<Math.max(2,cfg.stability))return;
    if(estimate&&armed&&armed!=='remove'&&streak<2)return;
    if(armed&&!match.barcode&&!safeImage&&!match.textVerified){
      selectProduct(null);$('detectStatus').textContent='Ukaž etiketu nebo EAN';return;
    }
    selectProduct(p,match,estimate);transientUntil=now+800;
    if(!safeImage&&!match.barcode&&!match.textVerified)$('detectStatus').textContent='Možná: '+p.name;
    if(!armed)return;
    if(!match.barcode&&!codeChecked)return;
    // OCR can suggest a product, but cannot silently change stock.
    if(match.textVerified){
      const op=armed;
      disarm();
      if(!confirm(operations[op]+' · '+p.name+'?')){resetScan();return;}
      armed=op;
    }
    await confirmOnce(p,estimate,stableLevel);
  }catch(e){
    if(scanCurrent(epoch,generation)){$('visionDiagnostic').textContent=e.message;noMatch('Snímání selhalo');}
  }finally{tickBusy=false;}
}

function makeDraft(p){return p?structuredClone(p):{id:Store.id(),name:'',category:'',type:'pack',unit:'ks',step:1,capacity:1000,minimum:0,qty:0,barcode:'',keywords:'',expiry:'',location:'Špajz',refs:[],calibration:{}};}
async function openEditor(id=null){guard();await stopCamera();const p=state.products.find(x=>x.id===id);draft=makeDraft(p);show('editorError',false);$('eanInfo').textContent='';$('labelOCR').textContent='Ukaž ostrou etiketu nebo použij referenci.';cameraMessage($('editorVideo'),cameraLabel()+' připravena ke spuštění.');draft.refs??=[];draft.calibration??={};$('editorTitle').textContent=p?'Upravit potravinu':'Naučit potravinu';for(const k of ['name','category','type','unit','step','capacity','minimum','barcode','keywords','expiry','location'])$(k).value=draft[k]??'';show('deleteProduct',!!p);renderEditor();$('editor').showModal();}
function renderEditor(){if(!draft)return;const container=$('type').value==='container';show('calibration',container);show('capacityLabel',container);show('stepLabel',!container);$('refCount').textContent=`(${draft.refs.length}/20)`;$('refs').innerHTML=draft.refs.length?draft.refs.map((r,i)=>`<div class="ref"><img src="${esc(r.photo)}" alt="Reference ${i+1}"><button type="button" data-delref="${i}" aria-label="Smazat referenci">×</button></div>`).join(''):'<small class="hint">Ještě žádné fotky</small>';for(const k of ['empty','full'])$(k+'Preview').innerHTML=draft.calibration[k]?`<img alt="Kalibrace ${k==='empty'?'0':'100'} %" src="${esc(draft.calibration[k].photo)}">`:(k==='empty'?'0 %':'100 %');}
async function addRef(canvas){if(draft.refs.length>=20){toast('Maximum je 20 referencí.',true);return;}draft.refs.push(Vision.reference(canvas));renderEditor();}
async function uploadRef(files){for(const f of files){try{await addRef(await Vision.fromFile(f));}catch(e){toast(e.message,true);}}}
function cameraFrame(){if(!cameraReady||activeVideo!==$('editorVideo'))throw Error('Nejdříve zapni kameru v okně učení.');return Vision.frame($('editorVideo'),$('editorCameraBox'));}
async function calibrate(k,canvas){draft.calibration[k]={photo:canvas.toDataURL('image/jpeg',.78),data:Vision.calibrationData(canvas)};if(draft.refs.length<20)await addRef(canvas);renderEditor();if(draft.calibration.empty&&draft.calibration.full){const e=Vision.estimate(draft.calibration.empty.data,draft.calibration.empty.data,draft.calibration.full.data);const f=Vision.estimate(draft.calibration.full.data,draft.calibration.empty.data,draft.calibration.full.data);if(!e||!f||e.fraction>.1||f.fraction<.9)toast('Kalibrace má slabý kontrast. Použij stejné pozadí a výraznější hladinu.',true);else toast('Obě kalibrační fotografie uloženy.');}}
async function closeEditor(){await stopCamera();draft=null;$('editor').close();}
function openQuantity(id){guard();const p=state.products.find(p=>p.id===id);if(!p)return;quantityId=id;$('quantityTitle').textContent=p.name;$('quantityLabel').childNodes[0].textContent=`Aktuální množství (${p.unit})`;$('quantityValue').value=p.qty;if(p.type==='container')$('quantityValue').max=p.capacity;else $('quantityValue').removeAttribute('max');$('quantityExpiry').value=p.expiry||'';$('quantityDialog').showModal();}
function renderCloud(){$('syncNow').disabled=syncBusy;show('cloudForm',!cloud.active);show('cloudActions',cloud.active);show('cloudConflict',!!conflict&&cloud.writer);if(cloud.active){$('signedIn').textContent=`${cloud.config.email} · ${cloud.role==='owner'?'Správce':'Pouze čtení'}`;$('deviceMode').value=cloud.writer?'writer':'reader';$('deviceMode').disabled=cloud.role!=='owner';}else if(cloud.config){$('cloudUrl').value=cloud.config.url;$('cloudKey').value=cloud.config.key;$('cloudEmail').value=cloud.config.email||'';}}
let syncAgain=false,cloudError=false,cloudReady=false;
const hasMedia=p=>p.refs?.length||p.calibration?.empty||p.calibration?.full;
const mediaOf=p=>({refs:p.refs||[],calibration:p.calibration||{}});
const emptyInventory=x=>!x.products.length&&!x.shopping.length&&!x.history.length;
function newMediaKey(p,prev){
  if(prev&&JSON.stringify(mediaOf(prev))===JSON.stringify(mediaOf(p))&&prev.mediaVersion)
    p.mediaVersion=prev.mediaVersion;
  else if(hasMedia(p)||prev?.mediaVersion)p.mediaVersion=Store.id();
  else delete p.mediaVersion;
}
function migrationPending(){
  let changed=false;
  for(const p of state.products)if(!p.mediaVersion&&hasMedia(p)){
    p.mediaVersion=Store.id();changed=true;
  }
  return changed;
}
function conflictNotice(row){
  conflict=row;resetScan();status('Místní i vzdálená verze jsou zachované. Vyber, kterou chceš používat.');
}
async function loadInventory(remote,force=false){
  const seq=editSeq,media=new Map(),project=cloud.project;
  // Do not publish a half-restored inventory. Read missing versions before switching.
  for(const p of remote.payload.products){
    const old=state.products.find(x=>x.id===p.id);
    if(!p.mediaVersion||(!force&&state.cloudProject===project&&old?.mediaVersion===p.mediaVersion))continue;
    const data=await cloud.media(p);
    if(data.refs.some(r=>!safePhoto(r.photo))||['empty','full'].some(k=>{
      const c=data.calibration[k];return c&&(!safePhoto(c.photo)||c.data?.length!==48*64*4);
    }))throw Error('Poškozené reference pro '+p.name);
    media.set(p.id,data);
  }
  if(!cloud.writer||project!==cloud.project)return false;
  if(seq!==editSeq||draft||confirmBusy||$('quantityDialog').open){
    if(seq!==editSeq)conflictNotice(remote);
    else status('Dokonči úpravu. Pak načtu změny z druhého telefonu.');
    return false;
  }
  resetScan();
  Store.adopt(state,remote.payload,media);
  state.cloudProject=project;state.cloudRev=remote.revision;
  await persist();modelProducts(visionConfig());return true;
}
async function sync(){
  if(!cloud.active)return;
  if(syncBusy){syncAgain=true;return;}
  if(!navigator.onLine){status('Bez internetu. Poslední data jsou dostupná lokálně.');return;}
  syncBusy=true;renderCloud();
  const project=cloud.project;
  try{
    await saveChain;
    const remote=await cloud.pull();
    cloudError=false;cloudReady=true;
    if(!cloud.active||cloud.project!==project)return;
    if(!cloud.writer){
      conflict=null;
      status('Rodinný náhled · poslední úprava '+new Date(remote.updated_at).toLocaleString('cs-CZ'));return;
    }
    const first=state.cloudProject!==project||state.cloudRev==null;
    if(first){
      if(emptyInventory(state)&&!state.dirty){
        if(!await loadInventory(remote))return;
      }else if(remote.revision===0&&emptyInventory(remote.payload)&&(!state.cloudProject||state.cloudProject===project)){
        state.cloudProject=project;state.cloudRev=remote.revision;await persist(true);
      }else{conflictNotice(remote);return;}
    }
    if(remote.revision!==state.cloudRev){
      if(state.dirty){
        // A dropped HTTP response may mask a successful transaction.
        if(!sameData(remote.payload,Store.snapshot(state))){conflictNotice(remote);return;}
        state.cloudRev=remote.revision;state.dirty=false;await persist();
      }else if(!await loadInventory(remote))return;
    }
    conflict=null;
    if(migrationPending())await persist(true);
    if(state.dirty){
      const seq=editSeq,payload=Store.snapshot(state),versions=new Map(remote.payload.products.map(p=>[p.id,p.mediaVersion]));
      const changes=state.products.filter(p=>p.mediaVersion&&versions.get(p.id)!==p.mediaVersion)
        .map(p=>({id:p.id,version:p.mediaVersion,media:mediaOf(p)}));
      if(changes.length)status('Zálohuji reference a kalibraci…');
      const sent=await cloud.push(payload,state.cloudRev,changes);
      if(!cloud.writer||project!==cloud.project)return;
      state.cloudRev=sent.revision;
      if(seq===editSeq)state.dirty=false;
      else syncAgain=true;
      await persist();
    }
    status(state.dirty?'Čekám na odeslání posledních změn.':'Synchronizováno · '+state.products.length+' karet · '+state.products.reduce((n,p)=>n+(p.refs?.length||0),0)+' referenčních fotek');
  }catch(e){
    cloudError=true;
    if(e.conflict){try{conflictNotice(await cloud.pull());}catch{status('Konflikt. Místní data jsou zachovaná.');}}
    else status('Synchronizace čeká. '+e.message);
  }finally{
    syncBusy=false;
    render();
    if(syncAgain){syncAgain=false;if(!conflict&&!cloudError)sync();}
  }
}
function sameData(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameData(a[k],b[k]));
}
async function resolveConflict(useLocal){
  if(!cloud.writer||!conflict||syncBusy)return;
  if(!confirm(useLocal?'Nahradit zásoby i reference v cloudu místní verzí?':'Převzít data včetně dostupných fotografií z cloudu a zahodit neodeslané změny?'))return;
  syncBusy=true;
  try{
    await saveChain;
    if(useLocal){
      state.cloudRev=conflict.revision;state.cloudProject=cloud.project;
      for(const p of state.products)if(p.mediaVersion||hasMedia(p))p.mediaVersion=Store.id();
      await persist(true);
    }else if(!await loadInventory(conflict,true))return;
    conflict=null;
  }finally{syncBusy=false;render();}
  await sync();
}
function on(id,event,fn){$(id).addEventListener(event,e=>{try{Promise.resolve(fn(e)).catch(err=>toast(err.message||String(err),true));}catch(err){toast(err.message||String(err),true);}});}
function bind(){document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b)return;if(b.dataset.nav)go(b.dataset.nav);if(b.dataset.edit)openEditor(b.dataset.edit).catch(e=>toast(e.message,true));if(b.dataset.qty)openQuantity(b.dataset.qty);if(b.dataset.delref!==undefined&&draft){draft.refs.splice(Number(b.dataset.delref),1);renderEditor();}if(b.dataset.dshop&&canEdit()){state.shopping=state.shopping.filter(x=>x.id!==b.dataset.dshop);persist(true).then(render).catch(()=>{});}});document.addEventListener('change',e=>{const k=e.target.dataset.shop;if(!k||readonly())return;let item=state.shopping.find(x=>x.id===k);if(!item){item={id:k,name:state.products.find(p=>p.id===k.slice(5))?.name||'',done:false};state.shopping.push(item);}item.done=e.target.checked;persist(true).then(render).catch(()=>{});});
on('photoToggle','click',()=>{if(photoWanted){photoWanted=false;if(activeVideo===$('photoVideo'))stopCamera();renderPhotoControls();return;}return startPhotoLab();});
on('photoSwitch','click',()=>{guard();photoWanted=true;facing=facing==='user'?'environment':'user';return startCamera($('photoVideo'),$('photoBox'));});
on('photoView','change',()=>{state.photoView=$('photoView').value;photoPaintAt=0;savePhotoSettings();});
on('photoAuto','change',()=>{state.autoPhoto=$('photoAuto').checked;clearPhotoCycle();if(!autoPhoto())restoreExposure();savePhotoSettings();});
on('photoGlare','change',()=>{state.antiGlare=$('photoGlare').checked;clearPhotoCycle();savePhotoSettings();});
on('photoEV','input',()=>{const h=hardware;if(!h?.range||h.unsupported)return;h.base=Number($('photoEV').value);state.hardwareEV={...state.hardwareEV,[facing]:h.base};$('photoEVValue').textContent=h.base.toFixed(2)+' EV';if(h.busy)h.restore=true;else setExposure(h.base);savePhotoSettings();});
on('cameraToggle','click',()=>{
  guard();
  if(activeVideo===$('photoVideo')){photoWanted=false;stopCamera();renderPhotoControls();return;}
  if(activeVideo===$('video')||(state.stationMode!==false&&!stationPaused)){
    stationPaused=true;stopCamera();return;
  }
  stationPaused=false;streamRetryAt=0;retryCount=0;
  go('scan');if(activeVideo!==$('video'))return startCamera($('video'),$('cameraBox'));
});
on('editorCameraToggle','click',()=>activeVideo===$('editorVideo')?stopCamera():startCamera($('editorVideo'),$('editorCameraBox')));on('cameraSwitch','click',()=>switchCamera($('video'),$('cameraBox')));on('editorCameraSwitch','click',()=>switchCamera($('editorVideo'),$('editorCameraBox')));on('mirrorMain','click',toggleMirror);on('mirrorEditor','click',toggleMirror);on('readLabel','click',()=>readEditorOCR());on('ocrPhoto','change',async e=>{const f=e.target.files[0];e.target.value='';if(f){stopCamera();await readEditorOCR(f);}});on('scanEAN','click',startEAN);on('eanFile','change',async e=>{const file=e.target.files[0];e.target.value='';if(!file||!draft)return;const opened=draft;stopCamera();$('eanInfo').textContent='Čtu kód z fotografie…';try{const code=await Vision.eanFromFile(file);if(draft!==opened)return;if(code){$('barcode').value=code;$('eanInfo').textContent='EAN načten: '+code;}else $('eanInfo').textContent='Kód nerozpoznán. Vyfoť jej znovu ostře, celý a bez odlesku nebo jej zadej ručně.';}catch(err){if(draft===opened)$('eanInfo').textContent=err.message;}});on('cancelEAN','click',()=>{stopEAN();cameraMessage($('editorVideo'),'Načítání EAN ukončeno.');});on('newScan','click',()=>beginScan());on('mode','click',e=>{const b=e.target.closest('button[data-mode]');if(b&&!b.disabled)return beginScan(b.dataset.mode);});
on('captureBackground','click',async()=>{guard();if(page!=='scan')go('scan');if(activeVideo!==$('video'))await startCamera($('video'),$('cameraBox'));const t=Date.now();while(!cameraReady&&Date.now()-t<12000)await new Promise(r=>setTimeout(r,150));if(!cameraReady)throw Error('Kamera není připravena.');resetScan();if(!confirm('Je před kamerou prázdné pozadí bez předmětu?'))return;const pixels=Vision.pixels(Vision.frame($('video'),$('cameraBox')));state.background=Vision.descriptor(pixels);state.backgroundPixels=Array.from(pixels);state.backgroundFacing=facing;modelCache.clear();prepared=null;await persist();renderManual();resetScan();toast('Prázdné pozadí naučeno.');});
on('addProduct','click',()=>openEditor());on('closeEditor','click',closeEditor);on('editor','cancel',e=>{e.preventDefault();closeEditor();});on('type','change',renderEditor);on('captureRef','click',()=>addRef(cameraFrame()));on('refUpload','change',async e=>{await uploadRef(e.target.files);e.target.value='';});for(const k of ['empty','full']){on('capture'+k[0].toUpperCase()+k.slice(1),'click',()=>calibrate(k,cameraFrame()));on(k+'Upload','change',async e=>{if(e.target.files[0])await calibrate(k,await Vision.fromFile(e.target.files[0]));e.target.value='';});}
on('productForm','submit',async e=>{e.preventDefault();guard();if(!draft)return;const prev=state.products.find(p=>p.id===draft.id);for(const k of ['name','category','type','unit','barcode','keywords','expiry','location'])draft[k]=$(k).value.trim();for(const k of ['step','capacity','minimum'])draft[k]=Number($(k).value);if(!draft.name)throw Error('Zadej název.');if(draft.barcode&&!Vision.validEAN(draft.barcode))throw Error('EAN/UPC nemá platný kontrolní součet.');if(draft.barcode&&state.products.some(p=>p.id!==draft.id&&normalizeCode(p.barcode)===normalizeCode(draft.barcode)))throw Error('Tento čárový kód je již použitý.');if(prev?.qty>0&&prev.unit!==draft.unit)throw Error('Nejdříve nastav zásobu na 0 před změnou jednotky.');if(draft.type==='container'&&draft.qty>draft.capacity)throw Error('Aktuální množství přesahuje kapacitu. Nejdříve uprav množství.');newMediaKey(draft,prev);draft.updatedAt=Store.now();if(prev)state.products[state.products.indexOf(prev)]=draft;else state.products.push(draft);await persist(true);await closeEditor();modelProducts(visionConfig());render();if(page==='scan'){renderManual();resetScan();}toast('Potravina uložena.');});on('deleteProduct','click',async()=>{guard();if(!draft||!confirm('Smazat produkt, zásobu, fotky a kalibraci? Historie zůstane.'))return;state.products=state.products.filter(p=>p.id!==draft.id);state.shopping=state.shopping.filter(s=>s.id!=='auto:'+draft.id);await persist(true);await closeEditor();selection=null;render();toast('Produkt smazán.');});on('searchStock','input',renderStock);on('stockFilter','change',renderStock);on('closeQuantity','click',()=>$('quantityDialog').close());on('quantityForm','submit',async e=>{e.preventDefault();if(confirmBusy)return;const p=state.products.find(p=>p.id===quantityId),fromScan=quantityFromScan;confirmBusy=true;try{await record(p,'set',Number($('quantityValue').value),$('quantityExpiry').value);if(fromScan){disarm();receipt(p);}quantityFromScan=false;$('quantityDialog').close();}finally{confirmBusy=false;setScanButtons();}});on('quantityDialog','close',()=>{quantityFromScan=false;});on('shoppingForm','submit',async e=>{e.preventDefault();guard();const name=$('shoppingText').value.trim();if(!name)return;state.shopping.push({id:Store.id(),name,done:false});$('shoppingText').value='';await persist(true);renderShopping();});
on('undo','click',async()=>{guard();const h=Store.undo(state);await persist(true);toast(`${h.name}: vráceno na ${fmt(h.after,h.unit)}.`);render();});on('export','click',()=>{guard();const blob=new Blob([JSON.stringify({version:1,exportedAt:Store.now(),data:state})],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='spajz-zaloha-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);});on('import','change',async e=>{guard();const f=e.target.files[0];if(!f)return;e.target.value='';let parsed=JSON.parse(await f.text()),incoming=parsed.data||parsed;if(!Store.valid(incoming))throw Error('Neplatná záloha.');for(const p of incoming.products){p.refs=Array.isArray(p.refs)?p.refs.filter(r=>safePhoto(r.photo)&&r.feature&&Array.isArray(r.feature.hist)&&r.feature.hist.length===24&&Array.isArray(r.feature.grid)&&r.feature.grid.length===100&&Array.isArray(r.feature.edges)&&r.feature.edges.length===8).slice(0,20):[];p.calibration=p.calibration||{};for(const k of ['empty','full'])if(p.calibration[k]&&(!safePhoto(p.calibration[k].photo)||p.calibration[k].data?.length!==48*64*4))delete p.calibration[k];}if(!confirm('Nahradit všechny místní zásoby a referenční fotky zálohou?'))return;for(const p of incoming.products)newMediaKey(p,null);const rev=state.cloudRev,project=state.cloudProject;state={...Store.blank(),...incoming,cloudRev:rev,cloudProject:project};await persist(true);render();toast('Záloha obnovena.');});on('sensitivity','input',async()=>{state.sensitivity=Number($('sensitivity').value);$('sensitivityLabel').textContent=state.sensitivity+' %';await persist();});for(const k of Object.keys(Vision.visionDefaults))on(k,'input',async()=>{state.vision={...visionConfig(),[k]:Number($(k).value)};$(k+'Value').textContent=state.vision[k];clearPhotoCycle();photoLast=0;photoPaintAt=0;savePhotoSettings();if(page==='settings'&&!photoWanted&&['brightness','contrast','gamma','saturation'].includes(k))startPhotoLab();});on('resetVision','click',async()=>{state.vision={...Vision.visionDefaults};state.sensitivity=80;state.autoPhoto=true;state.antiGlare=true;state.photoView='best';state.hardwareEV={};if(hardware?.range){hardware.base=0;restoreExposure();}clearPhotoCycle();photoLast=0;photoPaintAt=0;updateVisionControls();await persist();});on('ocrEnabled','change',async()=>{state.ocrEnabled=$('ocrEnabled').checked;clearOCR();await persist();});on('stationMode','change',async()=>{
  state.stationMode=$('stationMode').checked;stationPaused=false;
  streamRetryAt=0;wakeRetryAt=0;retryCount=0;
  stationWatch();await persist();
});
on('cloudForm','submit',async e=>{e.preventDefault();if(!navigator.onLine)throw Error('Přihlášení vyžaduje internet.');const btn=e.target.querySelector('button');btn.disabled=true;try{await cloud.signIn($('cloudUrl').value,$('cloudKey').value,$('cloudEmail').value,$('cloudPassword').value);$('cloudPassword').value='';if(cloud.role==='owner'){cloud.mode='writer';await cloud.persist();}await stopCamera();go('settings');await sync();if(!cloud.writer)go('stock');else if(!conflict&&!cloudError)go('scan');toast('Přihlášení úspěšné.');}catch(e){status('Přihlášení se nepodařilo: '+e.message);throw e;}finally{btn.disabled=false;}});on('deviceMode','change',async()=>{if(cloud.role!=='owner')return;if(syncBusy){renderCloud();throw Error('Počkej na dokončení synchronizace.');}cloud.mode=$('deviceMode').value;await cloud.persist();render();await sync();});on('syncNow','click',sync);on('logout','click',async()=>{if(!confirm('Odhlásit se z rodinné databáze?'))return;if(syncBusy)throw Error('Počkej na dokončení synchronizace.');if(cloud.role==='viewer')familyEntry=true;await cloud.logout();conflict=null;cloudReady=false;cloudError=false;go('settings');status(familyEntry?'Přihlas se svým účtem. Uvidíš domácí zásoby a nákupní seznam.':'Odhlášeno. Lokální data stanice zůstávají.');});on('takeRemote','click',()=>resolveConflict(false));on('publishLocal','click',()=>resolveConflict(true));on('copyLink','click',async()=>{const url=new URL(location.href);url.hash=new URLSearchParams({nahled:'1',u:cloud.config.url,k:cloud.config.key}).toString();try{await navigator.clipboard.writeText(url.href);toast('Odkaz zkopírován. Přístup stále vyžaduje vlastní účet.');}catch{prompt('Zkopíruj tento odkaz:',url.href);}});window.addEventListener('online',()=>{updateHeader();sync();});window.addEventListener('offline',()=>{updateHeader();status('Bez internetu.');});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){sync();}});setInterval(()=>{if(cloud.active&&document.visibilityState==='visible')sync();},7000);
}
(async()=>{try{state=await Store.read('state')||Store.blank();if(!state.visionV5){state.visionV5=true;state.vision={...Vision.visionDefaults,...state.vision,structureWeight:45,minStructure:62,margin:6,stability:2};state.sensitivity=80;state.ocrEnabled=true;await persist();}if(!state.visionV3){state.visionV3=true;state.vision={...Vision.visionDefaults};state.sensitivity=80;state.stationMode=state.stationMode!==false;await persist();}await cloud.load();if(!state.photoV7){state.photoV7=true;state.autoPhoto=true;state.antiGlare=true;state.photoView='best';await persist();}bind();bindStation();renderFacing();updateVisionControls();const params=new URLSearchParams(location.hash.slice(1));if(familyLogin()){
  if(params.has('u')&&params.has('k')){
    $('cloudUrl').value=params.get('u');$('cloudKey').value=params.get('k');
    history.replaceState(null,'',location.pathname+location.search+'#nahled');
  }
  go('settings');status('Přihlas se svým účtem. Uvidíš domácí zásoby a nákupní seznam.');
}else if(!cloud.active&&params.has('u')&&params.has('k')){$('cloudUrl').value=params.get('u');$('cloudKey').value=params.get('k');history.replaceState(null,'',location.pathname+location.search);go('settings');}else go(readonly()?'stock':'scan');if(cloud.active)sync();if('serviceWorker' in navigator&&window.isSecureContext){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>$('offlineStatus').textContent='Offline režim je připraven.').catch(e=>$('offlineStatus').textContent='Offline cache se nepodařila: '+e.message);}else $('offlineStatus').textContent='Pro kameru a instalaci je nutné HTTPS.';}catch(e){toast('Aplikace nemohla načíst lokální databázi: '+e.message,true);}})();

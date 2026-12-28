'use strict';
const $=id=>document.getElementById(id), q=(sel,root=document)=>Array.from(root.querySelectorAll(sel));const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=n=>new Intl.NumberFormat('cs-CZ',{maximumFractionDigits:4}).format(n||0),fmt=(n,u)=>`${num(n)} ${u}`;const dateLabel=s=>s?new Date(s+'T12:00:00').toLocaleDateString('cs-CZ'):'bez data';const cloud=new CloudClient();let state=Store.blank(),page='scan',mode='add',draft=null,quantityId=null,stream=null,activeVideo=null,wake=null,tickTimer=null,tickBusy=false,selection=null,manual=false,streak=0,lastHit=null,emptyStreak=0,locked=false,toastTimer,editSeq=0,syncBusy=false,conflict=null,saveChain=Promise.resolve(),audio=null,barcodeDetector=null;let facing="environment",cameraEpoch=0,cameraReady=false,scanningEAN=false,eanBusy=false,eanLast=null,eanHits=0,eanMiss=0,mirrorFront=false,mirrorBack=false,confirmBusy=false,scanGeneration=0,stationPaused=false,wakePending=false,lastFrameTime=-1,lastFrameAt=0,lastRecovery=0,modelCache=new Map(),modelKey="",ocrResult=null,ocrBusy=false,ocrLastAt=0,ocrRequest=0,ocrSuggestedId=null,quantityFromScan=false,lastEanAt=0,eanLive=null,ocrCandidate=null,ocrCandidateCount=0;
let familyEntry=new URLSearchParams(location.hash.slice(1)).has('nahled');
const familyLogin=()=>familyEntry&&!cloud.active;
const readonly=()=>familyLogin()||(cloud.active&&!cloud.writer);const view=()=>readonly()?(cloud.cached?{...cloud.cached.payload,products:cloud.cached.payload.products.map(p=>({...p,...cloud.cachedMedia(p)}))}:{products:[],shopping:[],history:[]}):state;const canEdit=()=>!readonly();
function toast(msg,error=false){if($('editor').open){$('editorError').textContent=msg;show('editorError');$('editorError').classList.toggle('warn',error);return;}$('toast').textContent=msg;$('toast').className='show'+(error?' error':'');clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').className='',3500);}
function show(id,on=true){$(id).classList.toggle('hidden',!on)}
function status(msg){$('cloudStatus').textContent=msg;updateHeader();}
function updateHeader(){
  $('status').textContent=!cloud.active?'● Lokálně':!navigator.onLine?'○ Offline':
    conflict?'● Konflikt':cloudError?'○ Chyba spojení':!cloudReady?'○ Připojuji':
    !cloud.writer?'● Náhled':state.dirty?'○ Odesílám':'● Cloud';
}
let pendingSync,stockBusy=false;
function persist(dirty=false){
  if(dirty){state.dirty=true;editSeq++;updateHeader();}
  saveChain=saveChain.catch(()=>{}).then(()=>Store.write('state',structuredClone(state))).catch(e=>{
    toast('Uložení selhalo. '+e.message,true);throw e;
  });
  if(dirty&&cloud.writer)saveChain.then(scheduleSync).catch(()=>{});
  return saveChain;
}
function guard(){if(!canEdit())throw Error('Toto zařízení je pouze pro čtení.');if(stockBusy)throw Error('Dokončuji uložení změny.');}
function go(next){if(stockBusy)return;if(readonly()&&next==='scan')next='stock';if(familyLogin()&&next!=='settings')next='settings';if(page==='settings'&&next!=='settings'){photoWanted=false;if(activeVideo===$('photoVideo'))stopCamera();}if(page==='scan'&&next!=='scan')stopCamera();page=next;q('.screen').forEach(x=>x.classList.toggle('hidden',x.id!==next));q('.bottom button').forEach(b=>b.classList.toggle('active',b.dataset.nav===next));render();window.scrollTo(0,0);if(next==='scan'){modelProducts(visionConfig());setScanButtons();}if(next==='settings')renderPhotoControls();if(next==='scan'&&stationOn()){lastRecovery=0;streamRetryAt=0;stationWatch();}}
function thumb(p){const photo=p.refs?.[0]?.photo;return `<div class="thumb">${safePhoto(photo)?`<img alt="" src="${esc(photo)}">`:'▣'}</div>`;}
function safePhoto(s){return typeof s==='string'&&/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(s);}
function render(){document.body.classList.toggle('family-login',familyLogin());document.body.classList.toggle('viewer',cloud.role==='viewer');document.body.classList.toggle('readonly',readonly());updateHeader();if(page==='stock')renderStock();if(page==='library')renderLibrary();if(page==='shopping')renderShopping();if(page==='history')renderHistory();if(page==='scan'){renderManual();renderReceipt();}renderCloud();}
function renderManual(){$('captureBackground').textContent=state.background?'↻ Přeučit prázdné pozadí':'Naučit prázdné pozadí';const sel=$('manualProduct');const old=sel.value;sel.innerHTML='<option value="">Vyber potravinu</option>'+state.products.map(p=>`<option value="${esc(p.id)}">${esc(p.name)}</option>`).join('');if(state.products.some(p=>p.id===old))sel.value=old;}
let editorUnit='ks';
function weightNote(){
 const unit=$('unit').value,pack=$('type').value==='pack',mass=pack&&Amounts.mass(unit);
 $('unitTitle').textContent=pack?'Obsah v jednotkách':'Jednotka';
 $('stepTitle').textContent=mass?'Hmotnost 1 ks ('+unit+')':'Obsah 1 balení ('+unit+')';
 const step=Number($('step').value),note=$('sizeNote');
 show('sizeNote',pack&&(mass||unit==='ks'));
 if(!pack)return;
 if(unit==='ks'){note.textContent='Pro kusy s hmotností vyber g nebo kg. Počet balení se eviduje automaticky.';return;}
 if(!mass)return;
 note.textContent=step>0?'1 ks = '+Amounts.equivalent(step,unit):'Zadej hmotnost plného balení.';
 const prev=state.products.find(p=>p.id===draft?.id);
 if(prev?.qty>0&&prev.unit==='ks'&&step>0)note.textContent+=' Zásoba po převodu: '+Amounts.weight(prev.qty*step,unit)+'.';
 if(Amounts.weighed(prev)&&step>0&&prev.qty>0&&Amounts.convert(step,unit,prev.unit)!==prev.step)
   note.textContent+=' Nová velikost platí pro další balení. Uložené kusy zůstanou beze změny.';
}
function initWeightEditor(p){
 editorUnit=p.unit;
 if(Amounts.weighed(p)){
  editorUnit=Amounts.preferred(p);$('unit').value=editorUnit;
  $('step').value=Amounts.convert(p.step,p.unit,editorUnit);
  if(catalogContext)$('catalogAmount').value=Amounts.convert(Number($('catalogAmount').value)||p.step,p.unit,editorUnit);
 }
 weightNote();
}
function changeEditorUnit(){
 const to=$('unit').value,from=editorUnit;
 if(Amounts.mass(from)&&Amounts.mass(to)){
  for(const id of ['step','catalogAmount','capacity','containerCurrent']){
   if(id==='capacity'&&$('type').value==='pack')continue;
   if($(id).value!=='')$(id).value=Amounts.convert(Number($(id).value),from,to);
  }
 }else{
  if(catalogContext)$('catalogAmount').value=catalogAmount(catalogContext.data,to,Number($('step').value)||1);
  if($('type').value==='pack'&&Amounts.mass(to)){
   const size=catalogContext?.data?.size;
   const val=size&&PantryCatalog.convert(size.amount,size.unit,to);
   // Do not silently interpret an old count of one as a gram.
   $('step').value=val?.amount??(to==='kg'?1:1000);
   if(catalogContext&&!val)$('catalogAmount').value=$('step').value;
  }
  if(to==='ks'&&Amounts.mass(from))$('step').value=1;
 }
 editorUnit=to;weightNote();
}
function syncSize(id){
 if(catalogContext&&($('type').value==='pack'||!state.products.some(x=>x.id===draft?.id))&&PantryCatalog.key($('barcode').value)===PantryCatalog.key(catalogContext.code))
   $(id==='step'?'catalogAmount':'step').value=$(id).value;
 weightNote();
}
function stockWeightSummary(p){
 const count=Store.packs(p).length,free=Store.untracked(p);
 if(!p.qty)return '1 ks = '+Amounts.equivalent(p.step,p.unit);
 return (count?count+' ks'+(free?' + '+Amounts.weight(free,p.unit)+' volně':''):'Bez rozlišení balení')+' · '+Amounts.equivalent(p.qty,p.unit);
}
// Manual total edits keep independent package IDs. For decreases use loose
// stock first, then open bags and finally full ones, with explicit confirmation.
function planPackages(p,target){
 if(!Amounts.weighed(p)||target===p.qty)return undefined;
 const next=structuredClone(Store.packs(p)),difference=Amounts.round(target-p.qty);
 if(difference>0){
  const count=Math.ceil(difference/p.step-1e-10);
  if(count+next.length>500)throw Error('Na kartě může být nejvýše 500 balení.');
  for(let i=0;i<count;i++){
   const remaining=Amounts.round(Math.min(p.step,difference-i*p.step));
   next.push({id:Store.id(),capacity:p.step,remaining,opened:remaining<p.step,code:p.barcode||'',createdAt:Store.now()});
  }
  return next;
 }
 let take=Amounts.round(-difference-Store.untracked(p));
 if(take<=0)return next;
 if(next.length>1&&!confirm('Odebrat '+Amounts.weight(-difference,p.unit)+' z celkové zásoby? Nejdřív se spotřebuje volné množství, potom otevřená a nakonec plná balení.'))throw Error('Změna zrušena. Můžeš upravit konkrétní balení.');
 for(const x of next.slice().sort((a,b)=>Number(b.opened)-Number(a.opened))){
  if(take<=0)break;
  const delta=Math.min(take,x.remaining);
  x.remaining=Amounts.round(x.remaining-delta);x.opened=true;
  take=Amounts.round(take-delta);
 }
 return next.filter(x=>x.remaining>0);
}
function changeStockUnit(){
 if(!quantityBase)return;
 const p=state.products.find(p=>p.id===quantityId);if(!Amounts.weighed(p))return;
 const unit=$('stockMassUnit').value,scale=Amounts.convert(1,p.unit,unit);
 for(const id of ['quantityValue','minimum']){
  const input=$(id);
  if(input.value!=='')input.value=+(Number(input.value)/quantityBase.scale*scale).toFixed(8);
 }
 quantityBase.scale=scale;
 $('quantityLabel').childNodes[0].textContent='Aktuální množství ('+unit+')';
 $('minimumLabel').childNodes[0].textContent='Minimální zásoba ('+unit+')';
}

function editFromStock(op){
 const p=state.products.find(x=>x.id===quantityId);
 if(!canEdit()||page!=='stock'||!Amounts.weighed(p))return;
 if(quantityInput('quantityValue','qty')!==quantityBase.qty||quantityInput('minimum','minimum')!==quantityBase.minimum)
  throw Error('Nejdřív ulož změny množství nebo minima.');
 $('quantityDialog').close();openReview(op,p,null,false,null,true);
}
function massInput(id){
 const p=reviewProduct();if(!Amounts.weighed(p)||review.busy)return;
 const t=packTarget(p),n=Amounts.fromField($(id).value,$('massUnit').value,p.unit,t.cap,t.old,id==='massTaken');
 $('reviewAmount').value=n===null?'':n;
 review.typing=id;refreshReview();review.typing=null;
}
function renderMass(p,t,n,input,individual){
 const on=individual&&Amounts.weighed(p)&&!review.bottle;
 show('massBox',on);
 for(const id of ['massSlider','massUnit','massTaken','massLeft'])$(id).disabled=!on||!!review.busy;
 show('measureBottle',(!on||p.levelProfile?.enabled)&&!review.fromStock);
 show('reviewPackEstimate',!review.fromStock&&!review.bottle&&!!review.frames.length);
 show('reviewCaptureBox',!!review.photo||review.bottle);
 if(!on){
  for(const b of q('#reviewPackQuick button')){
   const frac=Number(b.dataset.percent)/100;
   b.setAttribute('aria-pressed',String(individual&&input!==''&&Amounts.round(t.cap*frac)===n));
   if(t.target==='new'&&frac===0)b.disabled=true;
  }
  return;
 }
 const adding=t.target==='new',removing=review.op==='remove',unit=$('massUnit').value;
 const valid=input!==''&&Number.isFinite(n)&&n>=0&&n<=t.cap&&(!removing||n<=t.old);
 show('reviewAmountRow',false);show('massTakenRow',!adding);
 $('massTaken').disabled=adding||review.busy;
 $('massCap').textContent='1 ks = '+Amounts.weight(t.cap,p.unit);
 $('massLeftLabel').textContent=adding?'Obsah každého balení':'Zbývá';
 const max=removing?t.old:t.cap;
 if(review.typing!=='massTaken')$('massTaken').value=valid&&!adding&&n<=t.old?Amounts.toField(t.old-n,unit,p.unit,t.cap):'';
 if(review.typing!=='massLeft')$('massLeft').value=valid?Amounts.toField(n,unit,p.unit,t.cap):'';
 const percent=valid?Math.round(n/t.cap*1000)/10:0;
 $('massSlider').max=t.cap;$('massSlider').step='any';$('massSlider').value=valid?n:0;
 $('massBarLabel').textContent='Zbývá z celého balení'+(valid?' · '+num(percent)+' %':'');
 $('massStatus').textContent=valid?Amounts.equivalent(n,p.unit):'Zadej množství od 0 do '+Amounts.weight(review.typing==='massTaken'?t.old:max,p.unit)+'.';
 if(valid&&adding&&n===0)$('massStatus').textContent='Nové balení nemůže být prázdné.';
 if(valid&&!adding&&n===0)$('massStatus').textContent='Prázdné balení se po uložení odebere.';
 if(valid&&removing&&n===t.old){$('massStatus').textContent='Zadej odběr nebo posuň zbývající množství.';$('reviewSubmit').disabled=true;}
 $('massStatus').classList.toggle('warn',!valid);
 $('reviewPackPercent').textContent='';
 for(const b of q('#reviewPackQuick button')){
  const value=Amounts.round(t.cap*Number(b.dataset.percent)/100);
  b.disabled=review.busy||value>max||adding&&value===0;
  b.setAttribute('aria-pressed',String(valid&&value===n));
 }
 if(valid&&n<t.cap)$('reviewPackOpened').checked=true;
 else if(!t.x?.opened&&review.lastMass<t.cap)$('reviewPackOpened').checked=false;
 review.lastMass=valid?n:null;
 $('reviewPackOpened').disabled=review.busy||valid&&n<t.cap||!!t.x?.opened;
}
function recognitionSummary(p,r){
 if(!p)return r.jar?'Vyber obsah rozpoznané nádoby.':'Vyber výrobek z knihovny.';
 if(r.fromStock)return 'Úprava zásoby';
 if(p.id!==r.id)return 'Ruční výběr';
 if(r.code)return 'Podle EAN · '+r.code;
 const m=r.evidence;
 if(!m)return 'Ruční výběr';
 const how=m.textVerified?'Text a obal':m.source==='label'?'Etiketa':m.source==='regions'?'Části obalu':m.detailSuggested?'Detaily potisku':'Vzhled obalu';
 return how+' · shoda '+Math.round(100*m.score)+' %';
}

let pointShot=null;
function bottleEnabled(p){return (p.unit==='ks'&&isOil(p.name)&&!p.levelProfile?.ml)||(p.levelProfile?.enabled??(['ml','l'].includes(p.unit)||isOil(p.name)));}
function unitVolume(p){const d=p.catalog?.[PantryCatalog.key(p.barcode)]?.size;return p.levelProfile?.ml|| (d&&PantryCatalog.convert(d.amount,d.unit,'ml')?.amount)||0;}
function stockLabel(p){const ml=p.unit==='ks'&&p.type==='pack'&&p.levelProfile?.ml;return ml?fmt(Math.round(p.qty*ml*100)/100,'ml'):fmt(p.qty,p.unit);}
function isOil(name){return /(?:^|[^a-z])olej(?:$|[^a-z])/i.test(name||'');}
function firstFill(){
 const adding=!!catalogContext?.add&&$('catalogAdd').checked&&$('type').value==='pack'&&$('bottleMode').checked;
 show('fillPanel',adding);$('firstPct').disabled=!adding;
 if(!adding)return;
 const count=Number($('catalogCount').value),pct=Number($('firstPct').value),unit=$('unit').value;
 const ml=unit==='ks'&&$('bottleMode').checked?Number($('bottleMl').value):0;
 const cap=Number($('catalogAmount').value)*(ml||1);
 $('firstResult').textContent=unit==='ks'&&$('bottleMode').checked&&!ml?'Doplň objem lahve v ml níže.':pct>0&&pct<=100&&cap>0?'Přidáš '+count+' × '+fmt(cap*pct/100,ml?'ml':unit):'Vyber plné balení, změř hladinu nebo zadej procenta.';
}
function pointRead(){
 if(!pointShot)return;
 const line=Number($('pointLine').value)/1000;
 $('pointMark').style.top=line*100+'%';
 const fraction=BottleLevel.fraction(pointShot.m,line,draft.levelProfile);
 $('pointResult').textContent='Podle čáry přibližně '+num(fraction*100)+' %';
 return fraction;
}
function editorTools(){
 weightNote();
 firstFill();
 const jar=$('type').value==='container',enabled=jar||$('bottleMode').checked;
 if(!enabled){pointShot=null;show('pointEdit',false);}show('pointPanel',enabled);show('volumeRow',!jar&&enabled&&$('unit').value==='ks');
 $('bottleMode').disabled=jar;
 $('bottleMode').parentElement.classList.toggle('hidden',jar);
 $('pointInfo').textContent=draft?.levelProfile?.known?'Uložený bod '+num(draft.levelProfile.known*100)+' % · potvrď tlačítkem Uložit produkt.':'Kalibrační bod je volitelný.';
}
async function liveEditor(){
 if(activeVideo!==$('editorVideo')||!cameraReady)await startCamera($('editorVideo'),$('editorCameraBox'));
 if(scanningEAN)stopEAN();
 if(cameraReady){$('editorCameraBox').scrollIntoView({block:'start'});$('pointInfo').textContent='Živý náhled je zapnutý. Vyfoť aktuální stav.';}
}
async function takePoint(){
 if(!cameraReady||activeVideo!==$('editorVideo')){await liveEditor();$('pointInfo').textContent='Zkontroluj náhled a stiskni Vyfotit aktuální stav.';return;}
 const canvas=wideEditorFrame(),wide=WideVision.fromCanvas(canvas),box=WideVision.objectBox(wide,state.wideBackgroundFacing===facing?state.wideBackground:null);
 const m=BottleLevel.detect(wide,box);if(!m)return;
 pointShot={m,canvas,marked:m.found&&!m.manual};$('pointPct').value='';$('pointPhoto').src=canvas.toDataURL('image/jpeg',.8);$('pointLine').value=Math.round(m.line*1000);
 $('pointMark').style.top=$('pointLine').value/10+'%';show('pointEdit');pointRead();stopCamera();$('pointPanel').scrollIntoView({block:'start'});
}
async function acceptPoint(){
 if(!draft||!pointShot)return;
 const hasKnown=$('pointPct').value.trim()!=='',known=Number($('pointPct').value)/100,raw=SurfaceLevel.fraction(pointShot.m,Number($('pointLine').value)/1000);
 if(!pointShot.marked)throw Error('Klepni na hladinu na snímku nebo posuň čáru.');
 if(hasKnown&&!(known>0&&known<1&&raw>0&&raw<1))throw Error('Pro kalibraci zadej 1–99 % a označ čárou hladinu mezi dnem a vrškem.');
 const fraction=hasKnown?known:pointRead();
 if(hasKnown)draft.levelProfile={...draft.levelProfile,raw,known};
 if(catalogContext?.add&&$('catalogAdd').checked)$('firstPct').value=Math.round(fraction*10000)/100;
 if($('type').value==='container')$('containerCurrent').value=Math.round(fraction*Number($('capacity').value)*10000)/10000;
 if(draft.refs.length<20)await addRef(pointShot.canvas);else toast('Kalibrační bod uložen. Pro další fotku uvolni místo v referencích.');
 pointShot=null;show('pointEdit',false);editorTools();$('pointInfo').textContent='Naplnění '+num(fraction*100)+' % · '+(hasKnown?'kalibrační bod připraven':'odhad podle čáry')+'. Potvrď uložením produktu.';
}
function bottleScan(){
 const p=reviewProduct(),r=review;if(!p||!r||r.busy)return;
 const t=packTarget(p);if(!t.target||t.target==='total')return;
 r.bottle=true;r.packEstimate=null;
 const f=r.frames.at(-1),m=f&&BottleLevel.detect(f.inputs.wide,f.inputs.box,p.levelProfile);
 r.surface=m||null;$('reviewAmount').value='';
 show('surfaceControls',!!m&&!!r.photo);show('surfaceOverlay',!!m&&!!r.photo);if(m&&r.photo){
  r.line=m.line;show('surfaceControls');show('surfaceOverlay');
  for(const [id,y] of [['surfaceSlider',m.line],['surfaceTop',m.top],['surfaceBottom',m.bottom]])$(id).value=Math.round(y*1000);
  drawSurface();
  if(m.found&&!m.manual){$('reviewAmount').value=Math.round(t.cap*BottleLevel.fraction(m,r.line,p.levelProfile)*10000)/10000;}
  $('reviewPhotoInfo').textContent=$('reviewAmount').value?'Odhad podle hladiny. Zkontroluj zelenou čáru.':'Posuň zelenou čáru na hladinu nebo zvol procenta.';
 }else $('reviewPhotoInfo').textContent='Vyfoť celý obal nebo vyber zbývající procenta.';
 refreshReview();
}

function packSummary(p){
 if(p.type!=='pack')return '';if(!Store.packs(p).length)return p.qty>0?'<small>Nerozlišená zásoba</small>':Amounts.weighed(p)?'<small>'+esc('1 ks = '+Amounts.weight(p.step,p.unit))+'</small>':'';
 const packages=Store.packs(p),open=packages.filter(x=>x.opened).length;
 return (Amounts.weighed(p)?'<small>'+esc(packages.length+' ks · '+fmt(Amounts.convert(p.qty,p.unit,'kg'),'kg'))+'</small>':'')+'<details class="pack-stock"><summary>'+ 'Plná: '+(packages.length-open)+' · Rozdělaná: '+open+'</summary>'+packages.map((x,i)=>'<small>'+esc((x.opened?'Rozdělané':'Plné')+' #'+(i+1)+' · '+stockLabel({...p,qty:x.remaining})+' / '+stockLabel({...p,qty:x.capacity}))+'</small>'+(!x.opened&&x.remaining===x.capacity&&p.unit==='ks'&&Number.isInteger(x.capacity)&&x.capacity>1&&x.capacity<=100&&canEdit()?'<button type="button" class="secondary" data-split-product="'+esc(p.id)+'" data-split-pack="'+esc(x.id)+'">Rozdělit na samostatné kusy</button>':'')).join('')+(Store.untracked(p)>0?'<small>'+esc('Nerozlišená zásoba: '+fmt(Store.untracked(p),p.unit))+'</small>':'')+'</details>';
}
async function splitStockPack(productId,packId){
 guard();const p=state.products.find(x=>x.id===productId),x=p&&Store.packs(p).find(x=>x.id===packId);
 if(!x||p.unit!=='ks'||x.opened||!Number.isInteger(x.capacity)||x.capacity<2||x.capacity>100)return;
 if(!confirm('Rozdělit '+fmt(x.capacity,p.unit)+' na '+x.capacity+' samostatných plných balení po 1 ks? Celkové množství se nezmění.'))return;
 const h=await commitLocal(work=>Store.splitPack(work,productId,packId,x.capacity,x.capacity));
 announceEntry(h);toast('Balení rozdělena. Celková zásoba se nezměnila.');
}
function renderStock(){$('stockSync').textContent=readonly()?(cloud.cached?'Data z cloudu · poslední úprava '+new Date(cloud.cached.updated_at).toLocaleString('cs-CZ')+(navigator.onLine?'':' · offline'):'Čeká na načtení rodinných zásob.'):(cloud.writer&&state.dirty?'Místní změny čekají na synchronizaci.':'');const items=view().products,filter=$('stockFilter').value,query=$('searchStock').value;$('metrics').innerHTML=`<div class="metric"><small>Potraviny</small><strong>${items.filter(p=>p.qty>0).length}</strong></div><div class="metric warn"><small>Dochází</small><strong>${items.filter(Store.low).length}</strong></div><div class="metric warn"><small>Expirace do 7 dní</small><strong>${items.filter(Store.expiring).length}</strong></div>`;let filtered=Amounts.search(items.filter(p=>filter==='all'||filter==='low'&&Store.low(p)||filter==='expiry'&&Store.expiring(p)),query);$('stockList').innerHTML=filtered.length?filtered.map(p=>`<article class="list-row">${thumb(p)}<div class="info"><b>${esc(p.name)}</b><small>${esc([p.category,p.location,'Min. '+stockLabel({...p,qty:p.minimum})].filter(Boolean).join(' · '))}</small>${p.type==='container'?`<div class="bar"><div class="${Store.low(p)?'low':''}" style="width:${Math.max(0,Math.min(100,p.qty/p.capacity*100))}%"></div></div>`:''}${packSummary(p)}</div><span class="qty ${Store.low(p)?'low':''}">${esc(stockLabel(p))}</span>${canEdit()?`<button class="secondary" data-qty="${esc(p.id)}">Upravit</button>`:''}</article>`).join(''):'<div class="empty">'+(items.length?'Žádná odpovídající položka.':readonly()?'V databázi zatím nejsou žádné zásoby.':'Zatím nemáš žádné potraviny. Přidej první v knihovně.')+'</div>';}
function renderLibrary(){
 const all=view().products,items=Amounts.search(all,$('searchLibrary').value);
 $('libraryList').innerHTML=items.length?items.map(p=>`<article class="list-row">${thumb(p)}<div class="info"><b>${esc(p.name)}</b><small>${(p.refs||[]).length} referencí · ${p.type==='container'?(p.calibration?.empty&&p.calibration?.full?'kalibrováno':'bez kalibrace'):Amounts.weighed(p)?esc('1 ks = '+Amounts.equivalent(p.step,p.unit)):'balení'}${p.barcode?' · EAN':''}${p.mediaVersion&&!p.refs?.length&&!p.calibration?.empty?' · čeká na fotky':''}</small></div><button ${canEdit()?'data-edit':'data-gallery'}="${esc(p.id)}" class="secondary">${canEdit()?'Upravit':'Fotky'}</button></article>`).join(''):'<div class="empty">'+(all.length?'Žádná odpovídající položka.':'Knihovna je prázdná.')+'</div>';
}
function showGallery(id){
 const p=view().products.find(x=>x.id===id);if(!p)return;
 $('galleryTitle').textContent=p.name;
 const refs=(p.refs||[]).filter(r=>safePhoto(r.photo));
 $('galleryRefs').innerHTML=refs.map((r,i)=>`<img src="${esc(r.photo)}" alt="Reference ${i+1}">`).join('')||'<p class="hint">Žádné načtené referenční fotografie.</p>';
 $('galleryInfo').textContent=refs.length+' referenčních fotografií'+(p.type==='container'?' · '+(p.calibration?.empty&&p.calibration?.full?'Kalibrovaná nádoba':'Bez kalibrace'):'');
 if(refs.some(r=>r.source==='Open Food Facts'))$('galleryInfo').textContent+=' · Produktové obrázky: Open Food Facts (CC BY-SA).';
 $('galleryCalibration').innerHTML=['empty','half','full'].filter(k=>safePhoto(p.calibration?.[k]?.photo)).map(k=>`<figure><img src="${esc(p.calibration[k].photo)}" alt="Kalibrace"><figcaption>${({empty:'Prázdná',half:'50 %',full:'Plná'})[k]}</figcaption></figure>`).join('');
 $('gallery').showModal();
}
function renderShopping(){const data=view();const low=data.products.filter(Store.low);const custom=data.shopping;const rows=[...low.map(p=>({auto:true,id:p.id,name:p.name,detail:`Zbývá ${stockLabel(p)} · minimum ${stockLabel({...p,qty:p.minimum})}`,done:custom.some(s=>s.id==='auto:'+p.id&&s.done)})),...custom.filter(s=>!s.id.startsWith('auto:')).map(s=>({...s,detail:'Vlastní položka'}))];$('shoppingList').innerHTML=rows.length?rows.map(s=>`<article class="list-row ${s.done?'done':''}"><input type="checkbox" aria-label="Nakoupeno: ${esc(s.name)}" data-shop="${esc(s.auto?'auto:'+s.id:s.id)}" ${s.done?'checked':''} ${readonly()?'disabled':''}><div class="info"><b>${esc(s.name)}</b><small>${esc(s.detail)}</small></div>${!s.auto&&canEdit()?`<button class="danger" data-dshop="${esc(s.id)}">Smazat</button>`:''}</article>`).join(''):'<div class="empty">Nic nedochází. Nákupní seznam je prázdný.</div>';}
function renderHistory(){const names={add:'Vloženo',remove:'Odebráno',set:'Aktualizováno',undo:'Vráceno'};$('historyList').innerHTML=view().history.length?view().history.map(h=>`<article class="list-row"><div class="thumb">${h.mode==='add'?'+':h.mode==='remove'?'−':'↻'}</div><div class="info"><b>${esc(h.name)}</b><small>${names[h.mode]||'Změna'} · ${esc(new Date(h.at).toLocaleString('cs-CZ'))}${h.undone?' · vráceno':''}</small></div><span class="qty">${esc(fmt(h.before,h.unit))} → ${esc(fmt(h.after,h.unit))}</span></article>`).join(''):'<div class="empty">Historie je zatím prázdná.</div>';}
function scheduleSync(){
  if(!cloud.writer||!navigator.onLine||conflict)return;
  clearTimeout(pendingSync);pendingSync=setTimeout(()=>{if(!stockBusy&&state.dirty&&!conflict)sync();},180);
}
async function commitLocal(apply){
  guard();stockBusy=true;setScanButtons();
  const original=state,work={...state,products:state.products.map(p=>({...p})),history:state.history.map(h=>({...h})),shopping:state.shopping.map(s=>({...s}))};
  let saved=false;
  try{
    const entry=apply(work);
    ++editSeq;
    const job=saveChain.catch(()=>{}).then(async()=>{
      if(state!==original)throw Error('Data se mezitím změnila. Opakuj operaci.');
      const next={...state,products:work.products,history:work.history,shopping:work.shopping,dirty:true};
      // Publish to memory only after the IndexedDB transaction completes.
      await Store.write('state',next);
      state.products=work.products;state.history=work.history;state.shopping=work.shopping;state.dirty=true;saved=true;
    });
    saveChain=job;await job;
    return entry;
  }finally{
    stockBusy=false;setScanButtons();
    if(saved){render();scheduleSync();}
    else updateHeader();
  }
}
function undoSameUnit(work){
 const last=work.history.find(h=>!h.undone&&h.mode!=='undo');
 if(last&&work.products.find(p=>p.id===last.productId)?.unit!==last.unit)throw Error('Od této změny se změnila jednotka. Uprav množství přímo v zásobách.');
 return Store.undo(work);
}
function stockReceiptText(h){const p=state.products.find(x=>x.id===h.productId);if(p?.unit==='ks'&&h.unit==='ks'&&p.levelProfile?.ml)return stockLabel({...p,qty:h.before})+' → '+stockLabel({...p,qty:h.after});return fmt(h.before,h.unit)+' → '+fmt(h.after,h.unit);}
function renderReceipt(){
  const h=state.history[0];show('lastReceipt',!!h);
  if(!h)return;
  const delta=h.after-h.before;
  $('receiptName').textContent=h.name;
  $('receiptOperation').textContent=h.mode==='undo'?'Změna vrácena':delta>0?'Přidáno':delta<0?'Odebráno':'Aktualizováno';
  const item=state.products.find(x=>x.id===h.productId);$('receiptDelta').textContent=(delta>0?'+':'')+(item?.unit===h.unit?stockLabel({...item,qty:delta}):fmt(delta,h.unit));
  $('receiptBeforeAfter').textContent=stockReceiptText(h);
  const remote=cloud.cached?.payload?.history?.some(e=>e.id===h.id);
  $('receiptSync').textContent=(!cloud.writer?'Uloženo v telefonu':remote?'Uloženo i v cloudu':'Uloženo v telefonu · čeká na cloud')+' · '+new Date(h.at).toLocaleTimeString('cs-CZ',{hour:'2-digit',minute:'2-digit'});
  const p=state.products.find(p=>p.id===h.productId);
  $('receiptUndo').disabled=stockBusy||confirmBusy||h.mode==='undo'||!!h.undone||!p||p.unit!==h.unit||p.qty!==h.after||(p.expiry||'')!==h.expiry;
  $('receiptUndo').dataset.entry=h.id;
}
function announceEntry(entry){
  if(page!=='scan')toast(entry.name+' · '+stockReceiptText(entry));
  renderReceipt();beep();
}
async function record(p,operation,amount,minimum){
  if(!Number.isFinite(minimum)||minimum<0)throw Error('Zadej nezápornou minimální zásobu.');
  const next=operation==='add'?p.qty+amount:operation==='remove'?Math.max(0,p.qty-amount):amount;
  const packagePlan=planPackages(p,next);
  if(packagePlan===undefined&&p.type==='pack'&&next<Store.sum(p)&&!confirm('Celková změna zasahuje evidovaná balení. Zrušit jejich rozlišení a ponechat skutečný celkový stav?'))throw Error('Změna zrušena. Uprav konkrétní balení.');
  const entry=await commitLocal(work=>{
    const updated=work.products.find(x=>x.id===p.id);
    if(!updated||updated.qty!==quantityBase.qty||updated.minimum!==quantityBase.minimum||updated.unit!==quantityBase.unit||updated.updatedAt!==quantityBase.updatedAt)throw Error('Zásoby se mezitím změnily. Otevři úpravu znovu.');
    const change=Store.change(work,p.id,operation,amount,undefined,packagePlan);
    if(minimum!==updated.minimum){change.beforeMinimum=updated.minimum;change.afterMinimum=minimum;updated.minimum=minimum;}
    if(!Store.low(updated))work.shopping=work.shopping.filter(s=>s.id!=='auto:'+updated.id);
    return change;
  });
  announceEntry(entry);return entry;
}
function beep(){
 try{navigator.vibrate?.([70,35,70]);}catch{}
 try{if(!audio)return;const t=audio.currentTime;
  for(const [f,d] of [[740,0],[1040,.12]]){const o=audio.createOscillator(),g=audio.createGain();o.type='sine';o.frequency.value=f;g.gain.setValueAtTime(.14,t+d);g.gain.exponentialRampToValueAtTime(.001,t+d+.16);o.connect(g);g.connect(audio.destination);o.start(t+d);o.stop(t+d+.18);}
 }catch{}
}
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
 if($('scanReview').open){acquireWake();return;}
  if(stockBusy||!inForeground())return;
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
  facing=state.cameraFacing==='user'?'user':'environment';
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
 if(!armed&&Date.now()>previewUntil&&!state.products.some(p=>productCodes(p).length))return null;
 if(codePending&&codePending.epoch===epoch&&codePending.generation===generation)return codePending;
 const job={epoch,generation,stamp,at,feature:live[0],done:false,code:null};codePending=job;
 job.promise=Promise.resolve(readEAN(video)).catch(()=>null).then(code=>{
  job.done=true;job.code=code;
  if(codePending===job)codePending=null;
  if(scanCurrent(epoch,generation)&&code)codeEvidence=job;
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
  const items=sources.map(p=>({id:p.id,name:p.name,refs:[],wideRefs:(p.refs||[]).some(r=>r.captureMode==='wide')}));
  const tasks=[];
  sources.forEach((p,i)=>{
    for(const ref of p.refs||[])if(needed.has(ref.photo)){
      const slot={v5:null,normalized:null,local:null,wide:null};items[i].refs.push(slot);
      tasks.push(async()=>{
        if(prepared?.sources!==sources)return;
        let job=modelCache.get(ref.photo);
        if(!job){
          job=WideVision.decode(ref.photo).then(c=>{const data=Vision.pixels(c),wide=WideVision.refModel(WideVision.fromCanvas(c),referenceConfig);return {
            v5:Vision.viewsV5(data,referenceConfig),
            normalized:Vision.viewsV5(Photometry.profile(data,96,96,'auto',referenceConfig),referenceConfig),
            local:Vision.viewsV5(Photometry.profile(data,96,96,'local',referenceConfig),referenceConfig),wide
          };}).catch(()=>({v5:null,normalized:null,local:null,wide:null}));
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
async function scanEANTick(){if(!scanningEAN||!cameraReady||eanBusy)return;const epoch=cameraEpoch;eanBusy=true;try{const code=await readEAN($('editorVideo'));if(epoch!==cameraEpoch||!scanningEAN)return;if(!code){eanLast=null;eanHits=0;if(++eanMiss===6)cameraMessage($('editorVideo'),'EAN zatím nerozpoznán. Použij zadní kameru, dobré světlo a celý ostrý kód. Můžeš také vyfotit EAN tlačítkem v kartě.');return;}eanMiss=0;if(code===eanLast)eanHits++;else{eanLast=code;eanHits=1;}if(eanHits>=2){appendEAN(code);stopEAN();cameraMessage($('editorVideo'),'EAN načten: '+code+' · můžeš pokračovat focením.');$('barcode').scrollIntoView({block:'center',behavior:'smooth'});}}catch(e){if(epoch===cameraEpoch)cameraMessage($('editorVideo'),'EAN: '+e.message,true);}finally{eanBusy=false;}}
async function startCamera(video,box,ean=false,recovery=false){
  if(stockBusy)return;guard();if(!inForeground())return;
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
    $('editorRoiLabel').textContent=ean?'Ukaž celý čárový kód':'Stejný výřez pro učení i měření';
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
    cameraMessage(video,scanningEAN?'Ukaž celý čárový kód, úhel není důležitý. Pokud je rozmazaný, použij zadní kameru.':cameraLabel()+' aktivní.');
    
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
  state.cameraFacing=facing;persist().catch(()=>{});
  return startCamera(video,box,wasEAN);
}
function startEAN(){eanMiss=0;$('eanInfo').textContent='';if(cameraReady&&activeVideo===$('editorVideo')){scanningEAN=true;eanLast=null;eanHits=0;show('cancelEAN');show('captureRef',false);$('editorRoiLabel').textContent='Ukaž celý čárový kód';cameraMessage($('editorVideo'),'Namiř čárový kód do středu. Pokud je rozmazaný, zkus zadní kameru.');$('editorCameraBox').scrollIntoView({block:'center'});return;}return startCamera($('editorVideo'),$('editorCameraBox'),true);}

function clearOCR(){ocrRequest++;ocrResult=null;ocrLastAt=0;ocrSuggestedId=null;ocrCandidate=null;ocrCandidateCount=0;show('ocrSuggestion',false);$('ocrDiagnostic').textContent=state.ocrEnabled!==true?'OCR vypnuto.':'OCR čeká na etiketu.';}
function ocrWideFrame(video){
 const w=video.videoWidth,h=video.videoHeight,b=lastWideRegion?.box,r=lastWideRegion;
 if(!w||!h)throw Error('Kamera ještě nedává obraz.');
 const sx=b?b.x*w/r.w:0,sy=b?b.y*h/r.h:0,sw=b?b.w*w/r.w:w,sh=b?b.h*h/r.h:h,k=Math.min(1,850/Math.max(sw,sh)),c=document.createElement('canvas');
 c.width=Math.max(1,Math.round(sw*k));c.height=Math.max(1,Math.round(sh*k));c.getContext('2d').drawImage(video,sx,sy,sw,sh,0,0,c.width,c.height);return c;
}
async function readLiveOCR(video,live,cfg,epoch,generation){if(state.ocrEnabled!==true||ocrBusy||Date.now()-ocrLastAt<1600||live.sharpness<.009)return;ocrBusy=true;ocrLastAt=Date.now();const request=++ocrRequest;$('ocrDiagnostic').textContent='OCR: čtu text etikety…';try{const capturedAt=Date.now(),capture=ocrWideFrame(video),cx=capture.getContext('2d',{willReadFrequently:true}),image=cx.getImageData(0,0,capture.width,capture.height);
const stats=Photometry.analyze(image.data,capture.width,capture.height),profile=autoPhoto()?(stats.p50<95?'shadow':stats.clipped>.08&&antiGlare()?'glare':'local'):'manual';
const enhanced=Photometry.profile(image.data,capture.width,capture.height,profile,cfg);if(enhanced!==image.data)image.data.set(enhanced);cx.putImageData(image,0,0);
const result=await PantryOCR.recognize(capture);if(request!==ocrRequest||epoch!==cameraEpoch||generation!==scanGeneration)return;ocrResult={...result,feature:live,at:capturedAt};$('ocrDiagnostic').textContent=PantryOCR.reliable(result)?'OCR: '+PantryOCR.acceptedText(result).replace(/\s+/g,' ').slice(0,200)+' · čitelnost '+Math.round(result.confidence)+' %':'OCR: text nebyl čitelný.';}catch(err){if(request===ocrRequest){$('ocrDiagnostic').textContent='OCR: '+err.message;ocrResult=null;ocrLastAt=Date.now()+15000;}}finally{ocrBusy=false;}}
async function readEditorOCR(file=null){if(!draft)return;if(ocrBusy){$('labelOCR').textContent='OCR právě čte text. Zkus znovu za chvíli.';return;}const opened=draft;ocrBusy=true;$('labelOCR').textContent='Čtu etiketu…';try{let canvas;if(file)canvas=await PantryOCR.fromPhoto(file);else if(cameraReady&&activeVideo===$('editorVideo'))canvas=PantryOCR.crop($('editorVideo'),$('editorCameraBox'));else if(draft.refs.length)canvas=await Vision.fromDataURL(draft.refs[draft.refs.length-1].photo);else throw Error('Nejdříve vyfoť ostrý text etikety.');const result=await PantryOCR.recognize(canvas);if(draft!==opened)return;if(!PantryOCR.reliable(result)){$('labelOCR').textContent='Text není dostatečně čitelný ('+Math.round(result.confidence)+' %). Nic se neuložilo. Vyfoť velký ostrý nápis zadní kamerou nebo jej zadej ručně.';return;}$('labelOCR').textContent='Přečteno ('+Math.round(result.confidence)+' %): '+PantryOCR.acceptedText(result).replace(/\s+/g,' ').slice(0,500);if(!$('keywords').value.trim())$('keywords').value=PantryOCR.acceptedText(result).replace(/\s+/g,' ').slice(0,500);}catch(err){if(draft===opened)$('labelOCR').textContent=err.message;}finally{ocrBusy=false;}}
let armed=null,armTimer=null,lastSample=-1,lastPassAt=0,previousLevel=null;
const operations={add:'Přidat',remove:'Odebrat',set:'Aktualizovat'};
const normalizeCode=value=>value?.length===12?'0'+value:value;
let armedAt=0,review=null,weakMatch=null,editorLevel=null,editorLevelBusy=false;
function setScanButtons(){
  for(const b of q('#mode button')){
    const chosen=b.dataset.mode===armed;
    b.disabled=confirmBusy||stockBusy||!canEdit();
    b.setAttribute('aria-pressed',String(chosen));
    b.classList.toggle('primary',chosen);
    b.classList.toggle('secondary',!chosen);
  }
  $('newScan').disabled=confirmBusy||stockBusy;
  $('cameraSwitch').disabled=confirmBusy||stockBusy;
  $('scanManual').disabled=confirmBusy||stockBusy||!armed;show('scanManual',!!armed&&(Date.now()-armedAt>1000||!!weakMatch));
  renderReceipt();
  $('cameraBox').classList.toggle('armed',!!armed);
}
function disarm(){
  previewUntil=0;
  if(codePending){PantryCodes.close?.();codePending=null;}
  frozenFrames=[];frozenLatest=null;clearTimeout(armTimer);armed=null;weakMatch=null;armedAt=0;scanGeneration++;clearOCR();clearPhotoCycle();restoreExposure();
  lastEanAt=0;eanLive=null;previousLevel=null;streak=0;lastHit=null;lastPassAt=0;
  setScanButtons();
}
function resetScan(){
  review=null;if($('scanReview').open)$('scanReview').close();
  disarm();locked=false;manual=false;lastSample=-1;
  $('visionDiagnostic').textContent='';$('manualProduct').value='';
  selectProduct(null);$('detectStatus').textContent=cameraReady?'Skenuji…':'Připraveno';
}
function beginScan(operation=null){
  if(confirmBusy||stockBusy||page!=='scan'||!canEdit()||$('quantityDialog').open||$('scanReview').open)return;
  resetScan();previewUntil=Date.now()+10000;transientUntil=0;
  if(operation&&Object.hasOwn(operations,operation)){
    armed=operation;armedAt=Date.now();const g=scanGeneration;
    setTimeout(()=>{if(armed&&scanGeneration===g)setScanButtons();},1100);
    $('toast').className='';
    // Do not approve a match or buffered frame from before the tap.
    lastSample=$('video').currentTime;
    $('detectStatus').textContent=operations[armed]+' · ukaž výrobek';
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
function receipt(entry){
  if(!entry)return;
  const generation=scanGeneration;locked=true;
  $('detectStatus').textContent='✓ '+entry.name;
  $('scanScore').textContent=fmt(entry.after,entry.unit);
  renderReceipt();
  setTimeout(()=>{if(locked&&scanGeneration===generation)resetScan();},1800);
}
function confirmOnce(p,estimate,stableLevel,code=null){
 if(!armed||confirmBusy||stockBusy||locked||!canEdit()||!inForeground()||page!=='scan')return;
 return openReview(armed,p,estimate,p.type==='container',code);
}
function captureLevelInputs(video,box){
  const legacy=Vision.frame(video,box),wide=WideVision.fromCanvas(WideVision.capture(video)),bg=state.wideBackgroundFacing===facing?state.wideBackground:null;
  return {legacy,legacyData:Vision.calibrationData(legacy),wide,box:WideVision.objectBox(wide,bg)};
}
function measureProduct(p,inputs){
  if(p.type!=='container'||!p.calibration?.empty||!p.calibration?.full)return null;
  return LevelVision.measureFrame(inputs.legacyData,inputs.wide,p.calibration,inputs.box);
}
function reviewProduct(){return state.products.find(p=>p.id===$('reviewProduct').value);}
function reviewPackStep(p){return review?.code&&p.id===review.id?PantryCatalog.amountFor(p,review.code):p.step;}
function packTarget(p){const target=$('reviewPackTarget').value,x=Store.packs(p).find(x=>x.id===target),cap=x?.capacity??reviewPackStep(p),old=x?.remaining??(target==='legacy'?Number($('reviewPackPrevious').value):0);return {target,x,cap,old};}
function setupPack(p){
 show('massBox',false);review.lastMass=null;
 if(Amounts.weighed(p))$('massUnit').value=Amounts.preferred(p);
 review.bottle=false;review.packEstimate=null;review.operationId=Store.id();$('reviewPackCount').value=1;
 $('reviewPackTarget').innerHTML='';
 if(!p||p.type!=='pack'){show('reviewPack',false);for(const id of ['scanMl','exactMl','reviewPackCount'])$(id).disabled=true;return;}
 const items=Store.packs(p),options=[];
 $('scanMl').value=unitVolume(p)||'';
 if(review.op==='add'||(review.op==='set'&&p.qty===0))options.push(['new','Nové balení / více balení']);
 else{
  for(const [i,x] of items.entries())options.push([x.id,(x.opened?'Otevřené':'Plné')+' #'+(i+1)+' · '+fmt(x.remaining,p.unit)+(x.remaining===x.capacity?'':' / '+fmt(x.capacity,p.unit))]);
  if(Store.untracked(p)>0)options.push(['legacy','Balení z dosud nerozlišené zásoby']);
 }
 options.push(['total','Celková zásoba / ruční množství']);
 $('reviewPackTarget').innerHTML='<option value="">Vyber konkrétní balení</option>'+options.map(([id,label])=>'<option value="'+esc(id)+'">'+esc(label)+'</option>').join('');
 $('reviewPackTarget').value=review.op==='add'?'new':options.length===2?options[0][0]:'';
 if(options.length===1)$('reviewPackTarget').value='total';
 $('reviewPackLearn').checked=false;
 packTargetChanged();
}
function packTargetChanged(){
 const p=reviewProduct();if(!review||!p||p.type!=='pack')return;
 const t=packTarget(p);
 review.bottle=false;show('surfaceControls',false);review.packEstimate=null;review.surface=null;$('reviewPackCount').value=1;show('surfaceOverlay',false);$('reviewPackOpened').checked=!!t.x?.opened;
 $('reviewPackPrevious').value=t.target==='legacy'?Math.min(Store.untracked(p),t.cap):'';
 $('reviewAmountLabel').textContent=(t.target==='total'?(review.op==='set'?'Celková zásoba':'Množství'):t.target==='new'?'Obsah jednoho balení':'Zbývá v tomto balení')+' ('+p.unit+')';
 $('reviewAmount').value=t.target==='total'?(review.op==='set'?p.qty:review.op==='remove'?Math.min(p.qty,t.cap):t.cap):t.target==='new'?t.cap:t.target?review.op==='remove'&&!Amounts.weighed(p)?0:t.x?.remaining??Number($('reviewPackPrevious').value):'';
 $('reviewPhotoInfo').textContent='';
 refreshReview();
 if(Amounts.weighed(p))return;
 if(t.target&&t.target!=='total'&&bottleEnabled(p)&&review.op!=='remove')return bottleScan();
 if(review.op==='set'&&t.target&&t.target!=='total'&&p.packLevelSamples?.some(x=>x.capacity===t.cap&&x.code===(t.x?.code||review.code||'')))packEstimateReview();
}
function packEstimateReview(){
 const p=reviewProduct();if(!review||!p||p.type!=='pack')return;
 const t=packTarget(p);if(!t.target||t.target==='total')return;
 review.bottle=false;show('surfaceControls',false);show('surfaceOverlay',false);refreshReview();const m=PackLevel.estimate(review.frames);
 if(!m){$('reviewPhotoInfo').textContent='Obsah nelze opticky spolehlivě oddělit. Použij rychlé volby nebo zadej množství ručně.';return;}
 const frac=PackLevel.learned(p,m.fraction,t.cap,t.x?.code||review.code||'');
 review.packEstimate={raw:m.fraction,capacity:t.cap,code:t.x?.code||review.code||''};
 $('reviewAmount').value=Math.round(t.cap*frac*10000)/10000;
 $('reviewPhotoInfo').textContent='Hrubý odhad z viditelné hranice: '+Math.round(frac*100)+' %. Ověř a případně oprav.';
 if(review.photo){review.surface=m;review.line=m.line;show('surfaceOverlay');drawSurface();}
 refreshReview();
}
function setPackFraction(f){
 const p=reviewProduct();if(!review||!p||p.type!=='pack')return;
 const t=packTarget(p);if(!t.target||t.target==='total')return;
 $('reviewAmount').value=Math.round(t.cap*f*10000)/10000;
 if(review.bottle&&review.surface){const m=review.surface,profile=p.levelProfile;let lo=m.top,hi=m.bottom;for(let i=0;i<14;i++){const y=(lo+hi)/2;if(BottleLevel.fraction(m,y,profile)>f)lo=y;else hi=y;}review.line=(lo+hi)/2;$('surfaceSlider').value=review.line*1000;drawSurface();}
 refreshReview();
}
function packReviewState(p,n,input){
 const t=packTarget(p),selected=!!t.target,individual=selected&&t.target!=='total',count=t.target==='new'?Number($('reviewPackCount').value):1,prev=t.target==='legacy'?Number($('reviewPackPrevious').value):t.old;
 show('reviewShowLive',individual&&review.bottle);show('reviewAmountRow',!(individual&&review.bottle&&p.unit==='ks'));
 show('reviewCapture',individual&&review.bottle);show('scanVolumeRow',individual&&review.bottle&&p.unit==='ks');
 $('scanMl').disabled=!individual||!review.bottle||p.unit!=='ks'||!!review.busy;
 $('reviewCapture').disabled=!!review.busy;
 const ml=Number($('scanMl').value);
 $('volumeEstimate').textContent=review.bottle&&input!==''&&p.unit==='ks'&&ml>0?'Zbývá přibližně '+fmt(Math.round(n*ml*100)/100,'ml'):'';
 show('exactMlRow',review.bottle&&individual&&p.unit==='ks'&&ml>0);
 $('exactMl').disabled=!review.bottle||!individual||p.unit!=='ks'||!(ml>0)||!!review.busy;
 if(document.activeElement!==$('exactMl'))$('exactMl').value=input!==''&&ml>0?Math.round(n*ml*100)/100:'';
 if(review.bottle&&individual&&p.unit==='ks'&&ml>0)$('reviewAmountLabel').textContent='Zbývající část v kusech';
 show('reviewPack',true);show('reviewPackCountRow',t.target==='new');$('reviewPackCount').disabled=!!review.busy||t.target!=='new';show('reviewPackLegacy',t.target==='legacy');show('reviewPackActions',individual);show('reviewPackLearnRow',!!review.photo);
 $('reviewPackTarget').disabled=!!review.busy;$('reviewPackPrevious').disabled=!!review.busy;
 $('reviewPackLearn').disabled=!!review.busy;$('reviewPackOpened').disabled=!!review.busy;$('reviewPackEstimate').disabled=!!review.busy||!review.frames.length;
 for(const b of q('#reviewPackQuick button'))b.disabled=!!review.busy;
 if(individual)$('reviewAmount').max=t.cap;
 if(individual&&input!==''&&Number.isFinite(n))$('reviewPackPercent').textContent=Math.round(n/t.cap*100)+' % · '+fmt(t.cap,p.unit)+' plné balení';
 else $('reviewPackPercent').textContent='';
 if(individual){
  const after=Amounts.round(p.qty+n*count-prev);
  const valid=(!review.bottle||p.unit!=='ks'||ml>0)&&Number.isInteger(count)&&count>=1&&count<=100&&(t.target!=='new'||Store.packs(p).length+count<=500)&&Number.isFinite(n)&&n>=0&&n<=t.cap&&input!==''&&(t.target!=='new'||n>0)&&(t.target!=='legacy'||prev>0&&prev<=t.cap&&prev<=Store.untracked(p))&&(review.op!=='remove'||n<=prev);
  $('reviewSubmit').disabled=!!review.busy||!valid;$('reviewDetail').textContent='Celkem: '+fmt(p.qty,p.unit)+' → '+(valid?fmt(after,p.unit):'?');
   if(review.bottle&&p.unit==='ks'&&ml>0){
    $('reviewPackPercent').textContent=input===''?'':num(n/t.cap*100)+' % z '+fmt(t.cap*ml,'ml');
    $('reviewDetail').textContent='Celkem '+fmt(p.qty*ml,'ml')+' → '+(valid?fmt(after*ml,'ml'):'?');
  }
 }else if(!selected)$('reviewSubmit').disabled=true;
 renderMass(p,t,n,input,individual);
 if(individual&&t.target==='new'&&review.bottle&&input==='')$('reviewDetail').textContent='Plné balení? Zvol 100 %. Jinak zadej zbytek nebo změř hladinu.';
}
function learnPack(item,prior,r){
 if(!$('reviewPackLearn').checked||!r.photo)return;
 const refs=[...(item.refs||[])];if(refs.some(x=>x.photo===r.photo.photo))return;
 if(refs.length>=20){const k=refs.findIndex(x=>x.scanObservation);if(k<0)return;refs.splice(k,1);}
 refs.push({...r.photo,scanObservation:true});item.refs=refs;newMediaKey(item,prior);
}
function refreshReview(){
 if(!review)return;const p=reviewProduct(),container=p?.type==='container',input=$('reviewAmount').value.trim(),n=Number(input);
 show('reviewAmountRow');show('reviewShowLive',!!container||!!review.bottle);
 show('containerReview',!!p);show('reviewPack',!!p&&p.type==='pack');show('reviewCapture',!!container);show('reviewZero',!!container);show('reviewContainerHint',!!container);
 $('reviewSubmit').textContent='Uložit';
 $('reviewSubmit').disabled=!!review.busy||!p||input===''||!Number.isFinite(n)||n<0||!!container&&n>p.capacity||!container&&review.op==='remove'&&n>p.qty;
 $('reviewCapture').disabled=!!review.busy||!container;
 $('reviewProduct').disabled=!!review.busy||review.fromStock;$('reviewAmount').disabled=!!review.busy;
 if(container)show('reviewCaptureBox');
 if(container)$('reviewAmount').max=p.capacity;else $('reviewAmount').removeAttribute('max');
 const after=!p?0:container||review.op==='set'?n:review.op==='add'?p.qty+n:Math.max(0,p.qty-n);
 $('reviewDetail').textContent=!p?'Vyber obsah nádoby nebo správný výrobek.':fmt(p.qty,p.unit)+' → '+(input!==''&&Number.isFinite(n)?fmt(after,p.unit):'?')+(container?' · kapacita '+fmt(p.capacity,p.unit):'');
 if(p?.type==='pack')packReviewState(p,n,input);
}
function surfaceReview(){
 const r=review,p=reviewProduct(),f=r?.frames?.[r.frames.length-1];
 if(!p||p.type!=='container'||!f?.inputs?.wide){show('surfaceControls',false);show('surfaceOverlay',false);return;}
 let m=SurfaceLevel.detect(f.inputs.wide,f.inputs.box);if(!m?.found||m.manual||p.levelProfile?.known||PantryRecognition.labelled(p)){const alt=BottleLevel.detect(f.inputs.wide,f.inputs.box,p.levelProfile);if(alt?.found&&(!alt.manual||!m?.found))m={...alt,quality:Math.min(1,alt.quality*5)};}if(!m){show('surfaceControls',false);show('surfaceOverlay',false);return;}
 r.surface=m;r.line=m.line;r.rawFraction=BottleLevel.fraction(m,m.line,p.levelProfile);r.corrected=false;
 show('surfaceControls');show('surfaceOverlay');$('surfaceSlider').value=Math.round(m.line*1000);$('surfaceTop').value=Math.round(m.top*1000);$('surfaceBottom').value=Math.round(m.bottom*1000);
 drawSurface();
 if(!$('reviewAmount').value&&m.found&&!m.manual&&m.quality>.31){
  $('reviewAmount').value=Math.round(p.capacity*SurfaceLevel.learned(p,r.rawFraction)*10000)/10000;$('reviewPhotoInfo').textContent='Odhad podle hranice hladiny. Zkontroluj čáru a množství.';
 }else if(!$('reviewAmount').value){$('reviewPhotoInfo').textContent='Posuň horní a dolní hranici nádoby a čáru hladiny. Množství se dopočítá.';}
}
function drawSurface(){
 const r=review,m=r?.surface;if(!m)return;
 const svg=$('surfaceOverlay');svg.setAttribute('viewBox','0 0 1000 1000');
 for(const [id,y] of [['surfaceLine',r.line],['surfaceUpper',m.top],['surfaceLower',m.bottom]]){const el=$(id);el.setAttribute('x1',m.left*1000);el.setAttribute('x2',m.right*1000);el.setAttribute('y1',y*1000);el.setAttribute('y2',y*1000);}
}
function adjustSurface(){
 const r=review,p=reviewProduct();if(!r?.surface||!p||(!r.bottle&&p.type!=='container')||r.busy)return;
 const m=r.surface;m.top=Number($('surfaceTop').value)/1000;m.bottom=Math.max(m.top+.05,Number($('surfaceBottom').value)/1000);r.line=Math.max(m.top,Math.min(m.bottom,Number($('surfaceSlider').value)/1000));
 r.corrected=true;const fraction=BottleLevel.fraction(m,r.line,p.levelProfile);r.correctedFraction=fraction;$('reviewAmount').value=Math.round((r.bottle?packTarget(p).cap:p.capacity)*fraction*10000)/10000;$('reviewPhotoInfo').textContent='Ručně opravená hladina: '+Math.round(fraction*100)+' %. Ověř množství.';drawSurface();refreshReview();
}
function updateReview(){
 if(!review)return;const p=reviewProduct();
 $('reviewName').textContent=p?.name||'Vyber výrobek';
 $('reviewReason').textContent=recognitionSummary(p,review);
 if(p?.id!==review.id)review.code=null;
 review.estimate=null;review.surface=null;review.corrected=false;review.selected=p?.id||null;show('surfaceControls',false);show('surfaceOverlay',false);
 $('reviewAmount').value='';
 if(review.photo){$('reviewPhoto').src=review.photo.photo;show('reviewPhoto');}else{$('reviewPhoto').removeAttribute('src');show('reviewPhoto',false);}
 $('reviewAmountLabel').textContent=(p?.type==='container'?'Aktuální obsah':review.op==='set'?'Aktuální zásoba':'Množství')+(p?' ('+p.unit+')':'');
 $('reviewPhotoInfo').textContent='';
 if(p?.type==='container'){
  const samples=review.frames.map(f=>measureProduct(p,f.inputs)).filter(Boolean),m=LevelVision.aggregate(samples)||samples[0],good=m&&m.quality>=.60&&(samples.length===1||m.stable);
  if(good){review.estimate=m;$('reviewAmount').value=Math.round(p.capacity*m.fraction*100)/100;$('reviewPhotoInfo').textContent='Odhad z původního skenu: '+Math.round(m.fraction*100)+' %. Ověř množství.';}
  else $('reviewPhotoInfo').textContent=review.photo?'Původní snímek zachován. Hladinu nelze spolehlivě změřit; zadej množství nebo skenuj znovu.':'Zadej množství nebo zachyť nádobu.';
 surfaceReview();
 }
 setupPack(p);refreshReview();
}
function openReview(op,candidate=null,estimate=null,containerHint=false,code=null,fromStock=false){
 if(!op||!canEdit()||stockBusy||confirmBusy||page!==(fromStock?'stock':'scan')||$('scanReview').open||$('quantityDialog').open)return;
 const frames=fromStock?[]:(containerHint&&frozenFrames.length?frozenFrames:frozenLatest?[frozenLatest]:[]).filter(f=>f.generation===scanGeneration&&f.epoch===cameraEpoch&&Date.now()-f.at<3500);
 const last=frames[frames.length-1];let photo=null;try{if(last)photo={...Vision.reference(last.canvas),captureMode:'wide',scanObservation:true};}catch{}
 const evidence=!fromStock&&selection?.id===candidate?.id?selection?.match:null;
 disarm();locked=false;review={op,code,evidence,fromStock,id:candidate?.id||null,epoch:cameraEpoch,at:Date.now(),photo,frames,selected:null,busy:false};
 // The storage/measurement type does not determine whether the label identifies the contents.
 const container=(containerHint||candidate?.type==='container')&&!code&&(!candidate||!PantryRecognition.labelled(candidate));
 $('reviewTitle').textContent=container?'Co je v nádobě?':operations[op]+' · potvrď výrobek';
 const options=items=>items.slice().sort((a,b)=>a.name.localeCompare(b.name,'cs')).map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
 const containers=state.products.filter(p=>p.type==='container'),packs=state.products.filter(p=>p.type!=='container');
 $('reviewProduct').innerHTML='<option value="">'+(container?'Vyber obsah nádoby':'Vyber výrobek')+'</option>'+
 (containers.length?'<optgroup label="Nádoby">'+options(containers)+'</optgroup>':'')+(packs.length?'<optgroup label="Balení">'+options(packs)+'</optgroup>':'');
 // Never preselect flour or sugar based on the appearance of an unlabeled jar.
 $('reviewSearch').value='';$('reviewProduct').value=container?'':candidate?.id||'';
 review.jar=container;
 $('reviewChoice').open=!$('reviewProduct').value;
 $('reviewChoice').classList.toggle('readonly',fromStock);
 show('reviewFind',!fromStock);
 $('reviewTitle').textContent=fromStock?(op==='add'?'Přidat balení':'Upravit balení'):$('reviewTitle').textContent;
  updateReview();$('scanReview').showModal();q('#scanReview .dialog-content').forEach(el=>el.scrollTop=0);setScanButtons();
}
async function captureReview(){
 const r=review,p=reviewProduct(),video=$('video');
 if(!r||!p||r.busy)return;
 if(p.type==='pack'&&r.bottle){
  if(!cameraReady||activeVideo!==video)throw Error('Zapni kameru a zopakuj sken.');
  const canvas=WideVision.capture(video),wide=WideVision.fromCanvas(canvas),box=WideVision.objectBox(wide,state.wideBackgroundFacing===facing?state.wideBackground:null);
  r.frames=[{canvas,inputs:{wide,box}}];r.photo={...Vision.reference(canvas),captureMode:'wide',scanObservation:true};
  $('reviewPhoto').src=r.photo.photo;show('reviewPhoto');return bottleScan();
 }
 if(p.type!=='container')return;
 if(!cameraReady||activeVideo!==video||r.epoch!==cameraEpoch||!inForeground()){$('reviewPhotoInfo').textContent='Kamera není připravena. Zkus nový sken nebo zadej množství ručně.';return;}
 r.busy=true;r.photo=null;r.estimate=null;$('reviewAmount').value='';$('reviewPhotoInfo').textContent='Měřím… podrž nádobu rovně.';show('reviewPhoto',false);refreshReview();
 try{
  const pictures=[],samples=[],frames=[];let last=-1,photo=null;
  for(let i=0;i<6&&pictures.length<3;i++){
   if(review!==r||r.epoch!==cameraEpoch||!inForeground()||!cameraReady||activeVideo!==video)return;
   if(last!==video.currentTime&&video.readyState>=2&&!video.paused){
    last=video.currentTime;
    const frame=WideVision.capture(video),wide=WideVision.fromCanvas(frame),box=WideVision.objectBox(wide,state.wideBackgroundFacing===facing?state.wideBackground:null);
    if(frame.width&&frame.height){
     const legacyData=Vision.calibrationData(Vision.frame(video,$('cameraBox')));
     if(!photo)photo={...Vision.reference(frame),captureMode:'wide',scanObservation:true};
     pictures.push(last);
     const inputs={legacyData,wide,box};frames.push({canvas:frame,inputs});const m=measureProduct(p,inputs);if(m)samples.push(m);
    }
   }
   if(pictures.length<3)await new Promise(resolve=>setTimeout(resolve,150));
  }
  if(review!==r||r.epoch!==cameraEpoch||!inForeground())return;
  if(!photo){$('reviewPhotoInfo').textContent='Nádoba není celá nebo kamera nemá nový snímek. Zkus fotit znovu.';return;}
  photo={...Vision.reference(frames[frames.length-1].canvas),captureMode:'wide',scanObservation:true};r.photo=photo;r.frames=frames;$('reviewPhoto').src=photo.photo;show('reviewPhoto');
  const m=LevelVision.aggregate(samples);
  if(m?.stable&&m.quality>=.60){
   r.estimate=m;$('reviewAmount').value=Math.round(p.capacity*m.fraction*100)/100;
   $('reviewPhotoInfo').textContent='Odhad '+Math.round(m.fraction*100)+' % · '+fmt(Number($('reviewAmount').value),p.unit)+'. Zkontroluj a ulož skutečný aktuální obsah.';
  }else $('reviewPhotoInfo').textContent=p.calibration?.empty&&p.calibration?.full?'Fotka pořízena. Hladinu nelze spolehlivě změřit; zadej množství ručně nebo vyfoť znovu.':'Fotka pořízena. Zkontroluj čáru hladiny nebo zadej množství ručně.';
 }catch(err){if(review===r)$('reviewPhotoInfo').textContent='Fotku se nepodařilo pořídit: '+err.message;}finally{if(review===r){r.busy=false;surfaceReview();refreshReview();}}
}
async function submitReview(e){
 e.preventDefault();const r=review,p=reviewProduct();
 if(!r||!p||r.busy||stockBusy||confirmBusy||!canEdit()||!inForeground()||page!==(r.fromStock?'stock':'scan')||r.epoch!==cameraEpoch)return;
 if(r.fromStock&&p.id!==r.id)return;
 if(Amounts.weighed(p)&&$('reviewSubmit').disabled)return;
 if(p.type==='container'){
  const raw=$('reviewAmount').value.trim(),amount=Number(raw);
  if(!raw||!Number.isFinite(amount)||amount<0||amount>p.capacity)throw Error('Zadej aktuální obsah mezi 0 a kapacitou.');
  confirmBusy=true;r.busy=true;refreshReview();
  try{
   const entry=await commitLocal(work=>{
    const item=work.products.find(x=>x.id===p.id);if(!item||item.type!=='container'||amount>item.capacity)throw Error('Karta nádoby se změnila. Opakuj sken.');
    if(r.photo){
      const refs=[...(item.refs||[])];
      if(!refs.some(x=>x.photo===r.photo.photo)){
       if(refs.length<20)refs.push(r.photo);
       else {const i=refs.findIndex(x=>x.scanObservation);if(i>=0){refs.splice(i,1);refs.push(r.photo);}}
      }
      item.refs=refs;newMediaKey(item,p);
    }
    if(r.corrected&&Number.isFinite(r.rawFraction)&&Number.isFinite(r.correctedFraction)){item.calibration={...item.calibration,levelCorrections:[...(item.calibration?.levelCorrections||[]),{f:r.rawFraction,delta:Math.max(-.35,Math.min(.35,amount/item.capacity-r.rawFraction))}].slice(-12)};newMediaKey(item,p);}
    const change=Store.change(work,p.id,'set',amount);
    if(!Store.low(item))work.shopping=work.shopping.filter(x=>x.id!=='auto:'+item.id);
    return change;
   });
   review=null;$('scanReview').close();announceEntry(entry);receipt(entry);
  }catch(err){if(review===r)$('reviewPhotoInfo').textContent='Uložení selhalo. Zkus znovu: '+err.message;}finally{confirmBusy=false;if(review===r){r.busy=false;refreshReview();}setScanButtons();}
  return;
 }
 const raw=$('reviewAmount').value.trim(),amount=Number(raw);
 if(!raw||!Number.isFinite(amount)||amount<0)return;
 confirmBusy=true;r.busy=true;refreshReview();
 try{
  const t=packTarget(p);if(!t.target)throw Error('Vyber balení.');const count=t.target==='new'?Number($('reviewPackCount').value):1;
  let packagePlan;
  if(t.target==='total'){
   if(r.op==='remove'&&amount>p.qty)throw Error('Množství přesahuje zásobu.');
   const next=r.op==='add'?p.qty+amount:r.op==='remove'?p.qty-amount:amount;
   packagePlan=planPackages(p,next);
   if(packagePlan===undefined&&next<Store.sum(p)&&!confirm('Celková změna zruší rozlišení balení. Pokračovat?'))throw Error('Změna zrušena.');
  }
  const entry=await commitLocal(work=>{
   const item=work.products.find(x=>x.id===p.id);if(!item||item.type!=='pack'||item.qty!==p.qty||item.unit!==p.unit||item.updatedAt!==p.updatedAt)throw Error('Zásoba se změnila. Opakuj sken.');
   const change=t.target==='total'?Store.change(work,p.id,r.op,amount,undefined,packagePlan):Store.packChange(work,p.id,{target:t.target,capacity:t.cap,count,previous:t.old,remaining:amount,mode:r.op,opened:$('reviewPackOpened').checked,code:t.x?.code||(p.id===r.id?r.code:null)||'',operationId:r.operationId});
   if(r.bottle&&t.target!=='total'){
    const ml=Number($('scanMl').value);
    if(p.unit==='ks'&&!(ml>0&&Number.isFinite(ml)))throw Error('Doplň objem jednoho kusu v ml.');
    item.levelProfile={...item.levelProfile,enabled:true,...(p.unit==='ks'?{ml}:{})};
   }
   learnPack(item,p,r);
   if(t.target!=='total'&&r.packEstimate&&r.packEstimate.capacity===t.cap){
    item.packLevelSamples=[...(item.packLevelSamples||[]),{raw:r.packEstimate.raw,confirmed:amount/t.cap,capacity:t.cap,code:r.packEstimate.code}].slice(-30);
   }
   if(!Store.low(item))work.shopping=work.shopping.filter(x=>x.id!=='auto:'+item.id);
   return change;
  });
  review=null;$('scanReview').close();announceEntry(entry);if(!r.fromStock)receipt(entry);
 }
 catch(err){if(review===r)$('reviewPhotoInfo').textContent='Uložení selhalo: '+err.message;}
 finally{confirmBusy=false;if(review===r){r.busy=false;refreshReview();}setScanButtons();}
}
function combineMatches(a,b,cfg,threshold){
  if(!b)return a;if(!a)return b;
  const strong=x=>Photometry.strong(x,threshold,cfg);
  if(strong(a)&&strong(b)&&a.match.id!==b.match.id)return {...a,match:null,verified:false,detailSuggested:false,reason:'Dvě různé shody – vyber výrobek'};
  if(strong(a))return a;if(strong(b))return b;
  if(a.match&&b.match&&a.match.id!==b.match.id&&Math.abs(a.score-b.score)<.09)return {...(a.score>=b.score?a:b),match:null,verified:false,detailSuggested:false,reason:'Dva podobné výrobky'};
  if(b.detailSuggested&&b.match&&(!a.match||a.match.id===b.match.id||b.score>=a.score-.045))return b;
  if(a.detailSuggested&&a.match&&(!b.match||a.match.id===b.match.id))return a;
  return (b.match&&!a.match)||(!!b.match===!!a.match&&b.score>a.score)?b:a;
}
function matchFrame(pixels,wide,rawLive,products,cfg,bg,fastOnly=false){
  const threshold=state.sensitivity/100,wideBg=state.wideBackgroundFacing===facing?state.wideBackground:null;
  const prep=WideVision.prepare(wide,cfg,wideBg),box=prep.box;
  const preferWide=!!box&&(box.w/box.h>1.18||box.w/wide.w>.70||box.h/wide.h>.80||products.some(p=>p.wideRefs));
  const strong=m=>Photometry.strong(m,threshold,cfg);
  let legacy=null,wideMatch=null,result=null,attempted=['manual'];
  const legacyBasic=()=>legacy||(legacy=Vision.classifyV5(rawLive,products,cfg,threshold,{limit:8,groups:5}));
  const wideBasic=()=>wideMatch||(wideMatch=WideVision.match(wide,products,cfg,threshold,{prepared:prep,normalize:false,details:false,limit:6}));
  if(preferWide){
    result=wideBasic();
    if(!strong(result))result=combineMatches(result,legacyBasic(),cfg,threshold);
  }else{
    result=legacyBasic();
    if(!strong(result))result=combineMatches(result,wideBasic(),cfg,threshold);
  }
  if(!fastOnly){
    const local=RobustVision.match(prep,products,cfg,threshold);
    if(strong(result)&&local?.match&&local.match.id!==result.match.id){
      result={...result,match:null,verified:false,detailSuggested:false,reason:'Celý obal a potisk dávají rozdílné výsledky'};
      return {match:result,live:rawLive,wide,box,stats:Photometry.analyze(pixels,96,96),attempted:['manual','local-robust']};
    }
    if(!strong(result)){
    if(local?.match){result=combineMatches(result,local,cfg,threshold);attempted.push('local-robust');}
    if(!result.detailSuggested&&(preferWide||photoCycle%3!==2)){
      const extra=WideVision.match(wide,products,cfg,threshold,{prepared:prep,rawMatch:wideMatch,normalize:autoPhoto(),details:true,limit:6});
      result=combineMatches(result,extra,cfg,threshold);attempted.push('wide');
    }
    if(!strong(result)&&!result.detailSuggested&&autoPhoto()&&(!preferWide||photoCycle%2===1)){
      const phot=Photometry.match(pixels,96,96,products,cfg,threshold,{...photoOptions(),bg,live:rawLive,baseMatch:legacyBasic(),maxProfiles:2,limit:8,groups:5});
      result=combineMatches(result,phot.match,cfg,threshold);attempted.push(...phot.attempted.slice(1));
    }
    }
  }
  // Cropped packaging may yield a candidate, but only a verified barcode
  // or explicit user confirmation can change stock when the object is clipped.
  if(box?.clipped&&preferWide&&result.match)result={...result,verified:false,detailSuggested:true,reason:'Část obalu je mimo obraz'};
  return {match:result,live:rawLive,wide,box,stats:Photometry.analyze(pixels,96,96),attempted};
}
function productCodes(p){return [...new Set([p.barcode,...(Array.isArray(p.barcodes)?p.barcodes:[])].filter(Boolean).map(normalizeCode))];}
function appendEAN(code){const current=$('barcode').value.trim();if(!current){$('barcode').value=code;lookupEditorCode(code);return;}const list=$('barcodeAliases').value.split(/[,;\s]+/).filter(Boolean);if(normalizeCode(current)!==normalizeCode(code)&&!list.some(x=>normalizeCode(x)===normalizeCode(code)))$('barcodeAliases').value=[...list,code].join('\n');lookupEditorCode(code);}
function codeResult(code){
  const found=state.products.filter(p=>productCodes(p).includes(normalizeCode(code)));
  return found.length===1?{match:found[0],barcode:true,score:1,margin:1}:null;
}
function assistWithText(match,video,live,cfg,epoch,generation){
  if(!state.ocrEnabled||state.products.some(p=>p.type==='container'&&!PantryRecognition.labelled(p)&&p.id===(match.match||match.candidate)?.id)||match.barcode||match.verified&&match.match&&match.score>=.87)return match;
  const id=match.candidate?.id;
  if(!id||match.score<.53){ocrCandidate=null;ocrCandidateCount=0;return match;}
  if(ocrCandidate===id)ocrCandidateCount++;
  else {ocrCandidate=id;ocrCandidateCount=1;}
  const fresh=ocrResult&&Date.now()-ocrResult.at<2800&&Vision.compareV3(live[0],ocrResult.feature,cfg).score>=.86;
  if((armed||Date.now()<previewUntil)&&!fresh&&ocrCandidateCount>=1)readLiveOCR(video,live[0],cfg,epoch,generation);
  if(!fresh||!PantryOCR.reliable(ocrResult))return match;
  const clue=PantryOCR.matchText(PantryOCR.acceptedText(ocrResult),state.products);
  if(!clue)return match;
  const row=match.ranked?.find(r=>r.item.id===clue.product.id);
  if(!row||row.score<.64||row.structure<.55||row.color<.45||(row.shape!=null&&row.shape<.7)||row.score<match.score-.08)
    return {...match,match:null,reason:'Text a obraz se neshodují'};
  return {...row,match:row.item,candidate:row.item,textVerified:true,verified:false,detailSuggested:true,margin:match.margin,reason:'Shoda textu a obalu'};
}
function scanCurrent(epoch,generation){
  return generation===scanGeneration&&epoch===cameraEpoch&&cameraReady&&activeVideo===$('video')&&
    page==='scan'&&inForeground()&&!$('quantityDialog').open&&!$('scanReview').open&&!$('editor').open&&!locked&&!confirmBusy&&!stockBusy;
}
let lastTick=0,previewUntil=0,transientUntil=0,lastWideRegion=null;let frozenFrames=[],frozenLatest=null;
let hitSince=0;
function recognizeFrame(pixels,wide,rawLive,products,cfg,bg,wideBg,active){
 const evidence=active?PantryRecognition.evidence(wide,products,cfg,state.sensitivity/100):null;
 const direct=evidence?.fast&&state.products.find(p=>p.id===evidence.fast.item.id);
 // For a plain jar, always require the full structural check.
 if(direct&&(direct.type!=='container'||PantryRecognition.labelled(direct))){
   return {match:PantryRecognition.combine(evidence,null),box:WideVision.objectBox(wide,wideBg)};
 }
 const result=matchFrame(pixels,wide,rawLive,products,cfg,bg,!active);
 if(active&&!Photometry.strong(result.match,state.sensitivity/100,cfg))bracketExposure(result.stats);
 const match=direct?result.match:PantryRecognition.combine(evidence,result.match);
 return {match,box:result.box,conflict:evidence?.conflict};
}
function noMatch(message){
  lastHit=null;streak=0;previousLevel=null;frozenFrames=[];
  if(armed||Date.now()>=transientUntil){
    selectProduct(null);
    if(message)$('detectStatus').textContent=message;
  }
  if(armed)setScanButtons();
}
async function tick(){
  const generation=scanGeneration,epoch=cameraEpoch,video=$('video'),now=Date.now();
  if(tickBusy||!scanCurrent(epoch,generation)||!video.videoWidth||video.paused||video.readyState<2||video.currentTime===lastSample||stream?.getVideoTracks()[0]?.muted)return;
  if(!armed&&now>previewUntil&&now-lastTick<550)return;
  lastSample=video.currentTime;lastTick=now;tickBusy=true;
  try{
    if(!state.products.length&&!armed&&now>previewUntil){noMatch('Připraveno');return;}
    const canvas=Vision.frame(video,$('cameraBox')),pixels=Vision.pixels(canvas),wideCanvas=WideVision.capture(video),wide=WideVision.fromCanvas(wideCanvas),cfg=visionConfig();
    const bg=(state.backgroundFacing||'user')===facing?state.backgroundPixels:null,wideBg=state.wideBackgroundFacing===facing?state.wideBackground:null;
    if(!armed&&now>previewUntil&&bg?.length===pixels.length){
      let diff=0;for(let i=0;i<pixels.length;i+=4)for(let k=0;k<3;k++)diff+=Math.abs(pixels[i+k]-bg[i+k]);
      if(diff<pixels.length*.75*7&&(!wideBg||!WideVision.objectBox(wide,wideBg))){noMatch();return;}
    }
    const rawLive=Vision.viewsV5(pixels,cfg,bg),codeJob=currentCode(video,rawLive,epoch,generation,lastSample,now);
    const active=!!armed||now<previewUntil;
    // A code read is bound to this scan, even if the worker completes between ticks.
    // Read it before spending time matching against reference photographs.
    const stillCurrent=()=>scanCurrent(epoch,generation);
    const codeForFrame=()=>relevantCode(rawLive,cfg,epoch,generation,Date.now(),lastSample)?.code;
    const takeCode=async code=>{
      const byCode=codeResult(code);
      if(!byCode){
        if(armed==='add'||(!armed&&now<previewUntil)){const op=armed;previewUntil=0;await openCatalogFromScan(code,op);return;}
        if(armed){disarm();transientUntil=Date.now()+1600;selectProduct(null);$('detectStatus').textContent='Neznámý EAN';}
        else noMatch();
        return;
      }
      const p=byCode.match;
      const inputs={legacyData:p.type==='container'?Vision.calibrationData(canvas):null,wide,box:WideVision.objectBox(wide,wideBg)};
      frozenLatest={canvas:wideCanvas,inputs,at:Date.now(),generation,epoch};frozenFrames=[frozenLatest];
      selectProduct(p,byCode);transientUntil=Date.now()+1200;$('visionDiagnostic').textContent='Ověřeno přes EAN';
      if(armed)confirmOnce(p,null,false,code);
    };
    if(active&&codeJob&&!codeJob.done)await Promise.race([codeJob.promise,new Promise(resolve=>setTimeout(resolve,45))]);
    if(!stillCurrent())return;
    let code=codeForFrame();
    if(code)return await takeCode(code);
    const preparedProducts=modelProducts(cfg);
    // Cold start: continue sampling EAN while a large library is being decoded.
    const products=await Promise.race([preparedProducts,new Promise(resolve=>setTimeout(()=>resolve(null),90))]);
    if(!stillCurrent())return;
    code=codeForFrame();if(code)return await takeCode(code);
    if(!products){if(active)$('detectStatus').textContent='Načítám knihovnu a čtu EAN…';return;}
    let {match,box,conflict:visualConflict}=recognizeFrame(pixels,wide,rawLive,products,cfg,bg,wideBg,active);
    lastWideRegion={box,w:wide.w,h:wide.h};photoCycle++;
    photoMatchLabel=match.profile||'manual';
    if(Photometry.strong(match,state.sensitivity/100,cfg)){photoLastProfile=photoMatchLabel;photoMisses=0;}else photoMisses++;
    // Yield to the decoder before any visual result can open a dialog.
    // The decoder owns its timeout. Starting over on every slow frame would
    // prevent the image path from ever reaching a decision on older phones.
    if(active&&codeJob&&!codeJob.done)await codeJob.promise;
    if(!stillCurrent())return;
    code=codeForFrame();if(code)return await takeCode(code);
    if(active&&match.source!=='label'&&match.source!=='regions'&&!visualConflict)match=assistWithText(match,video,rawLive,cfg,epoch,generation);
    const hasContainers=state.products.some(p=>p.type==='container'&&p.calibration?.empty&&p.calibration?.full);
    const inputs={legacyData:hasContainers?Vision.calibrationData(canvas):null,wide,box};
    frozenLatest={canvas:wideCanvas,inputs,at:now,generation,epoch};
    const strong=Photometry.strong(match,state.sensitivity/100,cfg);
    let p=match.match&&state.products.find(p=>p.id===match.match.id);
    let route=PantryRecognition.route(p,match,strong);
    // A level resemblance alone can never override a labelled product or weak frame.
    if(active&&!visualConflict&&route==='wait'&&hasContainers&&box&&!box.clipped&&!p&&(!match.candidate||match.score>=.78&&match.margin>=.05)){
      const jar=LevelVision.identify(inputs.legacyData,wide,box,state.products.filter(x=>!PantryRecognition.labelled(x)));
      if(jar&&(!match.candidate||jar.p.id===match.candidate.id)&&jar.score>=.9&&jar.level.identity>=.92&&jar.level.quality>=.83){
        p=jar.p;route='jar';match={match:p,candidate:p,score:jar.score,reason:'Kalibrovaná nádoba'};
      }
    }
    $('visionDiagnostic').textContent=match.candidate?match.candidate.name+' · '+Math.round(match.score*100)+' % · '+(match.reason||'Shoda'):match.reason||'';
    if(route==='wait'){
      weakMatch=null;noMatch(armed?'Hledám výrobek nebo EAN…':'');return;
    }
    const hit=route+':'+p.id;
    if(lastHit===hit&&now-lastPassAt<2200)streak++;
    else{lastHit=hit;streak=1;hitSince=now;frozenFrames=[];}
    lastPassAt=now;frozenFrames.push(frozenLatest);frozenFrames=frozenFrames.slice(-3);
    const jar=route==='jar',elapsed=now-hitSince;
    const need=Math.max(2,Math.min(8,Number(cfg.stability)||2),jar?3:2);
    const stable=streak>=need&&elapsed>=(jar?850:180);
    weakMatch=stable?{p,estimate:null}:null;
    if(!stable){
      if(active){selectProduct(null);$('detectStatus').textContent='Hledám výrobek nebo EAN…';}
      if(armed)setScanButtons();return;
    }
    if(armed&&now-armedAt<(jar?1150:350))return;
    if(jar){selection=null;$('detectStatus').textContent='Nádoba · vyber obsah';$('scanScore').textContent='';}
    else selectProduct(p,match);
    transientUntil=Date.now()+1200;
    if(!armed)return;
    setScanButtons();
    if(jar)openReview(armed,p,null,true);
    else confirmOnce(p,null,false);
  }catch(e){if(scanCurrent(epoch,generation)){$('visionDiagnostic').textContent=e.message;noMatch('Snímání selhalo');}}
  finally{tickBusy=false;}
}

let catalogContext=null,catalogSerial=0;
function resetCatalogEditor(){
 $('firstPct').value='';show('fillPanel',false);$('firstPct').disabled=true;catalogSerial++;catalogContext=null;show('catalogPanel',false);show('catalogAttachRow',false);show('catalogAddRow',false);
 $('catalogCount').value=1;$('catalogAmount').value='';$('catalogDetails').textContent='';$('catalogLink').removeAttribute('href');
}
function catalogAmount(data,unit,fallback){
 if(unit==='ks')return 1;
 return data?.size?PantryCatalog.convert(data.size.amount,data.size.unit,unit)?.amount??fallback:fallback;
}
function showCatalogData(c){
 const d=c.data;show('catalogPanel');show('catalogAddRow',!!c.add);show('catalogCountRow',!!c.add);
 $('catalogAdd').checked=!!c.add;firstFill();
 $('catalogDetails').textContent=d?[d.name,d.brand,d.quantity].filter(Boolean).join(' · '):'';
 $('catalogExtra').textContent=d?[d.ingredients?'Složení: '+d.ingredients:'',d.allergens?'Alergeny dle databáze: '+d.allergens:'',Object.keys(d.nutrition||{}).length?'Výživové údaje (na 100 g/ml): '+Object.entries(d.nutrition).map(([k,v])=>({'energy-kcal_100g':'energie '+v+' kcal','fat_100g':'tuky '+v+' g','carbohydrates_100g':'sacharidy '+v+' g','sugars_100g':'cukry '+v+' g','proteins_100g':'bílkoviny '+v+' g','salt_100g':'sůl '+v+' g'})[k]).filter(Boolean).join(', '):''].filter(Boolean).join('\n'):'';
 if(d){$('catalogLink').href=d.sourceUrl;show('catalogLink');}else show('catalogLink',false);
 const existing=state.products.filter(p=>p.type==='pack'&&p.id!==draft.id);
 const suggested=PantryCatalog.suggest(existing,d);
 const options=[...suggested,...existing.filter(p=>!suggested.includes(p))];
 $('catalogTarget').innerHTML='<option value="">Vyber existující kartu</option>'+options.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
 $('catalogTarget').value=suggested.length===1?suggested[0].id:'';
 show('catalogAttachRow',!state.products.some(p=>p.id===draft.id)&&existing.length>0);
}
async function catalogPhoto(c,opened){
 if(!c.data?.image||opened.refs.length>=20)return;
 try{
  const ac=new AbortController(),t=setTimeout(()=>ac.abort(),4500);let blob;
  try{const response=await fetch(c.data.image,{signal:ac.signal,credentials:'omit',referrerPolicy:'no-referrer'});if(!response.ok)return;blob=await response.blob();}finally{clearTimeout(t);}
  if(blob.size>5000000||!/^image\/(jpeg|png|webp)$/.test(blob.type))return;
  const canvas=await WideVision.fromFile(blob);if(draft!==opened||catalogContext!==c||opened.refs.length>=20)return;
  const ref={...Vision.reference(canvas),captureMode:'wide',source:'Open Food Facts',sourceUrl:c.data.sourceUrl};
  if(!opened.refs.some(r=>r.photo===ref.photo)){opened.refs.push(ref);renderEditor();}
 }catch{} // a blocked cross-origin image must not prevent use of the text
}
async function lookupEditorCode(code,force=false,add=false){
 if(!draft||!code)return;
 if(!PantryCatalog.valid(code)){$('eanInfo').textContent='Neplatný EAN – zkontroluj číslo.';return;}
 if(!force&&catalogContext?.code===code)return;
 const owner=state.products.find(p=>p.id!==draft.id&&productCodes(p).includes(normalizeCode(code)));
 const opened=draft,seq=++catalogSerial;
 const c={code,add,data:null};catalogContext=c;
 const initial=Object.fromEntries(['name','category','unit','step','keywords'].map(k=>[k,$(k).value]));
 showCatalogData(c);$('catalogAmount').value=$('unit').value==='ks'?1:$('step').value||1;firstFill();
 if(owner){$('eanInfo').textContent='EAN už patří kartě '+owner.name+'. Uprav ji místo vytváření kopie.';$('catalogTarget').value=owner.id;return;}
 $('eanInfo').textContent='Hledám výrobek podle EAN…';
 try{
  c.data=await PantryCatalog.lookup(code);if(seq!==catalogSerial||draft!==opened||![$('barcode').value.trim(),...$('barcodeAliases').value.split(/[,;\s]+/)].some(x=>PantryCatalog.key(x)===PantryCatalog.key(code)))return;
  const d=c.data;showCatalogData(c);
  if(!d){firstFill();$('eanInfo').textContent='EAN '+code+' není v databázi. Doplň název nebo vyber kartu.';return;}
  const existing=state.products.some(p=>p.id===opened.id);
  if(!existing&&$('name').value===initial.name&&!initial.name)$('name').value=d.name;
  if(!existing&&isOil(d.name))$('bottleMode').checked=true;
  if($('category').value===initial.category&&!initial.category)$('category').value=d.category;
  if(!existing&&$('type').value==='pack'&&$('unit').value===initial.unit&&$('step').value===initial.step&&initial.unit==='ks'&&Number(initial.step)===1&&d.size){$('unit').value=d.size.unit;$('step').value=d.size.amount;$('bottleMode').checked=['ml','l'].includes(d.size.unit);editorTools();}
  const words=[d.name,d.brand,d.quantity].filter(Boolean).join(' · ');
  if($('keywords').value===initial.keywords&&!initial.keywords)$('keywords').value=words.slice(0,500);
  $('catalogAmount').value=catalogAmount(d,$('unit').value,Number($('step').value)||1);
  $('eanInfo').textContent='Nalezeno v Open Food Facts. Zkontroluj údaje.';
  c.data={...d};opened.catalog={...opened.catalog,[PantryCatalog.key(code)]:c.data};
  editorUnit=$('unit').value;editorTools();catalogPhoto(c,opened);
 }catch(e){if(seq===catalogSerial&&draft===opened)$('eanInfo').textContent='Databáze nedostupná – EAN můžeš uložit ručně.';}
}
async function attachCatalog(){
 const c=catalogContext,p=state.products.find(p=>p.id===$('catalogTarget').value);
 if(!c||!p||p.type!=='pack')return;
 if(state.products.some(x=>x.id!==p.id&&productCodes(x).includes(normalizeCode(c.code))))throw Error('EAN patří jiné kartě.');
 const source=draft,refs=(source.refs||[]).filter(r=>r.source==='Open Food Facts');
 draft=makeDraft(p);$('bottleMode').checked=bottleEnabled(p);$('bottleMl').value=unitVolume(p)||'';pointShot=null;show('pointEdit',false);catalogSerial++;catalogContext=c;
 for(const k of ['name','category','type','unit','step','capacity','barcode','keywords','expiry','location'])$(k).value=draft[k]??'';
 $('barcodeAliases').value=(draft.barcodes||[]).filter(x=>normalizeCode(x)!==normalizeCode(draft.barcode)).join('\n');
 if(!draft.barcode)$('barcode').value=c.code;
 else if(!productCodes(draft).includes(normalizeCode(c.code)))$('barcodeAliases').value=[$('barcodeAliases').value,c.code].filter(Boolean).join('\n');
 if(c.data){draft.catalog={...draft.catalog,[PantryCatalog.key(c.code)]:c.data};for(const r of refs)if(draft.refs.length<20&&!draft.refs.some(x=>x.photo===r.photo))draft.refs.push(r);if(!refs.length)catalogPhoto(c,draft);const words=[draft.keywords,c.data.name,c.data.brand].filter(Boolean).join(' · ');$('keywords').value=words.slice(0,500);}
 $('catalogAmount').value=catalogAmount(c.data,p.unit,PantryCatalog.amountFor(p,c.code));$('editorTitle').textContent='Připojit EAN ke kartě';show('deleteProduct',false);show('catalogAttachRow',false);
 $('eanInfo').textContent='EAN bude uložen pod '+p.name+'. Zkontroluj množství tohoto balení.';renderEditor();initWeightEditor(draft);
}
async function openCatalogFromScan(code,operation){
 disarm();await openEditor();if(!draft)return;
 $('barcode').value=code;
 await lookupEditorCode(code,false,operation==='add');
}
function makeDraft(p){return p?structuredClone(p):{id:Store.id(),name:'',category:'',type:'pack',unit:'ks',step:1,capacity:1000,minimum:0,qty:0,barcode:'',keywords:'',expiry:'',location:'Špajz',refs:[],calibration:{}};}
async function openEditor(id=null){guard();await stopCamera();const p=state.products.find(x=>x.id===id);draft=makeDraft(p);pointShot=null;show('pointEdit',false);$('pointPct').value='';$('bottleMode').checked=bottleEnabled(draft);$('bottleMl').value=unitVolume(draft)||'';resetCatalogEditor();show('editorError',false);$('eanInfo').textContent='';$('labelOCR').textContent='Ukaž ostrou etiketu nebo použij referenci.';cameraMessage($('editorVideo'),cameraLabel()+' připravena ke spuštění.');draft.refs??=[];draft.calibration??={};editorLevel=null;$('containerCurrent').value='';$('levelTestResult').textContent='Připraveno k měření';$('useLevel').disabled=true;
$('editorTitle').textContent=p?'Upravit potravinu':'Naučit potravinu';for(const k of ['name','category','type','unit','step','capacity','barcode','keywords','expiry','location'])$(k).value=draft[k]??'';$('barcodeAliases').value=(draft.barcodes||[]).filter(x=>normalizeCode(x)!==normalizeCode(draft.barcode)).join('\n');show('deleteProduct',!!p);renderEditor();$('editor').showModal();if(p?.barcode&&p.catalog?.[PantryCatalog.key(p.barcode)]){const c={code:p.barcode,data:p.catalog[PantryCatalog.key(p.barcode)],add:false};catalogContext=c;showCatalogData(c);$('catalogAmount').value=PantryCatalog.amountFor(p,p.barcode);}initWeightEditor(draft);}
function renderEditor(){if(!draft)return;editorTools();const container=$('type').value==='container';show('calibration',container);show('capacityLabel',container);show('stepLabel',!container);$('refCount').textContent=`(${draft.refs.length}/20)`;$('refs').innerHTML=draft.refs.length?draft.refs.map((r,i)=>`<div class="ref"><img src="${esc(r.photo)}" alt="Reference ${i+1}"><button type="button" data-delref="${i}" aria-label="Smazat referenci">×</button></div>`).join(''):'<small class="hint">Ještě žádné fotky</small>';for(const k of ['empty','half','full']){const percent=k==='empty'?0:k==='half'?50:100;$(k+'Preview').innerHTML=draft.calibration[k]?`<img alt="Kalibrace ${percent} %" src="${esc(draft.calibration[k].photo)}">`:percent+' %';}$('editorCameraBox').classList.toggle('calibrating',container);$('testLevel').disabled=editorLevelBusy||!draft.calibration.empty||!draft.calibration.full;}
async function addRef(canvas){if(!draft||draft.refs.length>=20){toast('Maximum je 20 referencí.',true);return;}draft.refs.push({...Vision.reference(canvas),captureMode:'wide'});renderEditor();}
async function uploadRef(files){for(const f of files){try{await addRef(await WideVision.fromFile(f));}catch(e){toast(e.message,true);}}}
function cameraFrame(){if(!cameraReady||activeVideo!==$('editorVideo'))throw Error('Nejdříve zapni kameru v okně učení.');return Vision.frame($('editorVideo'),$('editorCameraBox'));}
function wideEditorFrame(){if(!cameraReady||activeVideo!==$('editorVideo'))throw Error('Nejdříve zapni kameru v okně učení.');return WideVision.capture($('editorVideo'));}
async function calibrate(k,canvas,wideCanvas=null){
  if(!draft)return;const c={photo:(wideCanvas||canvas).toDataURL('image/jpeg',.78),data:Vision.calibrationData(canvas)};
  if(wideCanvas){const w=WideVision.fromCanvas(wideCanvas),bg=state.wideBackgroundFacing===facing?state.wideBackground:null,box=WideVision.objectBox(w,bg);if(box&&!box.clipped){c.wideData=Array.from(WideVision.resize(w,48,64,box).data);c.wideAspect=box.w/box.h;}}
  draft.calibration[k]=c;editorLevel=null;$('useLevel').disabled=true;$('levelTestResult').textContent='Kalibrace uložena do karty. Změř aktuální obsah.';
  if(draft.refs.length<20)await addRef(wideCanvas||canvas);renderEditor();
  if(draft.calibration.empty&&draft.calibration.full){
    const e=LevelVision.measure(draft.calibration.empty.data,draft.calibration),f=LevelVision.measure(draft.calibration.full.data,draft.calibration);
    if(!e||!f||e.fraction>.1||f.fraction<.9)$('levelTestResult').textContent='Kalibrace má slabý kontrast nebo jinou polohu. Vyfoť prázdnou a plnou nádobu ve stejné poloze.';
    else if(k==='half'){$('levelTestResult').textContent='Bod 50 % uložen. Změř obsah pro ověření.';}
    else $('levelTestResult').textContent='Prázdná i plná nádoba jsou naučené. Teď ukaž aktuální naplnění a klepni na Změřit.';
  }
}
async function testEditorLevel(){
  if(!draft||editorLevelBusy)return;
  if(!draft.calibration.empty||!draft.calibration.full){
   if(!cameraReady||activeVideo!==$('editorVideo')){await liveEditor();$('levelTestResult').textContent='Zkontroluj náhled a znovu klepni na Změřit.';return;}
   const {wide,box}=captureLevelInputs($('editorVideo'),$('editorCameraBox')),m=BottleLevel.detect(wide,box,draft.levelProfile);
   if(!m?.found||m.manual){$('useLevel').disabled=true;$('levelTestResult').textContent='Hranice není jasná. V režimu Aktualizovat ji můžeš označit prstem.';return;}
   editorLevel={stable:true,fraction:BottleLevel.fraction(m,m.line,draft.levelProfile)};
   $('levelTestResult').textContent='Odhad '+Math.round(editorLevel.fraction*100)+' % · '+fmt(Number($('capacity').value)*editorLevel.fraction,$('unit').value);
   $('useLevel').disabled=false;return;
  }
  const opened=draft;editorLevelBusy=true;editorLevel=null;$('useLevel').disabled=true;renderEditor();
  $('levelTestResult').textContent='Měřím hladinu… podrž nádobu rovně.';
  try{
    if(!cameraReady||activeVideo!==$('editorVideo'))await startCamera($('editorVideo'),$('editorCameraBox'));
    if(!cameraReady||draft!==opened)return;
    const epoch=cameraEpoch,samples=[];let last=-1;
    for(let i=0;i<6&&samples.length<3;i++){
      if(draft!==opened||epoch!==cameraEpoch||!cameraReady||!inForeground())return;
      const video=$('editorVideo');
      if(last!==video.currentTime){last=video.currentTime;const inp=captureLevelInputs(video,$('editorCameraBox')),m=LevelVision.measureFrame(inp.legacyData,inp.wide,opened.calibration,inp.box);if(m)samples.push(m);}
      if(samples.length<3)await new Promise(r=>setTimeout(r,150));
    }
    if(draft!==opened||epoch!==cameraEpoch)return;
    const m=LevelVision.aggregate(samples),capacity=Number($('capacity').value);
    if(!m||m.quality<.60||!m.stable){$('levelTestResult').textContent=m?'Odhad '+Math.round(m.fraction*100)+' % není stabilní. Ukaž celou nádobu rovně a zkus znovu.':'Hladinu se nepodařilo najít. Použij stejné pozadí a vzdálenost jako při kalibraci nebo zadej množství ručně.';return;}
    editorLevel=m;$('levelTestResult').textContent='Naplnění '+Math.round(m.fraction*100)+' % · přibližně '+fmt(Math.round(capacity*m.fraction*100)/100,$('unit').value)+' · shoda měření '+Math.round(m.quality*100)+' %';
    $('useLevel').disabled=!Number.isFinite(capacity)||capacity<=0;
  }finally{editorLevelBusy=false;if(draft===opened)renderEditor();}
}
async function closeEditor(){await stopCamera();draft=null;resetCatalogEditor();editorLevel=null;$('editor').close();}
let quantityBase;
function openQuantity(id){
 guard();const p=state.products.find(p=>p.id===id);if(!p)return;
 show('stockPackEdit',Amounts.weighed(p));
 if(Amounts.weighed(p)){
  $('stockPackNote').textContent=stockWeightSummary(p);
  $('stockPackSet').disabled=p.qty<=0;
 }
 const scale=p.type==='pack'&&p.unit==='ks'&&p.levelProfile?.ml||1;
 const unit=scale===1?p.unit:'ml';
 quantityId=id;quantityBase={qty:p.qty,minimum:p.minimum,unit:p.unit,updatedAt:p.updatedAt,scale};
 $('quantityTitle').textContent=p.name;
 $('quantityLabel').childNodes[0].textContent='Aktuální množství ('+unit+')';
 $('minimumLabel').childNodes[0].textContent='Minimální zásoba ('+unit+')';
 $('quantityValue').value=+(p.qty*scale).toFixed(6);
 $('minimum').value=+(p.minimum*scale).toFixed(6);
 if(p.type==='container')$('quantityValue').max=p.capacity;else $('quantityValue').removeAttribute('max');
 if(Amounts.weighed(p)){$('stockMassUnit').value=Amounts.preferred(p);changeStockUnit();}
 $('quantityDialog').showModal();
}
function quantityInput(id,key){
 const n=Number($(id).value),base=quantityBase;
 return n===+(base[key]*base.scale).toFixed(8)?base[key]:+(n/base.scale).toFixed(8);
}
function renderCloud(){$('syncNow').disabled=syncBusy;show('cloudForm',!cloud.active);show('cloudActions',cloud.active);show('cloudConflict',!!conflict&&cloud.writer);if(cloud.active){$('signedIn').textContent=`${cloud.config.email} · ${cloud.role==='owner'?'Správce':'Pouze čtení'}`;$('deviceMode').value=cloud.writer?'writer':'reader';$('deviceMode').disabled=cloud.role!=='owner';}else if(cloud.config){$('cloudUrl').value=cloud.config.url;$('cloudKey').value=cloud.config.key;$('cloudEmail').value=cloud.config.email||'';}}
let syncAgain=false,cloudError=false,cloudReady=false;
const hasMedia=p=>p.refs?.length||p.calibration?.empty||p.calibration?.half||p.calibration?.full;
const mediaOf=p=>({refs:p.refs||[],calibration:p.calibration||{}});
function stampMedia(p){return {version:p.mediaVersion,refs:p.refs?.length||0,cal:['empty','half','full'].filter(k=>!!p.calibration?.[k]).join(',')};}
function verifiedMedia(p,remote){
 const old=state.mediaVerified?.[p?.id];return !!p&&p.mediaVersion===remote.mediaVersion&&old?.version===remote.mediaVersion&&sameData(old,stampMedia(p))&&validMedia(mediaOf(p));
}
function validMedia(data){return Array.isArray(data?.refs)&&data.refs.length<=20&&data.refs.every(r=>safePhoto(r.photo))&&data.calibration&&['empty','half','full'].every(k=>{const c=data.calibration[k];return !c||safePhoto(c.photo)&&c.data?.length===48*64*4;});}
function needsMedia(remote){return remote.payload.products.some(p=>p.mediaVersion&&!verifiedMedia(state.products.find(x=>x.id===p.id),p));}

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
    if(!p.mediaVersion||(!force&&state.cloudProject===project&&verifiedMedia(old,p)))continue;
    const data=await cloud.media(p);
    if(!validMedia(data))throw Error('Poškozené reference pro '+p.name);
    media.set(p.id,data);
  }
  if(!cloud.writer||project!==cloud.project)return false;
  if(seq!==editSeq||draft||confirmBusy||stockBusy||$('quantityDialog').open||$('scanReview').open){
    if(seq!==editSeq)conflictNotice(remote);
    else status('Dokonči úpravu. Pak načtu změny z druhého telefonu.');
    return false;
  }
  resetScan();
  Store.adopt(state,remote.payload,media);
  state.mediaVerified=Object.fromEntries(state.products.filter(p=>p.mediaVersion).map(p=>[p.id,stampMedia(p)]));
  state.cloudProject=project;state.cloudRev=remote.revision;
  await persist();modelProducts(visionConfig());return true;
}
async function sync(){
  if(!cloud.active)return;
  if(stockBusy){syncAgain=true;return;}
  if(syncBusy){syncAgain=true;return;}
  if(!navigator.onLine){status('Bez internetu. Poslední data jsou dostupná lokálně.');return;}
  syncBusy=true;renderCloud();
  const project=cloud.project;
  try{
    await saveChain;
    const remote=await cloud.pull();
    if(stockBusy){syncAgain=true;return;}
    cloudError=false;cloudReady=true;
    if(!cloud.active||cloud.project!==project)return;
    if(!cloud.writer){
      conflict=null;
      await cloud.syncMedia(remote,validMedia);
      status('Rodinný náhled · '+remote.payload.products.reduce((n,p)=>n+(cloud.cachedMedia(p).refs?.length||0),0)+' referenčních fotek · '+new Date(remote.updated_at).toLocaleString('cs-CZ'));return;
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
    if(!state.dirty&&needsMedia(remote)&&!await loadInventory(remote))return;
    if(migrationPending())await persist(true);
    if(state.dirty){
      const seq=editSeq,payload=Store.snapshot(state),versions=new Map(remote.payload.products.map(p=>[p.id,p.mediaVersion]));
      const changes=state.products.filter(p=>p.mediaVersion&&versions.get(p.id)!==p.mediaVersion)
        .map(p=>({id:p.id,version:p.mediaVersion,media:mediaOf(p)}));
      if(changes.length)status('Zálohuji reference a kalibraci…');
      const sent=await cloud.push(payload,state.cloudRev,changes);
      if(!cloud.writer||project!==cloud.project)return;
      state.cloudRev=sent.revision;
      state.mediaVerified={...state.mediaVerified};
      for(const c of changes){const product=state.products.find(p=>p.id===c.id&&p.mediaVersion===c.version);if(product)state.mediaVerified[product.id]=stampMedia(product);}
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
    if(syncAgain&&!stockBusy){syncAgain=false;if(!conflict&&!cloudError)sync();}
  }
}
function sameData(a,b){
  if(a===b)return true;
  if(!a||!b||typeof a!=='object'||typeof b!=='object'||Array.isArray(a)!==Array.isArray(b))return false;
  const keys=Object.keys(a);
  return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&sameData(a[k],b[k]));
}
async function resolveConflict(useLocal){
  if(!cloud.writer||!conflict||syncBusy||stockBusy)return;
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
function on(id,event,fn){$(id).addEventListener(event,e=>{if(stockBusy){e.preventDefault?.();return;}try{Promise.resolve(fn(e)).catch(err=>toast(err.message||String(err),true));}catch(err){toast(err.message||String(err),true);}});}
function bind(){
 on('stockMassUnit','change',changeStockUnit);
 on('stockPackAdd','click',()=>editFromStock('add'));
 on('stockPackSet','click',()=>editFromStock('set'));
 on('massUnit','change',refreshReview);
 for(const id of ['massTaken','massLeft'])on(id,'input',()=>massInput(id));
 on('massSlider','input',()=>{
  const p=reviewProduct(),t=packTarget(p),gr=Amounts.convert(Number($('massSlider').value),p.unit,'g');
  const top=review.op==='remove'?t.old:t.cap;
  $('reviewAmount').value=Number($('massSlider').value)===top?top:Math.min(top,Amounts.convert(Math.round(gr),'g',p.unit));
  refreshReview();
 });
 on('step','input',()=>syncSize('step'));on('catalogAmount','input',()=>syncSize('catalogAmount'));
 document.addEventListener('click',e=>{const b=e.target.closest('button');if(!b||stockBusy)return;if(b.dataset.nav)go(b.dataset.nav);if(b.dataset.gallery)showGallery(b.dataset.gallery);if(b.dataset.edit)openEditor(b.dataset.edit).catch(e=>toast(e.message,true));if(b.dataset.qty)openQuantity(b.dataset.qty);if(b.dataset.splitProduct)splitStockPack(b.dataset.splitProduct,b.dataset.splitPack).catch(e=>toast(e.message,true));if(b.dataset.delref!==undefined&&draft){draft.refs.splice(Number(b.dataset.delref),1);renderEditor();}if(b.dataset.dshop&&canEdit()){state.shopping=state.shopping.filter(x=>x.id!==b.dataset.dshop);persist(true).then(render).catch(()=>{});}});document.addEventListener('change',e=>{const k=e.target.dataset.shop;if(!k||readonly()||stockBusy)return;let item=state.shopping.find(x=>x.id===k);if(!item){item={id:k,name:state.products.find(p=>p.id===k.slice(5))?.name||'',done:false};state.shopping.push(item);}item.done=e.target.checked;persist(true).then(render).catch(()=>{});});
on('receiptUndo','click',async()=>{guard();if(confirmBusy)return;const current=state.history[0];if(!current||current.id!==$('receiptUndo').dataset.entry||current.mode==='undo'||current.undone)return;if(!confirm('Vrátit poslední změnu: '+current.name+' · '+stockReceiptText(current)+'?'))return;resetScan();const entry=await commitLocal(work=>undoSameUnit(work));announceEntry(entry);if(page==='scan')receipt(entry);});
on('scanManual','click',()=>{if(armed)openReview(armed,weakMatch?.p||null,weakMatch?.estimate||null);});
on('scanReview','close',()=>{const v=$('reviewLive');v.pause();v.srcObject=null;});on('reviewProduct','change',()=>{updateReview();if(reviewProduct())$('reviewChoice').open=false;});on('reviewSearch','input',()=>{
 const sel=$('reviewProduct'),old=sel.value,matches=Amounts.search(state.products,$('reviewSearch').value);
 sel.innerHTML='<option value="">Vyber výrobek</option>'+matches.map(p=>'<option value="'+esc(p.id)+'">'+esc(p.name)+'</option>').join('');
 sel.value=matches.some(p=>p.id===old)?old:matches.length===1?matches[0].id:'';if(sel.value!==old)updateReview();
});on('reviewPackTarget','change',packTargetChanged);on('reviewPackPrevious','input',refreshReview);on('reviewPackCount','input',refreshReview);on('reviewPackEstimate','click',packEstimateReview);on('reviewPackQuick','click',e=>{const b=e.target.closest('button[data-percent]');if(b)setPackFraction(Number(b.dataset.percent)/100);});const surfaceTouch=(e)=>{if(!review?.surface||review.busy||e.type==='pointermove'&&!e.buttons)return;const rect=$('surfaceOverlay').getBoundingClientRect();if(!rect.height)return;$('surfaceSlider').value=Math.round(Math.max(0,Math.min(1,(e.clientY-rect.top)/rect.height))*1000);adjustSurface();};on('surfaceOverlay','pointerdown',e=>{if(review?.surface){e.preventDefault();$('surfaceOverlay').setPointerCapture?.(e.pointerId);surfaceTouch(e);}});on('surfaceOverlay','pointermove',surfaceTouch);for(const id of ['surfaceSlider','surfaceTop','surfaceBottom'])on(id,'input',adjustSurface);on('reviewAmount','input',refreshReview);on('reviewCapture','click',captureReview);on('reviewZero','click',()=>{$('reviewAmount').value=0;refreshReview();});on('galleryClose','click',()=>$('gallery').close());on('reviewSubmitForm','submit',submitReview);on('reviewCancel','click',()=>{review=null;$('scanReview').close();resetScan();});on('scanReview','cancel',e=>{e.preventDefault();review=null;$('scanReview').close();resetScan();});
on('testLevel','click',testEditorLevel);on('useLevel','click',()=>{if(!draft||!editorLevel?.stable)return;const cap=Number($('capacity').value);if(!Number.isFinite(cap)||cap<=0)throw Error('Zadej kapacitu nádoby.');$('containerCurrent').value=Math.round(cap*editorLevel.fraction*100)/100;$('levelTestResult').textContent='Odhad je připravený. Potvrdíš ho tlačítkem Uložit produkt.';});
on('photoToggle','click',()=>{if(photoWanted){photoWanted=false;if(activeVideo===$('photoVideo'))stopCamera();renderPhotoControls();return;}return startPhotoLab();});
on('photoSwitch','click',()=>{guard();photoWanted=true;return switchCamera($('photoVideo'),$('photoBox'));});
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
on('editorCameraToggle','click',()=>activeVideo===$('editorVideo')?stopCamera():startCamera($('editorVideo'),$('editorCameraBox')));on('cameraSwitch','click',()=>switchCamera($('video'),$('cameraBox')));on('editorCameraSwitch','click',()=>switchCamera($('editorVideo'),$('editorCameraBox')));on('mirrorMain','click',toggleMirror);on('mirrorEditor','click',toggleMirror);on('readLabel','click',()=>readEditorOCR());on('ocrPhoto','change',async e=>{const f=e.target.files[0];e.target.value='';if(f){stopCamera();await readEditorOCR(f);}});on('scanEAN','click',startEAN);on('catalogLookup','click',()=>lookupEditorCode($('barcode').value.trim(),true));on('barcode','change',()=>lookupEditorCode($('barcode').value.trim()));on('catalogAttach','click',attachCatalog);on('catalogAdd','change',()=>{show('catalogCountRow',$('catalogAdd').checked);firstFill();});on('unit','change',changeEditorUnit);on('eanFile','change',async e=>{const file=e.target.files[0];e.target.value='';if(!file||!draft)return;const opened=draft;stopCamera();$('eanInfo').textContent='Čtu kód z fotografie…';try{const code=await PantryCodes.readFile(file);if(draft!==opened)return;if(code){appendEAN(code);}else $('eanInfo').textContent='Kód nerozpoznán. Vyfoť jej znovu ostře, celý a bez odlesku nebo jej zadej ručně.';}catch(err){if(draft===opened)$('eanInfo').textContent=err.message;}});on('cancelEAN','click',()=>{stopEAN();cameraMessage($('editorVideo'),'Načítání EAN ukončeno.');});on('newScan','click',()=>beginScan());on('mode','click',e=>{const b=e.target.closest('button[data-mode]');if(b&&!b.disabled)return beginScan(b.dataset.mode);});
on('captureBackground','click',async()=>{guard();if(page!=='scan')go('scan');if(activeVideo!==$('video'))await startCamera($('video'),$('cameraBox'));const t=Date.now();while(!cameraReady&&Date.now()-t<12000)await new Promise(r=>setTimeout(r,150));if(!cameraReady)throw Error('Kamera není připravena.');resetScan();if(!confirm('Je před kamerou prázdné pozadí bez předmětu?'))return;const pixels=Vision.pixels(Vision.frame($('video'),$('cameraBox')));state.background=Vision.descriptor(pixels);state.backgroundPixels=Array.from(pixels);state.backgroundFacing=facing;state.wideBackground=WideVision.background(WideVision.fromCanvas(WideVision.capture($('video'))));state.wideBackgroundFacing=facing;modelCache.clear();prepared=null;await persist();renderManual();resetScan();toast('Prázdné pozadí naučeno.');});
on('addProduct','click',()=>openEditor());on('closeEditor','click',closeEditor);on('editor','cancel',e=>{e.preventDefault();closeEditor();});on('type','change',renderEditor);
 on('startLevel','click',liveEditor);on('bottleMode','change',editorTools);
 on('unit','change',()=>{$('bottleMode').checked=['ml','l'].includes($('unit').value);editorTools();});
 on('pointCancel','click',()=>{pointShot=null;show('pointEdit',false);});on('pointSnap','click',takePoint);on('pointAccept','click',acceptPoint);
 on('pointLine','input',()=>{if(pointShot)pointShot.marked=true;pointRead();});
 const mark=e=>{if(!pointShot||e.type==='pointermove'&&!e.buttons)return;const rect=$('pointFrame').getBoundingClientRect();if(!rect.height)return;
 $('pointLine').value=Math.round(1000*(e.clientY-rect.top)/rect.height);pointShot.marked=true;pointRead();};
 on('pointFrame','pointerdown',mark);on('pointFrame','pointermove',mark);
 on('firstFull','click',()=>{$('firstPct').value=100;firstFill();});
 on('firstMeasure','click',async()=>{$('bottleMode').checked=true;editorTools();await liveEditor();});
 for(const k of ['firstPct','bottleMl','catalogCount','catalogAmount'])on(k,'input',firstFill);
 on('name','change',()=>{if(isOil($('name').value)){$('bottleMode').checked=true;editorTools();}});
 on('reviewShowLive','click',async()=>{
  if(!review||!cameraReady||activeVideo!==$('video')||!stream){$('reviewPhotoInfo').textContent='Kamera neběží. Vrať se na kameru a spusť nový sken.';return;}
  const v=$('reviewLive');v.srcObject=stream;review.photo=null;review.frames=[];review.surface=null;$('reviewAmount').value='';refreshReview();show('reviewPhoto',false);show('surfaceControls',false);show('surfaceOverlay',false);
  await v.play();$('reviewPhotoInfo').textContent='Ukaž celý obal a klepni na Zachytit a změřit.';
 });
 on('measureBottle','click',()=>{bottleScan();$('containerReview').scrollIntoView({block:'start'});});on('scanMl','input',refreshReview);
 on('exactMl','input',()=>{const v=$('exactMl').value;$('reviewAmount').value=v===''?'':Math.round(Number(v)/Number($('scanMl').value)*10000)/10000;refreshReview();});on('captureRef','click',()=>addRef(wideEditorFrame()));on('refUpload','change',async e=>{await uploadRef(e.target.files);e.target.value='';});for(const k of ['empty','half','full']){on('capture'+k[0].toUpperCase()+k.slice(1),'click',()=>calibrate(k,cameraFrame(),wideEditorFrame()));on(k+'Upload','change',async e=>{if(e.target.files[0]){const f=e.target.files[0];await calibrate(k,await Vision.fromFile(f),await WideVision.fromFile(f));}e.target.value='';});}
on('productForm','submit',async e=>{e.preventDefault();guard();if(!draft)return;const prev=state.products.find(p=>p.id===draft.id);for(const k of ['name','category','type','unit','barcode','keywords','expiry','location'])draft[k]=$(k).value.trim();for(const k of ['step','capacity'])draft[k]=Number($(k).value);if(draft.type==='pack'){
  const ml=Number($('bottleMl').value);
  draft.levelProfile={...draft.levelProfile,enabled:$('bottleMode').checked,ml:draft.unit==='ks'&&ml>0?ml:null};
 }
 if(pointShot)throw Error('Nejdřív potvrď kalibrační bod nebo zruš snímek.');if(!draft.name)throw Error('Zadej název.');const rawCodes=[draft.barcode,...$('barcodeAliases').value.split(/[,;\s]+/)].filter(Boolean);
 if(rawCodes.some(c=>!Vision.validEAN(c)))throw Error('EAN/UPC nemá platný kontrolní součet.');
 draft.barcodes=[...new Map(rawCodes.map(c=>[normalizeCode(c),c])).values()];if(draft.barcodes.length>50)throw Error('Nejvýše 50 EAN na kartě.');
 if(!draft.barcode)draft.barcode=draft.barcodes[0]||'';
 if(state.products.some(p=>p.id!==draft.id&&productCodes(p).some(c=>productCodes(draft).includes(c))))throw Error('Tento čárový kód je již použitý.');const weight=Amounts.weighed(draft);
 if(prev?.qty>0&&prev.unit!==draft.unit&&!weight)throw Error('Tuto změnu jednotek nelze přepočítat. Kusy s hmotností eviduj v g nebo kg.');
 if(draft.type==='container'&&prev?.type==='pack'&&Store.packs(prev).length){if(!confirm('Převod na nádobu zruší rozlišení jednotlivých balení. Pokračovat?'))return;draft.packages=[];}if(draft.type==='container'&&draft.qty>draft.capacity)throw Error('Aktuální množství přesahuje kapacitu. Nejdříve uprav množství.');const input=$('containerCurrent').value.trim(),amount=draft.type==='container'&&input!==''?Number(input):null;if(amount!==null&&(!Number.isFinite(amount)||amount<0||amount>draft.capacity))throw Error('Aktuální obsah musí být mezi nulou a kapacitou nádoby.');const catalogAdd=catalogContext?.add&&$('catalogAdd').checked&&draft.type==='pack';
 const catCode=catalogContext?.code,catCount=Number($('catalogCount').value);
 let catAmount=Number($('catalogAmount').value),rescale=false;
 if(weight){
  const chosen=draft.unit;
  const {scale,...sizes}=Amounts.byWeight(prev,chosen,draft.step);
  rescale=!!prev&&prev.unit!==sizes.unit;
  if(rescale&&prev.qty>0&&prev.unit==='ks'&&!confirm('Přepočítat '+fmt(prev.qty,'ks')+' na '+fmt(sizes.qty,sizes.unit)+'? Každý kus bude mít '+fmt(sizes.step,sizes.unit)+'. Přepočítá se i minimum.'))return;
  Object.assign(draft,sizes);
  draft.levelProfile={...draft.levelProfile,massUnit:chosen,enabled:$('bottleMode').checked,ml:null};
  catAmount=Amounts.convert(catAmount,chosen,sizes.unit);
  if(draft.barcode&&(!prev||rescale||draft.step!==prev.step)){
   draft.packSizes={...draft.packSizes,[PantryCatalog.key(draft.barcode)]:{amount:draft.step,unit:draft.unit}};
  }
 }
 if(catCode&&productCodes(draft).includes(normalizeCode(catCode))&&draft.type==='pack'&&Number.isFinite(catAmount)&&catAmount>0){draft.packSizes={...draft.packSizes,[PantryCatalog.key(catCode)]:{amount:catAmount,unit:draft.unit}};}
 const firstFraction=catalogAdd&&draft.levelProfile.enabled?Number($('firstPct').value)/100:1;
 if(catalogAdd&&!(firstFraction>0&&firstFraction<=1)){$('fillPanel').scrollIntoView({block:'center'});throw Error('Vyber plné balení, změř hladinu nebo zadej zbývající procenta.');}
 if(catalogAdd&&draft.unit==='ks'&&draft.levelProfile.enabled&&!draft.levelProfile.ml){$('volumeRow').scrollIntoView({block:'center'});throw Error('Zadej objem jednoho kusu v ml.');}
 if(catalogAdd&&!prev)draft.step=catAmount;
 if(catalogAdd&&(!Number.isInteger(catCount)||catCount<1||catCount>100))throw Error('Zadej počet balení od 1 do 100.');
 if(catalogAdd&&(!Number.isFinite(catAmount)||catAmount<=0))throw Error('Zadej množství tohoto balení.');
 newMediaKey(draft,prev);draft.updatedAt=Store.now();const savedDraft=structuredClone(draft);const entry=await commitLocal(work=>{const old=work.products.find(p=>p.id===savedDraft.id);if(old){if(old.updatedAt!==prev?.updatedAt||old.qty!==prev?.qty||old.unit!==prev?.unit)throw Error('Karta se mezitím změnila. Otevři ji znovu.');
 if(!rescale){savedDraft.minimum=old.minimum;savedDraft.qty=old.qty;if(savedDraft.type==='pack'&&old.type==='pack'){savedDraft.packages=old.packages;savedDraft.packLevelSamples=old.packLevelSamples;}}work.products[work.products.indexOf(old)]=savedDraft;}else work.products.push(savedDraft);if(catalogAdd){const h=Store.packChange(work,savedDraft.id,{target:'new',capacity:catAmount,remaining:catAmount*firstFraction,count:catCount,code:catCode||'',operationId:Store.id()});if(!Store.low(savedDraft))work.shopping=work.shopping.filter(x=>x.id!=='auto:'+savedDraft.id);return h;}if(amount!==null&&amount!==savedDraft.qty)return Store.change(work,savedDraft.id,'set',amount);return null;});await closeEditor();modelProducts(visionConfig());render();if(page==='scan'){renderManual();resetScan();}if(entry)announceEntry(entry);else toast('Potravina uložena.');});on('deleteProduct','click',async()=>{guard();if(!draft||!confirm('Smazat produkt, zásobu, fotky a kalibraci? Historie zůstane.'))return;state.products=state.products.filter(p=>p.id!==draft.id);state.shopping=state.shopping.filter(s=>s.id!=='auto:'+draft.id);await persist(true);await closeEditor();selection=null;render();toast('Produkt smazán.');});on('searchStock','input',renderStock);on('searchLibrary','input',renderLibrary);on('stockFilter','change',renderStock);on('closeQuantity','click',()=>$('quantityDialog').close());on('quantityForm','submit',async e=>{e.preventDefault();if(confirmBusy)return;const p=state.products.find(p=>p.id===quantityId),fromScan=quantityFromScan;confirmBusy=true;try{const entry=await record(p,'set',quantityInput('quantityValue','qty'),quantityInput('minimum','minimum'));if(fromScan){disarm();receipt(entry);}quantityFromScan=false;$('quantityDialog').close();}finally{confirmBusy=false;setScanButtons();}});on('quantityDialog','close',()=>{quantityFromScan=false;});on('shoppingForm','submit',async e=>{e.preventDefault();guard();const name=$('shoppingText').value.trim();if(!name)return;state.shopping.push({id:Store.id(),name,done:false});$('shoppingText').value='';await persist(true);renderShopping();});
on('undo','click',async()=>{guard();const h=await commitLocal(work=>undoSameUnit(work));announceEntry(h);});on('export','click',()=>{guard();const blob=new Blob([JSON.stringify({version:1,exportedAt:Store.now(),data:state})],{type:'application/json'});const url=URL.createObjectURL(blob);const a=document.createElement('a');a.href=url;a.download='spajz-zaloha-'+new Date().toISOString().slice(0,10)+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),5000);});on('import','change',async e=>{guard();const f=e.target.files[0];if(!f)return;e.target.value='';let parsed=JSON.parse(await f.text()),incoming=parsed.data||parsed;if(!Store.valid(incoming))throw Error('Neplatná záloha.');for(const p of incoming.products){p.refs=Array.isArray(p.refs)?p.refs.filter(r=>safePhoto(r.photo)&&r.feature&&Array.isArray(r.feature.hist)&&r.feature.hist.length===24&&Array.isArray(r.feature.grid)&&r.feature.grid.length===100&&Array.isArray(r.feature.edges)&&r.feature.edges.length===8).slice(0,20):[];p.calibration=p.calibration||{};for(const k of ['empty','half','full'])if(p.calibration[k]&&(!safePhoto(p.calibration[k].photo)||p.calibration[k].data?.length!==48*64*4))delete p.calibration[k];}if(!confirm('Nahradit všechny místní zásoby a referenční fotky zálohou?'))return;for(const p of incoming.products)newMediaKey(p,null);const rev=state.cloudRev,project=state.cloudProject;state={...Store.blank(),...incoming,cloudRev:rev,cloudProject:project};await persist(true);render();toast('Záloha obnovena.');});on('sensitivity','input',async()=>{state.sensitivity=Number($('sensitivity').value);$('sensitivityLabel').textContent=state.sensitivity+' %';await persist();});for(const k of Object.keys(Vision.visionDefaults))on(k,'input',async()=>{state.vision={...visionConfig(),[k]:Number($(k).value)};$(k+'Value').textContent=state.vision[k];clearPhotoCycle();photoLast=0;photoPaintAt=0;savePhotoSettings();if(page==='settings'&&!photoWanted&&['brightness','contrast','gamma','saturation'].includes(k))startPhotoLab();});on('resetVision','click',async()=>{state.vision={...Vision.visionDefaults};state.sensitivity=80;state.autoPhoto=true;state.antiGlare=true;state.photoView='best';state.hardwareEV={};if(hardware?.range){hardware.base=0;restoreExposure();}clearPhotoCycle();photoLast=0;photoPaintAt=0;updateVisionControls();await persist();});on('ocrEnabled','change',async()=>{state.ocrEnabled=$('ocrEnabled').checked;clearOCR();await persist();});on('stationMode','change',async()=>{
  state.stationMode=$('stationMode').checked;stationPaused=false;
  streamRetryAt=0;wakeRetryAt=0;retryCount=0;
  stationWatch();await persist();
});
on('cloudForm','submit',async e=>{e.preventDefault();if(!navigator.onLine)throw Error('Přihlášení vyžaduje internet.');const btn=e.target.querySelector('button');btn.disabled=true;try{await cloud.signIn($('cloudUrl').value,$('cloudKey').value,$('cloudEmail').value,$('cloudPassword').value);$('cloudPassword').value='';if(cloud.role==='owner'){cloud.mode='writer';await cloud.persist();}await stopCamera();go('settings');await sync();if(!cloud.writer)go('stock');else if(!conflict&&!cloudError)go('scan');toast('Přihlášení úspěšné.');}catch(e){status('Přihlášení se nepodařilo: '+e.message);throw e;}finally{btn.disabled=false;}});on('deviceMode','change',async()=>{if(cloud.role!=='owner')return;if(syncBusy){renderCloud();throw Error('Počkej na dokončení synchronizace.');}cloud.mode=$('deviceMode').value;await cloud.persist();render();await sync();});on('syncNow','click',sync);on('logout','click',async()=>{if(!confirm('Odhlásit se z rodinné databáze?'))return;if(syncBusy)throw Error('Počkej na dokončení synchronizace.');if(cloud.role==='viewer')familyEntry=true;await cloud.logout();conflict=null;cloudReady=false;cloudError=false;go('settings');status(familyEntry?'Přihlas se svým účtem. Uvidíš domácí zásoby a nákupní seznam.':'Odhlášeno. Lokální data stanice zůstávají.');});on('takeRemote','click',()=>resolveConflict(false));on('publishLocal','click',()=>resolveConflict(true));on('copyLink','click',async()=>{const url=new URL(location.href);url.hash=new URLSearchParams({nahled:'1',u:cloud.config.url,k:cloud.config.key}).toString();try{await navigator.clipboard.writeText(url.href);toast('Odkaz zkopírován. Přístup stále vyžaduje vlastní účet.');}catch{prompt('Zkopíruj tento odkaz:',url.href);}});window.addEventListener('online',()=>{updateHeader();sync();});window.addEventListener('offline',()=>{updateHeader();status('Bez internetu.');});document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible'){sync();}});setInterval(()=>{if(cloud.active&&document.visibilityState==='visible')sync();},7000);
}
(async()=>{try{state=await Store.read('state')||Store.blank();if(!state.visionV5){state.visionV5=true;state.vision={...Vision.visionDefaults,...state.vision,structureWeight:45,minStructure:62,margin:6,stability:2};state.sensitivity=80;state.ocrEnabled=true;await persist();}if(!state.visionV3){state.visionV3=true;state.vision={...Vision.visionDefaults};state.sensitivity=80;state.stationMode=state.stationMode!==false;await persist();}await cloud.load();if(!state.visionV8){state.visionV8=true;await persist();}if(!state.photoV7){state.photoV7=true;state.autoPhoto=true;state.antiGlare=true;state.photoView='best';await persist();}bind();bindStation();renderFacing();updateVisionControls();const params=new URLSearchParams(location.hash.slice(1));if(familyLogin()){
  if(params.has('u')&&params.has('k')){
    $('cloudUrl').value=params.get('u');$('cloudKey').value=params.get('k');
    history.replaceState(null,'',location.pathname+location.search+'#nahled');
  }
  go('settings');status('Přihlas se svým účtem. Uvidíš domácí zásoby a nákupní seznam.');
}else if(!cloud.active&&params.has('u')&&params.has('k')){$('cloudUrl').value=params.get('u');$('cloudKey').value=params.get('k');history.replaceState(null,'',location.pathname+location.search);go('settings');}else go(readonly()?'stock':'scan');if(cloud.active)sync();if('serviceWorker' in navigator&&window.isSecureContext){navigator.serviceWorker.register('./sw.js').then(()=>navigator.serviceWorker.ready).then(()=>$('offlineStatus').textContent='Offline režim je připraven.').catch(e=>$('offlineStatus').textContent='Offline cache se nepodařila: '+e.message);}else $('offlineStatus').textContent='Pro kameru a instalaci je nutné HTTPS.';}catch(e){toast('Aplikace nemohla načíst lokální databázi: '+e.message,true);}})();


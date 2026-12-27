(function(root){'use strict';const now=()=>new Date().toISOString();const id=()=>crypto.randomUUID?.()||`${Date.now()}-${Math.random().toString(36).slice(2)}`;const rnd=n=>Math.round(Number(n)*10000)/10000;const blank=()=>({version:1,products:[],history:[],shopping:[],sensitivity:75,dirty:false,cloudRev:null,cloudProject:null});
const packs=p=>Array.isArray(p.packages)?p.packages:[];
const sum=p=>rnd(packs(p).reduce((a,b)=>a+b.remaining,0));
const untracked=p=>Math.max(0,rnd(p.qty-sum(p)));
const validPackages=p=>p.packages===undefined||Array.isArray(p.packages)&&p.packages.length<=500&&new Set(p.packages.map(x=>x?.id)).size===p.packages.length&&p.packages.every(x=>x&&typeof x.id==='string'&&Number.isFinite(x.capacity)&&x.capacity>0&&Number.isFinite(x.remaining)&&x.remaining>0&&x.remaining<=x.capacity&&typeof x.opened==='boolean')&&sum(p)<=rnd(p.qty)+.0001;
function change(state,productId,mode,value,expiry,packageOverride){
 const p=state.products.find(x=>x.id===productId);if(!p)throw Error('Potravina neexistuje.');
 const n=Number(value);if(!Number.isFinite(n)||n<0)throw Error('Množství musí být nezáporné číslo.');
 const before=Number(p.qty)||0;let after=mode==='add'?before+n:mode==='remove'?Math.max(0,before-n):n;
 if(p.type==='container')after=Math.min(after,p.capacity);after=rnd(after);
 const oldExpiry=p.expiry||'',beforePackages=structuredClone(packs(p));
 const afterPackages=packageOverride!==undefined?structuredClone(packageOverride):p.type!=='pack'||after<sum(p)?[]:beforePackages;
 if(!validPackages({...p,qty:after,packages:afterPackages}))throw Error('Množství nesouhlasí s baleními.');
 p.qty=after;if(p.packages!==undefined||afterPackages.length||packageOverride!==undefined)p.packages=afterPackages;
 if(expiry!==undefined)p.expiry=expiry;p.updatedAt=now();
 const entry={id:id(),productId:p.id,name:p.name,unit:p.unit,mode,before,after,oldExpiry,expiry:p.expiry||'',at:p.updatedAt};
 if(beforePackages.length||afterPackages.length||packageOverride!==undefined){entry.beforePackages=beforePackages;entry.afterPackages=afterPackages;}
 state.history.unshift(entry);state.history=state.history.slice(0,1000);state.dirty=true;return entry;
}
function packChange(state,productId,opt){
 const existing=opt.operationId&&state.history.find(h=>h.operationId===opt.operationId);if(existing)throw Error('Tato změna už byla uložena.');
 const p=state.products.find(x=>x.id===productId);if(!p||p.type!=='pack')throw Error('Výrobek není balení.');
 const next=structuredClone(packs(p)),n=rnd(opt.remaining),cap=rnd(opt.capacity),old=rnd(opt.previous);
 if(!Number.isFinite(cap)||cap<=0||!Number.isFinite(n)||n<0||n>cap)throw Error('Množství musí být mezi nulou a kapacitou balení.');
 let delta=0,mode='set',packId=opt.target;
 if(opt.target==='new'){
   if(n<=0)throw Error('Prázdné nové balení nelze přidat.');
   const count=opt.count===undefined?1:Number(opt.count);
   if(!Number.isInteger(count)||count<1||count>100)throw Error('Počet balení musí být celé číslo od 1 do 100.');
   if(next.length+count>500)throw Error('Nejvýše 500 evidovaných balení na kartě.');
   for(let i=0;i<count;i++){const pid=id();if(i===0)packId=pid;next.push({id:pid,capacity:cap,remaining:n,opened:n<cap||!!opt.opened,code:opt.code||'',createdAt:now()});}
   delta=rnd(n*count);mode='add';
 }else if(opt.target==='legacy'){
   if(!Number.isFinite(old)||old<=0||old>cap||old>untracked(p))throw Error('Původní množství přesahuje nerozlišenou zásobu.');
   if(opt.mode==='remove'&&n>old)throw Error('Při odebrání nemůže obsah růst.');
   if(n>0){if(next.length>=500)throw Error('Nejvýše 500 evidovaných balení na kartě.');packId=id();next.push({id:packId,capacity:cap,remaining:n,opened:n<cap||!!opt.opened,code:opt.code||'',createdAt:now()});}
   delta=n-old;mode=opt.mode==='remove'?'remove':'set';
 }else{
   const i=next.findIndex(x=>x.id===opt.target);if(i<0)throw Error('Balení už není v zásobách. Vyber znovu.');
   const x=next[i];if(x.remaining!==old||x.capacity!==cap)throw Error('Obsah balení se mezitím změnil.');
   if(opt.mode==='remove'&&n>old)throw Error('Při odebrání nemůže obsah růst.');
   delta=n-old;mode=opt.mode==='remove'?'remove':'set';
   if(n===0)next.splice(i,1);else next[i]={...x,remaining:n,opened:x.opened||n<cap||!!opt.opened};
 }
 const entry=change(state,productId,mode,mode==='add'?delta:mode==='remove'?-delta:rnd(p.qty+delta),undefined,next);
 entry.operationId=opt.operationId||id();entry.packId=packId;return entry;
}
// Explicit repair: do not infer whether a real multipack was one or several units.
function splitPack(state,productId,packId,count,expectedCapacity){
 const p=state.products.find(x=>x.id===productId),next=structuredClone(packs(p||{})),i=next.findIndex(x=>x.id===packId),x=next[i];
 count=Number(count);
 if(!p||p.type!=='pack'||!x||x.opened||x.remaining!==x.capacity||x.capacity!==expectedCapacity)throw Error('Balení se změnilo nebo není plné. Vyber znovu.');
 if(!Number.isInteger(count)||count<2||count>100||next.length+count-1>500)throw Error('Neplatný počet balení.');
 const capacity=rnd(x.capacity/count);
 if(capacity<=0||rnd(capacity*count)!==x.capacity)throw Error('Balení nelze přesně rozdělit na stejná množství.');
 next.splice(i,1,...Array.from({length:count},(_,j)=>({...x,id:j===0?x.id:id(),capacity,remaining:capacity})));
 // Fix the erroneous default only for a confirmed split and the matching size.
 const beforeSizing={step:p.step,packSizes:p.packSizes??null};
 const afterSizing=structuredClone(beforeSizing),key=String(x.code||p.barcode||'').replace(/^0+(?=\d)/,'');
 if(afterSizing.step===x.capacity&&(!x.code||!p.barcode||key===String(p.barcode).replace(/^0+(?=\d)/,'')))afterSizing.step=capacity;
 if(key&&afterSizing.packSizes?.[key]?.amount===x.capacity&&afterSizing.packSizes[key].unit===p.unit)afterSizing.packSizes[key].amount=capacity;
 const h=change(state,productId,'set',p.qty,undefined,next);
 if(JSON.stringify(beforeSizing)!==JSON.stringify(afterSizing)){
  h.beforeSizing=structuredClone(beforeSizing);h.afterSizing=structuredClone(afterSizing);p.step=afterSizing.step;if(afterSizing.packSizes!==null)p.packSizes=afterSizing.packSizes;
 }
 return h;
}
function samePacks(a,b){return a.length===b.length&&a.every((x,i)=>['id','capacity','remaining','opened','code','createdAt'].every(k=>x[k]===b[i]?.[k]));}
function sameSizing(a,b){if(a.step!==b.step)return false;const x=a.packSizes||{},y=b.packSizes||{};return Object.keys(x).length===Object.keys(y).length&&Object.keys(x).every(k=>x[k]?.amount===y[k]?.amount&&x[k]?.unit===y[k]?.unit);}
function undo(state){
 const h=state.history.find(x=>!x.undone&&x.mode!=='undo');if(!h)throw Error('Není co vrátit.');
 const p=state.products.find(x=>x.id===h.productId);if(!p||p.qty!==h.after||(p.expiry||'')!==h.expiry||(h.afterPackages&&!samePacks(packs(p),h.afterPackages)))throw Error('Položka byla mezitím změněna; uprav množství ručně.');
 if(h.afterSizing&&!sameSizing({step:p.step,packSizes:p.packSizes??null},h.afterSizing))throw Error('Velikost balení byla mezitím změněna.');
 if(h.afterMinimum!==undefined&&(p.minimum!==h.afterMinimum||!Number.isFinite(h.beforeMinimum)||h.beforeMinimum<0))throw Error('Minimum se mezitím změnilo.');
 const entry=change(state,p.id,'undo',h.before,h.oldExpiry,h.beforePackages??undefined);
 if(h.beforeMinimum!==undefined&&h.afterMinimum!==undefined)p.minimum=h.beforeMinimum;
 if(h.beforeSizing){p.step=h.beforeSizing.step;if(h.beforeSizing.packSizes===null)delete p.packSizes;else p.packSizes=structuredClone(h.beforeSizing.packSizes);}
 h.undone=true;return entry;
}
function snapshot(state){const pick=(o,keys)=>Object.fromEntries(keys.filter(k=>o[k]!==undefined).map(k=>[k,o[k]]));return{version:1,products:state.products.map(p=>pick(p,['id','name','category','type','unit','step','capacity','minimum','qty','barcode','barcodes','expiry','location','updatedAt','keywords','mediaVersion','packSizes','catalog','packages','packLevelSamples','levelProfile'])),history:state.history.slice(0,1000).map(h=>pick(h,['id','productId','name','unit','mode','before','after','oldExpiry','expiry','at','undone','beforePackages','afterPackages','operationId','packId','beforeSizing','afterSizing','beforeMinimum','afterMinimum'])),shopping:state.shopping.map(s=>pick(s,['id','name','done']))};}
function adopt(local,remote,media=new Map()){const refs=new Map(local.products.map(p=>[p.id,p]));local.products=remote.products.map(p=>({...p,refs:media.get(p.id)?.refs||refs.get(p.id)?.refs||[],calibration:media.get(p.id)?.calibration||refs.get(p.id)?.calibration||{},keywords:p.keywords??refs.get(p.id)?.keywords??''}));local.history=remote.history;local.shopping=remote.shopping;local.dirty=false;return local;}
function valid(data){return data&&data.version===1&&Array.isArray(data.products)&&Array.isArray(data.history)&&Array.isArray(data.shopping)&&data.products.every(p=>p&&typeof p.id==='string'&&typeof p.name==='string'&&Number.isFinite(p.qty)&&p.qty>=0&&['pack','container'].includes(p.type)&&typeof p.unit==='string'&&Number.isFinite(p.minimum)&&p.minimum>=0&&Number.isFinite(p.step)&&p.step>0&&Number.isFinite(p.capacity)&&p.capacity>0&&validPackages(p))&&data.shopping.every(s=>s&&typeof s.id==='string'&&typeof s.name==='string')&&data.history.every(h=>h&&typeof h.id==='string'&&typeof h.name==='string'&&Number.isFinite(h.before)&&Number.isFinite(h.after));}
function low(p){return p.qty<=p.minimum;}function expiring(p){if(!p.expiry||p.qty<=0)return false;const d=new Date(p.expiry+'T23:59:59');return d.getTime()-Date.now()<=7*864e5;}
let dbPromise;function open(){if(!dbPromise)dbPromise=new Promise((res,rej)=>{const r=indexedDB.open('chytry-spajz',1);r.onupgradeneeded=()=>r.result.createObjectStore('kv');r.onsuccess=()=>res(r.result);r.onerror=()=>rej(r.error);});return dbPromise;}
async function read(key){let db=await open();return new Promise((res,rej)=>{const t=db.transaction('kv','readonly');const q=t.objectStore('kv').get(key);q.onsuccess=()=>res(q.result);q.onerror=()=>rej(q.error);});}async function write(key,val){let db=await open();return new Promise((res,rej)=>{const t=db.transaction('kv','readwrite');t.objectStore('kv').put(val,key);t.oncomplete=res;t.onerror=()=>rej(t.error);t.onabort=()=>rej(t.error);});}
root.Store={now,id,blank,change,packChange,splitPack,packs,sum,untracked,undo,snapshot,adopt,valid,low,expiring,read,write};if(typeof module!=='undefined')module.exports=root.Store;
})(typeof window!=='undefined'?window:globalThis);


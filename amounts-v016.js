(function(root){
'use strict';
const mass=u=>u==='g'||u==='kg';
const weighed=p=>p?.type==='pack'&&mass(p.unit);
const factor=u=>u==='kg'?1000:1;
const round=n=>+n.toFixed(4);
const convert=(v,from,to)=>+(v*factor(from)/factor(to)).toFixed(8);
const preferred=p=>weighed(p)&&mass(p.levelProfile?.massUnit)?p.levelProfile.massUnit:p.unit;
const num=new Intl.NumberFormat('cs-CZ',{maximumFractionDigits:6});
function weight(amount,unit){
 const grams=convert(amount,unit,'g');
 return num.format(grams)+' g';
}
function equivalent(amount,unit){
 const g=convert(amount,unit,'g');
 return weight(g,'g')+' = '+num.format(g/1000)+' kg';
}
// Package capacity is a snapshot. Changing the default must not resize old bags.
function byWeight(prev,selected,step){
 if(!mass(selected)||!Number.isFinite(step)||step<=0)throw Error('Zadej hmotnost jednoho balení.');
 const unit=weighed(prev)?prev.unit:'g',size=convert(step,selected,unit);
 if(!Number.isFinite(size)||round(size)!==size)throw Error('Zadej hmotnost s menším počtem desetinných míst.');
 const scale=prev?.unit==='ks'?size:prev?.unit==='kg'&&unit==='g'?1000:1;
 if(prev?.qty>0&&!mass(prev.unit)&&prev.unit!=='ks')throw Error('Objem nelze převést na hmotnost bez znalosti hustoty.');
 if(prev?.unit==='ks'&&prev.qty>0&&prev.levelProfile?.ml)throw Error('Láhev se zadaným objemem nelze převést na gramy.');
 const res={unit,step:size,scale};
 if(!prev)return res;
 if(scale!==1||prev.unit!==unit){
  const n=x=>round(x*scale);
  res.qty=n(prev.qty);res.minimum=n(prev.minimum);
  if(prev.packages)res.packages=prev.packages.map(x=>({...x,capacity:n(x.capacity),remaining:n(x.remaining)}));
  if(prev.packLevelSamples)res.packLevelSamples=prev.packLevelSamples.map(x=>({...x,capacity:n(x.capacity)}));
  if(prev.packSizes)res.packSizes=Object.fromEntries(Object.entries(prev.packSizes).filter(([,v])=>v.unit===prev.unit).map(([k,v])=>[k,{...v,amount:n(v.amount),unit}]));
  if(res.packages?.some(x=>x.remaining<=0||x.capacity<x.remaining)||res.packages&&round(res.packages.reduce((s,x)=>s+x.remaining,0))>res.qty)throw Error('Stávající balení nelze přepočítat přesně.');
 }
 return res;
}
function readNumber(s){
 const t=String(s).trim().replace(/[\s\u00a0]/g,'').replace(',','.');
 return /^(?:\d+(?:\.\d*)?|\.\d+)$/.test(t)?Number(t):NaN;
}
function fromField(value,as,unit,cap,old,subtract){
 const v=readNumber(value);
 const qty=as==='ks'?v*cap:convert(v,as,unit);
 if(!Number.isFinite(qty)||qty<0||qty>(subtract?old:cap)+1e-8)return null;
 const n=subtract?old-qty:qty;
 return Math.abs(n-round(n))<1e-8?round(n):null;
}
function toField(n,as,unit,cap){
 const value=as==='ks'?n/cap:convert(n,unit,as);
 return String(+value.toFixed(8)).replace('.',',');
}
function fold(s){
 return String(s??'').toLocaleLowerCase('cs').normalize('NFKD').replace(/\p{M}+/gu,'').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
}
// One transposition, insertion, deletion or substitution for longer words.
// Never approximate a barcode or a short word.
function near(a,b){
 if(a.length<5||b.length<4||/\d/.test(a+b)||Math.abs(a.length-b.length)>1)return false;
 let i=0;while(i<a.length&&a[i]===b[i])i++;
 if(a.length!==b.length)return a.length>b.length?a.slice(i+1)===b.slice(i):a.slice(i)===b.slice(i+1);
 return a.slice(i+1)===b.slice(i+1)||a[i]===b[i+1]&&a[i+1]===b[i]&&a.slice(i+2)===b.slice(i+2);
}
function search(items,input){
 const query=fold(input),terms=query.split(' '),numeric=/^\d[\d ]*$/.test(query);
 const ranked=[];
 for(const p of items){
  const name=fold(p.name);
  let score=0;
  if(query){
   const codes=[p.barcode,...(p.barcodes||[])].filter(Boolean).map(String);
   const other=fold([p.category,p.location,p.keywords,p.brand,...Object.values(p.catalog||{}).flatMap(d=>[d?.name,d?.brand]),...codes].join(' '));
   const words=(name+' '+other).split(' ');
   if(numeric&&codes.some(c=>c.includes(query.replace(/ /g,''))))score=200;
   else{
    if(numeric&&query.replace(/ /g,'').length>=8)continue;
    const matches=terms.map(t=>name===t?30:name.startsWith(t)?22:name.includes(t)?16:other.includes(t)?8:words.some(w=>near(t,w))?1:0);
    if(matches.includes(0))continue;
    score=matches.reduce((a,b)=>a+b,0)+(name===query?100:name.startsWith(query)?35:0);
   }
  }
  ranked.push({p,score});
 }
 return ranked.sort((a,b)=>b.score-a.score||a.p.name.localeCompare(b.p.name,'cs',{numeric:true})).map(x=>x.p);
}
const api={mass,weighed,convert,preferred,weight,equivalent,byWeight,fromField,toField,search,round};
root.Amounts=api;if(typeof module!=='undefined')module.exports=api;
})(typeof window==='undefined'?globalThis:window);

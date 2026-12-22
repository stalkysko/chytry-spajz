(function(root){
'use strict';
const text=(x,n=500)=>typeof x==='string'?x.trim().replace(/\s+/g,' ').slice(0,n):'';
const key=c=>String(c||'').replace(/^0+(?=\d)/,'');
const valid=c=>/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(c)&&[...c].reverse().reduce((s,n,i)=>s+Number(n)*(i%2?3:1),0)%10===0;
const unit=u=>({g:'g',kg:'kg',mg:'mg',ml:'ml',cl:'cl',dl:'dl',l:'l'})[String(u||'').toLowerCase()];
function size(p){
 const raw=Number(p.product_quantity),u=unit(p.product_quantity_unit);
 if(raw>0&&Number.isFinite(raw)&&u)return convert(raw,u,u==='l'||u==='ml'||u==='cl'||u==='dl'?'ml':'g');
 const q=text(p.quantity,80).toLowerCase().replace(/,/g,'.');
 if(/[x×*]/.test(q))return null; // do not guess multipack total
 const m=q.match(/^(\d+(?:\.\d+)?)\s*(kg|mg|g|ml|cl|dl|l)$/);
 return m?convert(+m[1],m[2],['ml','cl','dl','l'].includes(m[2])?'ml':'g'):null;
}
function convert(n,from,to){
 const mass={mg:.001,g:1,kg:1000},volume={ml:1,cl:10,dl:100,l:1000};
 const m=Object.hasOwn(mass,from)&&Object.hasOwn(mass,to)?mass:Object.hasOwn(volume,from)&&Object.hasOwn(volume,to)?volume:null;
 if(!m||!Number.isFinite(n)||n<=0)return null;
 return {amount:+(n*m[from]/m[to]).toFixed(6),unit:to};
}
function category(p){
 const s=(Array.isArray(p.categories_tags)?p.categories_tags.join(' '):'').toLowerCase();
 for(const [re,c] of [[/flour|sugar|baking|starch/,'Pečení'],[/pasta|rice|cereal|grain/,'Těstoviny a přílohy'],[/canned|preserved|tomato-sauce/,'Konzervy a omáčky'],[/biscuit|cookie|chocolate|confectionery/,'Sladkosti'],[/oil|vinegar/,'Oleje a dochucovadla'],[/beverage|drink|juice/,'Nápoje'],[/spice|seasoning/,'Koření']])if(re.test(s))return c;
 return '';
}
function safeImage(s){try{const u=new URL(s);return u.protocol==='https:'&&u.hostname==='images.openfoodfacts.org'?u.href:'';}catch{return '';}}
function parse(p,code){
 const name=text(p.product_name_cs||p.product_name||p.generic_name_cs||p.generic_name,100);
 if(!name)return null;
 return {code,name,brand:text(p.brands,120),category:category(p),size:size(p),quantity:text(p.quantity,80),ingredients:text(p.ingredients_text_cs||p.ingredients_text,2000),allergens:text(p.allergens,350),nutrition:Object.fromEntries(['energy-kcal_100g','fat_100g','carbohydrates_100g','sugars_100g','proteins_100g','salt_100g'].filter(k=>Number.isFinite(p.nutriments?.[k])).map(k=>[k,p.nutriments[k]])),image:safeImage(p.image_front_url||p.image_url),source:'Open Food Facts',sourceUrl:'https://world.openfoodfacts.org/product/'+encodeURIComponent(code)};
}
const cache=new Map(),pending=new Map();
async function request(url,ms){const ac=new AbortController(),timer=setTimeout(()=>ac.abort(),ms);try{return await fetch(url,{signal:ac.signal,credentials:'omit',referrerPolicy:'no-referrer'}).then(async r=>{if(r.status===404)return null;if(!r.ok)throw Error('Databáze je dočasně nedostupná ('+r.status+').');return r.json();});}finally{clearTimeout(timer);}}
async function lookup(code){
 code=String(code).trim();if(!valid(code))throw Error('Neplatný EAN.');
 const k=key(code),existing=cache.get(k);if(existing&&Date.now()-existing.at<86400000)return existing.data;
 if(pending.has(k))return pending.get(k);
 const job=(async()=>{const fields='code,product_name,product_name_cs,generic_name,generic_name_cs,brands,quantity,product_quantity,product_quantity_unit,categories_tags,image_front_url,image_url,ingredients_text,ingredients_text_cs,allergens,nutriments';
 const url='https://world.openfoodfacts.org/api/v2/product/'+encodeURIComponent(code)+'.json?fields='+fields+'&app_name=ChytrySpajz&app_version=012';
 const data=await request(url,6500);const result=data?.status===1&&data.product&&(!data.product.code||key(data.product.code)===k)?parse(data.product,code):null;
 if(cache.size>=100)cache.delete(cache.keys().next().value);cache.set(k,{at:Date.now(),data:result});return result;})();
 pending.set(k,job);try{return await job;}finally{pending.delete(k);}
}
function amountFor(p,code){const v=p.packSizes?.[key(code)];return v?.unit===p.unit&&Number.isFinite(v.amount)&&v.amount>0?v.amount:p.step;}
function normalize(s){return text(s).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();}
function suggest(items,d){const n=' '+normalize(d?.name)+' ';return items.filter(p=>p.type==='pack'&&normalize(p.name)&&n.includes(' '+normalize(p.name)+' ')).sort((a,b)=>b.name.length-a.name.length);}
root.PantryCatalog={key,valid,parse,lookup,convert,amountFor,suggest,safeImage};
if(typeof module!=='undefined')module.exports=root.PantryCatalog;
})(typeof window!=='undefined'?window:globalThis);

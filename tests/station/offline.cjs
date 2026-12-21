const fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');
const assert=require('node:assert/strict');
const src=process.argv[2]||'.';
const scope='https://mock.github.io/chytry-spajz/';
const handlers=new Map(),storage=new Map([['spajz-old',new Map()],['other-project',new Map()]]),missing=[];
const key=r=>new URL(typeof r==='string'?r:r.url,scope).pathname;
const match=(map,r)=>map.get(key(r));
let online=true,waited=false,claimed=false;
const fetch=async r=>{
  if(!online)throw TypeError('offline');
  const pathname=key(r).slice(new URL(scope).pathname.length)||'index.html';
  const file=path.join(src,pathname);
  if(!fs.existsSync(file)){
    if(/^ocr\/|^icon.*\.png$/.test(pathname)){missing.push(pathname);return new Response('ASSET_PLACEHOLDER')}
    throw Error('Missing local asset '+file);
  }
  return new Response(fs.readFileSync(file));
};
const caches={
  keys:async()=>[...storage.keys()],
  async open(name){
    if(!storage.has(name))storage.set(name,new Map());
    const map=storage.get(name);
    return {
      async addAll(files){await Promise.all(files.map(async r=>map.set(key(r),await fetch(r))))},
      async match(r){return match(map,r)?.clone()},
      async put(r,res){map.set(key(r),res.clone())}
    }
  },
  async delete(name){storage.delete(name)},
  async match(r){for(const map of storage.values())if(match(map,r))return match(map,r).clone()}
};
const self={addEventListener:(k,fn)=>handlers.set(k,fn),location:new URL('sw.js',scope),registration:{scope},clients:{async claim(){claimed=true}},async skipWaiting(){waited=true}};
const fire=async(type,data={})=>{let response;const promises=[];handlers.get(type)?.({waitUntil:p=>promises.push(p),respondWith:p=>response=p,...data});await Promise.all(promises);return response};
const request=(url,mode='same-origin',method='GET')=>fire('fetch',{request:{url:new URL(url,scope).href,method,mode}});
async function main(){
  vm.runInNewContext(fs.readFileSync(path.join(src,'sw.js'),'utf8'),{self,caches,fetch,URL,Request,Response,console});
  await fire('install');
  await fire('activate');
  assert(waited&&claimed,'takes control immediately');
  assert(storage.has('other-project'),'unrelated caches preserved');
  assert(!storage.has('spajz-old'),'obsolete caches cleaned');
  online=false;
  const html=await (await request('./','navigate')).text();
  assert.equal(html,fs.readFileSync(path.join(src,'index.html'),'utf8'));
  const scripts=[...html.matchAll(/(?:<script[^>]+src|<link[^>]+href)="([^"]+)"/g)].map(m=>m[1]).filter(x=>!x.startsWith('http')&&!x.startsWith('data:'));
  for(const s of scripts) assert.ok(await request(s),'offline resource missing '+s);
  assert.equal(await request('https://mock.supabase.co/rest/v1/pantry_state'),undefined,'never cache private cloud data');
  assert.equal(await request('./data','same-origin','POST'),undefined);
  console.log('PASS mocked service worker install/activate, offline navigation and '+scripts.length+' HTML references, cloud and POST excluded. Unchanged assets absent in test checkout represented by placeholders: '+missing.join(', '));
}
main().catch(e=>{console.error(e);process.exitCode=1});

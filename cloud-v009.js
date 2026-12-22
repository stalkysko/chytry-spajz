/* Supabase REST client, no CDN dependency. Household reference data is transferred separately from the inventory. Viewer remains read-only. */
(function(root){'use strict';class CloudClient{
constructor(){this.config=null;this.session=null;this.role=null;this.mode='reader';this.cached=null;this.readerMedia={};this.refreshing=null;}
async load(){const saved=await Store.read('cloud');if(saved){this.config=saved.config;this.session=saved.session;this.role=saved.role;this.mode=saved.mode||'reader';this.cached=saved.cached||null;this.readerMedia=saved.readerMedia||{};}}
async persist(){await Store.write('cloud',{config:this.config,session:this.session,role:this.role,mode:this.mode,cached:this.cached,readerMedia:this.readerMedia});}
get active(){return !!(this.config&&this.session&&this.role);}
get writer(){return this.active&&this.role==='owner'&&this.mode==='writer';}
get project(){return this.config?.url||null;}
async fetch(path,options={},token=null){const controller=new AbortController(),timeout=setTimeout(()=>controller.abort(),30000);let response;try{response=await fetch(this.config.url+path,{...options,signal:controller.signal,headers:{apikey:this.config.key,'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...(options.headers||{})},cache:'no-store'});}finally{clearTimeout(timeout);}let body;try{body=await response.json();}catch{body=null;}if(!response.ok){const e=Error(body?.message||body?.msg||body?.error_description||`HTTP ${response.status}`);e.status=response.status;throw e;}return body;}
validate(url,key){const u=new URL(url);if(u.protocol!=='https:'||!/^([a-z0-9-]+)\.supabase\.co$/.test(u.hostname)||u.username||u.password||u.port||u.pathname!=='/'||u.search||u.hash)throw Error('Zadej HTTPS Project URL z Supabase (projekt.supabase.co).');if(!key||key.startsWith('sb_secret_'))throw Error('Použij pouze public / anon klíč, nikdy tajný klíč.');if(key.startsWith('ey')){try{const p=key.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');const payload=JSON.parse(atob(p));if(payload.role!=='anon')throw Error('invalid');}catch{throw Error('JWT musí být veřejný anon klíč.');}}else if(!key.startsWith('sb_publishable_'))throw Error('Nerozpoznaný typ veřejného klíče.');return u.origin;}
async signIn(url,key,email,password){this.config={url:this.validate(url.trim(),key.trim()),key:key.trim(),email};this.session=null;this.role=null;this.cached=null;this.readerMedia={};const session=await this.fetch('/auth/v1/token?grant_type=password',{method:'POST',body:JSON.stringify({email,password})});this.setSession(session);const member=await this.request('/rest/v1/household_members?select=role');if(!Array.isArray(member)||!member[0]||!['owner','viewer'].includes(member[0].role)){this.session=null;throw Error('Účet není členem domácnosti. Správce jej musí přidat v Supabase.');}this.role=member[0].role;this.mode='reader';await this.persist();return this.role;}
setSession(s){if(!s?.access_token||!s?.refresh_token)throw Error('Neplatná přihlašovací relace.');this.session={access_token:s.access_token,refresh_token:s.refresh_token,expires_at:s.expires_at||Math.floor(Date.now()/1000)+(s.expires_in||3600)};}
async token(force=false){if(!this.session)throw Error('Nejprve se přihlas.');if(!force&&this.session.expires_at>Date.now()/1000+60)return this.session.access_token;if(!this.refreshing){this.refreshing=(async()=>{const s=await this.fetch('/auth/v1/token?grant_type=refresh_token',{method:'POST',body:JSON.stringify({refresh_token:this.session.refresh_token})});this.setSession(s);await this.persist();return this.session.access_token;})().finally(()=>this.refreshing=null);}return this.refreshing;}
async request(path,options={}){let token=await this.token();try{return await this.fetch(path,options,token);}catch(e){if(e.status!==401)throw e;token=await this.token(true);return this.fetch(path,options,token);}}
async pull(){
  const path='/rest/v1/pantry_state?id=eq.1&select=';
  let row;
  if(this.cached){
    const [head]=await this.request(path+'revision');
    if(!head)throw Error('Chybí přístup k zásobám domácnosti.');
    if(head.revision===this.cached.revision)return this.cached;
    if(head.payload)row=head;
  }
  if(!row)[row]=await this.request(path+'revision,payload,updated_at');
  if(!row||!Store.valid(row.payload))throw Error('Zkontroluj členství a formát dat v cloudu.');
  this.cached=row;await this.persist();return row;
}
async push(payload,expected,changes=[]){
  if(!this.writer)throw Error('Toto zařízení nemá oprávnění zapisovat.');
  const result=await this.request('/rest/v1/rpc/pantry_commit_v6',{
    method:'POST',body:JSON.stringify({inventory:payload,expected:Number(expected),changes})
  });
  if(!Array.isArray(result)||!result.length){const e=Error('Konflikt verzí.');e.conflict=true;throw e;}
  if(result[0].revision!==expected+1||!Store.valid(result[0].payload))throw Error('Zápis nebyl potvrzen.');
  this.cached=result[0];await this.persist();return result[0];
}
async media(p){
  if(!this.active)throw Error('Pro načtení fotek se přihlas.');
  const path='/rest/v1/pantry_media?select=product_id,version_id,media&product_id=eq.'+encodeURIComponent(p.id)+'&version_id=eq.'+encodeURIComponent(p.mediaVersion);
  const rows=await this.request(path);
  const record=rows.find(m=>m.product_id===p.id&&m.version_id===p.mediaVersion);
  const data=record?.media;
  if(!Array.isArray(data?.refs)||data.refs.length>20||!data.calibration)throw Error('Nepodařilo se načíst reference pro '+p.name+'.');
  return data;
}
cachedMedia(p){
 const m=Object.hasOwn(this.readerMedia,p.id)?this.readerMedia[p.id]:null;
 return p.mediaVersion&&m?.version===p.mediaVersion?m.data:{};
}
async syncMedia(remote,validate){
 const project=this.project,role=this.role,cache=this.readerMedia,entries=[],jobs=[];
 for(const p of remote.payload.products){
  if(!p.mediaVersion)continue;
  const old=Object.hasOwn(cache,p.id)?cache[p.id]:null;
  if(old?.version===p.mediaVersion&&validate(old.data))entries.push([p.id,old]);
  else jobs.push(p);
 }
 const worker=async()=>{while(jobs.length){
  const p=jobs.shift(),data=await this.media(p);
  if(!validate(data))throw Error('Poškozené reference pro '+p.name);
  entries.push([p.id,{version:p.mediaVersion,data}]);
 }};
 await Promise.all([worker(),worker(),worker()]);
 if(!this.active||this.project!==project||this.role!==role||this.cached?.revision!==remote.revision)return;
 const next=Object.fromEntries(entries);
 if(Object.keys(next).length!==Object.keys(cache).length||Object.keys(next).some(k=>next[k]!==cache[k])){
  this.readerMedia=next;await this.persist();
 }
}
async logout(){const s=this.session;try{if(s)await this.fetch('/auth/v1/logout?scope=local',{method:'POST'},s.access_token);}catch{}this.session=null;this.role=null;this.cached=null;this.readerMedia={};this.mode='reader';await this.persist();}
}
root.CloudClient=CloudClient;
})(window);


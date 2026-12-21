const { createCanvas, Image } = require('@napi-rs/canvas');
const fs = require('node:fs'),path=require('node:path'),vm=require('node:vm');
const assert=require('node:assert/strict');
const { execFileSync }=require('node:child_process');
const wait=(t=0)=>new Promise(resolve=>setTimeout(resolve,t));
function makeIndexedDB(kv){
  return {open(){
    const req={result:{
      createObjectStore(){},
      transaction(){
        const tx={objectStore(){return {
          get(k){const q={};queueMicrotask(()=>{ q.result=structuredClone(kv.get(k));q.onsuccess?.() });return q},
          put(v,k){queueMicrotask(()=>{kv.set(k,structuredClone(v));tx.oncomplete?.()})},
          delete(k){queueMicrotask(()=>{kv.delete(k);tx.oncomplete?.()})}
        }}};
        return tx;
      }
    }};
    queueMicrotask(()=>req.onsuccess());return req;
  }}
}
function emitter(obj={}){
  const events=new Map();
  return Object.assign(obj,{
    addEventListener(name,fn){ if(!events.has(name))events.set(name,new Set());events.get(name).add(fn) },
    removeEventListener(name,fn){ events.get(name)?.delete(fn) },
    dispatchEvent(evt){for(const callback of (events.get(evt.type)||[])) callback.call(obj,evt); if(!evt.stopped)obj.parentElement?.dispatchEvent(evt)},
    emit(type){this.dispatchEvent({type,target:this,preventDefault(){},stopPropagation(){this.stopped=true}})}
  });
}
function makeDocument(index){
  const ids=new Map(), all=[];
  function makeNode([tag,attrs,text,children],parent){
    const classes=new Set((attrs.class||'').split(/\s+/).filter(Boolean));
    const obj=tag==='video'||tag==='canvas'?createCanvas(640,480):{};
    emitter(obj);
    Object.assign(obj,{
      tagName:tag.toUpperCase(),parentElement:parent,id:attrs.id||'',dataset:{},checked:'checked'in attrs,disabled:'disabled'in attrs,open:false,hidden:'hidden'in attrs,
      clientWidth:360,clientHeight:270,textContent:text,innerHTML:'',style:{setProperty(){}},
      matches(sel){
        if(sel.includes(',')) return sel.split(',').some(s=>this.matches(s.trim()));
        if(sel.includes(' ')){const parts=sel.split(' ');return this.matches(parts.pop())&&!!this.parentElement?.closest(parts.join(' '))}
        const [,sTag,sId,sClass,sKey,sVal]=/^([\w-]+)?(?:#([\w-]+))?(?:\.([\w-]+))?(?:\[([\w-]+)(?:=["']?([^\]"']+)["']?)?\])?$/.exec(sel)||[];
        return !!(sTag||sId||sClass||sKey)&&(!sTag||sTag===tag)&&(!sId||sId===obj.id)&&(!sClass||classes.has(sClass))&&(!sKey||Object.hasOwn(attrs,sKey))&&(!sVal||attrs[sKey]===sVal);
      },
      closest(sel){return this.matches(sel)?this:this.parentElement?.closest(sel)},
      querySelectorAll(sel){return this.children.flatMap(o=>[...(o.matches(sel)?[o]:[]),...o.querySelectorAll(sel)])},
      querySelector(sel){return this.querySelectorAll(sel)[0]},
      setAttribute(k,v){attrs[k]=String(v)},getAttribute(k){return attrs[k]??null},removeAttribute(k){delete attrs[k]},
      classList:{
        add(...x){x.forEach(k=>classes.add(k))},remove(...x){x.forEach(k=>classes.delete(k))},
        toggle(k,on=!classes.has(k)){if(on)classes.add(k);else classes.delete(k);return on},
        contains(k){return classes.has(k)}
      },
      focus(){},scrollIntoView(){},scrollTo(){},showModal(){this.open=true},close(){this.open=false;this.emit('close')},
      click(){if(!this.disabled)this.emit('click')},requestSubmit(){this.emit('submit')},
    });
    let value=String(attrs.value??(tag==='option'?text:''));
    Object.defineProperty(obj,'value',{get(){return value},set(v){value=String(v)}});
    Object.defineProperty(obj,'className',{get(){return [...classes].join(' ')},set(v){classes.clear();v.split(/\s+/).forEach(k=>classes.add(k))}});
    for(const [k,v] of Object.entries(attrs))if(k.startsWith('data-'))obj.dataset[k.slice(5).replace(/-([a-z])/g,(_,s)=>s.toUpperCase())]=v;
    if(tag==='video') Object.assign(obj,{videoWidth:640,videoHeight:480,currentTime:1,readyState:4,paused:true,async play(){this.paused=false},pause(){this.paused=true}});
    obj.children=children.map(c=>makeNode(c,obj));
    obj.childNodes=[{textContent:text},...obj.children];
    if(tag==='select')obj.value=obj.children.find(n=>n.getAttribute('selected')!==null)?.value??obj.children[0]?.value??'';
    if(obj.id){assert(!ids.has(obj.id),'duplicate ID '+obj.id); ids.set(obj.id,obj)}
    all.push(obj);
    return obj;
  }
  const doc=makeNode(['document',{},'',[JSON.parse(execFileSync('python',['-B',__dirname+'/dom.py',index]))]]);
  return Object.assign(doc,{
    visibilityState:'visible',hidden:false,body:doc.querySelector('body'),head:doc.querySelector('head'),documentElement:doc.querySelector('html'),
    getElementById(id){return ids.get(id)||null},createElement(tag){return tag==='canvas'?createCanvas(300,150):makeNode([tag,{},'',[]])}
  });
}
async function boot(src,kv=new Map(),remote=null,hash=''){
  const document=makeDocument(path.join(src,'index.html')), tracks=[], locks=[];
  const now=Date.now(), clock={ms:now};
  const videos=document.querySelectorAll('video');
  function advance(ms){clock.ms+=ms;videos.forEach(v=>{if(!v.paused)v.currentTime+=ms/1000})}
  const navigator={
    onLine:true,mediaDevices:{async getUserMedia({video}){
      const f=video.facingMode?.ideal||video.facingMode?.exact||'user';
      const track=emitter({readyState:'live',muted:false,getSettings(){return{facingMode:f}},stop(){this.readyState='ended'}});
      tracks.push(track);
      return emitter({getTracks(){return [track]},getVideoTracks(){return [track]},active:true})
    }},
    wakeLock:{async request(type){assert.equal(type,'screen');const lock=emitter({released:false,async release(){if(!this.released){this.released=true;this.emit('release')}}});locks.push(lock);return lock}},
    storage:{persist:async()=>true}
  };
  const timeouts=[];
  const world=emitter({
    document,navigator,location:new URL("https://example.test/spajz/"+hash),history:{replaceState(){}},isSecureContext:true,
    indexedDB:makeIndexedDB(kv),fetch:remote||(()=>{throw Error('Network disabled for tests')}),
    Date:class extends Date{constructor(...a){super(...(a.length?a:[clock.ms]))}static now(){return clock.ms}},
    crypto:require('node:crypto').webcrypto,Image,Blob,URL,URLSearchParams,atob,btoa,Response,Request,TextEncoder,TextDecoder,AbortController,console,structuredClone,performance:{now:()=>clock.ms-now},
    prompt:()=>'',confirm:()=>true,scrollTo(){},alert(t){throw Error(t)},queueMicrotask,
    setTimeout(fn,ms=0){const t={fn,ms,at:clock.ms+ms};timeouts.push(t);return t},
    clearTimeout(t){if(t)t.fn=null},
    setInterval(fn,ms){return{fn,ms}},clearInterval(){},requestAnimationFrame(){},cancelAnimationFrame(){},
    localStorage:{getItem:k=>kv.get('ls:'+k),setItem:(k,v)=>kv.set('ls:'+k,v),removeItem:k=>kv.delete('ls:'+k)}
  });
  world.self=world.window=world;
  const ctx=vm.createContext(vm.constants.DONT_CONTEXTIFY);Object.assign(ctx,world);ctx.window=ctx.self=ctx;
  const run=js=>vm.runInContext(js,ctx);
  const $=s=>document.getElementById(s)||document.querySelector(s);
  for(const script of document.querySelectorAll('script')){
    const name=script.getAttribute('src'); if(name?.includes('tesseract'))continue;
    const source=name?fs.readFileSync(path.join(src,name),'utf8'):script.textContent;
    vm.runInContext(source,ctx,{filename:name||'inline'});
  }
  async function flush(ms=0){
    advance(ms);
    for(let i=0;i<5;i++){
      await wait(1);
      const due=timeouts.filter(t=>t.fn&&t.at<=clock.ms);
      for(const t of due){const fn=t.fn;t.fn=null;fn()}
      if(!due.length&&i>1)break;
    }
  }
  const act=async(sel,type='click',value)=>{const el=$(sel);assert(el,'missing element '+sel);assert(!el.disabled,sel+' disabled');if(value!==undefined)el.value=value;el.emit(type);await flush()};
  const tick=async(n=1,ms=200)=>{for(let i=0;i<n;i++){advance(ms);await run('tick()');await flush()}};
  await flush();
  if($('toast')?.classList.contains('error'))throw Error($('toast').textContent);
  return {run,$,act,tick,flush,world,kv,tracks,locks,document,advance,ctx};
}
function paint(c,kind='empty',x=0){
  const g=c.getContext('2d');g.fillStyle='#D3C7AF';g.fillRect(0,0,c.width,c.height);
  if(kind==='empty')return;
  g.save();g.translate(x,0);
  g.fillStyle=kind==='tomato'?'#871B21':'#43679A';g.fillRect(190,90,260,305);
  g.fillStyle='#343634';g.fillRect(180,79,280,29);g.fillRect(180,388,280,14);
  g.fillStyle='#F8EACA';g.fillRect(190,175,260,115);
  g.fillStyle=kind==='tomato'?'#7C191B':'#1C3A78';g.font='bold 34px sans-serif';g.textAlign='center';g.fillText(kind==='tomato'?'POMODORO':'ATLANTIC',320,222);
  g.font='24px sans-serif';g.fillText(kind==='tomato'?'PROTLAK':'TUNAK',320,256);
  g.fillStyle='#F8EACA';g.font='bold 30px sans-serif';g.fillText('500 g',320,360);g.restore();
}
module.exports={boot,paint,assert,wait};

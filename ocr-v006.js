(function(root){
'use strict';
// OCR is corroborating evidence. Never use words shared by several labels
// to resolve a visual tie, even if one of the products has a shorter name.
const ignored=new Set(('slozeni obsahuje vyrobeno spotrebujte potravina hmotnost vyrobek baleni energie tuky cukry bilkoviny sacharidy skladujte obsah minimalni trvanlivost datum gramu produkt pouzijte vyrobce vyroba slozka voda sul cukr slozky vyzivove hodnoty nasycene kyseliny spotreba tuku soli cukru puvod otevreni obalu misto ceska republika zeme skladovani muze obsahovat stopy slozenie znacka kvalita vyberova premium original classic pocet porci cista hmotnosti vyrobeny navod pripravy informace dalsi skladovat dovozce distributor napln baleno').split(' '));
const norm=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
const tokens=s=>[...new Set(norm(s).split(/\s+/).filter(w=>w.length>=4&&w.length<=32&&!ignored.has(w)&&/[a-z]{2}/.test(w)&&!/([a-z])\1\1/.test(w)))];
function wordScore(w,t){
  if(w===t)return 1;
  // Accept an intact piece cut off by a curved jar, never a tiny substring.
  if(t.length>=5&&w.length>t.length&&w.length-t.length<=3&&t.length>=w.length*.66&&w.includes(t))return .84;
  if(w.length>=6&&t.length>w.length&&t.length-w.length<=2&&(t.endsWith(w)||t.startsWith(w)))return .8;
  // At most one edit for a long token. No quadratic edit-distance matrix.
  if(w.length<7||t.length<6||Math.abs(w.length-t.length)>1)return 0;
  let i=0;
  while(i<w.length&&w[i]===t[i])i++;
  const sameTail=w.slice(i+Number(w.length>=t.length))===t.slice(i+Number(t.length>=w.length));
  return sameTail ? .76 : 0;
}
function matchText(text,products){
  const read=tokens(text).slice(0,60);
  if(!read.length)return null;
  const rows=products.map(product=>({product,words:tokens([product.name,product.keywords].join(' ')).slice(0,42),pairs:[],used:new Set(),matched:[],points:0,distinctive:false}));
  for(const t of read){
    let overlap=0;
    for(const r of rows){
      let best=0,word='';
      for(const w of r.words){
        const score=wordScore(w,t);
        if(score>best){best=score;word=w;}
        if(score===1)break;
      }
      if(best){r.pairs.push({word,t,score:best});overlap++;}
    }
    for(const r of rows){
      const p=r.pairs[r.pairs.length-1];
      if(p?.t===t)p.unique=overlap===1;
    }
  }
  for(const r of rows){
    r.pairs.sort((a,b)=>b.score-a.score);
    for(const p of r.pairs){
      if(r.used.has(p.word))continue;
      r.used.add(p.word);r.matched.push(p.word);
      r.points+=p.score*(p.unique?1:.40);
      if(p.unique&&(p.score===1&&p.t.length>=5||p.score>=.8&&p.t.length>=6))r.distinctive=true;
    }
  }
  const [a,b]=rows.sort((x,y)=>y.points-x.points);
  if(!a||!a.matched.length||(!a.distinctive&&(a.matched.length<2||a.points<1.15)))return null;
  if(b&&b.points>0&&a.points-b.points<(b.distinctive ? .95 : .55))return null;
  return {product:a.product,words:a.words,matched:a.matched,score:Math.min(1,a.points/a.matched.length)};
}
let workerPromise=null,worker=null,busy=false,epoch=0;
function prepare(onProgress){
  if(workerPromise)return workerPromise;
  if(!root.Tesseract)return Promise.reject(Error('OCR modul není načten.'));
  const base=new URL('./ocr/',location.href).href,version=++epoch;
  workerPromise=(async()=>{
    const w=await root.Tesseract.createWorker('ces',1,{
      workerPath:base+'worker.min.js',corePath:base+'tesseract-core-lstm.js',
      langPath:base.replace(/\/$/,''),gzip:false,workerBlobURL:false,
      logger:m=>onProgress?.(m),errorHandler:e=>console.warn('OCR:',e)
    });
    if(version!==epoch){await w.terminate();throw Error('Čtení bylo přerušeno.');}
    worker=w;
    await w.setParameters({tessedit_pageseg_mode:11,preserve_interword_spaces:'1'});
    return w;
  })().catch(e=>{if(version===epoch)release();throw e;});
  return workerPromise;
}
function release(){
  epoch++;
  const w=worker;
  worker=null;workerPromise=null;
  if(w)try{Promise.resolve(w.terminate()).catch(()=>{});}catch{}
}
async function recognize(canvas,onProgress){
  if(busy)throw Error('OCR právě čte jiný snímek.');
  busy=true;
  let timer;
  try{
    const task=(async()=>{
      const w=await prepare(onProgress);
      const {data}=await w.recognize(canvas,{}, {text:true,blocks:true});
      const words=(data.blocks||[]).flatMap(b=>(b.paragraphs||[]).flatMap(p=>(p.lines||[]).flatMap(l=>l.words||[])));
      const trustedText=words.filter(w=>Number(w.confidence)>=80&&tokens(w.text).length).map(w=>w.text).join(' ').slice(0,500);
      return {text:String(data.text||'').trim().slice(0,2000),confidence:Number(data.confidence)||0,trustedText,wordCount:words.length};
    })();
    return await Promise.race([task,new Promise((_,reject)=>{timer=setTimeout(()=>reject(Error('OCR neodpovědělo v časovém limitu.')),18000);})]);
  }catch(e){release();throw e;}
  finally{clearTimeout(timer);busy=false;}
}
function acceptedText(r){
  if(!r)return '';
  // A page with a high mean can still contain low-confidence words.
  if(r.wordCount||r.trustedText)return r.trustedText||'';
  return r.confidence>=85&&tokens(r.text).length?r.text:'';
}
function reliable(r){return tokens(acceptedText(r)).length>=1;}
async function fromPhoto(file){
  const url=URL.createObjectURL(file);
  try{
    const img=new Image();
    await new Promise((ok,no)=>{img.onload=ok;img.onerror=()=>no(Error('Fotografii nelze otevřít.'));img.src=url;});
    const c=document.createElement('canvas'),s=Math.min(1,1500/Math.max(img.naturalWidth,img.naturalHeight));
    c.width=Math.max(1,Math.round(img.naturalWidth*s));c.height=Math.max(1,Math.round(img.naturalHeight*s));
    c.getContext('2d').drawImage(img,0,0,c.width,c.height);return c;
  }finally{URL.revokeObjectURL(url);}
}
function crop(video,box){
  const vw=video.videoWidth,vh=video.videoHeight,bw=box.clientWidth,bh=box.clientHeight;
  if(!vw||!vh||!bw||!bh)throw Error('Kamera ještě nedává obraz.');
  // The same centered rect as Vision.frame, preserving text proportions.
  const scale=Math.max(bw/vw,bh/vh),cw=bw/scale*.7,ch=bh/scale*.76;
  const c=document.createElement('canvas'),factor=Math.min(1,800/Math.max(cw,ch));
  c.width=Math.max(1,Math.round(cw*factor));c.height=Math.max(1,Math.round(ch*factor));
  c.getContext('2d').drawImage(video,(vw-cw)/2,(vh-ch)/2,cw,ch,0,0,c.width,c.height);
  return c;
}
root.PantryOCR={prepare,recognize,crop,fromPhoto,reliable,acceptedText,matchText,norm,tokens};
if(typeof module!=='undefined')module.exports=root.PantryOCR;
})(typeof window!=='undefined'?window:globalThis);

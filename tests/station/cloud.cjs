const {boot,paint,assert}=require('./harness.cjs');
const {learn}=require('./test.cjs');
const src=process.argv[2]||'.';
function mockCloud(){
  let row={id:1,revision:0,updated_at:new Date().toISOString(),payload:{version:1,products:[],shopping:[],history:[]}};
  const media=new Map(),routeLog=[];
  const request=async(url,opt={})=>{
    const u=new URL(url),path=u.pathname,method=opt.method||'GET',body=opt.body?JSON.parse(opt.body):{},bearer=opt.headers?.Authorization||'';
    const owner=bearer==='Bearer owner';
    routeLog.push([method,path,owner]);
    if(process.env.DEBUG)console.log(method,path,u.search,owner?'owner':'viewer');
    if(path==='/auth/v1/token')return Response.json({access_token:body.email?.startsWith('owner')?'owner':'viewer',refresh_token:'dummy',expires_in:3600});
    if(path==='/auth/v1/logout')return new Response(null,{status:204});
    if(path==='/rest/v1/household_members')return Response.json([{role:owner?'owner':'viewer'}]);
    if(path==='/rest/v1/pantry_state'&&method==='GET')return Response.json([row]);
    if(!owner)return Response.json({message:'Not allowed'},{status:403});
    if(path==='/rest/v1/pantry_media'&&method==='GET'){
      const id=u.searchParams.get('product_id')?.replace(/^eq\./,'');
      return Response.json([...media.values()].filter(r=>!id||id.startsWith('in.')||r.product_id===id));
    }
    if(path==='/rest/v1/rpc/pantry_commit_v6'){
      if(row.revision!==Number(body.expected))return Response.json([]);
      for(const entry of body.changes)media.set(entry.id,{product_id:entry.id,version_id:entry.version,media:entry.media});
      row.payload=body.inventory;
    }else if(path==='/rest/v1/pantry_state'&&method==='PATCH'){
      if('eq.'+row.revision!==u.searchParams.get('revision'))return Response.json([]);
      row.payload=body.payload;
    }else throw Error('Unexpected mocked route '+method+' '+path);
    row.revision++;row.updated_at=new Date().toISOString();
    return Response.json([row]);
  };
  return {request,media,row,routeLog};
}
async function signIn(h,name,writer=false){
  const {act,$,run}=h;
  await act('button[data-nav=settings]');
  $('cloudUrl').value='https://mock.supabase.co';
  $('cloudKey').value='sb_publishable_fake';
  $('cloudEmail').value=name+'@example.test';
  $('cloudPassword').value='dummy';
  await act('cloudForm','submit');
  assert(run('cloud.active'),$('cloudStatus').textContent);
  if(writer&&!run('cloud.writer'))await act('deviceMode','change','writer');
  assert.equal(!!run('cloud.writer'),writer);
  if(process.env.DEBUG)console.log($('cloudStatus').textContent);
}
async function main(){
  const {request,media,row,routeLog}=mockCloud();
  const a=await boot(src,new Map(),request);
  await a.act('button[data-nav=library]');
  await learn(a,'tomato','Protlak','20199876');
  await signIn(a,'owner',true);
  assert.equal(row.payload.products[0]?.name,'Protlak',a.$('cloudStatus').textContent);
  assert.equal(a.run('state.dirty'),false,a.$('cloudStatus').textContent);
  assert(!JSON.stringify(row.payload).includes('data:image/'),'photo data not in public inventory');
  const b=await boot(src,new Map(),request,'#nahled');
  assert.equal(b.run('page'),'settings');
  assert.equal(b.tracks.length,0);
  assert.equal(b.locks.length,0);
  assert(b.run('familyLogin()'));
  assert(!b.run('canEdit()'));
  await signIn(b,'viewer');
  await b.act('button[data-nav=stock]');
  assert(b.$('stockList').innerHTML.includes('Protlak'),b.$('stockList').innerHTML);
  assert(!b.run('canEdit()'),'readonly viewer');
  assert(!routeLog.some(([_,url,owner])=>url.endsWith('pantry_media')&&!owner),'viewer must not fetch refs');
  assert(!routeLog.some(([method,url,owner])=>url.startsWith('/rest/')&&method!=='GET'&&!owner),'viewer must not write');
  console.log('PASS mock Supabase owner upload and second device view-only stock');
  a.world.navigator.onLine=false;
  await a.run('record(state.products[0],"add",1)');
  assert.equal(row.payload.products[0].qty,0);
  assert(a.kv.get('state').dirty,'offline write queued');
  a.world.navigator.onLine=true;
  a.world.emit('online');
  await a.flush();
  assert.equal(row.payload.products[0].qty,1,a.$('cloudStatus').textContent);
  await b.run('sync()');
  assert.equal(b.run('view().products[0].qty'),1);
  console.log('PASS offline edit queued and shared after reconnect');
  if(media.size){
    const c=await boot(src,new Map(),request);
    await signIn(c,'owner',true);
    if(c.run('!!conflict')) await c.act('takeRemote');
    await c.flush(2000);
    assert.equal(c.run('state.products[0]?.refs.length'),3,c.$('cloudStatus').textContent);
    console.log('PASS mocked owner restores reference photos on another device');
  }
  a.world.navigator.onLine=false;
  await a.run('record(state.products[0],"add",1)');
  row.revision++;row.payload.products[0].qty=7;
  a.world.navigator.onLine=true;
  await a.run('sync()');
  assert(a.run('!!conflict'),a.$('cloudStatus').textContent);
  assert.equal(a.run('state.products[0].qty'),2);
  assert.equal(row.payload.products[0].qty,7);
  console.log('PASS conflicting revisions leave both local and remote changes intact');
}
if(require.main===module)main().catch(e=>{console.error(e);process.exitCode=1});
module.exports={mockCloud,signIn};

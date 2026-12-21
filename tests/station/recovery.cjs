const {boot,assert}=require('./harness.cjs');(async()=>{
const src=process.argv[2]||'.';
const {run,ctx,advance,flush,act,document,tracks,locks,$}=await boot(src);
function check(t,l){
 assert.equal(tracks.filter(track=>track.readyState==='live').length,t);
 assert.equal(locks.filter(lock=>!lock.released).length,l);
 assert.equal(run('cameraReady'),!!t);
}
const hide=()=>{document.visibilityState='hidden';document.emit('visibilitychange')},resume=()=>{document.visibilityState='visible';document.emit('visibilitychange')};
check(1,1);assert.equal(run('facing'),'user');assert.equal(run('mirrorFront'),false);
await act('cameraSwitch');check(1,1);assert.equal(run('facing'),'environment');assert.equal(tracks.length,2);
await locks.at(-1).release();await flush(1500);check(1,1);assert.equal(locks.length,2);
hide();await flush(2000);check(0,0);resume();await flush();check(1,1);
advance(4000);tracks.at(-1).stop();tracks.at(-1).emit('ended');await flush();check(1,1);
const n=tracks.length;run('lastFrameAt=Date.now()-6200;lastFrameTime=$("video").currentTime;streamRetryAt=0;stationWatch()');await flush();check(1,1);assert.equal(tracks.length,n+1);
run('go("settings")');await flush();check(0,1);
await act('cameraToggle');check(0,0);run('stationWatch()');check(0,0);await act('cameraToggle');check(1,1);assert.equal(run('page'),'scan');
ctx.emit('pagehide');await flush();check(0,0);ctx.emit('pageshow');await flush();check(1,1);
const get=ctx.navigator.mediaDevices.getUserMedia;
let delayed;
ctx.navigator.mediaDevices.getUserMedia=()=>new Promise(r=>delayed=r);
run('switchCamera($("video"),$("cameraBox"))');await flush();check(0,1);hide();delayed(await get({video:{}}));await flush();check(0,0);
ctx.navigator.mediaDevices.getUserMedia=async()=>{const e=Error('denied');e.name='NotAllowedError';throw e};
resume();await flush();check(0,0);assert.equal(run('stationPaused'),true);ctx.navigator.mediaDevices.getUserMedia=get;await act('newScan');check(1,1);
run('go("settings")');await flush();check(0,1);
$('stationMode').checked=false;await act('stationMode','change');check(0,0);run('go("scan")');await flush(30000);check(0,0);
await act('newScan');check(1,1);
console.log('PASS station switches, wake renewal, visibility, stale permission, page restore, manual pause, ended/stalled track and permission refusal/retry')
})().catch(err=>{console.error(err);process.exit(1)});

const path=require('node:path'),fs=require('node:fs'),assert=require('node:assert/strict'),os=require('node:os');
const root=path.resolve(__dirname,'..');
const pause=ms=>new Promise(r=>setTimeout(r,ms));
async function until(check){for(let i=0;i<130;i++){if(await check())return;await pause(100)}throw Error('Timed out '+check)}
async function test(){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'udhyana-lab-'));
 const data=path.join(dir,'ReceptionData','Pods'),pod=path.join(dir,'pod'),cfg=path.join(pod,'Config');
 for(const d of [data,cfg,path.join(dir,'Promotions')])fs.mkdirSync(d,{recursive:true});

 require('node:child_process').execFileSync(path.join(process.env.ProgramFiles,'Git/usr/bin/openssl.exe'),['req','-x509','-newkey','rsa:2048','-nodes','-keyout',path.join(data,'server.key'),'-out',path.join(data,'server.crt'),'-days','1','-subj','/CN=pod.udhyana.local','-addext','subjectAltName=DNS:pod.udhyana.local'],{stdio:'pipe'});
 fs.copyFileSync(path.join(data,'server.crt'),path.join(cfg,'server.crt'));
 fs.writeFileSync(path.join(cfg,'addresses.json'),'["127.0.0.1"]');
 fs.copyFileSync(path.join(root,'Station Pod Design','Racing.webm'),path.join(dir,'Promotions','test.webm'));
 fs.copyFileSync(path.join(root,'electron/app/icon.png'),path.join(dir,'Promotions','image.png'));
 const state={consoles:Array.from({length:15},(_,n)=>({id:'desk'+n,name:'Station '+(n+1),rate:300})),activeSessions:{}};
 const host=await require('../electron/pod-host').start(dir,()=>state,49871,'127.0.0.1');
 let latest;
 const connect=()=>require('../station-pod/client').connect(pod,data=>latest=data,49871);
 let stop=connect();
 const more=[];
 try{
 await until(()=>latest?.status==='pair');
 await assert.rejects(host.manage('pair',{id:'desk14',code:'wrong'}));
 await host.manage('pair',{id:'desk14',code:latest.code});
 const plan={files:['test.webm','image.png'],target:'all',seconds:7,short:'10,20',long:'15,30,45'};
 await assert.rejects(host.manage('sync',{...plan,short:'29'}));
 await host.manage('sync',plan);
 await until(()=>latest.playlist?.files.length===2);
 assert.equal(latest.station.name,'Station 15');
 assert.equal((await host.manage('list')).devices[0].status,'Synced');
 console.log('Paired, published and verified both files.');
 stop();latest=null;stop=connect();
 state.activeSessions.desk14={setup:true,isPaused:true,pausedRemainingMs:1800000,startTime:Date.now(),endTime:Date.now()+1800000,playerName:'Setup'};
 await until(()=>latest?.session?.setup===true);
 assert.equal(latest.session.remaining,1800000);
 state.activeSessions.desk14={startTime:Date.now()-50000,endTime:Date.now()+1750000,playerName:'Walk-in',phone:'PRIVATE'};
 await until(()=>latest?.session?.player==='Walk-in');
 assert.equal(JSON.stringify(latest).includes('PRIVATE'),false);
 assert.equal(latest.playlist.files.length,2);
 await host.manage('sync',{...plan,files:['image.png'],target:'station:desk14'});
 await until(()=>latest.playlist?.files.length===1);
 console.log('Reconnection and station override passed.');
 await host.manage('remove',{id:'desk14'});
 await until(()=>latest.status==='pair');
 console.log('Unpair passed');
 stop();
 const devices=Array(15).fill(null);
 for(let i=0;i<15;i++){
  const base=path.join(dir,'demo-'+i);
  fs.cpSync(cfg,path.join(base,'Config'),{recursive:true});
  more.push(require('../station-pod/client').connect(base,s=>devices[i]=s,49871));
 }
 await until(()=>devices.every(d=>d?.status==='pair'));
 for(const [i,d] of devices.entries())await host.manage('pair',{id:'desk'+i,code:d.code});
 await until(()=>devices.every((d,i)=>d?.station?.name==='Station '+(i+1)&&d.playlist?.files.length===(i===14?1:2)));
 assert.equal(devices.filter(d=>d.session).length,1);
 assert.equal((await host.manage('list')).devices.filter(d=>d.status==='Synced').length,15);
 console.log('15 concurrent clients paired, files verified and session scoped correctly');;
 }finally{more.forEach(fn=>fn());if(!more.length)stop();host.close()}
}
test().catch(e=>{console.error(e);process.exitCode=1});

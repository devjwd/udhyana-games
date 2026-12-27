const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');
const crypto = require('node:crypto');
const dgram = require('node:dgram');
const {pipeline} = require('node:stream/promises');
const types = /\.(mp4|webm|jpg|jpeg|png|webp)$/i;
function save(file,value){
  fs.writeFileSync(file+'.tmp',JSON.stringify(value,null,2));
  fs.renameSync(file+'.tmp',file);
}
async function start(root, readState, port=47831, bind='0.0.0.0'){
  const data=path.join(root,'ReceptionData','Pods');
  const dir=path.join(root,'Promotions');
  fs.mkdirSync(dir,{recursive:true});
  const dbFile=path.join(data,'fleet.json');
  let db=fs.existsSync(dbFile)?JSON.parse(fs.readFileSync(dbFile)):{devices:[],plans:{}};
  const pending=new Map(), seen=new Map();
  const catalog=()=>fs.readdirSync(dir,{withFileTypes:true}).filter(e=>e.isFile()&&types.test(e.name)&&!e.name.startsWith('.')).map(e=>e.name).sort();
  const stations=()=>readState()?.consoles||[];
  const commit=next=>{save(dbFile,next);db=next};
  function getPlan(id){return db.plans['station:'+id]||db.plans.all||null}
  async function manage(action,arg={}){
    const now=Date.now();
    if(action==='pair'){
      if(!stations().some(c=>c.id===arg.id))throw Error('Select a station.');
      const matches=[...pending].filter(([,p])=>p.code===arg.code && now-p.at<15000);
      if(matches.length!==1)throw Error('Check the code on the online tablet.');
      if(db.devices.some(d=>d.id===arg.id))throw Error('Unpair the current tablet first.');
      const key=matches[0][0];
      commit({...db,devices:[...db.devices,{id:arg.id,key}]});
      pending.delete(key);
    }else if(action==='remove'){
      commit({...db,devices:db.devices.filter(d=>d.id!==arg.id)});
      seen.delete(arg.id);
    }else if(action==='sync'){
      if(arg.target!=='all'&&!stations().some(c=>'station:'+c.id===arg.target))throw Error('Unknown station');
      const names=catalog(),files=[];
      const minutes=(str,max)=>{
        const values=str.trim()?str.split(',').map(Number):[];
        if(values.some(n=>!Number.isInteger(n)||n<1||n>=max-5))throw Error('Use elapsed whole minutes before the final five minutes.');
        return [...new Set(values)].sort((a,b)=>a-b);
      };
      const plan={seconds:arg.seconds,short:minutes(arg.short,30),long:minutes(arg.long,60),files,version:crypto.randomUUID()};
      if(!Number.isInteger(arg.seconds)||arg.seconds<3||arg.seconds>30)throw Error('Choose 3–30 seconds.');
      for(const name of [...new Set(arg.files)]){
        if(!names.includes(name))throw Error('Refresh the folder and try again.');
        const input=path.join(dir,name),size=fs.statSync(input).size;
        if(!size||size>536870912)throw Error('Use nonempty files up to 512 MB.');
        const hash=crypto.createHash('sha256');
        await pipeline(fs.createReadStream(input),hash);
        files.push({name,size,file:hash.digest('hex')+path.extname(name).toLowerCase()});
      }
      const plans=arg.target==='all'?{}:{...db.plans};
      plans[arg.target]=plan;
      commit({...db,plans});
    }
    return {catalog:catalog(),plans:db.plans,devices:db.devices.map(({id})=>{
      const last=seen.get(id);
      return {id,status:!last||now-last.at>12000?'Offline':last.error?'Sync failed':last.version===(getPlan(id)?.version||'')?'Synced':'Syncing'};
    })};
  }
  const server=https.createServer({key:fs.readFileSync(path.join(data,'server.key')),cert:fs.readFileSync(path.join(data,'server.crt')),minVersion:'TLSv1.2'},(req,res)=>{
    const reply=(status,obj={})=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});res.end(JSON.stringify(obj))};
    try{
      const token=req.headers.authorization||'';
      if(req.method!=='GET'||!/^Bearer [a-f0-9]{64}$/.test(token))return reply(401);
      const key=crypto.createHash('sha256').update(token).digest('hex');
      const d=db.devices.find(x=>x.key===key);
      if(!d){
        const code=req.headers['x-pair'];
        for(const [k,v] of pending)if(Date.now()-v.at>15000)pending.delete(k);
        if(req.url==='/state'&&/^\d{6}$/.test(code)&&pending.size<100)pending.set(key,{code,at:Date.now()});
        return reply(403);
      }
      const plan=getPlan(d.id);
      if(req.url==='/state'){
        seen.set(d.id,{at:Date.now(),version:req.headers['x-version']||'',error:req.headers['x-failed']==='1'});
        const state=readState(),c=state?.consoles?.find(c=>c.id===d.id);
        if(!c)return reply(409);
        const s=state.activeSessions?.[d.id];
        const session=s?{setup:!!s.setup,start:s.startTime,end:s.endTime,open:s.billingType==='POSTPAID',paused:s.isPaused,remaining:s.pausedRemainingMs,pausedAt:s.pausedAt,pausedMs:s.pausedMs,player:String(s.playerName||'Walk-in').slice(0,45)}:null;
        return reply(200,{now:Date.now(),station:{name:c.name,type:c.type,rate:c.rate??state.baseRate,games:c.games?.slice(0,6)},session,plan});
      }
      const asset=plan?.files.find(f=>req.url==='/media/'+f.file);
      if(!asset||!catalog().includes(asset.name))return reply(404);
      const input=fs.createReadStream(path.join(dir,asset.name));
      input.on('error',()=>res.destroy());
      res.on('close',()=>input.destroy());
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':asset.size});
      input.pipe(res);
    }catch{if(!res.headersSent)reply(500);else res.destroy()}
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(port,bind,resolve));
  const udp=dgram.createSocket('udp4');
  udp.on('error',err=>console.warn('Pod discovery:',err.message));
  udp.on('message',(message,peer)=>{
    if(message.toString()==='udhyana-pod-v1')udp.send('udhyana-desk-v1',peer.port,peer.address);
  });
  udp.bind(port,bind);
  return {manage,close(){try{udp.close()}catch{}server.closeAllConnections();server.close()}};
}
module.exports={start};

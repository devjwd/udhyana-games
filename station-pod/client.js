const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto');
const https=require('node:https'),dgram=require('node:dgram');
const {pipeline}=require('node:stream/promises');
const {pathToFileURL}=require('node:url');
function connect(root,display,port=47831){
 const data=path.join(root,'Data'),media=path.join(root,'Promotions'),config=path.join(root,'Config');
 for(const d of [data,media])fs.mkdirSync(d,{recursive:true});
 function read(name,other){const file=path.join(data,name);return fs.existsSync(file)?JSON.parse(fs.readFileSync(file)):other}
 function save(name,value){
   const file=path.join(data,name);
   fs.writeFileSync(file+'.tmp',JSON.stringify(value));fs.renameSync(file+'.tmp',file);
 }
 const ca=fs.readFileSync(path.join(config,'server.crt'));
 const identity=read('device.json',{token:crypto.randomBytes(32).toString('hex')});
 save('device.json',identity);
 const hosts=new Set([...read('hosts.json',[]),...JSON.parse(fs.readFileSync(path.join(config,'addresses.json')))]);
 let code,expiry,host,closed=false,busy=false,error=false,last=null,offset=0;
 let cache=read('playlist.json',null);
 if(cache?.files.some(f=>!fs.existsSync(path.join(media,f.file))))cache=null;
 const udp=dgram.createSocket('udp4');
 udp.on('error',()=>{});
 udp.on('message',(msg,info)=>{if(msg.toString()==='udhyana-desk-v1'&&hosts.size<25)hosts.add(info.address)});
 udp.bind(0,()=>{udp.setBroadcast(true);if(port===47831)discover()});
 function discover(){try{udp.send('udhyana-pod-v1',port,'255.255.255.255')}catch{}}
 function request(address,url){
   return new Promise((resolve,reject)=>{
    const r=https.get({host:address,port,servername:'pod.udhyana.local',ca,path:url,headers:{
      authorization:'Bearer '+identity.token,'x-pair':code,'x-version':cache?.version||'','x-failed':error?'1':'0'
    }},resolve);
    r.setTimeout(url==='/state'?3000:30000,()=>r.destroy(Error('Timeout')));
    r.on('error',reject);
   });
 }
 function show(status){
   const playlist=cache?{...cache,files:cache.files.map(f=>({url:pathToFileURL(path.join(media,f.file)).href,image:/\.(png|webp|jpe?g)$/i.test(f.file)}))}:null;
   display({status,code,station:last?.station,session:last?.session,offset,playlist});
 }
 async function download(plan){
   busy=true;
   try{
     for(const f of plan?.files||[]){
       if(!/^[a-f0-9]{64}\.(mp4|webm|png|webp|jpe?g)$/.test(f.file))throw Error('Invalid media');
       const dest=path.join(media,f.file),temp=dest+'.part';
       if(fs.existsSync(dest)&&fs.statSync(dest).size===f.size)continue;
       const res=await request(host,'/media/'+f.file);
       if(res.statusCode!==200){res.resume();throw Error('Media unavailable')}
       const hash=crypto.createHash('sha256');
       res.on('data',chunk=>hash.update(chunk));
       await pipeline(res,fs.createWriteStream(temp));
       if(hash.digest('hex')!==f.file.split('.')[0]||fs.statSync(temp).size!==f.size){
         fs.unlinkSync(temp);throw Error('Incomplete download')
       }
       fs.renameSync(temp,dest);
     }
     save('playlist.json',plan);cache=plan;error=false;
   }catch(e){error=true;console.warn(e.message)}
   finally{busy=false}
 }
 let timer,retry=0;
 async function poll(){
   try{
    if(!code||Date.now()>expiry){code=String(crypto.randomInt(100000,1000000));expiry=Date.now()+300000}
    if(!host&&port===47831)discover();
    const [ip,res]=await Promise.any((host?[host]:[...hosts]).map(async ip=>[ip,await request(ip,'/state')]));
    if(closed){res.resume();return}
    if(ip!==host){host=ip;save('hosts.json',[ip])}
    const chunks=[];for await(const chunk of res)chunks.push(chunk);
    if(res.statusCode===403){last=null;if(cache){cache=null;save('playlist.json',null)}show('pair')}
    else if(res.statusCode===409){last=null;show('missing')}
    else if(res.statusCode===200){
      last=JSON.parse(Buffer.concat(chunks));offset=last.now-Date.now();
      if(!busy&&last.plan?.version!==cache?.version&&Date.now()>=retry){retry=Date.now()+10000;download(last.plan)}
      show('online');
    }else throw Error('Reception unavailable');
   }catch{host=null;show('offline')}
   finally{if(!closed)timer=setTimeout(poll,2000)}
 }
 poll();
 return ()=>{closed=true;clearTimeout(timer);udp.close()};
}
module.exports={connect};

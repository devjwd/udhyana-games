// Run from the website checkout. Never put a paired device's Data in this template.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFileSync}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const desk=path.join(root,'Udhyana Reception Folder'),pod=path.join(root,'Udhyana Station Pod');
const privateDir=path.join(desk,'ReceptionData','Pods'),runtime=path.join(root,'node_modules/electron/dist');
const join=(...parts)=>path.join(pod,...parts);
if(fs.existsSync(join('Data','device.json')))throw Error('Use a clean template, not a paired device.');
for(const d of [privateDir,path.join(desk,'Promotions'),join('Config'),join('Data'),join('Promotions'),join('resources','app')])fs.mkdirSync(d,{recursive:true});
const priv=path.join(privateDir,'server.key'),cert=path.join(privateDir,'server.crt');
if(!fs.existsSync(priv)&&!fs.existsSync(cert)){
 const openssl=path.join(process.env.ProgramFiles,'Git','usr','bin','openssl.exe');
 execFileSync(openssl,['req','-x509','-newkey','rsa:3072','-nodes','-keyout',priv,'-out',cert,'-days','1825','-subj','/CN=pod.udhyana.local','-addext','subjectAltName=DNS:pod.udhyana.local'],{stdio:'pipe'});
}
if(!fs.existsSync(priv)||!fs.existsSync(cert))throw Error('Restore the paired server certificate and key together.');
fs.copyFileSync(cert,join('Config','server.crt'));
const addresses=Object.values(os.networkInterfaces()).flat().filter(x=>x.family==='IPv4'&&!x.internal).map(x=>x.address);
fs.writeFileSync(join('Config','addresses.json'),JSON.stringify(addresses));
for(const item of fs.readdirSync(runtime)){
 if(item==='resources')continue;
 fs.cpSync(path.join(runtime,item),join(item==='electron.exe'?'Start Pod.exe':item),{recursive:true});
}
fs.cpSync(path.join(root,'station-pod'),join('resources','app'),{recursive:true});
fs.writeFileSync(join('resources','app','package.json'),JSON.stringify({name:'udhyana-station-pod',version:'1.0.0',main:'main.js'}));
const promo=path.join(root,'Station Pod Design','Racing.webm');
if(fs.existsSync(promo)&&!fs.existsSync(path.join(desk,'Promotions','Racing.webm')))fs.copyFileSync(promo,path.join(desk,'Promotions','Racing.webm'));
if(fs.existsSync(promo)){
 const hash=require('node:crypto').createHash('sha256').update(fs.readFileSync(promo)).digest('hex');
 fs.copyFileSync(promo,join('Promotions',hash+'.webm'));
}
for(const name of ['Enable startup.cmd','Disable startup.cmd','Read me.txt']){
 fs.copyFileSync(path.join(root,'station-pod',name),join(name));
}
console.log('Pod template ready:',pod);

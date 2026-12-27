const frame=document.querySelector('#frame');
let snap={},key='',lastStart=null,welcomed=0,adEnd=0,idleNext=0,cycle=0,adKey='',previousElapsed=-1;
const safe=value=>{const el=document.createElement('span');el.textContent=value;return el.innerHTML};
const fmt=n=>[Math.floor(n/3600),Math.floor(n/60)%60,n%60].map(x=>String(x).padStart(2,'0')).join(':');
function view(id,html){
 if(id===key)return;
 key=id;
 frame.querySelector('video')?.pause();
 frame.innerHTML=html;
}
function screen(id,body,tone='#d6ff01',cls=''){
 view(id,'<section class="'+cls+'" style="--tone:'+tone+'"><main>'+body+'</main></section>');
}
function media(file,seconds,inPlay){
 const slot=document.createElement(inPlay?'aside':'section');
 slot.id=inPlay?'breakAd':'media';
 const m=document.createElement(file.image?'img':'video');
 m.muted=true;m.playsInline=true;
 const finish=()=>{if(slot.isConnected){slot.remove();adEnd=0;idleNext=0}};
 m.onended=m.onerror=finish;
 slot.append(m);m.src=file.url;
 if(inPlay){
  slot.insertAdjacentHTML('beforeend','<div class="adbar"><span>Time left</span><b></b><small></small></div>');
  adEnd=Date.now()+seconds*1000;
 }else{
  const label=document.createElement('span');label.textContent=snap.status==='online'?snap.station.name+' · Available':'Offline · Check with reception';slot.append(label);
 }
 frame.append(slot);
 if(!file.image)m.play().catch(finish);
}
function playCached(p){
 if(key==='cached'&&Date.now()<idleNext)return;
 view('cached','');
 frame.replaceChildren();
 const f=p.files[cycle++%p.files.length];
 idleNext=Date.now()+(f.image?p.seconds:120)*1000;
 media(f,p.seconds,false);
}
function update(){
 const {station:c,session:s,status,playlist:p}=snap;
 const now=Date.now(),local=now+(snap.offset||0);
 if(status==='pair')return screen('pair'+snap.code,'<div class="eyebrow">Station pairing</div><h1>'+safe(snap.code)+'</h1><p>Staff · Enter this code in Reception → Pods</p>');
 const offline=status!=='online';
 if(!c&&offline&&p?.files.length){
   playCached(p);return;
 }
 if(!c)return screen(status||'connect','<h1>'+(status==='missing'?'Station not found':'Connecting to reception')+'</h1><p>Waiting for the local network…</p>','#ffc45b');
 const name=safe(c.name),identity='<div class="identity"><b>'+name+'</b></div>';
 if(!s){
   lastStart=null;previousElapsed=-1;
   if(offline&&p?.files.length){playCached(p);return}
   if(offline)return screen('offline','<h1>Reconnecting</h1><p>Check availability at reception</p>','#ffc45b');
   const current='idle'+name+(p?.version||'');
   if(!key.startsWith(current)){cycle=0;idleNext=0}
   if(now<idleNext)return;
   const games=Array.isArray(c.games)?c.games.filter(g=>typeof g==='string'):[];
   const files=p?.files||[],i=cycle++%(files.length+(games.length?2:1));
   idleNext=now+8000;
   if(!i)return screen(current+'home',identity+'<div class="status">Available</div><h1>Ready to<br><strong>play?</strong></h1><p>PKR '+safe(c.rate)+' / hour</p><p>Visit reception to start playing</p>',undefined,'hero');
   if(i>files.length)return screen(current+'games',identity+'<h1>Games on this station</h1><div class="list">'+games.map(g=>'<div>'+safe(g)+'</div>').join('')+'</div>');
   view(current+i,'');idleNext=now+(files[i-1].image?p.seconds:120)*1000;media(files[i-1],p.seconds,false);return;
 }
 if(s.setup){lastStart=null;previousElapsed=-1;return screen('setup'+name+s.start,identity+'<h1>Setting up</h1><p>'+safe(s.player)+' · Timer not started</p><p>Staff will start your time when you’re ready.</p>','#ffcf72')}
 if(lastStart!==s.start){
   lastStart=s.start;welcomed=Math.abs(local-s.start)<15000?now+3200:0;
   previousElapsed=-1;adKey='';adEnd=0;
 }
 if(now<welcomed&&!s.paused&&!offline)return screen('welcome'+s.start,identity+'<h1>Welcome, <strong>'+safe(s.player)+'</strong></h1><p>Your session has started</p>');
 const total=Math.round((s.end-s.start)/1000);
 const left=Math.max(0,Math.ceil((s.paused?s.remaining:s.end-local)/1000));
 const elapsed=s.open?Math.max(0,Math.floor(((s.pausedAt||local)-s.start-(s.pausedMs||0))/1000)):total-left;
 if(!Number.isFinite(s.open?elapsed:left))return screen('invalid','<h1>Check with reception</h1>');
 if(!s.open&&!s.paused&&!left)return screen('expired'+name+offline,identity+'<h1>Time’s up</h1><p>Please check out at reception.</p>'+(offline?'<p>Reconnecting…</p>':''),'#ff7884');
 const tone=s.paused?'#c6a7ff':s.open?'#d6ff01':left<=60?'#ff7884':left<=900?'#ffc45b':'#d6ff01';
 const label=s.paused?'Paused':s.open?'Pay on exit':left<=60?'Final minute':left<=300?'Last five minutes':left<=900?'Ending soon':'In play';
 const id=JSON.stringify([c.name,s.start,s.end,s.player,label,offline,tone]);
 screen(id,identity+'<div class="session-state"><span class="status">'+label+'</span><div class="eyebrow">'+(s.open?'Time played':'Time remaining')+'</div></div><div class="timer"></div>'+(s.open?'':'<div class="track"><i></i></div>')+'<div class="meta"><span>'+safe(s.player)+'</span><span>'+(s.open?'PKR '+safe(c.rate)+' / hour':Math.round(total/60)+' min')+'</span></div>'+(offline?'<p>Reconnecting · Local timer</p>':''),tone);
 const clock=fmt(s.open?elapsed:left);
 frame.querySelector('.timer').textContent=clock;
 if(!s.open)frame.querySelector('.track i').style.width=Math.min(100,left/Math.max(1,total)*100)+'%';
 const schedule=total===1800?p?.short:total===3600?p?.long:null;
 if(!s.open&&!s.paused&&left>300&&p?.files.length&&schedule&&previousElapsed>=0){
   const idx=schedule.findIndex(m=>previousElapsed<m*60&&elapsed>=m*60&&elapsed-m*60<3);
   if(idx>=0&&adKey!==s.start+':'+idx){
     adKey=s.start+':'+idx;media(p.files[idx%p.files.length],p.seconds,true);
   }
 }
 previousElapsed=elapsed;
 const ad=document.querySelector('#breakAd');
 if(ad){
   if(now>=adEnd||left<=300||offline||s.paused)ad.remove();
   else{ad.querySelector('b').textContent=clock;ad.querySelector('small').textContent='Promo ends in '+Math.ceil((adEnd-now)/1000)+'s'}
 }
}
window.pod.subscribe(data=>{snap=data;update()});
setInterval(update,500);update();

'use client';

import {useCallback,useEffect,useRef,useState} from 'react';
import {pending,type Display,type ScreenState} from '@/lib/tvSync';
import css from './StationScreens.module.css';

type Props = {stations:{id:string;name:string}[]};
type Snapshot = ScreenState & {online:boolean};
const endpoint='/api/tv/control';
const labels:Record<string,string> = {
  test:'Test connection',switchHdmi:'Switch HDMI',screenOn:'Screen on',screenOff:'Blackout',
  gallery:'Gallery',warning5Min:'5 min warning',showPhoto:'Standby poster',wake:'Power on',
  turnOff:'Power off',toast:'Message',configure:'Configure',remove:'Remove'
};

export default function StationScreens({stations}:Props) {
  const [snapshot,setSnapshot]=useState<Snapshot>();
  const [draft,setDraft]=useState<Display>();
  const [problem,setProblem]=useState('');
  const [busy,setBusy]=useState('');
  const [messages,setMessages]=useState<Record<string,string>>({});
  const sequence=useRef(0);
  const inFlight=useRef(false);
  const refresh=useCallback(async()=>{
    const n=++sequence.current;
    inFlight.current=true;
    try {
      const r=await fetch(endpoint,{cache:'no-store',signal:AbortSignal.timeout(8000)});
      const data=await r.json();
      if(!r.ok||!data.success) throw Error();
      if(sequence.current===n) setSnapshot(data);
    } catch {
      if(sequence.current===n) setSnapshot(s=>s?{...s,online:false}:{online:false,seen:0,configs:[],commands:[]});
    } finally { if (sequence.current===n) inFlight.current=false; }
  },[]);
  useEffect(()=>{
    let stopped=false;
    let timer:ReturnType<typeof setTimeout>;
    async function poll(){
      if(!document.hidden&&!inFlight.current) await refresh();
      if(!stopped) timer=setTimeout(poll,3000);
    }
    void poll();
    const focus=()=>{if(!document.hidden)void refresh();};
    document.addEventListener('visibilitychange',focus);
    return ()=>{ stopped=true;clearTimeout(timer);document.removeEventListener('visibilitychange',focus); };
  },[refresh]);

  const tvs=snapshot?.configs||[];
  const free=stations.filter(s=>!tvs.some(t=>t.stationId===s.id));
  const online=!!snapshot?.online;
  const editing=draft && tvs.some(t=>t.stationId===draft.stationId);
  async function send(tv:Display,action:string) {
    if(!online||busy) return;
    if(['turnOff','remove','screenOff'].includes(action) && !confirm(labels[action]+' · '+tv.stationName+'?')) return;
    setBusy(tv.stationId);setProblem('');
    try {
      const r=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action,stationId:tv.stationId,expectedIp:tvs.find(t=>t.stationId===tv.stationId)?.ip||'',
        config:action==='configure'?tv:undefined,message:action==='toast'?messages[tv.stationId]:undefined}),
        signal:AbortSignal.timeout(10000)});
      const data=await r.json();
      if(!r.ok||!data.success)throw Error(data.error||'Command declined.');
      if(action==='configure')setDraft(undefined);
      if(action==='toast')setMessages(m=>({...m,[tv.stationId]:''}));
      await refresh();
    } catch(error){setProblem(error instanceof Error?error.message:'Unable to contact reception.');}
    finally{setBusy('');}
  }

  return <section className={css.panel} aria-label="Station TVs">
    <div className={css.top}>
      <div><h2>Station TVs</h2><span className={css.link} data-online={online}>{!snapshot?'Checking reception…':online?'Reception online':'Reception offline'}</span></div>
      <button className={css.primary} disabled={!online||!free.length||!!draft} onClick={()=>{
        setProblem('');
        setDraft({stationId:free[0].id,stationName:free[0].name,tvBrand:'LG',ip:'',mac:'',hdmiInput:'HDMI_1',enabled:true});
      }}>＋ Configure TV</button>
    </div>
    {snapshot&&!online&&<div className={css.note}>Open the updated Windows reception app and check its connection. Controls will unlock automatically. <button onClick={refresh}>Retry</button></div>}
    {problem&&<div role="alert" className={css.error}>{problem}</div>}
    {draft&&<form className={css.form} onSubmit={e=>{e.preventDefault();void send(draft,'configure');}}>
      <strong>{editing?'Edit TV':'Connect an LG webOS TV'}</strong>
      <div className={css.fields}>
        <label>Station<select disabled={!!editing} value={draft.stationId} onChange={e=>{
          const station=free.find(s=>s.id===e.target.value);
          if(station)setDraft({...draft,stationId:station.id,stationName:station.name});
        }}>{(editing?stations:free).map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
        <label>Console input<select value={draft.hdmiInput} onChange={e=>setDraft({...draft,hdmiInput:e.target.value})}>{[1,2,3,4].map(n=><option value={'HDMI_'+n} key={n}>HDMI {n}</option>)}</select></label>
        <label>TV Wi-Fi address<input required placeholder="192.168.1.30" maxLength={15} value={draft.ip} onChange={e=>setDraft({...draft,ip:e.target.value.trim()})}/></label>
        <label>MAC · optional<input placeholder="20:3D:BD:99:DE:FA" maxLength={17} value={draft.mac} onChange={e=>setDraft({...draft,mac:e.target.value.trim().replaceAll('-',':').toUpperCase()})}/></label>
      </div>
      <label className={css.check}><input type="checkbox" checked={draft.enabled} onChange={e=>setDraft({...draft,enabled:e.target.checked})}/>Automatic HDMI and idle blackout</label>
      <p>Accept the pairing request on the TV. For Sony BRAVIA, enter the key on the reception PC.</p>
      <div className={css.actions}><button type="button" onClick={()=>setDraft(undefined)}>Cancel</button><button className={css.primary} disabled={!online||!!busy}>Save TV</button></div>
    </form>}
    {snapshot&&online&&!draft&&!tvs.length&&<div className={css.note}>Link a TV to a station to control its screen. Pair Sony TVs at reception.</div>}
    {snapshot?.commands.filter(c=>!tvs.some(t=>t.stationId===c.stationId)).map(c=><div role="status" key={c.id}>{stations.find(s=>s.id===c.stationId)?.name} · {c.result||'Waiting for reception…'}</div>)}
    <div className={css.grid}>{tvs.map(tv=>{
      const id=tv.stationId;
      const lg=tv.tvBrand==='LG';
      const cmd=snapshot?.commands.find(c=>c.stationId===id);
      const disabled=!online||!!busy||!!(cmd&&pending(cmd));
      const button=(action:string)=><button type="button" key={action} disabled={disabled||(action==='toast'&&!messages[id]?.trim())} onClick={()=>send(tv,action)}>{labels[action]}</button>;
      return <article key={id} className={css.card}>
        <div className={css.top}><strong>{tv.stationName}</strong><span className={css.mode}>{tv.enabled?'Automatic':'Manual'}</span></div>
        <div className={css.meta}>{lg?'LG webOS':'Sony BRAVIA'} · {tv.hdmiInput.replace('_',' ')} · {tv.ip}</div>
        <div className={css.actions}>{button('test')}{button('switchHdmi')}{lg&&button('screenOn')}{lg&&button('screenOff')}</div>
        {cmd&&<div role="status" className={cmd.state==='failed'?css.error:css.result}>{labels[cmd.action]} · {cmd.result||(cmd.state==='sending'?'Sent to reception…':'Waiting for reception…')}</div>}
        <details><summary>More controls</summary>
          <div className={css.actions}>{lg&&['warning5Min','gallery','showPhoto'].map(button)}{(!lg||tv.mac)&&button('wake')}{button('turnOff')}</div>
          {lg&&<div className={css.message}><input aria-label="Message for TV" maxLength={150} placeholder="Message for TV" value={messages[id]||''} onChange={e=>setMessages({...messages,[id]:e.target.value})}/>{button('toast')}</div>}
          <div className={css.actions}>{lg&&<button disabled={disabled||!!draft} onClick={()=>{setDraft(tv);setProblem('');}}>Edit settings</button>}{button('remove')}</div>
        </details>
      </article>;
    })}</div>
  </section>;
}

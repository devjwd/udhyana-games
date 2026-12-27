'use client';
import StationScreens from '@/components/StationScreens';

import { inSetup } from '@/lib/sessionSetup';
import { useEffect, useRef, useState } from 'react';
import { signOut, useSession } from 'next-auth/react';
import Image from 'next/image';
import styles from './staff-mobile.module.css';

type Station = { id: string; name: string; rate: number | null; games: string[] };
type Snack = { id: string; name: string; price: number };
type Session = { addons:(Snack & {quantity:number})[]; tabVersion:number; pausedMs:number; pausedAt:string|null; gameTitle:string|null; id: string; consoleId: string; playerName: string; startTime: string; endTime: string; status: string; pausedRemainingSeconds: number; billingType: string; extraControllers: number };
type Booking = { id: string; consoleId: string; playerName: string; startTime: string; endTime: string; checkInTotal: number; status: string };
type QueueEntry = { id: string; name: string; requested: string; createdAt: string };
type Receipt = { id: string; totalAmount: number; paymentMethod: string; createdAt: string; customerName: string; items: { name: string; price: number; quantity: number }[] };
type Live = { consoles: Station[]; snacks: Snack[]; activeSessions: Session[]; upcomingBookings: Booking[]; baseRate: number; extraControllerRate: number };
const price = (n: number) => 'PKR ' + n.toLocaleString('en-US');

export default function StaffMobile() {
  const { data: auth, status } = useSession();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  async function login(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (signingIn) return;
    setSigningIn(true);
    setLoginError('');
    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 25000);
    const options = {
      credentials: 'same-origin', redirect: 'error', cache: 'no-store', signal: controller.signal,
    } as const;
    try {
      const csrf = await fetch('/api/auth/csrf', options);
      if (!csrf.ok) throw new Error();
      const { csrfToken } = await csrf.json();
      if (!csrfToken) throw new Error();
      const response = await fetch('/api/auth/callback/credentials', {
        ...options, method: 'POST',
        body: new URLSearchParams({
          csrfToken, username: username.trim(), password, json: 'true',
          callbackUrl: window.location.origin + '/staff-mobile',
        }),
      });
      const result = await response.json();
      const error = new URL(result.url || '/', window.location.origin).searchParams.get('error');
      if (error === 'CredentialsSignin' || response.status === 401) {
        setLoginError('Check your email or username and password, then try again.');
        return;
      }
      if (!response.ok || error || !result.url) throw new Error();
      const session = await fetch('/api/auth/session', options);
      if (!session.ok) throw new Error();
      const { user } = await session.json();
      if (!user) {
        setLoginError('The session was not saved. Allow cookies for udhyana.com and try again.');
        return;
      }
      setPassword('');
      if (!['ADMIN', 'RECEPTIONIST'].includes(user.role)) {
        setLoginError('This account needs staff access.');
        return;
      }
      window.location.replace('/staff-mobile');
    } catch {
      setLoginError('Could not reach staff sign-in. Check your connection and try again.');
    } finally {
      window.clearTimeout(timer);
      setSigningIn(false);
    }
  }
  const [live, setLive] = useState<Live | null>(null);
  const [view, setView] = useState<'home' | 'start' | 'session' | 'checkout' | 'bookings' | 'queue' | 'receipts' | 'tabs' | 'bills' | 'move' | 'extend' | 'items' | 'cafe' | 'screens'>('home');
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [receipts, setReceipts] = useState<Receipt[]>([]);
  const [queueName, setQueueName] = useState('');
  const [queueStation, setQueueStation] = useState('');
  const [selected, setSelected] = useState('');
  const [name, setName] = useState('');
  const [game, setGame] = useState('');
  const [minutes, setMinutes] = useState(60);
  const [controllers, setControllers] = useState(0);
  const [payNow, setPayNow] = useState(true);
  const [method, setMethod] = useState<'cash' | 'card'>('cash');
  const [basket,setBasket]=useState<Record<string,number>>({});
  const [version,setVersion]=useState(0);
  const [discount,setDiscount]=useState(0);
  const [tender,setTender]=useState('');
  const [phone,setPhone]=useState('');
  const generation=useRef(0);
  const offset=useRef(0);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [lastOrder, setLastOrder] = useState('');
  const [clock, setClock] = useState(0);
  const inFlight = useRef(false);
  const lastSync=useRef(0);

  const refresh = async () => {
    const sequence=++generation.current;
    const [result, history] = await Promise.all([
      fetch('/api/terminal?action=catalog-and-live', { cache:'no-store',signal:AbortSignal.timeout(10000) }),
      fetch('/api/terminal?action=history', { cache:'no-store',signal:AbortSignal.timeout(10000) }),
    ]);
    const [data, prior] = await Promise.all([result.json(), history.json()]);
    if(sequence!==generation.current)return;
    if (!result.ok || !data.success) throw new Error(data.error || 'Could not load Reception data');
    if (!history.ok || !prior.success) throw new Error(prior.error || 'Could not load receipts');
    if(!Array.isArray(data.waitlist)||!data.activeSessions.every((s:Session)=>Array.isArray(s.addons)))throw Error('Update the Reception server before using this app.');
    lastSync.current=Date.now();
    setLive(data);
    setQueue(data.waitlist);
    offset.current=Date.parse(data.timestamp)-Date.now();setClock(Date.parse(data.timestamp));
    setReceipts(prior.recentOrders);
    setError('');
  };
  useEffect(() => {
    if (status !== 'authenticated') return;
    const initial = window.setTimeout(() => refresh().catch(e => setError(e.message)), 0);
    const poll = setInterval(() => {if(!inFlight.current&&!document.hidden)refresh().catch(e => setError(e.message))}, 5000);
    const tick = setInterval(() => setClock(Date.now()+offset.current), 1000);
    return () => { clearTimeout(initial); clearInterval(poll); clearInterval(tick); };
  }, [status]);

  const write = async (body: Record<string, unknown>, next: typeof view = 'home') => {
    if (inFlight.current) return;
    if (error || Date.now()-lastSync.current>20000) {setError('Refresh Reception before saving.');return;}
    inFlight.current = true;
    setBusy(true);
    try {
      const { mutationId: _unused, ...operation } = body;
      const key='desk.pending.'+auth?.user?.id;
      if (_unused) {
        const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(JSON.stringify(operation)));
        const signature=Array.from(new Uint8Array(hash)).join('.');
        const previous=JSON.parse(localStorage.getItem(key)||'null');
        const id=previous?.signature===signature?previous.id:crypto.randomUUID();
        localStorage.setItem(key,JSON.stringify({signature,id}));
        body={...operation,mutationId:id};
      }
      const result = await fetch('/api/terminal', { method: 'POST',signal:AbortSignal.timeout(20000), headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      const data = await result.json();
      if (!result.ok || !data.success) throw new Error(data.error || 'Reception rejected the action');
      setLastOrder(data.orderId||data.order?.id||'');
      setQueueName('');setTender('');setDiscount(0);
      if(_unused)localStorage.removeItem(key);
      setView(next);
      try { await refresh(); }
      catch (e) { setError('Saved, but the latest Reception view could not load. Refresh before the next action. ' + (e instanceof Error ? e.message : '')); }
    } catch (e) { setError(e instanceof Error ? e.message : 'Action failed'); }
    finally { inFlight.current = false; setBusy(false); }
  };
  const station = live?.consoles.find(c => c.id === selected);
  const session = live?.activeSessions.find(s => s.id === selected);
  const remaining = (s: Session) => s.status==='PAUSED'?s.pausedRemainingSeconds:Math.max(0, Math.ceil((new Date(s.endTime).getTime() - clock) / 1000));
  const time = (n: number) => [Math.floor(n / 3600), Math.floor(n / 60) % 60, n % 60].map(v => String(v).padStart(2, '0')).join(':');
  const available = (c: Station) => !queue.some(q => q.requested === c.id) && !live?.activeSessions.some(s => s.consoleId === c.id) && !live?.upcomingBookings.some(b => b.consoleId === c.id && b.status === 'CONFIRMED' && new Date(b.startTime).getTime() < clock + (view==='start'?minutes||30:30) * 60000 && new Date(b.endTime).getTime() > clock);
  const rate = station?.rate ?? live?.baseRate ?? 300;
  const amount = Math.round((rate * minutes / 60 + controllers * (live?.extraControllerRate ?? 100))*100)/100;
  const current=live?.consoles.find(c=>c.id===session?.consoleId)
  const stationName=current?.name
  const sessionRate=current?.rate??live?.baseRate??0
  const post=session?.billingType==='POSTPAID'
  const setup = inSetup(session)
  const ms=session?Math.max(0,(session.pausedAt?Date.parse(session.pausedAt):clock)-Date.parse(session.startTime)-session.pausedMs):0
  const elapsed=Math.floor(ms/1000)
  const charge=!setup&&post&&session?Math.ceil(Math.max(.5,ms/3600000)*sessionRate+session.extraControllers*(live?.extraControllerRate??0)):0
  const subtotal=charge+(session?.addons.reduce((n,x)=>n+x.price*x.quantity,0)??0)
  const due=Math.round((subtotal-Math.round(subtotal*(view==='checkout'?discount:0)/100))*100)/100
  const bill=<div className={styles.card}>
    <div className={styles.row}><b className={styles.grow}>{stationName} · {session?.extraControllers||0} extra controllers</b>{post?price(charge):'Paid'}</div>
    {session?.addons.map(x=><div key={x.id} className={styles.row}><span className={styles.grow}>{x.quantity} × {x.name}</span>{price(x.quantity*x.price)}</div>)}
    <div className={styles.row}><b className={styles.grow}>Due</b><strong>{price(due)}</strong></div>
  </div>
  const cart=(live?.snacks||[]).filter(x=>basket[x.id]>0).map(x=>({...x,type:'snack',quantity:basket[x.id]}))
  const cartTotal=Math.round(cart.reduce((n,x)=>n+x.price*x.quantity,0)*100)/100
  const payment=<><label>Payment method</label><div className={styles.choices}>{(['cash','card'] as const).map(m=><button key={m} className={method===m?styles.active:''} onClick={()=>setMethod(m)}>{m}</button>)}</div></>
  const nextFree=live?.activeSessions.filter(s=>s.billingType!=='POSTPAID'&&s.status==='ACTIVE').sort((a,b)=>remaining(a)-remaining(b))[0]
  const title=({home:'',screens:'TV controls',start:'Set up station',session:stationName,checkout:'Collect payment',bills:'Checkout',queue:'Queue',receipts:'Receipts',tabs:'Active tabs',bookings:'Bookings',move:'Move station',extend:'Extend session',items:'Add-ons',cafe:'Café sale'})[view]

  if (status === 'loading') return <div className={styles.shell}>Loading staff access…</div>;
  if (status === 'unauthenticated' || !['ADMIN', 'RECEPTIONIST'].includes(auth?.user?.role || '')) return <div className={styles.shell}><header><Image src="/images/full_logo.png" alt="Udhyana Games" width={108} height={48} unoptimized /></header><main><h1>Staff sign in</h1><form onSubmit={login}><label>Email or staff username</label><input autoCapitalize="none" autoCorrect="off" value={username} onChange={e => setUsername(e.target.value)} autoComplete="username" required /><label>Password</label><input type="password" value={password} onChange={e => setPassword(e.target.value)} autoComplete="current-password" required /><button disabled={signingIn} className={styles.primary}>{signingIn ? 'Signing in…' : 'Sign in'}</button>{loginError && <p role="alert">{loginError}</p>}</form>{status === 'authenticated' && <button onClick={() => signOut({callbackUrl:'/staff-mobile'})}>Use another account</button>}</main></div>;
  return <div className={styles.shell}>
    <header><Image src="/images/full_logo.png" alt="Udhyana Games" width={108} height={48} unoptimized /><span>STAFF</span><button onClick={() => signOut({callbackUrl:'/staff-mobile'})} aria-label="Sign out">Sign out</button></header>
    <main>
      {view!=='home'&&<div className={styles.pageHeading}><button className={styles.back} onClick={()=>setView(session&&['items','move','extend','checkout'].includes(view)?'session':'home')} aria-label="Back"><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="m15 5-7 7 7 7"/></svg></button><h1>{title}</h1></div>}
      {error && <p className={styles.error} role="alert">{error} <button onClick={() => refresh().catch(e => setError(e.message))}>Retry</button></p>}
      {!live && <p>Connecting to Reception…</p>}
      {view === 'screens' && live && <StationScreens stations={live.consoles} />}
      {view === 'home' && live && <>
        {nextFree&&<button style={{color:remaining(nextFree)<=300?'#ffb865':'white'}} className={styles.hero} onClick={()=>{setSelected(nextFree.id);setView('session')}}><div><small>{remaining(nextFree)?'NEXT STATION FREE':'TIME UP · REVIEW'}</small><b>{live.consoles.find(c=>c.id===nextFree.consoleId)?.name}</b></div><strong>{time(remaining(nextFree))}</strong></button>}
        <div className={styles.stationHeading}>
          <h2>Stations</h2>
          <button onClick={() => refresh().catch(e => setError(e.message))}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M20 10a8 8 0 1 0-1 7M20 4v6h-6"/></svg>Refresh
          </button>
        </div>
        <div className={styles.stations}>{live.consoles.map(c => {
          const s = live.activeSessions.find(x => x.consoleId === c.id);
          const waiting = queue.find(q => q.requested === c.id);
          const free = available(c);
          const paused = s?.status === 'PAUSED';
          const timed = s && s.billingType !== 'POSTPAID';
          const seconds = timed ? remaining(s) : 0;
          const state = paused ? 'paused' : timed && seconds <= 300 ? 'ending' : s ? 'playing' : waiting ? 'waiting' : free ? 'free' : 'reserved';
          const label = inSetup(s) ? 'Setting up' : paused ? 'Paused' : timed ? (seconds ? time(seconds) + ' left' : 'Time up') : s ? 'Open tab' : waiting ? 'Needs approval' : free ? 'Available' : 'Reserved';
          const action = s ? 'Open' : waiting ? 'Queue' : free ? 'Set up' : 'Booked';
          return <div className={styles.station} key={c.id} data-state={state}>
            <span className={styles.device}>
              <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                {/steering|wheel|racing|sim rig/i.test(c.name)
                  ? <><circle cx="12" cy="12" r="9.5"/><circle cx="12" cy="12" r="2.5"/><path d="M2.8 10h7.7m3 0h7.7M12 15v6"/></>
                  : <path d="M7 6h10c3 0 4 3 5 10 .4 3-2 4-4 2l-3-3H9l-3 3c-2 2-4.4 1-4-2C3 9 4 6 7 6ZM6 11h4M8 9v4m7-1h.1m2-2h.1"/>}
              </svg>
            </span>
            <div className={styles.stationInfo}>
              <h3>{c.name}</h3>
              <div><b>{label}</b>
                {s ? <span className={styles.player}>{paused && timed && time(seconds) + ' · '}{s.playerName}</span>
                  : waiting ? <span>{waiting.name}</span> : free ? <span>{price(c.rate ?? live.baseRate)}/hr</span> : null}
              </div>
            </div>
            <button aria-label={action + ' ' + c.name} onClick={()=>{
              setName('');setPhone('');setGame('');setControllers(0);setSelected(s?.id || c.id);
              setView(s ? 'session' : waiting ? 'queue' : 'start');
            }} disabled={!s && !waiting && !free}>{action}</button>
          </div>;
        })}</div>
        <div className={styles.shortcuts}>
          <button onClick={()=>{setBasket({});setView('cafe')}}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 5h14v7a6 6 0 0 1-6 6H9a6 6 0 0 1-6-6zM17 6h2a3 3 0 0 1 0 6h-2M3 21h15"/></svg>Café sale
          </button>
          <button onClick={()=>setView('queue')}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M12 4v16"/></svg>Add to queue</button>
          <button onClick={()=>setView('screens')}><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="2" y="4" width="20" height="14" rx="3"/><path d="M8 21h8M12 18v3"/></svg>TV controls</button>
          <button onClick={() => setView('bookings')}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/></svg>
            Online bookings <b>{live.upcomingBookings.length}</b>
          </button>
        </div>
      </>}
      {view === 'tabs' && live && <>{live.activeSessions.length ? <div className={styles.card}>{live.activeSessions.map(s => <div className={styles.row} key={s.id}><div className={styles.grow}><b className={styles.player}>{s.playerName}</b><small>{live.consoles.find(c=>c.id===s.consoleId)?.name} · {s.billingType === 'POSTPAID' ? 'Pay at checkout' : 'Paid at start'} · {s.status}</small></div><button onClick={()=>{setSelected(s.id);setView('session');}}>Open</button></div>)}</div> : <p>No active sessions.</p>}</>}
      {view === 'bills' && live && <>{live.activeSessions.filter(s=>s.billingType==='POSTPAID').length ? <div className={styles.card}>{live.activeSessions.filter(s=>s.billingType==='POSTPAID').map(s=><div className={styles.row} key={s.id}><div className={styles.grow}><b className={styles.player}>{s.playerName}</b><small>{live.consoles.find(c=>c.id===s.consoleId)?.name} · Open tab</small></div><button onClick={()=>{setDiscount(0);setTender('');setSelected(s.id);setView('checkout');}}>Collect</button></div>)}</div> : <p>No open tabs to settle.</p>}<button className={styles.secondary} onClick={()=>setView('receipts')}>View today’s receipts</button></>}
      {view === 'start' && station && live && <><div className={styles.card}><div className={styles.row}><b>{station.name}</b><span>{price(rate)}/hr</span></div></div><label>Player name</label><input value={name} onChange={e => setName(e.target.value)} maxLength={40} placeholder="Walk-in" /><label>Phone · optional</label><input type="tel" value={phone} onChange={e=>setPhone(e.target.value)}/><label>Game</label><select value={game} onChange={e => setGame(e.target.value)}><option value="">Select game</option>{station.games.map(g => <option key={g}>{g}</option>)}</select><label>Payment timing</label><div className={styles.choices}><button className={payNow ? styles.active : ''} onClick={() => { setPayNow(true); if (!minutes) setMinutes(60); }}>Pay now</button><button className={!payNow ? styles.active : ''} onClick={() => { setPayNow(false); setMinutes(0); }}>Pay at checkout</button></div>{payNow && <><label>Duration</label><div className={styles.choices}>{[30,60,120,180,240].map(m => <button key={m} className={minutes === m ? styles.active : ''} onClick={() => setMinutes(m)}>{m < 60 ? m + ' min' : m / 60 + ' hr'}</button>)}</div></>}<label>Extra controllers</label><div className={styles.choices}>{[0,1,2,3].map(n => <button key={n} className={controllers === n ? styles.active : ''} onClick={() => setControllers(n)}>{n ? '+' + n : 'None'}</button>)}</div>{payNow && <><label>Method</label><div className={styles.choices}>{(['cash','card'] as const).map(m => <button key={m} className={method === m ? styles.active : ''} onClick={() => setMethod(m)}>{m}</button>)}</div></>}<p>{payNow ? price(amount) : 'Open session · final time billed at checkout'}</p><button className={styles.primary} disabled={busy||!available(station)} onClick={() => write(payNow ? { action:'CHECKOUT', mutationId:crypto.randomUUID(), cartItems:[{ type:'session', name:station.name + ' session', quantity:1 }], walkInPhone:phone,sessionData:[{ consoleId:station.id,gameTitle:game, playerName:name.trim() || 'Walk-in', durationSeconds:minutes*60, extraControllers:controllers }], walkInName:name.trim() || 'Walk-in', paymentMethod:method, totalAmount:amount } : { action:'START_POSTPAID', mutationId:crypto.randomUUID(), consoleId:station.id,gameTitle:game, guestName:name.trim() || 'Walk-in', extraControllers:controllers }, 'home')}>{busy ? 'Saving…' : payNow ? 'Record payment & set up' : 'Set up open session'}</button></>}
      {view==='session' && session && live && <>
        <div className={styles.hero}><div><small>{setup?'TIMER NOT STARTED':session.status==='PAUSED'?'PAUSED':post?'ELAPSED':'TIME LEFT'}</small><b>{stationName}</b></div><strong>{time(post?elapsed:remaining(session))}</strong></div>
        <div className={styles.caption}>
          <div>
            <h2>{session.playerName || 'Walk-in'}</h2>
            <small data-due={post}>{post?'Pay at checkout':'Paid at start'}</small>
            {session.gameTitle && <span>{session.gameTitle}</span>}
          </div>
          <button className={styles.addons} onClick={()=>{setBasket(Object.fromEntries(session.addons.map(x=>[x.id,x.quantity])));setVersion(session.tabVersion);setView('items')}}>＋ Add-ons</button></div>
        {bill}
        <div className={styles.choices}>
          <button disabled={busy} onClick={()=>write({action:session.status==='PAUSED'?'RESUME':'PAUSE',sessionId:session.id},'session')}>{setup?'Start timer':session.status==='PAUSED'?'Resume':'Pause'}</button>
          {!post&&<button onClick={()=>setView('extend')}>＋ 30 min</button>}
          <button onClick={()=>setView('move')}>Move</button>
        </div>
        <button disabled={setup} className={styles.primary} onClick={()=>{setDiscount(0);setTender('');setView('checkout')}}>End session →</button>
      </>}
      {view==='extend'&&session&&<>
        <p><b className={styles.player}>{session.playerName}</b> · {stationName} · 30 min</p>{payment}
        <button className={styles.primary} disabled={busy} onClick={()=>write({action:'EXTEND',sessionId:session.id,addedSeconds:1800,addedPrice:sessionRate/2,paymentMethod:method,mutationId:true},'session')}>Record {price(sessionRate/2)} & extend</button>
      </>}
      {view==='move'&&live&&session&&<>{live.consoles.filter(available).map(c=><button className={styles.secondary} disabled={busy} key={c.id} onClick={()=>write({action:'TRANSFER',sessionId:session.id,toConsoleId:c.id},'session')}>Move to {c.name} · {price(c.rate??live.baseRate)}/hr</button>)}{!live.consoles.some(available)&&<p>No available station.</p>}</>}
      {(view==='items'||view==='cafe')&&live&&<>
        <div className={styles.card}>{live.snacks.map(x=><div className={styles.row} key={x.id}>
          <div className={styles.grow}>{x.name}<small>{price(x.price)}</small></div>
          <button disabled={!basket[x.id]} onClick={()=>setBasket({...basket,[x.id]:basket[x.id]-1})}>−</button>{basket[x.id]||0}
          <button disabled={basket[x.id]>=99} onClick={()=>setBasket({...basket,[x.id]:(basket[x.id]||0)+1})}>＋</button>
        </div>)}</div>
        {view==='cafe'&&payment}
        <button disabled={busy||(view==='cafe'?!cart.length:!session||session.tabVersion!==version)} className={styles.primary} onClick={()=>view==='items'?write({action:'TAB_ITEMS',sessionId:session?.id,version,items:cart},'session'):write({action:'CHECKOUT',cartItems:cart,totalAmount:cartTotal,paymentMethod:method,mutationId:true},'receipts')}>{view==='items'?'Save add-ons':'Record sale'} · {price(cartTotal)}</button>
        {view==='items'&&session?.tabVersion!==version&&<p>Tab changed. Reopen add-ons.</p>}
      </>}
      {view==='checkout'&&session&&<>
        <p><b className={styles.player}>{session.playerName}</b> · {stationName}</p>{bill}
        {subtotal>0&&<><label>Discount</label><div className={styles.choices}>{[0,10,20].map(n=><button key={n} className={discount===n?styles.active:''} onClick={()=>setDiscount(n)}>{n}%</button>)}</div>{payment}
        {method==='cash'&&<><label>Cash received</label><input type="number" min={0} value={tender} placeholder="Exact cash" onChange={e=>setTender(e.target.value)}/>{tender&&<p>{Number(tender)<due?'Short by ':'Change '}{price(Math.abs(Number(tender)-due))}</p>}</>}</>}
        <button className={styles.primary} disabled={busy||!!(due&&method==='cash'&&tender&&Number(tender)<due)} onClick={()=>write({action:'TAB_SETTLE',mutationId:true,sessionId:session.id,version:session.tabVersion,discount,paymentMethod:method,quotedTotal:due},subtotal?'receipts':'home')}>{due?'Record '+price(due)+' & end':'End paid session'}</button>
      </>}
      {['session','checkout','move','extend'].includes(view)&&!session&&<p>This session has closed. Check receipts before collecting payment.</p>}
      {view === 'bookings' && live && <>{live.upcomingBookings.length ? <div className={styles.card}>{live.upcomingBookings.map(b => <div className={styles.row} key={b.id}><div className={styles.grow}><b className={styles.player}>{b.playerName}</b><small>{live.consoles.find(c=>c.id===b.consoleId)?.name} · {new Date(b.startTime).toLocaleTimeString([], {hour:'numeric',minute:'2-digit'})} · {price(b.checkInTotal)}</small></div><button disabled={busy} onClick={() => confirm('Check in '+b.playerName+' and record '+price(b.checkInTotal)+' by '+method+'?') && write({action:'BOOKING',bookingId:b.id,operation:'CHECK_IN',paymentMethod:method,quotedTotal:b.checkInTotal},'bookings')}>Check in</button></div>)}</div> : <p>No upcoming bookings.</p>}<div className={styles.choices}>{(['cash','card'] as const).map(m => <button key={m} className={method===m?styles.active:''} onClick={()=>setMethod(m)}>{m}</button>)}</div></>}
      {view === 'queue' && live && <>
        <p>Players start only after staff approval. Checkout the current player first.</p>
        {live.consoles.map(c => {
          const entries = queue.filter(q => q.requested === c.id);
          const active = live.activeSessions.find(s => s.consoleId === c.id);
          const booking = live.upcomingBookings.find(b => b.consoleId === c.id && b.status === 'CONFIRMED' && new Date(b.startTime).getTime() <= clock + 1800000 && new Date(b.endTime).getTime() > clock);
          return entries.length ? <div key={c.id}><label>{c.name}</label><div className={styles.card}>{entries.map((q, index) => {
            const estimate=index?index+' ahead':active?.status==='PAUSED'?'Paused':active?.billingType==='POSTPAID'?'Open session ahead':active?'Est. '+time(remaining(active)):'Ready for approval';
            return <div className={styles.row} key={q.id}><div className={styles.grow}><b>{index + 1}. {q.name}</b><small>Waited {time(Math.max(0,Math.floor((clock-new Date(q.createdAt).getTime())/1000)))} · {booking ? 'Booking ahead' : estimate}</small></div>{index === 0 && !active && !booking ? <button disabled={busy} onClick={() => confirm('Set up a pay-on-exit session for '+q.name+'?') && write({action:'WAITLIST_START',id:q.id,consoleId:c.id,mutationId:crypto.randomUUID()},'home')}>Approve</button> : null}<button disabled={busy} aria-label={'Remove '+q.name} onClick={() => confirm('Remove '+q.name+' from the queue?') && write({action:'WAITLIST_CANCEL',id:q.id},'queue')}>×</button></div>;
          })}</div></div> : null;
        })}
        <label>Player name</label><input value={queueName} onChange={e=>setQueueName(e.target.value)} maxLength={80} placeholder="Player waiting" />
        <label>Requested station</label><select value={queueStation} onChange={e=>setQueueStation(e.target.value)}><option value="">Choose station</option>{live.consoles.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</select>
        <button className={styles.primary} disabled={busy || !queueName.trim() || !queueStation} onClick={async()=>{await write({action:'WAITLIST_ADD',mutationId:true,name:queueName.trim(),consoleId:queueStation},'queue');}}>Add to queue</button>
      </>}
      {view==='receipts'&&<>{lastOrder&&<p>Saved · {lastOrder}</p>}{receipts.map(order=><article key={order.id} className={styles.card}><h2>Udhyana Games</h2><small>#{order.id} · {new Date(order.createdAt).toLocaleString()}</small><p>{order.customerName} · {order.paymentMethod}</p>{order.items.map((item,i)=><div key={i} className={styles.row}><span className={styles.grow}>{item.quantity} × {item.name}</span>{price(item.price*item.quantity)}</div>)}<b>Total · {price(order.totalAmount)}</b><button className={styles.secondary} onClick={e=>{document.querySelectorAll('article').forEach(a=>a.removeAttribute('data-print'));e.currentTarget.closest('article')?.setAttribute('data-print','');window.print()}}>Print receipt</button></article>)}{!receipts.length&&<p>No sales today.</p>}</>}
    </main>
    <nav aria-label="Staff navigation">
      {([
        ['home','Home','M3 10l9-7 9 7v10a1 1 0 0 1-1 1h-5v-8H9v8H4a1 1 0 0 1-1-1z'],
        ['tabs','Active tabs','M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l4 2'],
        ['queue','Queue','M13 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M2 20v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1m1-16a4 4 0 0 1 0 8m2 3a5 5 0 0 1 3 5'],
        ['bills','Checkout','M5 3l3 2 4-2 4 2 3-2v18l-3-2-4 2-4-2-3 2zM9 10h6m-6 4h4'],
      ] as const).map(([id,label,path])=>{
        const section = ['session','items','move','extend'].includes(view) ? 'tabs'
          : ['checkout','receipts'].includes(view) ? 'bills'
          : ['start','bookings','cafe'].includes(view) ? 'home' : view;
        return <button key={id} aria-current={section===id?'page':undefined} onClick={()=>setView(id)}>
          <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={path}/></svg>
          {label}
        </button>;
      })}
    </nav>
  </div>;
}

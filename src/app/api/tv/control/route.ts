import {NextRequest,NextResponse} from 'next/server';
import prisma from '@/lib/prisma';
import {hasTerminalSecret,isTerminalAuthorized} from '@/lib/terminalAuth';
import {connected,display,emptyState,exchange,expire,pending,type ScreenState,type Command} from '../../../../lib/tvSync';

export const dynamic='force-dynamic';
const key='receptionTvSync.v1';
const reply=(body:object,status=200)=>NextResponse.json(body,{status,headers:{'Cache-Control':'private, no-store'}});
const fail=(error:string,status=400)=>reply({success:false,error},status);
const parse=(row:{value:string}|null):ScreenState=>row?JSON.parse(row.value):emptyState();

export async function GET(req:NextRequest) {
  if(!await isTerminalAuthorized(req)) return fail('Sign in as staff.',401);
  const state=parse(await prisma.settings.findUnique({where:{key}}));
  expire(state,Date.now());
  return reply({...state,online:connected(state,Date.now()),success:true});
}

export async function POST(req:NextRequest) {
  if(!await isTerminalAuthorized(req)) return fail('Sign in as staff.',401);
  const desk=hasTerminalSecret(req);
  if(!desk && (!req.headers.get('origin') || URL.parse(req.headers.get('origin')!)?.host!==req.headers.get('host'))) return fail('Invalid origin.',403);
  const body=await req.json().catch(()=>null);
  if(!body || typeof body.action!=='string') return fail('Invalid request.');
  const sync=body.action==='sync';
  if(sync && !desk) return fail('Reception only.',403);
  if(sync && (!Array.isArray(body.configs)||body.configs.length>150||!Array.isArray(body.results))) return fail('Invalid snapshot.');
  const id=crypto.randomUUID();
  for(let attempt=0;attempt<4;attempt++) {
    const row=await prisma.settings.findUnique({where:{key}});
    if(!row) {
      if(!sync) return fail('Open the updated reception app.',409);
      await prisma.settings.upsert({where:{key},create:{key,value:JSON.stringify(emptyState())},update:{}});
      continue;
    }
    const s=parse(row);
    const now=Date.now();
    const previousSeen=s.seen;
    const previousConfigs=JSON.stringify(s.configs);
    expire(s,now);
    let jobs:Command[]=[];
    if(sync) {
      try {jobs=exchange(s,body.configs,body.results,now);} catch {return fail('Check the TV settings in reception.');}
      if(!jobs.length && !body.results.length && now-previousSeen<10000 && JSON.stringify(s.configs)===previousConfigs) return reply({success:true,jobs});
    } else {
      if(!connected(s,now)) return fail('Reception is offline. No command sent.',409);
      const {stationId,action}=body;
      if(typeof stationId!=='string'||!stationId) return fail('Choose a station.');
      const tv=s.configs.find(t=>t.stationId===stationId);
      if((tv?.ip||'')!==body.expectedIp) return fail('TV settings changed. Refresh and retry.',409);
      if(s.commands.some(c=>c.stationId===stationId&&pending(c))) return fail('A command is already in progress.',409);
      const cmd:Command={id,stationId,action,expectedIp:tv?.ip||'',state:'queued',expires:now+15000};
      if(action==='configure') {
        const station=await prisma.console.findUnique({where:{id:stationId},select:{hardwareTitle:true}});
        if(!station) return fail('Unknown station.');
        if(tv?.tvBrand==='SONY'||body.config?.tvBrand!=='LG') return fail('Configure Sony keys at reception.');
        try {cmd.config=display({...body.config,stationId,stationName:station.hardwareTitle});} catch {return fail('Check the private IP, MAC and HDMI input.');}
      } else {
        if(!tv) return fail('Configure the TV first.');
        const allowed=['test','switchHdmi','wake','turnOff','remove'];
        if(tv.tvBrand==='LG') allowed.push('screenOn','screenOff','warning5Min','gallery','showPhoto','toast');
        if(!allowed.includes(action)) return fail('Unsupported control.');
        if(action==='toast') {
          if(typeof body.message!=='string'||!body.message.trim())return fail('Enter a message.');
          cmd.message=body.message.trim().slice(0,150);
        }
      }
      s.commands=s.commands.filter(c=>c.stationId!==stationId).concat(cmd);
    }
    // Only one concurrent poll can claim each job. Expired jobs never replay.
    const changed=await prisma.settings.updateMany({where:{key,value:row.value},data:{value:JSON.stringify(s)}});
    if(changed.count) return reply(sync?{success:true,jobs}:{success:true,id},sync?200:202);
  }
  return fail('Station changed. Retry.',409);
}

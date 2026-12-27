import {beforeEach,expect,it,vi} from 'vitest';
import {NextRequest} from 'next/server';
import {emptyState,exchange,type ScreenState} from '../src/lib/tvSync';
import {GET,POST} from '../src/app/api/tv/control/route';

const db=vi.hoisted(()=>({settings:{findUnique:vi.fn(),updateMany:vi.fn(),upsert:vi.fn()},console:{findUnique:vi.fn()}}));
vi.mock('@/lib/prisma',()=>({default:db}));
vi.mock('@/lib/terminalAuth',()=>({
  hasTerminalSecret:(req:NextRequest)=>req.headers.get('role')==='desk',
  isTerminalAuthorized:(req:NextRequest)=>['desk','staff'].includes(req.headers.get('role')||'')
}));
const tv={stationId:'st1',stationName:'Station 1',ip:'192.168.1.28',mac:'',tvBrand:'LG',hdmiInput:'HDMI_1',enabled:true} as const;
const req=(body:object,role='staff')=>new NextRequest('https://example.com/api/tv/control',{
 method:'POST',headers:{role,host:'example.com',origin:'https://example.com'},body:JSON.stringify(body)
});
let state:ScreenState;
beforeEach(()=>{
 state=emptyState();
 db.settings.findUnique.mockImplementation(()=>({value:JSON.stringify(state)}));
 db.settings.updateMany.mockImplementation(({where,data})=>{
   if(where.value!==JSON.stringify(state))return {count:0};
   state=JSON.parse(data.value);
   return {count:1};
 });
 db.console.findUnique.mockResolvedValue({hardwareTitle:'Station 1'});
});
const poll=(results:object[]=[])=>POST(req({action:'sync',configs:[{...tv,psk:'local-only',protectedKey:'local-only'}],results},'desk'));
const send=()=>POST(req({action:'switchHdmi',stationId:'st1',expectedIp:tv.ip}));
it('requires staff access and restricts device snapshots to the reception terminal',async()=>{
 expect((await GET(req({},'guest'))).status).toBe(401);
 expect((await POST(req({action:'sync',configs:[],results:[]}))).status).toBe(403);
 expect((await send()).status).toBe(409);
 await poll();
 expect(JSON.stringify(state)).not.toContain('local-only');
});
it('claims a control once across competing polls and reports its outcome',async()=>{
 await poll();
 const command=await (await send()).json();
 expect((await send()).status).toBe(409);
 const replies=await Promise.all([poll(),poll()].map(async r=>(await (await r).json()).jobs));
 expect(replies.flat()).toHaveLength(1);
 await poll([{id:command.id,success:true,message:'TV connected'}]);
 const snapshot=await (await GET(req({}))).json();
 expect(snapshot.commands[0].state).toBe('done');
 expect(snapshot.online).toBe(true);
});
it('discards stale commands and rejects changed TV mappings',async()=>{
 await poll();
 await send();
 const jobs=exchange(state,[tv],[],Date.now()+30000);
 expect(jobs).toHaveLength(0);
 expect(state.commands[0].state).toBe('failed');
 expect((await POST(req({action:'wake',stationId:'st1',expectedIp:'192.168.1.4'}))).status).toBe(409);
});
it('keeps credentials out of configuration changes',async()=>{
 await poll();
 const response=await POST(req({action:'configure',stationId:'st1',expectedIp:tv.ip,config:{...tv,psk:'local-only',hdmiInput:'HDMI_2'}}));
 expect(response.status).toBe(202);
 expect(JSON.stringify(state)).not.toContain('local-only');
 expect(state.commands[0].config?.hdmiInput).toBe('HDMI_2');
});

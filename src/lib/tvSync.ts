export type Display = {
  stationId: string; stationName: string; ip: string; mac: string;
  tvBrand: 'LG' | 'SONY'; hdmiInput: string; enabled: boolean;
};
export type Command = {
  id: string; stationId: string; action: string; message?: string; config?: Display;
  expectedIp: string; state: 'queued' | 'sending' | 'done' | 'failed';
  expires: number; result?: string;
};
export type ScreenState = { seen: number; configs: Display[]; commands: Command[] };
export const emptyState = (): ScreenState => ({seen:0,configs:[],commands:[]});
export const connected = (s: ScreenState, now: number) => !!s.seen && now-s.seen < 24000;
export const pending = (cmd: Command) => cmd.state === 'queued' || cmd.state === 'sending';
export function expire(s:ScreenState, now:number) {
  for (const cmd of s.commands) {
    if (pending(cmd) && cmd.expires <= now) {
      cmd.result = cmd.state === 'queued' ? 'Expired before delivery' : 'No confirmation. Check the TV.';
      cmd.state = 'failed';
    }
  }
}
export function display(raw: Display): Display {
  const {stationId, stationName, tvBrand, hdmiInput, ip, mac, enabled} = raw;
  if (typeof stationId !== 'string' || !stationId || stationId.length > 100 ||
      !['LG','SONY'].includes(tvBrand) || !/^HDMI_[1-4]$/.test(hdmiInput) ||
      typeof ip !== 'string' || !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip) ||
      ip.split('.').length !== 4 || ip.split('.').some(n=>!/^\d{1,3}$/.test(n)||+n>255) ||
      (mac && !/^([\da-f]{2}:){5}[\da-f]{2}$/i.test(mac))) throw Error('Invalid TV settings');
  return {stationId,stationName:String(stationName || stationId).slice(0,120),tvBrand,hdmiInput,ip,mac:mac||'',enabled:!!enabled};
}

export function exchange(s:ScreenState, configs:Display[], results:{id:string;success:boolean;message:string}[], now:number) {
  expire(s,now);
  s.seen=now;
  s.configs=configs.map(display);
  for(const cmd of s.commands) {
    const result=results.find(r=>r.id===cmd.id);
    if(result && cmd.state==='sending') {
      cmd.state=result.success?'done':'failed';
      cmd.result=String(result.message).slice(0,180);
    }
  }
  const jobs=s.commands.filter(c=>c.state==='queued');
  for(const cmd of jobs) {cmd.state='sending';cmd.expires=now+55000;}
  return jobs;
}

import { expect, it, vi } from 'vitest';
import { configure, sonyControl } from '../electron/tv-network';
const stations = [{id:'a',name:'Station 1'},{id:'b',name:'Station 2'}];
const lg = {stationId:'a',ip:'192.168.1.40',hdmiInput:'HDMI_2',tvBrand:'LG',enabled:true};
const encode = () => 'protected';
it('adds and edits a station while rejecting duplicate mappings and invalid addresses', () => {
  const tv = configure(lg,[],stations,encode);
  expect(tv).toMatchObject({stationName:'Station 1',enabled:true,mac:''});
  expect(configure({...lg,editing:true,enabled:false},[tv],stations,encode).enabled).toBe(false);
  for (const ip of ['127.0.0.1','192.168.1.999','8.8.8.8','10.0.0.1/path']) {
    expect(()=>configure({...lg,ip},[],stations,encode)).toThrow();
  }
  expect(()=>configure({...lg,stationId:'b'},[tv],stations,encode)).toThrow();
  expect(()=>configure(lg,[tv],stations,encode)).toThrow();
});
it('protects the Sony key and selects the configured input',async()=>{
  const tv=configure({...lg,tvBrand:'SONY',psk:'test'},[],stations,encode);
  expect(tv).toMatchObject({protectedKey:'protected',enabled:false});
  expect(tv).not.toHaveProperty('psk');
  const request=vi.fn().mockResolvedValue(Response.json({result:[]}));
  vi.stubGlobal('fetch',request);
  try {
    await sonyControl(tv,'switchHdmi','test');
    expect(JSON.parse(request.mock.calls[0][1].body).params[0].uri).toBe('extInput:hdmi?port=2');
  } finally { vi.unstubAllGlobals(); }
});

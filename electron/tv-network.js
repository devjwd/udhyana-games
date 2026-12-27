const { isIPv4 } = require('node:net');

function localAddress(ip) {
  if (!isIPv4(ip)) return false;
  const [a,b] = ip.split('.').map(Number);
  return a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31);
}

function configure(input, configs, stations, encrypt) {
  const {stationId, tvBrand, hdmiInput} = input;
  const station = stations.find(s => s.id === stationId);
  if (!station) throw Error('Choose a station from the reception catalog.');
  const ip = String(input.ip || '').trim();
  const mac = String(input.mac || '').trim().replaceAll('-', ':').toUpperCase();
  if (!localAddress(ip)) throw Error('Enter a private IPv4 address such as 192.168.1.30.');
  if (mac && !/^([A-F0-9]{2}:){5}[A-F0-9]{2}$/.test(mac)) throw Error('Check the Wi-Fi MAC address.');
  if (!['LG','SONY'].includes(tvBrand) || !/^HDMI_[1-4]$/.test(hdmiInput)) throw Error('Select a brand and HDMI input.');
  const old = configs.find(t => t.stationId === stationId);
  if (old && !input.editing) throw Error('This station already has a TV. Choose Configure to edit it.');
  if (configs.some(t => t.stationId !== stationId && t.ip === ip)) throw Error('This TV address is already assigned.');
  const tv = { stationId, stationName: station.name || station.hardwareTitle || stationId, tvBrand, ip, mac, hdmiInput, enabled: tvBrand === 'LG' && !!input.enabled };
  if (tvBrand === 'SONY') {
    if (input.psk) tv.protectedKey = encrypt(input.psk);
    else if (old?.ip === ip && old.protectedKey) tv.protectedKey = old.protectedKey;
    else if (old?.ip === ip && old.psk) tv.protectedKey = encrypt(old.psk);
    else throw Error('Enter the pre-shared key configured on your Sony TV.');
  }
  return tv;
}

async function sonyControl(tv, action, key) {
  const commands = {
    test: ['system','getPowerStatus',[]],
    wake: ['system','setPowerStatus',[{status:true}]],
    turnOff: ['system','setPowerStatus',[{status:false}]],
    switchHdmi: ['avContent','setPlayContent',[{uri:'extInput:hdmi?port='+tv.hdmiInput.slice(-1)}]],
  };
  if (!Object.hasOwn(commands, action) || !localAddress(tv.ip)) throw Error('Invalid Sony TV or action.');
  const [endpoint, method, params] = commands[action];
  const response = await fetch('http://'+tv.ip+'/sony/'+endpoint, {
    method:'POST', redirect:'error', signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json','X-Auth-PSK':key},
    body:JSON.stringify({id:1,version:'1.0',method,params}),
  });
  if (!response.ok) throw Error('Sony TV returned HTTP '+response.status+'. Check IP control and the pre-shared key.');
  const data = await response.json();
  if (!Array.isArray(data.result)) throw Error('Sony TV rejected the command. Check IP control settings.');
  return {success:true,message:action==='test'?'Sony TV connected.':'Sony TV accepted the command.'};
}
module.exports = { configure, localAddress, sonyControl };

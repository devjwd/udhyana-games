import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import assert from 'node:assert/strict';

const port = '34781';
const base = 'http://127.0.0.1:' + port;
const server = spawn(process.execPath, [
  'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', port,
], { stdio: ['ignore', 'pipe', 'inherit'] });

try {
  let output = '';
  server.stdout.on('data', chunk => { output += chunk; });
  for (let i = 0; i < 300 && !/ready in/i.test(output); i++) {
    assert.equal(server.exitCode, null, output);
    await delay(100);
  }
  assert.match(output, /ready in/i);
  for (const path of ['/', '/book', '/shop', '/consoles', '/events', '/staff', '/staff-mobile', '/reception', '/station/test', '/admin', '/api/terminal']) {
    const response = await fetch(base + path, { redirect: 'manual', signal: AbortSignal.timeout(15000) });
    const expected = path === '/admin' ? 307 : path === '/api/terminal' ? 401 : 200;
    assert.equal(response.status, expected, path);
    if (expected === 200) assert.match(await response.text(), /<body[ >]/i, path);
    if (expected === 307) assert.equal(new URL(response.headers.get('location'), base).pathname, '/');
    console.log(response.status, path);
  }
} finally {
  if (server.exitCode === null && !server.signalCode) {
    const closed = once(server, 'exit');
    server.kill();
    await closed;
  }
}

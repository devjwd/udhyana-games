import assert from 'node:assert/strict';

const origin = 'https://udhyana.com';
async function probe(path, status, type) {
  const response = await fetch(origin + path, {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
    cache: 'no-store',
  });
  assert.equal(response.status, status, path + ' returned HTTP ' + response.status);
  assert.ok(response.headers.get('content-type')?.includes(type), path + ' returned an unexpected content type');
  return response;
}

try {
  const page = await probe('/staff-mobile', 200, 'text/html');
  assert.match(await page.text(), /staff-mobile/);
  const providers = await (await probe('/api/auth/providers', 200, 'application/json')).json();
  assert.equal(providers.credentials?.callbackUrl, origin + '/api/auth/callback/credentials');
  const denied = await probe('/api/terminal?action=catalog-and-live', 401, 'application/json');
  assert.equal((await denied.json()).success, false);
  console.log('Public routing and anonymous access checks passed. Verify domain ownership and test authenticated sync separately.');
} catch (error) {
  console.error('Keep sync disabled.', error.cause?.code || error.message);
  process.exitCode = 1;
}

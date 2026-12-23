process.env.DB_FILE = ':memory:';
const test = require('node:test');
const assert = require('node:assert');
const { server } = require('./server');

test('create, redirect, track and delete', async () => {
  await new Promise((ok) => server.listen(0, ok));
  const base = `http://localhost:${server.address().port}`;
  const post = (body) => fetch(`${base}/api/links`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });

  assert.strictEqual((await post({ url: 'javascript:alert(1)' })).status, 400);
  assert.strictEqual((await post({ url: 'https://example.com', code: 'demo' })).status, 201);
  assert.strictEqual((await post({ url: 'https://example.com', code: 'demo' })).status, 409);

  const hop = await fetch(`${base}/demo`, { redirect: 'manual', headers: { Referer: 'https://google.com/' } });
  assert.strictEqual(hop.status, 302);
  assert.strictEqual(hop.headers.get('location'), 'https://example.com/');
  await new Promise((ok) => setTimeout(ok, 50));

  const stats = await (await fetch(`${base}/api/links/demo/stats`)).json();
  assert.strictEqual(stats.total, 1);
  assert.strictEqual(stats.referrers[0].referrer, 'https://google.com/');

  assert.strictEqual((await fetch(`${base}/api/links/demo`, { method: 'DELETE' })).status, 204);
  assert.strictEqual((await fetch(`${base}/demo`)).status, 404);
  server.close();
});

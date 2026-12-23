const { test } = require('node:test');
const assert = require('node:assert');
const { createApp, createDb } = require('./server');

test('create, redirect, track and delete a link', async (t) => {
  const server = createApp(createDb(':memory:')).listen(0, '127.0.0.1');
  t.after(() => server.close());
  await new Promise((ok) => server.once('listening', ok));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (body) => fetch(`${base}/api/links`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

  assert.equal((await post({ url: 'javascript:alert(1)' })).status, 400);
  assert.equal((await post({ url: 'https://example.com', alias: 'demo' })).status, 201);
  assert.equal((await post({ url: 'https://example.com', alias: 'demo' })).status, 409);

  const hit = await fetch(`${base}/demo`, { redirect: 'manual', headers: { Referer: 'https://github.com/x' } });
  assert.equal(hit.status, 302);
  assert.equal(hit.headers.get('location'), 'https://example.com/');

  const stats = await (await fetch(`${base}/api/links/demo/stats`)).json();
  assert.equal(stats.total, 1);
  assert.equal(stats.referrers[0].referrer, 'github.com');

  assert.equal((await fetch(`${base}/api/links/demo`, { method: 'DELETE' })).status, 204);
  assert.equal((await fetch(`${base}/demo`)).status, 404);
});

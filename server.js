const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');

const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || '127.0.0.1';
const db = new DatabaseSync(process.env.DB_FILE || path.join(__dirname, 'data.db'));
db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS links (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    url TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS clicks (
    id INTEGER PRIMARY KEY,
    link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE,
    clicked_at TEXT NOT NULL,
    referrer TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_clicks_link_time ON clicks(link_id, clicked_at);
  CREATE INDEX IF NOT EXISTS idx_clicks_link_ref ON clicks(link_id, referrer);
`);

const q = {
  find: db.prepare('SELECT id, code, url FROM links WHERE code = ?'),
  add: db.prepare('INSERT INTO links (code, url, created_at) VALUES (?, ?, ?)'),
  del: db.prepare('DELETE FROM links WHERE code = ?'),
  list: db.prepare(`SELECT code, url, created_at,
    (SELECT COUNT(*) FROM clicks WHERE link_id = links.id) AS clicks
    FROM links ORDER BY id DESC LIMIT 100`),
  click: db.prepare('INSERT INTO clicks (link_id, clicked_at, referrer) VALUES (?, ?, ?)'),
  total: db.prepare('SELECT COUNT(*) AS n FROM clicks WHERE link_id = ?'),
  daily: db.prepare(`SELECT substr(clicked_at, 1, 10) AS day, COUNT(*) AS clicks
    FROM clicks WHERE link_id = ? GROUP BY day ORDER BY day DESC LIMIT 30`),
  refs: db.prepare(`SELECT referrer, COUNT(*) AS clicks FROM clicks
    WHERE link_id = ? GROUP BY referrer ORDER BY clicks DESC LIMIT 10`),
  recent: db.prepare(`SELECT clicked_at, referrer FROM clicks
    WHERE link_id = ? ORDER BY clicked_at DESC LIMIT 20`),
};

const RESERVED = new Set(['api', 'favicon.ico']);

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(body === undefined ? '' : JSON.stringify(body));
}

async function readJson(req) {
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 10000) throw new Error('too large');
  }
  return JSON.parse(raw);
}

async function createLink(req, res) {
  // Requiring JSON stops other websites from submitting plain forms to this API
  if (!(req.headers['content-type'] || '').startsWith('application/json')) {
    return send(res, 415, { error: 'Send application/json' });
  }
  let body, target;
  try {
    body = await readJson(req);
    target = new URL(body.url);
  } catch {
    return send(res, 400, { error: 'Send JSON with a valid url' });
  }
  if (!['http:', 'https:'].includes(target.protocol)) {
    return send(res, 400, { error: 'Only http and https links are allowed' });
  }
  const custom = body.code;
  if (custom && (!/^[A-Za-z0-9_-]{3,32}$/.test(custom) || RESERVED.has(custom))) {
    return send(res, 400, { error: 'Custom code must be 3-32 letters, numbers, - or _' });
  }
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = custom || crypto.randomBytes(5).toString('base64url').slice(0, 7);
    try {
      q.add.run(code, target.href, new Date().toISOString());
      return send(res, 201, { code, url: target.href });
    } catch (err) {
      if (!String(err.message).includes('UNIQUE')) throw err;
      if (custom) return send(res, 409, { error: 'That code is already taken' });
    }
  }
  send(res, 503, { error: 'Could not generate a code, try again' });
}

async function handle(req, res) {
  const { pathname } = new URL(req.url, 'http://localhost');
  const get = req.method === 'GET';

  if (get && pathname === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(__dirname, 'public', 'index.html')));
  }
  if (pathname === '/api/links') {
    if (get) return send(res, 200, q.list.all());
    if (req.method === 'POST') return createLink(req, res);
  }
  let m = pathname.match(/^\/api\/links\/([A-Za-z0-9_-]+)(\/stats)?$/);
  if (m) {
    const link = q.find.get(m[1]);
    if (!link) return send(res, 404, { error: 'Not found' });
    if (get && m[2]) {
      return send(res, 200, {
        code: link.code, url: link.url, total: q.total.get(link.id).n,
        daily: q.daily.all(link.id), referrers: q.refs.all(link.id), recent: q.recent.all(link.id),
      });
    }
    if (req.method === 'DELETE' && !m[2]) {
      q.del.run(link.code);
      res.writeHead(204);
      return res.end();
    }
  }
  m = pathname.match(/^\/([A-Za-z0-9_-]{3,32})$/);
  if (get && m) {
    const link = q.find.get(m[1]);
    if (link) {
      // 302 (not 301) so browsers keep asking the server and clicks are counted
      res.writeHead(302, { Location: link.url, 'Cache-Control': 'no-store' });
      res.end();
      const referrer = (req.headers.referer || 'Direct').slice(0, 500);
      const at = new Date().toISOString();
      return setImmediate(() => {
        try { q.click.run(link.id, at, referrer); } catch (err) { console.error(err.message); }
      });
    }
  }
  send(res, 404, { error: 'Not found' });
}

const server = http.createServer((req, res) => {
  handle(req, res).catch((err) => {
    console.error(err);
    if (!res.headersSent) send(res, 500, { error: 'Server error' });
  });
});

if (require.main === module) {
  server.listen(PORT, HOST, () => console.log(`Running at http://localhost:${PORT}`));
}
module.exports = { server };

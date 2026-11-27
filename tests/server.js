// Runs the real Code.gs (via the stand-in services) behind a local HTTP port for browser tests.
const http = require('http'), { createEnv } = require('./gas-fake');
const env = createEnv();
Object.assign(env.props, { CLIENT_ID: 'test123.apps.googleusercontent.com', CLIENT_SECRET: 'gsecret', OWNER_EMAIL: 'shan@example.com', APP_URL: 'http://localhost:8000/', WEB_APP_URL: 'https://script.google.com/macros/s/FAKE/exec', SQ_APP_ID: 'sq0idp-x', SQ_APP_SECRET: 'sqsecret' });
env.ctx.setup();
const send = (res, code, type, body) => { res.writeHead(code, { 'Content-Type': type, 'Access-Control-Allow-Origin': '*' }); res.end(body); };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x');
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    try {
      if (u.pathname === '/__admin') {
        const q = JSON.parse(body || '{}');
        if (q.gcalEvents) env.ext.gcalEvents = q.gcalEvents;
        if (q.squareBookings) env.ext.squareBookings = q.squareBookings;
        if (q.revokeAll) env.ctx.signEveryoneOut();
        return send(res, 200, 'application/json', JSON.stringify({ sheets: Object.fromEntries(Object.entries(env.ss.sheets).map(([k, v]) => [k, v.data])), props: Object.keys(env.props) }));
      }
      if (req.method === 'GET') { const p = Object.fromEntries(u.searchParams); const out = env.get(p); return send(res, 200, out.html ? 'text/html' : 'application/json', out.html || out.text); }
      if ((req.headers['content-type'] || '').includes('application/x-www-form-urlencoded')) { const p = Object.fromEntries(new URLSearchParams(body)); const out = env.postForm(p); return send(res, 200, 'text/html', out.html); }
      const out = env.ctx.doPost({ postData: { contents: body }, parameter: {} });
      send(res, 200, 'application/json', out.text);
    } catch (e) { send(res, 500, 'text/plain', String(e && e.stack || e)); }
  });
}).listen(8787, () => console.log('fake backend on 8787'));

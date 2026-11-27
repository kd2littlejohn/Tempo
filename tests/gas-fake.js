// A small in-memory stand-in for the Google Apps Script services Tempo's backend uses,
// so the real apps-script/Code.gs can be run and tested with Node.
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');

const b64u = s => Buffer.from(s).toString('base64url');
// Test ID tokens: header.payload.sig, where sig must be "valid".
function makeToken(claims) { return b64u('{"alg":"RS256"}') + '.' + b64u(JSON.stringify(claims)) + '.' + (claims._bad ? 'forged' : 'valid'); }

function createEnv(opts) {
  opts = opts || {};
  const props = {}, cache = {}, sheets = {}, files = {}, folders = {}, triggers = [];
  let nextId = 1; const id = p => p + (nextId++);
  const fetchLog = [];
  // ---- Sheets
  function makeSheet(name) {
    const data = [];
    const sh = {
      name, data,
      getLastRow: () => data.length,
      getRange: (r, c, nr, nc) => ({
        getValues: () => { const out = []; for (let i = 0; i < (nr || 1); i++) { const row = data[r - 1 + i] || []; const o = []; for (let j = 0; j < (nc || 1); j++) o.push(row[c - 1 + j] === undefined ? '' : row[c - 1 + j]); out.push(o); } return out; },
        setValues: v => { v.forEach((row, i) => { const ri = r - 1 + i; data[ri] = data[ri] || []; row.forEach((x, j) => { if (typeof x === 'string' && x.length > 50000) throw new Error('Your input contains more than the maximum of 50000 characters in a single cell.'); data[ri][c - 1 + j] = x; }); }); }
      }),
      appendRow: row => { row.forEach(x => { if (typeof x === 'string' && x.length > 50000) throw new Error('cell too big'); }); data.push(row.slice()); },
      deleteRow: r => { data.splice(r - 1, 1); },
      deleteRows: (r, n) => { data.splice(r - 1, n); },
      setFrozenRows: () => {}
    };
    return sh;
  }
  const ss = { id: 'SS1', sheets: { Sheet1: makeSheet('Sheet1') },
    getId: () => 'SS1', getUrl: () => 'https://docs.google.com/spreadsheets/d/SS1',
    getSheetByName: n => ss.sheets[n] || null, insertSheet: n => (ss.sheets[n] = makeSheet(n)),
    getSheets: () => Object.values(ss.sheets), deleteSheet: s => { delete ss.sheets[s.name]; } };
  // ---- Drive
  function makeFolder(name, parent) {
    const f = { id: id('F'), name, parent, kids: [], files: [] };
    const api = { getId: () => f.id, getUrl: () => 'drive://' + f.id, getName: () => f.name,
      createFolder: n => { const k = makeFolder(n, f.id); f.kids.push(k); return k; },
      getFoldersByName: n => iter(f.kids.filter(k => k.getName() === n)),
      createFile: (n, content, mime) => { const fid = id('D'); files[fid] = { id: fid, name: n, content: String(content), mime, trashed: false, parent: f.id }; f.files.push(fid); return fileApi(fid); },
      getFilesByName: n => iter(f.files.map(fileApi).filter(x => !files[x.getId()].trashed && x.getName() === n)),
      getFiles: () => iter(f.files.map(fileApi).filter(x => !files[x.getId()].trashed)) };
    folders[f.id] = api; return api;
  }
  const iter = a => { let i = 0; return { hasNext: () => i < a.length, next: () => a[i++] }; };
  function fileApi(fid) { const f = files[fid]; if (!f) throw new Error('No item with the given ID could be found.'); return { getId: () => fid, getName: () => f.name, setContent: c => { f.content = String(c); }, setTrashed: v => { f.trashed = !!v; }, getBlob: () => ({ getDataAsString: () => f.content }), moveTo: () => {} }; }
  // ---- URL fetch (Google + Square stand-ins)
  const ext = { gcalTokens: {}, gcalEvents: [], squareBookings: [], refreshValid: true };
  function resp(code, obj) { return { getResponseCode: () => code, getContentText: () => typeof obj === 'string' ? obj : JSON.stringify(obj) }; }
  function UrlFetchFetch(url, o) {
    o = o || {}; fetchLog.push({ url, o });
    if (url.startsWith('https://oauth2.googleapis.com/tokeninfo?id_token=')) {
      const tok = decodeURIComponent(url.split('=')[1]).split('.');
      if (tok.length !== 3 || tok[2] !== 'valid') return resp(400, { error: 'invalid_token' });
      const c = JSON.parse(Buffer.from(tok[1], 'base64url').toString());
      if (c.exp * 1000 < Date.now()) return resp(400, { error: 'invalid_token' }); // Google rejects expired tokens too
      return resp(200, Object.fromEntries(Object.entries(c).map(([k, v]) => [k, String(v)])));
    }
    if (url === 'https://oauth2.googleapis.com/token') {
      const p = o.payload;
      if (p.grant_type === 'authorization_code') return p.code === 'good-gcode' ? resp(200, { access_token: 'AT1', refresh_token: 'RT1', expires_in: 3599, scope: 'https://www.googleapis.com/auth/calendar.events.readonly' }) : resp(400, { error: 'invalid_grant' });
      if (p.grant_type === 'refresh_token') return ext.refreshValid && p.refresh_token === 'RT1' ? resp(200, { access_token: 'AT2', expires_in: 3599 }) : resp(400, { error: 'invalid_grant' });
    }
    if (url === 'https://oauth2.googleapis.com/revoke') return resp(200, {});
    if (url.startsWith('https://www.googleapis.com/calendar/v3/calendars/primary/events')) {
      const auth = (o.headers || {}).Authorization; if (auth !== 'Bearer AT1' && auth !== 'Bearer AT2') return resp(401, {});
      return resp(200, { items: ext.gcalEvents });
    }
    if (url === 'https://connect.squareup.com/oauth2/token') {
      const b = JSON.parse(o.payload); if (b.client_secret !== 'sqsecret') return resp(401, {});
      if (b.grant_type === 'authorization_code' && b.code === 'good-scode') return resp(200, { access_token: 'SQAT', refresh_token: 'SQRT', expires_at: new Date(Date.now() + 30 * 864e5).toISOString() });
      if (b.grant_type === 'refresh_token') return resp(200, { access_token: 'SQAT2', refresh_token: 'SQRT', expires_at: new Date(Date.now() + 30 * 864e5).toISOString() });
      return resp(400, {});
    }
    if (url.startsWith('https://connect.squareup.com/v2/bookings')) {
      const auth = (o.headers || {}).Authorization; if (!/^Bearer SQAT2?$/.test(auth)) return resp(401, {});
      return resp(200, { bookings: ext.squareBookings });
    }
    throw new Error('Unexpected fetch ' + url);
  }
  // ---- context
  const ctx = {
    console: { log: () => {}, error: opts.quiet === false ? console.error : () => {} },
    JSON, Math, Date, Number, String, Object, Array, RegExp, Error, encodeURIComponent, decodeURIComponent, isNaN,
    PropertiesService: { getScriptProperties: () => ({ getProperty: k => (k in props ? props[k] : null), setProperty: (k, v) => { props[k] = String(v); }, deleteProperty: k => { delete props[k]; } }) },
    CacheService: { getScriptCache: () => ({ get: k => { const v = cache[k]; return v && v.exp > Date.now() ? v.v : null; }, put: (k, v, s) => { cache[k] = { v: String(v), exp: Date.now() + (s || 600) * 1000 }; }, remove: k => { delete cache[k]; } }) },
    LockService: { getScriptLock: () => ({ tryLock: () => true, waitLock: () => {}, releaseLock: () => {} }) },
    Utilities: { getUuid: () => crypto.randomUUID(), DigestAlgorithm: { SHA_256: 'sha256' }, Charset: { UTF_8: 'utf8' },
      computeDigest: (alg, s) => Array.from(crypto.createHash('sha256').update(String(s), 'utf8').digest()).map(b => b > 127 ? b - 256 : b),
      formatDate: d => d.toISOString().slice(0, 10) },
    UrlFetchApp: { fetch: UrlFetchFetch },
    ContentService: { MimeType: { JSON: 'json' }, createTextOutput: s => ({ text: s, setMimeType() { return this; } }) },
    HtmlService: { createHtmlOutput: h => ({ html: h, setTitle() { return this; }, addMetaTag() { return this; } }) },
    SpreadsheetApp: { create: () => ss, openById: i => { if (i !== 'SS1') throw new Error('bad sheet'); return ss; } },
    DriveApp: { createFolder: n => makeFolder(n, null), getFolderById: i => { if (!folders[i]) throw new Error('nf'); return folders[i]; }, getFileById: i => fileApi(i) },
    ScriptApp: { getProjectTriggers: () => triggers, newTrigger: h => ({ timeBased: () => ({ everyDays: () => ({ atHour: () => ({ create: () => { triggers.push({ getHandlerFunction: () => h }); } }) }) }) }), getService: () => ({ getUrl: () => 'https://script.google.com/macros/s/TEST/exec' }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, '..', 'apps-script', 'Code.gs'), 'utf8'), ctx, { filename: 'Code.gs' });
  const post = body => JSON.parse(ctx.doPost({ postData: { contents: JSON.stringify(body) }, parameter: {} }).text);
  const postForm = params => ctx.doPost({ postData: { contents: '' }, parameter: params });
  const get = params => ctx.doGet({ parameter: params });
  return { ctx, props, cache, ss, files, fetchLog, ext, post, postForm, get, triggers };
}
module.exports = { createEnv, makeToken };

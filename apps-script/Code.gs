/**
 * Tempo 2 — Google Apps Script backend.
 *
 * One standalone Apps Script project, owned by Tempo's owner. Deployed as a web app that
 * runs as the owner and that anyone can reach; every request is then checked here:
 *   - Sign-in: a Google ID token is verified with Google, then the email must be on Tempo's list.
 *   - Each device gets its own random session. Only a SHA-256 hash of it is stored.
 *   - Every document is stored under the signed-in person's Google account ID, taken from the
 *     session on the server, never from the request. Nobody can read or write anyone else's rows.
 *   - The cycle log is refused by the server, so it can never be stored here.
 * Setup: see SETUP-GOOGLE.md. Run setup() once from the editor after setting Script Properties.
 */

var APP_VERSION = '2.0.0';
var KEY_RE = /^(settings|plan|hard75|photo|day-\d{4}-\d{2}-\d{2}|meals-\d{4}-\d{2}-\d{2})$/;   // no "cycle", ever
var MAX_DOC = 45000;            // Google Sheets allows 50,000 characters per cell
var MAX_BODY = 400000;
var SESSION_DAYS = 180;
var SHEETS = {
  Users: ['email', 'sub', 'name', 'role', 'added', 'joined'],
  Sessions: ['sid', 'sub', 'hash', 'label', 'created', 'last', 'expires'],
  Docs: ['sub', 'key', 'rev', 't', 'seq', 'deleted', 'data', 'updated'],
  Conflicts: ['sub', 'key', 'rev', 't', 'data', 'saved']
};

// ---------------------------------------------------------------- entry points
function doPost(e) {
  try {
    if (e && e.parameter && e.parameter.credential) return redirectSignIn_(e.parameter.credential);
    var raw = e && e.postData && e.postData.contents || '';
    if (raw.length > MAX_BODY) throw err_('too_large');
    var req; try { req = JSON.parse(raw); } catch (x) { throw err_('bad_request'); }
    return json_(route_(req || {}));
  } catch (x) {
    if (x && x.code) return json_({ error: x.code });
    console.error(x && x.stack || x);
    return json_({ error: 'server_error' });
  }
}

function doGet(e) {
  var p = (e && e.parameter) || {};
  if (p.state) {
    try {
      var st = String(p.state);
      if (st.indexOf('g.') === 0) return page_(calCallback_(p), true);
      if (st.indexOf('s.') === 0) return page_(squareCallback_(p), true);
    } catch (x) { return page_({ title: 'That didn’t work', body: errMsg_(x), back: '' }, false); }
  }
  return page_({ title: 'Tempo’s server is running', body: 'Version ' + APP_VERSION + '. You can close this page.', back: prop_('APP_URL') }, true);
}

function route_(r) {
  var op = String(r.op || '');
  if (op === 'auth_google') return authGoogle_(r);
  if (op === 'auth_code') return authCode_(r);
  if (op === 'ping') return { ok: true, version: APP_VERSION };
  var me = session_(r.s);
  switch (op) {
    case 'me': return { me: publicMe_(me) };
    case 'signout': revoke_(me.sid); return { ok: true };
    case 'sessions': return { sessions: listSessions_(me) };
    case 'session_revoke': revokeOwn_(me, String(r.sid || '')); return { ok: true };
    case 'docs_since': return docsSince_(me, Number(r.cursor) || 0, Math.min(200, Math.max(1, Number(r.limit) || 150)));
    case 'docs_put': return docsPut_(me, r.docs);
    case 'people': ownerOnly_(me); return { people: people_() };
    case 'people_add': ownerOnly_(me); addPerson_(r.email); return { people: people_() };
    case 'people_remove': ownerOnly_(me); removePerson_(r.email); return { people: people_() };
    case 'backup_now': ownerOnly_(me); return { files: backupAll_() };
    case 'cal_connect': return { url: calConnectUrl_(me, r.back) };
    case 'cal_status': return { connected: !!prop_('gcal:' + me.sub) };
    case 'cal_events': return { events: calEvents_(me, r) };
    case 'cal_disconnect': calDisconnect_(me); return { ok: true };
    case 'sq_connect': ownerOnly_(me); return { url: squareConnectUrl_(me, r.back) };
    case 'sq_status': ownerOnly_(me); return { connected: !!prop_('square') };
    case 'sq_bookings': ownerOnly_(me); return { bookings: squareBookings_(r) };
    case 'sq_disconnect': ownerOnly_(me); deleteProp_('square'); return { ok: true };
  }
  throw err_('bad_request');
}

// ---------------------------------------------------------------- helpers
function err_(code) { return { code: code }; }
function json_(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
function props_() { return PropertiesService.getScriptProperties(); }
function prop_(k) { return props_().getProperty(k); }
function setProp_(k, v) { props_().setProperty(k, v); }
function deleteProp_(k) { props_().deleteProperty(k); }
function cache_() { return CacheService.getScriptCache(); }
function now_() { return Date.now(); }
function lc_(s) { return String(s || '').trim().toLowerCase(); }
function sha_(s) {
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, String(s), Utilities.Charset.UTF_8), h = '';
  for (var i = 0; i < b.length; i++) { var v = (b[i] + 256) % 256; h += (v < 16 ? '0' : '') + v.toString(16); }
  return 'h' + h;   // prefixed so Sheets never reads it as a number
}
function same_(a, b) { a = String(a); b = String(b); if (a.length !== b.length) return false; var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }
function rand_() { return Utilities.getUuid().replace(/-/g, '') + Utilities.getUuid().replace(/-/g, ''); }
// Text that starts with = + - @ would be read by Sheets as a formula; this keeps it as plain text.
function txt_(s) { s = String(s == null ? '' : s).slice(0, 80); return /^[=+\-@]/.test(s) ? "'" + s : s; }
function esc_(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(20000)) throw err_('busy');
  try { return fn(); } finally { lock.releaseLock(); }
}
function ss_() { var id = prop_('SHEET_ID'); if (!id) throw err_('not_configured'); return SpreadsheetApp.openById(id); }
function sheet_(name) {
  var ss = ss_(), sh = ss.getSheetByName(name);
  if (!sh) { sh = ss.insertSheet(name); sh.getRange(1, 1, 1, SHEETS[name].length).setValues([SHEETS[name]]); sh.setFrozenRows(1); }
  return sh;
}
function rows_(name) {
  var sh = sheet_(name), n = sh.getLastRow() - 1;
  return n > 0 ? sh.getRange(2, 1, n, SHEETS[name].length).getValues() : [];
}
function ownerEmail_() { return lc_(prop_('OWNER_EMAIL')); }
function publicMe_(me) { return { sub: me.sub, email: me.email, name: me.name || '', owner: me.email === ownerEmail_() }; }
function ownerOnly_(me) { if (me.email !== ownerEmail_()) throw err_('owner_only'); }
function errMsg_(x) {
  var m = { not_configured: 'Tempo’s server isn’t finished being set up.', code_expired: 'That link expired or was already used. Start again from Tempo.', not_invited: 'This Google account isn’t on Tempo’s list.', cal_denied: 'Google Calendar access wasn’t allowed.', sq_denied: 'Square access wasn’t allowed.', exchange_failed: 'Google or Square didn’t accept the connection. Try again from Tempo.' };
  return m[x && x.code] || 'Something went wrong. Go back to Tempo and try again.';
}
function page_(o, ok) {
  var back = o.back ? '<p><a class="btn" href="' + esc_(o.back) + '" target="_top" rel="noopener">Return to Tempo</a></p>' : '<p>You can close this page and go back to Tempo.</p>';
  var html = '<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><style>body{font:17px/1.5 system-ui,sans-serif;background:#FBF2E4;color:#221715;margin:0;padding:32px 20px;text-align:center}.card{max-width:440px;margin:0 auto;background:#FFFAF2;border:1px solid #EADCC8;border-radius:20px;padding:24px}h1{font-size:24px;margin:0 0 10px;color:' + (ok ? '#3A5433' : '#8A5410') + '}.btn{display:inline-block;background:#E58E79;color:#221715;font-weight:700;text-decoration:none;border-radius:999px;padding:12px 22px;margin-top:6px}</style></head><body><div class="card"><h1>' + esc_(o.title) + '</h1><p>' + esc_(o.body) + '</p>' + back + '</div></body></html>';
  return HtmlService.createHtmlOutput(html).setTitle('Tempo').addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// ---------------------------------------------------------------- sign-in
function verifyIdToken_(cred) {
  var clientId = prop_('CLIENT_ID'); if (!clientId) throw err_('not_configured');
  if (!/^[\w-]+\.[\w-]+\.[\w-]+$/.test(String(cred || ''))) throw err_('bad_token');
  var res = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(cred), { muteHttpExceptions: true });
  if (res.getResponseCode() !== 200) throw err_('bad_token');
  var c = JSON.parse(res.getContentText());
  if (c.aud !== clientId) throw err_('bad_audience');
  if (c.iss !== 'accounts.google.com' && c.iss !== 'https://accounts.google.com') throw err_('bad_token');
  if (Number(c.exp) * 1000 < now_()) throw err_('token_expired');
  if (String(c.email_verified) !== 'true') throw err_('email_not_verified');
  if (!c.sub || !c.email) throw err_('bad_token');
  // The account ID is stored with a 'g:' prefix so Google Sheets keeps it as text (it would round a 21-digit number).
  return { sub: 'g:' + String(c.sub), email: lc_(c.email), name: txt_(c.name || c.given_name || ''), nonce: String(c.nonce || '') };
}
// Checks the person is allowed and records their account ID the first time they sign in.
function admit_(id) {
  return withLock_(function () {
    var sh = sheet_('Users'), rs = rows_('Users'), owner = ownerEmail_();
    for (var i = 0; i < rs.length; i++) {
      if (lc_(rs[i][0]) === id.email) {
        if (rs[i][1] && String(rs[i][1]) !== id.sub) throw err_('not_invited'); // a different Google account now has this address
        if (!rs[i][1]) sh.getRange(i + 2, 2, 1, 5).setValues([[id.sub, id.name, rs[i][3] || 'user', rs[i][4] || new Date(), new Date()]]);
        return id;
      }
    }
    if (owner && id.email === owner) { sh.appendRow([id.email, id.sub, id.name, 'owner', new Date(), new Date()]); return id; }
    throw err_('not_invited');
  });
}
function authGoogle_(r) {
  var id = verifyIdToken_(r.credential);
  if (!r.nonce || !same_(id.nonce, r.nonce)) throw err_('bad_nonce');
  admit_(id);
  return { s: newSession_(id.sub, r.label), me: publicMe_(id) };
}
// iPhone/iPad home-screen sign-in: Google posts the token here, the person returns to Tempo with a code.
function redirectSignIn_(cred) {
  var app = prop_('APP_URL');
  try {
    var id = verifyIdToken_(cred); admit_(id);
    var code = rand_();
    cache_().put('hand:' + code, JSON.stringify(id), 300);
    if (!app) throw err_('not_configured');
    return page_({ title: 'You’re signed in', body: 'Tap below to go back to Tempo and finish.', back: app.replace(/#.*$/, '') + '#tcode=' + code }, true);
  } catch (x) {
    return page_({ title: 'Couldn’t sign you in', body: errMsg_(x), back: app || '' }, false);
  }
}
function authCode_(r) {
  var code = String(r.code || ''); if (!/^[a-f0-9]{64}$/.test(code)) throw err_('code_expired');
  var c = cache_(), v = c.get('hand:' + code); c.remove('hand:' + code);
  if (!v) throw err_('code_expired');
  var id = JSON.parse(v);
  if (!r.nonce || !same_(id.nonce, r.nonce)) throw err_('bad_nonce');
  return { s: newSession_(id.sub, r.label), me: publicMe_(id) };
}
function newSession_(sub, label) {
  var sid = Utilities.getUuid(), tok = rand_(), t = new Date();
  withLock_(function () { sheet_('Sessions').appendRow([sid, sub, sha_(tok), txt_(String(label || 'Device').slice(0, 60)), t, t, new Date(t.getTime() + SESSION_DAYS * 864e5)]); });
  return sid + '.' + tok;
}
function findUser_(sub) { var rs = rows_('Users'); for (var i = 0; i < rs.length; i++) if (String(rs[i][1]) === sub) return { email: lc_(rs[i][0]), name: String(rs[i][2] || '') }; return null; }
function session_(s) {
  var m = /^([0-9a-f-]{36})\.([0-9a-f]{64})$/.exec(String(s || '')); if (!m) throw err_('signed_out');
  var sid = m[1], tok = m[2], c = cache_(), hit = c.get('sess:' + sid), rec = hit ? JSON.parse(hit) : null;
  if (!rec) {
    var rs = rows_('Sessions');
    for (var i = 0; i < rs.length; i++) if (rs[i][0] === sid) { rec = { sub: String(rs[i][1]), hash: rs[i][2], exp: new Date(rs[i][6]).getTime(), last: new Date(rs[i][5]).getTime(), row: i + 2 }; break; }
    if (!rec) throw err_('signed_out');
    var u = findUser_(rec.sub); if (!u) throw err_('signed_out');   // removed from Tempo's list
    rec.email = u.email; rec.name = u.name;
    c.put('sess:' + sid, JSON.stringify(rec), 600);
  }
  if (!same_(rec.hash, sha_(tok)) || rec.exp < now_()) throw err_('signed_out');
  if (now_() - rec.last > 6 * 36e5) touch_(sid);   // keep "last used" roughly current without a write per request
  return { sid: sid, sub: rec.sub, email: rec.email, name: rec.name };
}
function touch_(sid) {
  try {
    withLock_(function () {
      var sh = sheet_('Sessions'), rs = rows_('Sessions'), t = new Date();
      for (var i = 0; i < rs.length; i++) if (rs[i][0] === sid) { sh.getRange(i + 2, 6, 1, 2).setValues([[t, new Date(t.getTime() + SESSION_DAYS * 864e5)]]); break; }
      cache_().remove('sess:' + sid);
    });
  } catch (x) {}
}
function revoke_(sid) {
  withLock_(function () { var sh = sheet_('Sessions'), rs = rows_('Sessions'); for (var i = rs.length - 1; i >= 0; i--) if (rs[i][0] === sid) sh.deleteRow(i + 2); });
  cache_().remove('sess:' + sid);
}
function revokeOwn_(me, sid) { var rs = rows_('Sessions'); for (var i = 0; i < rs.length; i++) if (rs[i][0] === sid && String(rs[i][1]) === me.sub) { revoke_(sid); return; } throw err_('bad_request'); }
function revokeAll_(sub) {
  withLock_(function () { var sh = sheet_('Sessions'), rs = rows_('Sessions'); for (var i = rs.length - 1; i >= 0; i--) if (String(rs[i][1]) === sub) { cache_().remove('sess:' + rs[i][0]); sh.deleteRow(i + 2); } });
}
function listSessions_(me) {
  return rows_('Sessions').filter(function (r) { return String(r[1]) === me.sub; }).map(function (r) { return { sid: r[0], label: r[3], last: new Date(r[5]).getTime(), current: r[0] === me.sid }; });
}

// ---------------------------------------------------------------- documents
function nextSeq_() { var n = Number(prop_('SEQ') || 0) + 1; setProp_('SEQ', String(n)); return n; }
function readData_(sub, key, cell) {
  var s = String(cell || '');
  if (s.indexOf('drive:') === 0) { try { return JSON.parse(DriveApp.getFileById(s.slice(6)).getBlob().getDataAsString()); } catch (x) { return null; } }
  if (!s) return null; try { return JSON.parse(s); } catch (x) { return null; }
}
function docsSince_(me, cursor, limit) {
  var rs = rows_('Docs').filter(function (r) { return String(r[0]) === me.sub && Number(r[4]) > cursor; });
  rs.sort(function (a, b) { return Number(a[4]) - Number(b[4]); });
  var page = rs.slice(0, limit);
  return { docs: page.map(function (r) { return { key: r[1], rev: Number(r[2]), t: Number(r[3]), seq: Number(r[4]), deleted: r[5] === true || r[5] === 'TRUE', data: r[5] === true || r[5] === 'TRUE' ? null : readData_(me.sub, r[1], r[6]) }; }), more: rs.length > limit };
}
function photoFolder_() { return folder_('Photos'); }
function writeCell_(me, key, data, old) {
  var s = JSON.stringify(data);
  if (key === 'photo') {   // profile photos are kept in Drive, not in the sheet
    if (s.length > 80000) throw err_('too_large');
    var name = 'photo-' + me.sub + '.json', f = String(old || '').indexOf('drive:') === 0 ? safeFile_(String(old).slice(6)) : null;
    if (f) f.setContent(s); else f = photoFolder_().createFile(name, s, 'application/json');
    return 'drive:' + f.getId();
  }
  if (s.length > MAX_DOC) throw err_('too_large');
  return s;
}
function safeFile_(id) { try { return DriveApp.getFileById(id); } catch (x) { return null; } }
function docsPut_(me, docs) {
  if (!Array.isArray(docs) || docs.length > 50) throw err_('bad_request');
  return withLock_(function () {
    var sh = sheet_('Docs'), rs = rows_('Docs'), idx = {}, results = [];
    for (var i = 0; i < rs.length; i++) if (String(rs[i][0]) === me.sub) idx[rs[i][1]] = i;
    docs.forEach(function (d) {
      var key = String(d && d.key || '');
      try {
        if (!KEY_RE.test(key)) throw err_('bad_key');
        var del = !!d.deleted, data = del ? null : d.data;
        if (!del && (data === null || typeof data !== 'object')) throw err_('bad_request');
        var t = Math.max(1, Math.min(Number(d.t) || 1, now_() + 864e5)), base = Number(d.baseRev) || 0, at = idx[key];
        if (at === undefined) {
          var cell = del ? '' : writeCell_(me, key, data, null), seq = nextSeq_();
          sh.appendRow([me.sub, key, 1, t, seq, del, cell, new Date()]);
          rs.push([me.sub, key, 1, t, seq, del, cell, new Date()]); idx[key] = rs.length - 1;
          results.push({ key: key, ok: true, rev: 1 }); return;
        }
        var row = rs[at], rev = Number(row[2]), curT = Number(row[3]), curDel = row[5] === true || row[5] === 'TRUE';
        if (base !== rev) {
          if (t <= curT) {   // the copy already here is newer: keep it, save the incoming copy aside
            conflict_(me, key, rev, t, del ? null : data);
            results.push({ key: key, ok: false, conflict: { rev: rev, t: curT, deleted: curDel, data: curDel ? null : readData_(me.sub, key, row[6]) } });
            return;
          }
          conflict_(me, key, rev, curT, curDel ? null : readData_(me.sub, key, row[6]));   // incoming is newer: save the old copy aside
        }
        var cell2 = del ? '' : writeCell_(me, key, data, row[6]), seq2 = nextSeq_();
        if (del && String(row[6]).indexOf('drive:') === 0) { var pf = safeFile_(String(row[6]).slice(6)); if (pf) pf.setTrashed(true); }
        var nr = [me.sub, key, rev + 1, t, seq2, del, cell2, new Date()];
        sh.getRange(at + 2, 1, 1, nr.length).setValues([nr]); rs[at] = nr;
        results.push({ key: key, ok: true, rev: rev + 1 });
      } catch (x) { results.push({ key: key, ok: false, error: x && x.code || 'server_error' }); }
    });
    return { results: results };
  });
}
function conflict_(me, key, rev, t, data) {
  var s = data == null ? '' : JSON.stringify(data); if (s.length > MAX_DOC) s = s.slice(0, MAX_DOC);
  sheet_('Conflicts').appendRow([me.sub, key, rev, t, s, new Date()]);
}

// ---------------------------------------------------------------- people (owner)
function people_() {
  var owner = ownerEmail_(), rs = rows_('Users'), out = rs.map(function (r) { return { email: lc_(r[0]), owner: lc_(r[0]) === owner, joined: !!r[1] }; });
  if (owner && !out.some(function (p) { return p.owner; })) out.unshift({ email: owner, owner: true, joined: false });
  return out;
}
function addPerson_(email) {
  email = lc_(email); if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 120) throw err_('bad_email');
  withLock_(function () { var rs = rows_('Users'); if (rs.some(function (r) { return lc_(r[0]) === email; })) return; sheet_('Users').appendRow([email, '', '', 'user', new Date(), '']); });
}
function removePerson_(email) {
  email = lc_(email); if (email === ownerEmail_()) throw err_('is_owner');
  var sub = null;
  withLock_(function () { var sh = sheet_('Users'), rs = rows_('Users'); for (var i = rs.length - 1; i >= 0; i--) if (lc_(rs[i][0]) === email) { sub = String(rs[i][1] || ''); sh.deleteRow(i + 2); } });
  if (sub) { revokeAll_(sub); calDisconnectSub_(sub); }
}

// ---------------------------------------------------------------- Drive
function root_() {
  var id = prop_('FOLDER_ID'), f = id ? (function () { try { return DriveApp.getFolderById(id); } catch (x) { return null; } })() : null;
  if (!f) { f = DriveApp.createFolder('Tempo Data'); setProp_('FOLDER_ID', f.getId()); }
  return f;
}
function folder_(name) { var r = root_(), it = r.getFoldersByName(name); return it.hasNext() ? it.next() : r.createFolder(name); }
// Daily backup of every account's synced documents (the cycle log is never on the server, so never in these).
function backupAll_() {
  var users = rows_('Users').filter(function (r) { return r[1]; }), docs = rows_('Docs'), dir = folder_('Backups'), day = Utilities.formatDate(new Date(), 'UTC', 'yyyy-MM-dd'), n = 0;
  users.forEach(function (u) {
    var sub = String(u[1]), data = {};
    docs.forEach(function (r) { if (String(r[0]) === sub && !(r[5] === true || r[5] === 'TRUE')) { var v = readData_(sub, r[1], r[6]); if (v) data['tempo-' + r[1]] = JSON.stringify(v); } });
    var name = 'tempo-backup-' + lc_(u[0]).replace(/[^a-z0-9@._-]/g, '') + '-' + day + '.json';
    var old = dir.getFilesByName(name); while (old.hasNext()) old.next().setTrashed(true);
    dir.createFile(name, JSON.stringify({ tempo: 1, app: 'Tempo 2 server backup', saved: new Date().toISOString(), data: data }), 'application/json'); n++;
    prune_(dir, 'tempo-backup-' + lc_(u[0]).replace(/[^a-z0-9@._-]/g, '') + '-', 14);
  });
  return n;
}
function prune_(dir, prefix, keep) {
  var it = dir.getFiles(), list = [];
  while (it.hasNext()) { var f = it.next(); if (f.getName().indexOf(prefix) === 0) list.push(f); }
  list.sort(function (a, b) { return b.getName() < a.getName() ? -1 : 1; });
  list.slice(keep).forEach(function (f) { f.setTrashed(true); });
}
function dailyBackup() { backupAll_(); }

// ---------------------------------------------------------------- OAuth helpers
function webAppUrl_() { var u = prop_('WEB_APP_URL'); if (!u) throw err_('not_configured'); return u; }
function backUrl_(back) {
  var app = prop_('APP_URL') || ''; back = String(back || '');
  if (app && back.indexOf(app.replace(/[#?].*$/, '')) === 0) return back;
  return app;
}
function newState_(prefix, me, back) { var st = prefix + rand_(); cache_().put('st:' + st, JSON.stringify({ sub: me.sub, email: me.email, back: backUrl_(back) }), 900); return st; }
function takeState_(st) { var c = cache_(), v = c.get('st:' + st); c.remove('st:' + st); if (!v) throw err_('code_expired'); return JSON.parse(v); }
function form_(url, payload) { return UrlFetchApp.fetch(url, { method: 'post', payload: payload, muteHttpExceptions: true }); }

// ---------------------------------------------------------------- Google Calendar (read-only, each person's own)
var GCAL_SCOPE = 'https://www.googleapis.com/auth/calendar.events.readonly';
function calConnectUrl_(me, back) {
  if (!prop_('CLIENT_SECRET')) throw err_('cal_not_set_up');
  var q = { client_id: prop_('CLIENT_ID'), redirect_uri: webAppUrl_(), response_type: 'code', scope: GCAL_SCOPE, access_type: 'offline', prompt: 'consent', include_granted_scopes: 'false', login_hint: me.email, state: newState_('g.', me, back) };
  return 'https://accounts.google.com/o/oauth2/v2/auth?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&');
}
function calCallback_(p) {
  var st = takeState_(String(p.state));
  if (p.error || !p.code) return { title: 'Google Calendar not connected', body: 'Access wasn’t allowed. You can try again from My day.', back: st.back };
  var res = form_('https://oauth2.googleapis.com/token', { code: p.code, client_id: prop_('CLIENT_ID'), client_secret: prop_('CLIENT_SECRET'), redirect_uri: webAppUrl_(), grant_type: 'authorization_code' });
  var j = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200 || !j.refresh_token) throw err_('exchange_failed');
  if (String(j.scope || '').indexOf(GCAL_SCOPE) < 0) throw err_('cal_denied');
  setProp_('gcal:' + st.sub, JSON.stringify({ rt: j.refresh_token, at: new Date().toISOString() }));
  cache_().put('gat:' + st.sub, j.access_token, Math.max(60, Math.min(3000, Number(j.expires_in || 3600) - 120)));
  return { title: 'Google Calendar connected', body: 'Your appointments will show in Tempo’s timeline. Tempo can only read them.', back: st.back };
}
function calToken_(sub) {
  var c = cache_(), at = c.get('gat:' + sub); if (at) return at;
  var v = prop_('gcal:' + sub); if (!v) throw err_('cal_not_connected');
  var res = form_('https://oauth2.googleapis.com/token', { client_id: prop_('CLIENT_ID'), client_secret: prop_('CLIENT_SECRET'), refresh_token: JSON.parse(v).rt, grant_type: 'refresh_token' });
  var j = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200 || !j.access_token) { if (j.error === 'invalid_grant') { deleteProp_('gcal:' + sub); throw err_('cal_reconnect'); } throw err_('offline'); }
  c.put('gat:' + sub, j.access_token, Math.max(60, Math.min(3000, Number(j.expires_in || 3600) - 120)));
  return j.access_token;
}
function isoOk_(s) { return /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(String(s || '')); }
function calEvents_(me, r) {
  if (!prop_('CLIENT_SECRET')) throw err_('cal_not_set_up');
  if (!isoOk_(r.timeMin) || !isoOk_(r.timeMax) || new Date(r.timeMax) - new Date(r.timeMin) > 9 * 864e5) throw err_('bad_request');
  var tz = /^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(String(r.timeZone || '')) ? r.timeZone : 'UTC';
  var url = 'https://www.googleapis.com/calendar/v3/calendars/primary/events?singleEvents=true&orderBy=startTime&maxResults=250' +
    '&timeMin=' + encodeURIComponent(r.timeMin) + '&timeMax=' + encodeURIComponent(r.timeMax) + '&timeZone=' + encodeURIComponent(tz) + '&fields=' + encodeURIComponent('items(id,status,summary,start,end)');
  var res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + calToken_(me.sub) }, muteHttpExceptions: true });
  if (res.getResponseCode() === 401) { cache_().remove('gat:' + me.sub); throw err_('cal_reconnect'); }
  if (res.getResponseCode() !== 200) throw err_('offline');
  return (JSON.parse(res.getContentText()).items || []).map(function (e) { return { id: e.id, status: e.status, summary: e.summary || 'Busy', start: e.start || {}, end: e.end || {} }; });
}
function calDisconnect_(me) { calDisconnectSub_(me.sub); }
function calDisconnectSub_(sub) {
  var v = prop_('gcal:' + sub);
  if (v) { try { form_('https://oauth2.googleapis.com/revoke', { token: JSON.parse(v).rt }); } catch (x) {} deleteProp_('gcal:' + sub); }
  cache_().remove('gat:' + sub);
}

// ---------------------------------------------------------------- Square (owner only, read-only bookings)
function sqHost_() { return prop_('SQ_ENV') === 'sandbox' ? 'https://connect.squareupsandbox.com' : 'https://connect.squareup.com'; }
function sqVersion_() { return prop_('SQUARE_VERSION') || '2025-01-23'; }
function squareConnectUrl_(me, back) {
  if (!prop_('SQ_APP_ID') || !prop_('SQ_APP_SECRET')) throw err_('sq_not_set_up');
  var q = { client_id: prop_('SQ_APP_ID'), scope: 'APPOINTMENTS_READ APPOINTMENTS_ALL_READ', session: 'false', state: newState_('s.', me, back), redirect_uri: webAppUrl_() };
  return sqHost_() + '/oauth2/authorize?' + Object.keys(q).map(function (k) { return k + '=' + encodeURIComponent(q[k]); }).join('&');
}
function sqTokenCall_(body) {
  body.client_id = prop_('SQ_APP_ID'); body.client_secret = prop_('SQ_APP_SECRET');
  var res = UrlFetchApp.fetch(sqHost_() + '/oauth2/token', { method: 'post', contentType: 'application/json', headers: { 'Square-Version': sqVersion_() }, payload: JSON.stringify(body), muteHttpExceptions: true });
  var j = JSON.parse(res.getContentText() || '{}');
  if (res.getResponseCode() !== 200 || !j.access_token) return null;
  setProp_('square', JSON.stringify({ at: j.access_token, rt: j.refresh_token || '', exp: j.expires_at || '' }));
  return j.access_token;
}
function squareCallback_(p) {
  var st = takeState_(String(p.state));
  if (st.email !== ownerEmail_()) throw err_('owner_only');
  if (p.error || !p.code) return { title: 'Square not connected', body: 'Access wasn’t allowed. You can try again from My day.', back: st.back };
  if (!sqTokenCall_({ code: p.code, grant_type: 'authorization_code', redirect_uri: webAppUrl_() })) throw err_('exchange_failed');
  return { title: 'Square connected', body: 'Your Square bookings will show in Tempo’s timeline as “Square appointment”. Tempo can only read them.', back: st.back };
}
function sqToken_() {
  var v = prop_('square'); if (!v) throw err_('sq_not_connected');
  var t = JSON.parse(v);
  if (t.exp && new Date(t.exp).getTime() - now_() < 3 * 864e5) { var n = t.rt && sqTokenCall_({ grant_type: 'refresh_token', refresh_token: t.rt }); if (n) return n; if (new Date(t.exp).getTime() < now_()) { deleteProp_('square'); throw err_('sq_reconnect'); } }
  return t.at;
}
function squareBookings_(r) {
  if (!prop_('SQ_APP_ID')) throw err_('sq_not_set_up');
  if (!isoOk_(r.timeMin) || !isoOk_(r.timeMax) || new Date(r.timeMax) - new Date(r.timeMin) > 9 * 864e5) throw err_('bad_request');
  var tok = sqToken_(), out = [], cursor = '';
  for (var page = 0; page < 3; page++) {
    var url = sqHost_() + '/v2/bookings?limit=100&start_at_min=' + encodeURIComponent(new Date(r.timeMin).toISOString()) + '&start_at_max=' + encodeURIComponent(new Date(r.timeMax).toISOString()) + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    var res = UrlFetchApp.fetch(url, { headers: { Authorization: 'Bearer ' + tok, 'Square-Version': sqVersion_() }, muteHttpExceptions: true });
    if (res.getResponseCode() === 401) { deleteProp_('square'); throw err_('sq_reconnect'); }
    if (res.getResponseCode() !== 200) throw err_('offline');
    var j = JSON.parse(res.getContentText() || '{}');
    (j.bookings || []).forEach(function (b) { out.push({ id: b.id, start_at: b.start_at, status: b.status, minutes: (b.appointment_segments || []).reduce(function (a, s) { return a + (Number(s.duration_minutes) || 0); }, 0) || 60 }); });
    if (!j.cursor) break; cursor = j.cursor;
  }
  return out;   // only times and status: no customer names or notes ever leave Square
}

// ---------------------------------------------------------------- one-time setup (run from the editor)
function setup() {
  var need = ['CLIENT_ID', 'OWNER_EMAIL', 'APP_URL'], miss = need.filter(function (k) { return !prop_(k); });
  if (miss.length) throw new Error('Add these Script Properties first: ' + miss.join(', '));
  if (!prop_('SHEET_ID')) { var ss = SpreadsheetApp.create('Tempo Data (do not share)'); setProp_('SHEET_ID', ss.getId()); }
  Object.keys(SHEETS).forEach(function (n) { sheet_(n); });
  var def = ss_().getSheetByName('Sheet1'); if (def && ss_().getSheets().length > 1) ss_().deleteSheet(def);
  var dataFolder = root_(); folder_('Backups'); folder_('Photos');
  try { DriveApp.getFileById(prop_('SHEET_ID')).moveTo(dataFolder); } catch (x) {}
  if (!ScriptApp.getProjectTriggers().some(function (t) { return t.getHandlerFunction() === 'dailyBackup'; })) ScriptApp.newTrigger('dailyBackup').timeBased().everyDays(1).atHour(3).create();
  if (!rows_('Users').some(function (r) { return lc_(r[0]) === ownerEmail_(); })) sheet_('Users').appendRow([ownerEmail_(), '', '', 'owner', new Date(), '']);
  console.log('Tempo is set up. Sheet: ' + ss_().getUrl() + '  Folder: ' + dataFolder.getUrl());
}
// Signs everyone out of every device (for emergencies, e.g. a lost phone).
function signEveryoneOut() { withLock_(function () { var sh = sheet_('Sessions'), rs = rows_('Sessions'); rs.forEach(function (r) { cache_().remove('sess:' + r[0]); }); if (rs.length) sh.deleteRows(2, rs.length); }); }

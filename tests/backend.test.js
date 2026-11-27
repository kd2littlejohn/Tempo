// Tests the real apps-script/Code.gs against the in-memory Apps Script stand-in.
const test = require('node:test'), assert = require('node:assert/strict');
const { createEnv, makeToken } = require('./gas-fake');

const CID = 'abc123.apps.googleusercontent.com';
const SHAN = { sub: '109876543210987654321', email: 'shan@example.com', name: 'Shan' };
const TASH = { sub: '100000000000000000002', email: 'tashana@example.com', name: 'Tashana' };
const EVE = { sub: '100000000000000000099', email: 'eve@example.com', name: 'Eve' };
const tok = (u, nonce, extra) => makeToken({ aud: CID, iss: 'https://accounts.google.com', exp: Math.floor(Date.now() / 1000) + 600, email_verified: true, sub: u.sub, email: u.email, name: u.name, nonce, ...(extra || {}) });

function fresh() {
  const env = createEnv();
  Object.assign(env.props, { CLIENT_ID: CID, CLIENT_SECRET: 'gsecret', OWNER_EMAIL: 'Shan@Example.com', APP_URL: 'https://kd2littlejohn.github.io/tempo/', WEB_APP_URL: 'https://script.google.com/macros/s/TEST/exec', SQ_APP_ID: 'sq0idp-x', SQ_APP_SECRET: 'sqsecret' });
  env.ctx.setup();
  return env;
}
const signIn = (env, u, label) => env.post({ op: 'auth_google', credential: tok(u, 'n-' + u.sub), nonce: 'n-' + u.sub, label: label || 'iPhone' });

test('setup creates the sheets, data folder, daily backup and owner row', () => {
  const env = fresh();
  assert.deepEqual(Object.keys(env.ss.sheets).sort(), ['Conflicts', 'Docs', 'Sessions', 'Users']);
  assert.equal(env.ss.sheets.Users.data[1][0], 'shan@example.com');
  assert.equal(env.triggers.length, 1);
  assert.ok(env.props.FOLDER_ID && env.props.SHEET_ID);
  env.ctx.setup(); assert.equal(env.triggers.length, 1, 'running setup twice is safe');
});

test('owner signs in; account IDs are stored as text', () => {
  const env = fresh(), r = signIn(env, SHAN);
  assert.ok(r.s && r.me.owner); assert.equal(r.me.email, 'shan@example.com');
  assert.equal(env.ss.sheets.Users.data[1][1], 'g:' + SHAN.sub);
  assert.match(env.ss.sheets.Sessions.data[1][2], /^h[0-9a-f]{64}$/, 'only a hash of the session is stored');
  assert.ok(!JSON.stringify(env.ss.sheets.Sessions.data).includes(r.s.split('.')[1]), 'raw session token never stored');
  assert.deepEqual(env.post({ op: 'me', s: r.s }).me, r.me);
});

test('sign-in is refused for anyone not on the list, bad tokens, wrong app, expired, unverified, wrong nonce', () => {
  const env = fresh();
  assert.equal(signIn(env, EVE).error, 'not_invited');
  assert.equal(env.post({ op: 'auth_google', credential: makeToken({ _bad: 1, aud: CID, sub: SHAN.sub, email: SHAN.email }), nonce: 'x' }).error, 'bad_token');
  assert.equal(env.post({ op: 'auth_google', credential: tok(SHAN, 'n', { aud: 'other.apps.googleusercontent.com' }), nonce: 'n' }).error, 'bad_audience');
  assert.equal(env.post({ op: 'auth_google', credential: tok(SHAN, 'n', { exp: Math.floor(Date.now() / 1000) - 10 }), nonce: 'n' }).error, 'bad_token');
  assert.equal(env.post({ op: 'auth_google', credential: tok(SHAN, 'n', { email_verified: false }), nonce: 'n' }).error, 'email_not_verified');
  assert.equal(env.post({ op: 'auth_google', credential: tok(SHAN, 'n1'), nonce: 'n2' }).error, 'bad_nonce');
  assert.equal(env.post({ op: 'auth_google', credential: 'not-a-token', nonce: 'n' }).error, 'bad_token');
});

test('owner adds Tashana; she signs in as a normal user; owner-only actions are refused for her', () => {
  const env = fresh(), s = signIn(env, SHAN).s;
  const p = env.post({ op: 'people_add', s, email: ' Tashana@Example.com ' }).people;
  assert.ok(p.some(x => x.email === 'tashana@example.com' && !x.joined));
  assert.equal(env.post({ op: 'people_add', s, email: 'not an email' }).error, 'bad_email');
  const t = signIn(env, TASH); assert.ok(t.s); assert.equal(t.me.owner, false);
  for (const op of ['people', 'people_add', 'people_remove', 'backup_now', 'sq_connect', 'sq_bookings', 'sq_status']) assert.equal(env.post({ op, s: t.s, email: 'x@y.com' }).error, 'owner_only', op);
  assert.equal(env.post({ op: 'people_remove', s, email: 'shan@example.com' }).error, 'is_owner');
});

test('a different Google account can’t take over an address that already signed in', () => {
  const env = fresh(), s = signIn(env, SHAN).s; env.post({ op: 'people_add', s, email: TASH.email }); signIn(env, TASH);
  assert.equal(signIn(env, { ...TASH, sub: '199999999999999999999' }).error, 'not_invited');
});

test('documents are private to each person', () => {
  const env = fresh(), s = signIn(env, SHAN).s; env.post({ op: 'people_add', s, email: TASH.email }); const t = signIn(env, TASH).s;
  let r = env.post({ op: 'docs_put', s, docs: [{ key: 'day-2026-11-27', data: { goal: 'Shan private goal' }, baseRev: 0, t: 1000 }, { key: 'settings', data: { profile: { name: 'Shan' } }, baseRev: 0, t: 1000 }] });
  assert.deepEqual(r.results.map(x => x.ok), [true, true]);
  // Tashana sees nothing of Shan's, even if she tries to name Shan's account in the request.
  const tv = env.post({ op: 'docs_since', s: t, cursor: 0, sub: 'g:' + SHAN.sub });
  assert.equal(tv.docs.length, 0);
  env.post({ op: 'docs_put', s: t, sub: 'g:' + SHAN.sub, docs: [{ key: 'day-2026-11-27', data: { goal: 'Tashana goal' }, baseRev: 0, t: 2000 }] });
  const sv = env.post({ op: 'docs_since', s, cursor: 0 });
  assert.equal(sv.docs.find(d => d.key === 'day-2026-11-27').data.goal, 'Shan private goal', 'Shan’s doc untouched');
  const tv2 = env.post({ op: 'docs_since', s: t, cursor: 0 });
  assert.equal(tv2.docs.length, 1); assert.equal(tv2.docs[0].data.goal, 'Tashana goal');
  assert.equal(env.post({ op: 'docs_since', cursor: 0 }).error, 'signed_out', 'no session, no data');
});

test('the cycle log and unknown keys are refused by the server', () => {
  const env = fresh(), s = signIn(env, SHAN).s;
  const r = env.post({ op: 'docs_put', s, docs: [{ key: 'cycle', data: { entries: [{ start: '2026-11-01' }] }, baseRev: 0, t: 1 }, { key: '../x', data: {}, baseRev: 0, t: 1 }, { key: 'day-2026-11-27', data: 'str', baseRev: 0, t: 1 }] });
  assert.deepEqual(r.results.map(x => x.error), ['bad_key', 'bad_key', 'bad_request']);
  assert.ok(!JSON.stringify(env.ss.sheets.Docs.data).includes('2026-11-01'));
});

test('sync: revisions, cursor paging, and conflicts keep the newer copy and save the other', () => {
  const env = fresh(), s = signIn(env, SHAN, 'iPhone').s, s2 = signIn(env, SHAN, 'iPad').s;
  const a = env.post({ op: 'docs_put', s, docs: [{ key: 'plan', data: { v: 'phone 1' }, baseRev: 0, t: 1000 }] }).results[0]; assert.equal(a.rev, 1);
  // iPad edits the same doc without having seen rev 1, but its edit is OLDER: server keeps the phone's.
  const b = env.post({ op: 'docs_put', s: s2, docs: [{ key: 'plan', data: { v: 'ipad old' }, baseRev: 0, t: 900 }] }).results[0];
  assert.equal(b.ok, false); assert.equal(b.conflict.data.v, 'phone 1'); assert.equal(b.conflict.rev, 1);
  assert.equal(env.ss.sheets.Conflicts.data.length, 2, 'losing copy saved aside');
  // iPad edits again, NEWER than the server copy: it wins, the old one is saved aside.
  const c = env.post({ op: 'docs_put', s: s2, docs: [{ key: 'plan', data: { v: 'ipad new' }, baseRev: 0, t: 5000 }] }).results[0];
  assert.equal(c.ok, true); assert.equal(c.rev, 2); assert.equal(env.ss.sheets.Conflicts.data.length, 3);
  // Normal update on top of the current revision.
  assert.equal(env.post({ op: 'docs_put', s, docs: [{ key: 'plan', data: { v: 'phone 2' }, baseRev: 2, t: 6000 }] }).results[0].rev, 3);
  // Cursor paging.
  const docs = []; for (let i = 1; i <= 7; i++) docs.push({ key: 'day-2026-11-0' + i, data: { goal: 'g' + i }, baseRev: 0, t: 7000 + i });
  env.post({ op: 'docs_put', s, docs });
  let cur = 0, seen = [], more = true, guard = 0;
  while (more && guard++ < 10) { const r = env.post({ op: 'docs_since', s: s2, cursor: cur, limit: 3 }); r.docs.forEach(d => { seen.push(d.key); cur = Math.max(cur, d.seq); }); more = r.more; }
  assert.equal(seen.length, 8); assert.equal(new Set(seen).size, 8);
  assert.equal(env.post({ op: 'docs_since', s: s2, cursor: cur }).docs.length, 0);
  // Deletion is synced as a tombstone.
  env.post({ op: 'docs_put', s, docs: [{ key: 'day-2026-11-01', deleted: true, baseRev: 1, t: 9000 }] });
  const del = env.post({ op: 'docs_since', s: s2, cursor: cur }).docs[0]; assert.equal(del.deleted, true); assert.equal(del.data, null);
});

test('size limits', () => {
  const env = fresh(), s = signIn(env, SHAN).s;
  const r = env.post({ op: 'docs_put', s, docs: [{ key: 'plan', data: { big: 'x'.repeat(46000) }, baseRev: 0, t: 1 }] });
  assert.equal(r.results[0].error, 'too_large');
  assert.equal(env.post({ op: 'docs_put', s, docs: new Array(51).fill({ key: 'plan', data: {} }) }).error, 'bad_request');
});

test('profile photos are kept in Drive, not the sheet, and sync back', () => {
  const env = fresh(), s = signIn(env, SHAN).s, photo = 'data:image/jpeg;base64,' + 'A'.repeat(30000);
  env.post({ op: 'docs_put', s, docs: [{ key: 'photo', data: { d: photo }, baseRev: 0, t: 1 }] });
  const row = env.ss.sheets.Docs.data.find(r => r[1] === 'photo'); assert.match(row[6], /^drive:D\d+$/); const fid = row[6].slice(6);
  assert.equal(env.post({ op: 'docs_since', s, cursor: 0 }).docs.find(d => d.key === 'photo').data.d, photo);
  env.post({ op: 'docs_put', s, docs: [{ key: 'photo', deleted: true, baseRev: 1, t: 2 }] });
  assert.equal(env.files[fid].trashed, true);
});

test('sessions: list, revoke another device, tampering, sign out, removal from the list', () => {
  const env = fresh(), s = signIn(env, SHAN, 'iPhone').s, s2 = signIn(env, SHAN, 'Mac').s;
  const list = env.post({ op: 'sessions', s }).sessions; assert.equal(list.length, 2); assert.equal(list.filter(x => x.current).length, 1);
  const mac = list.find(x => x.label === 'Mac');
  env.post({ op: 'session_revoke', s, sid: mac.sid });
  assert.equal(env.post({ op: 'me', s: s2 }).error, 'signed_out');
  const [sid, t] = s.split('.'); const forged = sid + '.' + (t[0] === 'a' ? 'b' : 'a') + t.slice(1);
  assert.equal(env.post({ op: 'me', s: forged }).error, 'signed_out');
  env.post({ op: 'people_add', s, email: TASH.email }); const ts = signIn(env, TASH).s;
  assert.equal(env.post({ op: 'session_revoke', s: ts, sid }).error, 'bad_request', 'can’t sign out someone else’s device');
  env.post({ op: 'people_remove', s, email: TASH.email });
  assert.equal(env.post({ op: 'me', s: ts }).error, 'signed_out', 'removed person is signed out everywhere');
  assert.equal(signIn(env, TASH).error, 'not_invited');
  env.post({ op: 'signout', s }); assert.equal(env.post({ op: 'me', s }).error, 'signed_out');
  const s3 = signIn(env, SHAN).s; assert.ok(env.post({ op: 'me', s: s3 }).me);   // now cached
  env.ctx.signEveryoneOut(); assert.equal(env.post({ op: 'me', s: s3 }).error, 'signed_out', 'emergency sign-out is immediate');
});

test('device names and Google names can’t inject spreadsheet formulas', () => {
  const env = fresh(); Object.assign(env.props, {});
  const r = env.post({ op: 'auth_google', credential: tok({ ...SHAN, name: '=IMPORTXML("http://x")' }, 'n'), nonce: 'n', label: '=HYPERLINK("http://evil")' });
  assert.ok(r.s);
  assert.equal(env.ss.sheets.Sessions.data[1][3][0], "'"); assert.equal(env.ss.sheets.Users.data[1][2][0], "'");
});

test('iPhone redirect sign-in: one-time code bound to the device nonce', () => {
  const env = fresh();
  const out = env.postForm({ credential: tok(SHAN, 'dev-nonce'), g_csrf_token: 'x' });
  const m = /#tcode=([a-f0-9]{64})/.exec(out.html); assert.ok(m, 'return link has a code');
  assert.ok(out.html.includes('https://kd2littlejohn.github.io/tempo/#tcode='));
  assert.equal(env.post({ op: 'auth_code', code: m[1], nonce: 'other' }).error, 'bad_nonce');
  // A wrong nonce burns the code, so a fresh one is needed.
  const out2 = env.postForm({ credential: tok(SHAN, 'dev-nonce') }), code2 = /#tcode=([a-f0-9]{64})/.exec(out2.html)[1];
  const ok = env.post({ op: 'auth_code', code: code2, nonce: 'dev-nonce', label: 'iPhone · Home Screen' }); assert.ok(ok.s); assert.equal(ok.me.owner, true);
  assert.equal(env.post({ op: 'auth_code', code: code2, nonce: 'dev-nonce' }).error, 'code_expired', 'codes work once');
  const bad = env.postForm({ credential: tok(EVE, 'n') }); assert.ok(bad.html.includes('isn’t on Tempo’s list'));
});

test('Google Calendar: per-person, read-only, state checked, reconnect when revoked', () => {
  const env = fresh(), s = signIn(env, SHAN).s;
  const url = env.post({ op: 'cal_connect', s, back: 'https://kd2littlejohn.github.io/tempo/' }).url;
  assert.ok(url.startsWith('https://accounts.google.com/o/oauth2/v2/auth?'));
  const q = new URL(url).searchParams; assert.equal(q.get('scope'), 'https://www.googleapis.com/auth/calendar.events.readonly'); assert.equal(q.get('access_type'), 'offline');
  assert.equal(q.get('redirect_uri'), 'https://script.google.com/macros/s/TEST/exec');
  assert.equal(env.post({ op: 'cal_events', s, timeMin: '2026-11-27T05:00:00.000Z', timeMax: '2026-11-28T05:00:00.000Z' }).error, 'cal_not_connected');
  assert.ok(env.get({ state: 'g.forged', code: 'good-gcode' }).html.includes('expired'), 'unknown state refused');
  const page = env.get({ state: q.get('state'), code: 'good-gcode', scope: q.get('scope') }); assert.ok(page.html.includes('Google Calendar connected'));
  assert.ok(env.get({ state: q.get('state'), code: 'good-gcode' }).html.includes('expired'), 'state is single-use');
  env.ext.gcalEvents = [{ id: 'e1', status: 'confirmed', summary: 'Dentist', description: 'secret notes', attendees: [{ email: 'x' }], start: { dateTime: '2026-11-27T10:00:00-05:00' }, end: { dateTime: '2026-11-27T11:00:00-05:00' } }];
  const ev = env.post({ op: 'cal_events', s, timeMin: '2026-11-27T05:00:00.000Z', timeMax: '2026-11-28T05:00:00.000Z', timeZone: 'America/New_York' }).events;
  assert.equal(ev[0].summary, 'Dentist'); assert.equal(ev[0].description, undefined); assert.equal(ev[0].attendees, undefined);
  assert.equal(env.post({ op: 'cal_events', s, timeMin: 'bad', timeMax: 'bad' }).error, 'bad_request');
  // Tashana has her own connection; Shan's doesn't apply to her.
  env.post({ op: 'people_add', s, email: TASH.email }); const t = signIn(env, TASH).s;
  assert.equal(env.post({ op: 'cal_events', s: t, timeMin: '2026-11-27T05:00:00.000Z', timeMax: '2026-11-28T05:00:00.000Z' }).error, 'cal_not_connected');
  // Revoked at Google: Tempo asks to reconnect.
  delete env.cache['gat:g:' + SHAN.sub]; env.ext.refreshValid = false;
  assert.equal(env.post({ op: 'cal_events', s, timeMin: '2026-11-27T05:00:00.000Z', timeMax: '2026-11-28T05:00:00.000Z' }).error, 'cal_reconnect');
  assert.equal(env.props['gcal:g:' + SHAN.sub], undefined);
});

test('Square: owner only, bookings carry no customer details', () => {
  const env = fresh(), s = signIn(env, SHAN).s;
  assert.equal(env.post({ op: 'sq_bookings', s, timeMin: '2026-11-27T05:00:00.000Z', timeMax: '2026-11-28T05:00:00.000Z' }).error, 'sq_not_connected');
  const url = env.post({ op: 'sq_connect', s, back: 'https://evil.example/' }).url; const q = new URL(url).searchParams;
  assert.ok(url.startsWith('https://connect.squareup.com/oauth2/authorize?')); assert.equal(q.get('scope'), 'APPOINTMENTS_READ APPOINTMENTS_ALL_READ');
  const page = env.get({ state: q.get('state'), code: 'good-scode', response_type: 'code' });
  assert.ok(page.html.includes('Square connected')); assert.ok(!page.html.includes('evil.example'), 'return link only goes back to Tempo');
  env.ext.squareBookings = [{ id: 'b1', status: 'ACCEPTED', start_at: '2026-11-27T15:00:00Z', customer_id: 'CUST', customer_note: 'private', appointment_segments: [{ duration_minutes: 45 }] }];
  const b = env.post({ op: 'sq_bookings', s, timeMin: '2026-11-27T05:00:00.000Z', timeMax: '2026-11-28T05:00:00.000Z' }).bookings;
  assert.deepEqual(b, [{ id: 'b1', start_at: '2026-11-27T15:00:00Z', status: 'ACCEPTED', minutes: 45 }]);
});

test('Drive backups contain each person’s synced docs, one file per person per day', () => {
  const env = fresh(), s = signIn(env, SHAN).s; env.post({ op: 'people_add', s, email: TASH.email }); const t = signIn(env, TASH).s;
  env.post({ op: 'docs_put', s, docs: [{ key: 'plan', data: { a: 1 }, baseRev: 0, t: 1 }] });
  env.post({ op: 'docs_put', s: t, docs: [{ key: 'plan', data: { b: 2 }, baseRev: 0, t: 1 }] });
  assert.equal(env.post({ op: 'backup_now', s }).files, 2); env.ctx.dailyBackup();
  const live = Object.values(env.files).filter(f => f.name.startsWith('tempo-backup-') && !f.trashed);
  assert.equal(live.length, 2);
  const sh = JSON.parse(live.find(f => f.name.includes('shan')).content); assert.equal(sh.tempo, 1); assert.deepEqual(JSON.parse(sh.data['tempo-plan']), { a: 1 });
  assert.ok(!live.find(f => f.name.includes('shan')).content.includes('"b":2'));
});

test('bad requests never leak internals', () => {
  const env = fresh();
  assert.equal(JSON.parse(env.ctx.doPost({ postData: { contents: '{not json' }, parameter: {} }).text).error, 'bad_request');
  assert.equal(env.post({ op: 'nope', s: signIn(env, SHAN).s }).error, 'bad_request');
  assert.equal(env.post({ op: 'ping' }).ok, true);
});

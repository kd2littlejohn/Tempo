// Local-first storage with optional sync to the signed-in Google account.
//
// Everything is written to this device first, so Tempo opens instantly and works offline.
// Guest (not signed in): keys are "tempo-<key>", the same names Tempo 1 used.
// Signed in: keys are "tempo:<account id>:<key>", so two people sharing a device never mix.
// The cycle log is device-only: it is never queued, sent or included in server backups.
import { call, errText, setSessionGetter, setExpiredHandler } from './api.js';

export const DOC_RE = /^(settings|plan|hard75|cycle|photo|day-\d{4}-\d{2}-\d{2}|meals-\d{4}-\d{2}-\d{2})$/;
export const LOCAL_ONLY = new Set(['cycle']);
const DEV = 'tempo-device';

let mode = 'guest';            // 'guest' | 'acct' | 'none' (storage unavailable)
let acct = null;               // { sub, email, name, owner, s }
const mem = {};                // fallback when localStorage is blocked
export const SYNC = { st: 'off', at: 0, err: '', pending: 0 };
let listeners = { change: () => {}, status: () => {} };
export const on = (ev, fn) => { listeners[ev] = fn; };

// ---------- raw storage ----------
const ls = {
  get: k => { if (mode === 'none') return mem[k] ?? null; try { return localStorage.getItem(k); } catch (e) { return null; } },
  set: k => v => { if (mode === 'none') { mem[k] = v; return; } localStorage.setItem(k, v); },
  del: k => { if (mode === 'none') { delete mem[k]; return; } try { localStorage.removeItem(k); } catch (e) {} },
  keys: () => { if (mode === 'none') return Object.keys(mem); const o = []; try { for (let i = 0; i < localStorage.length; i++) o.push(localStorage.key(i)); } catch (e) {} return o; }
};
const jget = k => { const v = ls.get(k); if (v == null) return null; try { return JSON.parse(v); } catch (e) { return null; } };
const jset = (k, v) => ls.set(k)(JSON.stringify(v));

export function device() { return jget(DEV) || {}; }
export function saveDevice(d) { try { jset(DEV, d); } catch (e) {} }

const prefix = () => mode === 'acct' ? 'tempo:' + acct.sub + ':' : 'tempo-';
const fullKey = k => k === 'cycle' ? (mode === 'acct' ? 'tempo:cycle:' + acct.sub : 'tempo-cycle') : prefix() + k;
const metaKey = () => prefix() + '__meta';
const cursorKey = () => prefix() + '__cursor';
let META = {};
const loadMeta = () => { META = jget(metaKey()) || {}; };
const saveMeta = () => { try { jset(metaKey(), META); } catch (e) {} };

export function init() {
  try { localStorage.setItem('tempo-t', '1'); localStorage.removeItem('tempo-t'); } catch (e) { mode = 'none'; return mode; }
  const d = device();
  if (d.acct && d.acct.sub && d.acct.s) { acct = d.acct; mode = 'acct'; } else mode = 'guest';
  loadMeta(); setSessionGetter(() => acct && acct.s); setExpiredHandler(expired);
  return mode;
}
export const getMode = () => mode;
export const account = () => acct;

// ---------- documents ----------
export function get(key) { return jget(fullKey(key)); }
export function set(key, obj) {
  if (!DOC_RE.test(key)) return;
  try { jset(fullKey(key), obj); } catch (e) { SYNC.err = 'This device is out of space. Make a backup and clear old days.'; listeners.status(); return false; }
  const m = META[key] || (META[key] = { rev: 0 }); m.t = Date.now();
  if (mode === 'acct' && !LOCAL_ONLY.has(key)) { m.dirty = true; queue(); }
  saveMeta(); return true;
}
export function del(key) {
  ls.del(fullKey(key));
  const m = META[key] || (META[key] = { rev: 0 }); m.t = Date.now(); m.deleted = true;
  if (mode === 'acct' && !LOCAL_ONLY.has(key)) { m.dirty = true; queue(); }
  saveMeta();
}
// Every document key saved in the current space (guest or account).
export function docKeys() {
  const p = prefix(), out = new Set();
  ls.keys().forEach(k => { if (k && k.startsWith(p)) { const r = k.slice(p.length); if (DOC_RE.test(r) && r !== 'cycle') out.add(r); } });
  if (ls.get(fullKey('cycle')) != null) out.add('cycle');
  return [...out].sort();
}

// ---------- backup files (same format as Tempo 1: {tempo:1, data:{"tempo-key": "json"}}) ----------
export function exportAll() {
  const data = {}; docKeys().forEach(k => { const v = ls.get(fullKey(k)); if (v != null) data['tempo-' + k] = v; });
  return { tempo: 1, app: 'Tempo 2', saved: new Date().toISOString(), data };
}
export function parseBackup(j) {
  if (!j || j.tempo !== 1 || typeof j.data !== 'object' || !j.data) throw { code: 'not_backup' };
  const out = {};
  Object.entries(j.data).forEach(([k, v]) => { const m = /^tempo-(.+)$/.exec(k); if (!m || !DOC_RE.test(m[1]) || typeof v !== 'string') return; try { out[m[1]] = JSON.parse(v); } catch (e) {} });
  return out;
}
// Keeps a copy of everything before an import so it can be undone.
export function snapshot() { try { jset(prefix() + '__preimport', exportAll()); } catch (e) {} }
export function hasSnapshot() { return ls.get(prefix() + '__preimport') != null; }
export function takeSnapshot() { const j = jget(prefix() + '__preimport'); ls.del(prefix() + '__preimport'); return j; }

// ---------- sign-in / sign-out ----------
export function guestHasData() {
  const was = mode, wasAcct = acct; mode = 'guest'; acct = null;
  const keys = docKeys().filter(k => { const v = jget(fullKey(k)); return v && Object.keys(v).length; });
  mode = was; acct = wasAcct; return keys.length > 0;
}
export function signIn(me, s, moveGuest) {
  const guestMeta = jget('tempo-__meta') || {};
  // Read guest docs before switching.
  let guest = {};
  if (moveGuest) { const was = mode; mode = 'guest'; docKeys().forEach(k => { guest[k] = ls.get(fullKey(k)); }); mode = was; }
  acct = { sub: me.sub, email: me.email, name: me.name || '', owner: !!me.owner, s };
  mode = 'acct'; const d = device(); d.acct = acct; saveDevice(d); loadMeta();
  if (moveGuest) {
    Object.entries(guest).forEach(([k, v]) => {
      if (v == null) return;
      if (k === 'cycle') { const cur = jget(fullKey('cycle')); const add = JSON.parse(v); if (cur && cur.entries) { const ids = new Set(cur.entries.map(e => e.id)); add.entries = cur.entries.concat((add.entries || []).filter(e => !ids.has(e.id))); } jset(fullKey('cycle'), add); ls.del('tempo-cycle'); return; }
      if (ls.get(fullKey(k)) == null) {
        ls.set(fullKey(k))(v);
        // t=1 for Tempo 1 data with no edit time, so anything already in the account wins (the other copy is kept on the server).
        META[k] = { rev: 0, t: (guestMeta[k] && guestMeta[k].t) || 1, dirty: true };
      }
      ls.del('tempo-' + k);
    });
    ls.del('tempo-__meta'); saveMeta();
  }
  setSessionGetter(() => acct && acct.s);
  SYNC.st = 'connecting'; listeners.status();
}
export function updateAccount(me) { if (!acct) return; acct.name = me.name || acct.name; acct.owner = !!me.owner; acct.email = me.email || acct.email; const d = device(); d.acct = acct; saveDevice(d); }
export function signOutLocal(wipe) {
  if (!acct) return;
  if (wipe) { const p = 'tempo:' + acct.sub + ':'; ls.keys().forEach(k => { if (k && k.startsWith(p)) ls.del(k); }); }
  const d = device(); delete d.acct; saveDevice(d); acct = null; mode = 'guest'; loadMeta(); SYNC.st = 'off'; SYNC.err = ''; SYNC.pending = 0;
}
export const pendingCount = () => Object.entries(META).filter(([k, m]) => m.dirty && !LOCAL_ONLY.has(k)).length;
function expired() { if (SYNC.st === 'expired') return; SYNC.st = 'expired'; SYNC.err = errText({ code: 'signed_out' }); listeners.status(); }

// ---------- sync ----------
let timer = null, pushing = null, pulled = false, pulling = null;
function queue() { SYNC.pending = pendingCount(); listeners.status(); clearTimeout(timer); timer = setTimeout(() => push(), 1500); }
const online = () => mode === 'acct' && acct && acct.s && SYNC.st !== 'expired';

export async function push() {
  if (!online() || !pulled) return pushing;
  if (pushing) return pushing.then(() => push());
  const keys = Object.keys(META).filter(k => META[k].dirty && !LOCAL_ONLY.has(k));
  if (!keys.length) { SYNC.pending = 0; listeners.status(); return; }
  pushing = (async () => {
    const changed = [];
    try {
      for (let i = 0; i < keys.length; i += 20) {
        const batch = keys.slice(i, i + 20).map(k => { const m = META[k]; return { key: k, data: m.deleted ? null : get(k), deleted: !!m.deleted, baseRev: m.rev || 0, t: m.t || 1, _sent: m.t }; });
        const r = await call('docs_put', { docs: batch.map(({ _sent, ...x }) => x) });
        (r.results || []).forEach(res => {
          const m = META[res.key], sent = batch.find(b => b.key === res.key); if (!m || !sent) return;
          if (res.ok) { m.rev = res.rev; if (m.t === sent._sent) { m.dirty = false; if (m.deleted) delete META[res.key]; } }
          else if (res.conflict) { // the server copy is newer; ours was kept on the server as a conflict copy
            const c = res.conflict; if (m.t !== sent._sent) { m.rev = c.rev; return; } // edited again meanwhile: push again on top
            if (c.deleted) ls.del(fullKey(res.key)); else jset(fullKey(res.key), c.data);
            META[res.key] = { rev: c.rev, t: c.t, dirty: false }; changed.push(res.key);
          } else if (res.error) { SYNC.err = errText({ code: res.error }); m.dirty = false; m.error = res.error; }
        });
        saveMeta();
      }
      SYNC.st = 'ok'; SYNC.at = Date.now(); if (!Object.values(META).some(m => m.error)) SYNC.err = '';
    } catch (e) { if (SYNC.st !== 'expired') { SYNC.st = e.code === 'offline' ? 'offline' : 'error'; SYNC.err = errText(e); } }
    finally { SYNC.pending = pendingCount(); pushing = null; listeners.status(); if (changed.length) listeners.change(changed); if (SYNC.pending && SYNC.st === 'ok') queue(); }
  })();
  return pushing;
}

export async function pull() {
  if (!online()) return;
  if (pulling) return pulling;
  pulling = (async () => {
    let cursor = Number(ls.get(cursorKey()) || 0); const changed = [];
    try {
      for (let guard = 0; guard < 50; guard++) {
        const r = await call('docs_since', { cursor, limit: 150 });
        (r.docs || []).forEach(d => {
          cursor = Math.max(cursor, d.seq || 0);
          if (!DOC_RE.test(d.key) || LOCAL_ONLY.has(d.key)) return;
          const m = META[d.key];
          if (m && m.dirty) return; // our newer local edit goes up next; the server decides by edit time
          if (m && m.rev >= d.rev) return;
          if (d.deleted) ls.del(fullKey(d.key)); else jset(fullKey(d.key), d.data);
          META[d.key] = { rev: d.rev, t: d.t, dirty: false }; changed.push(d.key);
        });
        if (!r.more) break;
      }
      ls.set(cursorKey())(String(cursor)); saveMeta(); pulled = true;
      if (SYNC.st !== 'error') SYNC.st = 'ok'; SYNC.at = Date.now();
    } catch (e) { if (SYNC.st !== 'expired') { SYNC.st = e.code === 'offline' ? 'offline' : 'error'; SYNC.err = errText(e); } }
    finally { pulling = null; SYNC.pending = pendingCount(); listeners.status(); if (changed.length) listeners.change(changed); }
  })();
  return pulling;
}
export async function syncNow() { await pull(); await push(); await pull(); }
// After signing in again on an expired session.
export function renewSession(s) { if (!acct) return; acct.s = s; const d = device(); d.acct = acct; saveDevice(d); SYNC.st = 'connecting'; SYNC.err = ''; }
// For tests and the account screen.
export const _meta = () => META;

// Read-only Google Calendar (each person's own) and Square bookings (owner only),
// fetched through Tempo's Apps Script. Results are kept in memory only, never saved.
import { S, CAL } from './state.js';
import { call } from './api.js';
import * as store from './store.js';
import { addDays, toMin, ymd, tz } from './util.js';

const st = code => ({ cal_not_connected: 'none', sq_not_connected: 'none', cal_reconnect: 'reauth', sq_reconnect: 'reauth', cal_not_set_up: 'unavail', sq_not_set_up: 'unavail', owner_only: 'hidden', offline: 'err' })[code] || 'err';
const range = (from, to) => ({ timeMin: new Date(from + 'T00:00:00').toISOString(), timeMax: new Date(to + 'T00:00:00').toISOString(), timeZone: tz });

export function parseG(p, from, to) {
  const ev = [], ad = [];
  ((p && p.events) || []).forEach(e => {
    if (!e || e.status === 'cancelled') return; const s0 = e.start || {}, en = e.end || {}, t = String(e.summary || 'Busy');
    if (s0.dateTime) { const sd = String(s0.dateTime), day = sd.slice(0, 10); if (day < from || day >= to) return; const s = toMin(sd.slice(11, 16)); const ed = String(en.dateTime || sd); let e2 = ed.slice(0, 10) === day ? toMin(ed.slice(11, 16)) : 1440; if (s == null) return; if (e2 == null || e2 <= s) e2 = s + 30; ev.push({ id: 'g' + String(e.id || Math.random()), date: day, t, s, e: e2 }); }
    else if (s0.date) { const day = String(s0.date).slice(0, 10); if (day >= from && day < to) ad.push({ date: day, t }); }
  });
  return { ev, ad };
}
export function parseSq(p, from, to) {
  const ev = [];
  ((p && p.bookings) || []).forEach(b => { if (!b || /CANCEL|DECLINED/.test(String(b.status || ''))) return; const d = new Date(b.start_at); if (isNaN(d)) return; const day = ymd(d); if (day < from || day >= to) return;
    const dur = +b.minutes || 60; const s = d.getHours() * 60 + d.getMinutes(); ev.push({ id: 's' + String(b.id || Math.random()), date: day, t: 'Square appointment', s, e: s + dur }); });
  return ev;
}
const signedIn = () => store.getMode() === 'acct' && store.SYNC.st !== 'expired';
const owner = () => !!(store.account() && store.account().owner);

export async function loadCal(rerender) {
  if (!signedIn()) { CAL.g = { state: 'off', events: [], allDay: [], date: null, msg: '' }; CAL.sq = { state: 'off', events: [], date: null }; return; }
  const date = S.date, to = addDays(date, 1);
  CAL.g.state = 'loading'; if (rerender) rerender();
  const [g, q] = await Promise.all([
    call('cal_events', range(date, to)).then(p => ({ ok: true, p }), err => ({ ok: false, err })),
    owner() ? call('sq_bookings', range(date, to)).then(p => ({ ok: true, p }), err => ({ ok: false, err })) : Promise.resolve({ ok: false, err: { code: 'owner_only' } })]);
  if (S.date !== date) return;
  if (g.ok) { const r = parseG(g.p, date, to); CAL.g = { state: 'ok', events: r.ev, allDay: r.ad.map(x => x.t), date, msg: '' }; }
  else CAL.g = { state: st(g.err && g.err.code), events: [], allDay: [], date: null, msg: '' };
  CAL.sq = q.ok ? { state: 'ok', events: parseSq(q.p, date, to), date } : { state: st(q.err && q.err.code), events: [], date: null };
  if (rerender) rerender();
}
export async function loadWeekCal(W, rerender) {
  if (!signedIn()) { W.g = 'off'; return; }
  const from = W.from, to = addDays(from, 7);
  const [g, q] = await Promise.all([call('cal_events', range(from, to)).catch(() => null), owner() ? call('sq_bookings', range(from, to)).catch(() => null) : Promise.resolve(null)]);
  if (CAL.week !== W) return;
  if (g) { const r = parseG(g, from, to); r.ev.forEach(e => (W.gd[e.date] = W.gd[e.date] || []).push(e)); r.ad.forEach(e => (W.gad[e.date] = W.gad[e.date] || []).push(e.t)); W.g = 'ok'; } else W.g = 'err';
  if (q) parseSq(q, from, to).forEach(e => (W.sq[e.date] = W.sq[e.date] || []).push(e));
  if (rerender) rerender();
}
export async function connect(which) {
  const r = await call(which === 'sq' ? 'sq_connect' : 'cal_connect', { back: location.origin + location.pathname });
  if (r && r.url) location.assign(r.url);
}
export async function disconnect(which) { await call(which === 'sq' ? 'sq_disconnect' : 'cal_disconnect'); }

// My day: what's next, My five, the timeline, reschedule, chores, calendars and appointments.
import { S, CAL, defDay, sampleDay } from '../core/state.js';
import { esc, fmt, toMin, nice, addDays, today, nowMin, rid, pad } from '../core/util.js';
import { plan, whatsNext, live } from '../core/schedule.js';
import { saveDay, saveDayFor, loadDay } from '../core/docs.js';
import { downloadIcs } from '../core/ics.js';
import * as cal from '../core/calendar.js';
import * as store from '../core/store.js';
import { cfg, errText } from '../core/api.js';
import { goalShow, prepCards, prioRows } from './today.js';

function timelineHTML(p) {
  const tag = t => ({ routine: '<span class="tag fixed">Routine</span>', appt: '<span class="tag fixed">Appt</span>', cal: '<span class="tag fixed">Calendar</span>', square: '<span class="tag fixed">Square</span>', pinned: '<span class="tag fixed">Pinned</span>', chore: '<span class="tag">Chore</span>', must: '<span class="tag">Must</span>', call: '<span class="tag">Call/email</span>' })[t.kind] || '';
  const lateIds = new Set(p.late.map(t => t.id));
  const rows = p.timeline.map(t => `<li data-test="tl"><div class="tm">${esc(fmt(t.start))}<small>${t.end - t.start} min</small></div><div class="chk">${t.id === 'routine' ? '' : `<input type="checkbox" data-act="doneid" data-id="${esc(t.id)}" ${t.done ? 'checked' : ''} aria-label="Done">`}<span class="${t.done ? 'done-t' : ''}">${esc(t.title)}</span></div><div>${lateIds.has(t.id) ? '<span class="tag late">Not done</span>' : tag(t)}</div></li>`).join('');
  const cf = p.conflicts.length ? `<div class="alert"><h3>Time conflict</h3>${p.conflicts.map(([a, b]) => `<div>${esc(a)} overlaps ${esc(b)}</div>`).join('')}</div>` : '';
  const nf = (p.nofit.length || p.over.length) ? `<div class="alert" data-test="nofit"><h3>Won’t fit today</h3><p class="muted" style="margin-top:0">Your day ends at ${esc(fmt(toMin(S.settings.dayEnd)))}. Shorten an estimate, check something off, or move it below.</p><ul class="tl">${p.nofit.map(t => `<li><div class="tm">${t.min}<small>min</small></div><div>${esc(t.title)}</div><div><span class="tag">${t.kind === 'chore' ? 'Chore' : 'Priority'}</span></div></li>`).join('')}${p.over.map(t => `<li><div class="tm">${esc(fmt(t.start))}</div><div>${esc(t.title)}</div><div><span class="tag">After day ends</span></div></li>`).join('')}</ul></div>` : '';
  return cf + (rows ? `<ul class="tl" style="margin-top:8px">${rows}</ul>` : '') + nf;
}
function unfinished() {
  const d = S.day, out = [];
  d.prio.forEach((p, i) => { if (p.t && !p.done && live(p)) out.push({ id: 'p' + i, t: p.t, kind: 'prio' }); });
  d.chores.forEach(c => { if (!c.done && live(c)) out.push({ id: c.id, t: c.t, kind: 'chore', at: c.at }); });
  return out;
}
export function moveCard() {
  const u = unfinished(), isT = S.date === today(); if (!u.length) return '<p class="muted">Nothing unfinished. Nice work.</p>';
  return u.map(x => `<div class="item" data-test="unf"><div class="chk"><span style="width:36px;flex:none"></span><b style="flex:1">${esc(x.t)}</b></div>
   ${S.moving === x.id ? `<div class="acts"><input type="date" id="movedate" value="${esc(addDays(S.date, 1))}" style="width:auto" aria-label="New day"><button class="small" data-act="movego" data-id="${esc(x.id)}">Move</button><button class="ghost small" data-act="movecancel">Cancel</button></div>` :
    `<div class="acts">${isT ? `<button class="ghost small" data-act="later" data-id="${esc(x.id)}">Later today</button>` : ''}<button class="ghost small" data-act="pick" data-id="${esc(x.id)}">Pick another day</button><button class="ghost small" data-act="letgo" data-id="${esc(x.id)}">Let it go</button></div>`}</div>`).join('');
}
function changesHTML() {
  const c = S.day.changes || []; if (!c.length) return '';
  return `<div class="card"><h2>What changed</h2><p class="muted" style="margin-top:0">Your original plan is kept. Here’s what you moved.</p>${c.map(x => `<div class="item" style="padding:8px 0">${esc(x.t)} <span class="muted">· ${esc(x.what)}${x.at != null ? ' at ' + esc(fmt(x.at)) : ''}</span></div>`).join('')}</div>`;
}
export function calCard() {
  const g = CAL.g, q = CAL.sq, signed = store.getMode() === 'acct', owner = !!(store.account() && store.account().owner);
  if (!signed) return `<div class="card"><h2>Calendars</h2><p class="muted" style="margin-top:0">${cfg() ? 'Sign in under More › Account &amp; sync to show your Google Calendar here.' : 'Live Google Calendar needs Tempo’s Google connection, set up under More › Account &amp; sync.'} You can still add appointments below or paste them in.</p></div>`;
  const m = { loading: 'Checking your calendars…', none: 'Connect your Google Calendar to show its appointments in your timeline.', reauth: 'Google Calendar needs to be reconnected.', unavail: 'Google Calendar isn’t set up on Tempo’s server yet.', err: 'Couldn’t load your calendar just now. Tap Refresh.', off: 'Checking your calendars…' };
  const gl = g.state === 'ok' && g.date === S.date ? (g.events.length ? g.events.length + ' Google Calendar appointment' + (g.events.length > 1 ? 's' : '') + ' in your timeline.' : 'No timed Google Calendar appointments today.') + (g.allDay.length ? ' All day: ' + g.allDay.map(esc).join(', ') : '') : esc(m[g.state] || m.err);
  const gBtn = g.state === 'none' || g.state === 'reauth' ? `<button class="small" data-act="calconnect" data-w="g">${g.state === 'reauth' ? 'Reconnect' : 'Connect'} Google Calendar</button>` : g.state === 'unavail' ? '' : `<button class="ghost small" data-act="cal">Refresh</button>`;
  let sq = '';
  if (owner) {
    const ql = q.state === 'ok' && q.date === S.date ? (q.events.length ? q.events.length + ' Square appointment' + (q.events.length > 1 ? 's' : '') + ' in your timeline.' : 'No Square appointments today.') : q.state === 'none' ? 'Connect Square to show your bookings.' : q.state === 'reauth' ? 'Square needs to be reconnected.' : q.state === 'unavail' ? 'Square isn’t set up on Tempo’s server yet.' : q.state === 'loading' || q.state === 'off' ? '' : 'Couldn’t load Square bookings just now.';
    sq = `${ql ? `<p class="muted">${ql}</p>` : ''}${q.state === 'none' || q.state === 'reauth' ? `<button class="small" data-act="calconnect" data-w="sq">${q.state === 'reauth' ? 'Reconnect' : 'Connect'} Square</button>` : ''}`;
  }
  return `<div class="card"><h2>Calendars</h2><p class="muted" style="margin-top:0">${gl}</p><div class="row2">${gBtn}</div>${sq}<p class="muted">Read-only. Tempo never changes your calendars, and each person only sees her own.</p></div>`;
}
const choreForm = () => `<form id="addChore" class="stack"><div class="addgrid"><label class="full"><span class="lbl">Chore</span><input name="t" required placeholder="Fold laundry"></label><label><span class="lbl">Minutes</span><input name="min" type="number" min="5" step="5" value="30" required></label><label><span class="lbl">Pin to time</span><input name="at" type="time"></label><label><span class="lbl">Remind me</span><select name="remind"><option value="0">Off</option><option value="5">5 min before</option><option value="10">10 min before</option><option value="15">15 min before</option><option value="30">30 min before</option></select></label></div><p class="muted" style="margin:0">Leave the time empty and Tempo finds a slot. Reminders need a pinned time.</p><button type="submit">Add chore</button></form>`;
const apptForm = () => `<form id="addAppt" class="stack" style="margin-bottom:6px"><div class="addgrid"><label class="full"><span class="lbl">Appointment</span><input name="t" required placeholder="Studio session"></label><label><span class="lbl">Time</span><input name="at" type="time" required></label><label><span class="lbl">Minutes</span><input name="min" type="number" min="5" step="5" value="60" required></label></div><button type="submit">Add appointment</button></form>`;

export function dayView() {
  const p = plan(), w = whatsNext(p), d = S.day;
  const chores = d.chores.map(c => `<div class="item"><div class="chk"><input type="checkbox" data-act="chdone" data-id="${esc(c.id)}" ${c.done ? 'checked' : ''} ${c.status ? 'disabled' : ''} aria-label="Done"><span class="${c.done || c.status ? 'done-t' : ''}" style="flex:1">${esc(c.t)}</span><button class="ghost small" data-act="delc" data-id="${esc(c.id)}" aria-label="Remove ${esc(c.t)}">✕</button></div>
   <div class="meta">${c.status ? `<span class="note">${c.status === 'moved' ? 'Moved to ' + esc(nice(c.to)) : 'Let go'}</span>` : `${esc(c.min)} min · ${c.at ? 'pinned at ' + esc(fmt(toMin(c.at))) : 'Tempo finds a slot'}${+c.remind && c.at ? ' · reminder ' + esc(c.remind) + ' min before' : ''}`}${c.from ? ' · moved from ' + esc(nice(c.from)) : ''}</div>
   ${c.at && !c.status ? `<div class="acts"><button class="ghost small" data-act="ics" data-id="${esc(c.id)}">Add to my phone calendar</button></div>` : ''}</div>`).join('');
  const ap = d.appts.map(a => `<div class="row2 item" style="justify-content:space-between"><span>${esc(fmt(toMin(a.at)))} · ${esc(a.t)} (${esc(a.min)} min)</span><button class="ghost small" data-act="dela" data-id="${esc(a.id)}" aria-label="Remove ${esc(a.t)}">✕</button></div>`).join('');
  return `<div class="cols"><div class="col"><div class="next" data-test="next"><div><div class="lab">${esc(w.lab)}</div><div class="what">${esc(w.what)}</div><div class="when">${esc(w.when)}</div></div>${w.id && w.id !== 'routine' ? `<button class="small" data-act="doneid" data-id="${esc(w.id)}">Done</button>` : ''}</div>
  ${goalShow()}${prepCards()}
  <div class="card"><h2>My five</h2><div class="stack">${prioRows(0, 5)}</div></div>
  <div class="card"><h2>Timeline</h2><p class="muted" style="margin-top:-6px">${esc(fmt(toMin(S.settings.wake)))} to ${esc(fmt(toMin(S.settings.dayEnd)))} · ${esc(S.settings.buffer)}-minute buffer around flexible work</p>${timelineHTML(p)}
  ${!d.appts.length && !d.chores.length && !d.prio.some(x => x.t) ? `<div class="row2" style="margin-top:12px"><button class="ghost" data-act="sample">Try a sample day</button></div>` : ''}</div>
  <div class="card"><h2>Reschedule</h2>${moveCard()}</div>
  ${changesHTML()}</div><div class="col">
  <div class="card"><h2>Chores</h2>${chores || '<p class="muted">No chores yet.</p>'}<div style="margin-top:14px">${choreForm()}</div>
  <p class="muted"><b>Reminders</b> chime and show a banner only while Tempo is open. For a reminder that works when Tempo is closed, use “Add to my phone calendar” on a pinned chore.</p></div>
  ${calCard()}
  <div class="card"><h2>Appointments</h2>${ap}<div style="margin-top:12px">${apptForm()}</div>
  <h3>Or paste appointments</h3><p class="muted" style="margin-top:0">One per line: time, what, minutes. Example: 2:30 pm Rehearsal 90</p><textarea id="bulk" style="min-height:80px" aria-label="Paste appointments"></textarea><button class="ghost" style="margin-top:8px" data-act="bulk">Add these</button></div></div></div>`;
}

// ---------- reschedule ----------
function itemById(id) { if (/^p\d$/.test(id)) return { kind: 'prio', obj: S.day.prio[+id[1]] }; const c = S.day.chores.find(x => x.id === id); return c ? { kind: 'chore', obj: c } : null; }
function moveTo(id, target) {
  const it = itemById(id); if (!it || !target || target === S.date) return false;
  const nd = loadDay(target), o = it.obj;
  if (it.kind === 'prio') { const slot = nd.prio.findIndex(p => !p.t); if (slot >= 0) nd.prio[slot] = { t: o.t, min: o.min, done: false, from: S.date }; else nd.chores.push({ id: rid(), t: o.t, min: +o.min || 30, at: '', remind: 0, done: false, from: S.date }); }
  else nd.chores.push({ id: rid(), t: o.t, min: o.min, at: o.at, remind: o.remind, done: false, from: S.date });
  saveDayFor(target, nd);
  o.status = 'moved'; o.to = target; S.day.changes.push({ t: o.t, what: 'moved to ' + nice(target), at: S.date === today() ? nowMin() : null });
  S.moving = null; saveDay(); CAL.week = null; return true;
}
// Parses "2:30 pm Rehearsal 90" lines (Tempo 1 rules: no am/pm before 7 means afternoon).
export function parseBulk(text) {
  const out = [];
  String(text || '').split('\n').forEach(l => { const m = /^\s*(\d{1,2})(?::(\d{2}))?\s*(am|pm|a|p)?\s+(.+?)(?:\s+(\d+))?\s*$/i.exec(l); if (!m) return; let h = +m[1]; const ap = (m[3] || '').toLowerCase()[0]; if (ap === 'p' && h < 12) h += 12; if (ap === 'a' && h === 12) h = 0; if (!ap && h < 7) h += 12; if (h > 23 || +(m[2] || 0) > 59) return;
    out.push({ id: rid(), t: m[4], at: pad(h) + ':' + (m[2] || '00'), min: +m[5] || 60, done: false }); });
  return out;
}

export const actions = {
  doneid: (b, { render }) => { const id = b.dataset.id, d = S.day; const isCal = [...CAL.g.events, ...CAL.sq.events].some(ev => ev.id === id);
    if (isCal) { d.calDone = d.calDone || {}; d.calDone[id] = !d.calDone[id]; } else if (/^p\d$/.test(id)) { const p = d.prio[+id[1]]; p.done = !p.done; } else { const it = d.chores.find(c => c.id === id) || d.appts.find(c => c.id === id); if (it) it.done = !it.done; }
    saveDay(); render(); },
  cal: (b, { render }) => cal.loadCal(render),
  calconnect: async (b, { toast }) => { try { await cal.connect(b.dataset.w); } catch (e) { toast(errText(e)); } },
  delc: (b, { render }) => { S.day.chores = S.day.chores.filter(c => c.id !== b.dataset.id); saveDay(); render(); },
  dela: (b, { render }) => { S.day.appts = S.day.appts.filter(c => c.id !== b.dataset.id); saveDay(); render(); },
  ics: b => { const c = S.day.chores.find(x => x.id === b.dataset.id); if (c) downloadIcs({ title: c.t, date: S.date, time: c.at, min: c.min, remind: +c.remind || 10 }); },
  sample: (b, { render }) => { const keep = S.day.timer; S.day = sampleDay(); S.day.timer = keep; saveDay(); S.tab = 'day'; render(); },
  later: (b, { render }) => { const it = itemById(b.dataset.id); if (!it) return; const wasPinned = it.kind === 'chore' && !!it.obj.at; if (it.kind === 'chore') it.obj.at = ''; S.day.changes.push({ t: it.obj.t, what: wasPinned ? 'moved to later today' : 'kept for later today', at: nowMin() }); saveDay(); render(); },
  pick: (b, { render }) => { S.moving = b.dataset.id; render(); },
  movecancel: (b, { render }) => { S.moving = null; render(); },
  movego: (b, { render }) => { const v = (document.getElementById('movedate') || {}).value; if (moveTo(b.dataset.id, v)) render(); },
  letgo: (b, { render }) => { const it = itemById(b.dataset.id); if (!it) return; it.obj.status = 'dropped'; S.day.changes.push({ t: it.obj.t, what: 'let go', at: S.date === today() ? nowMin() : null }); saveDay(); render(); },
  chdone: (b, ctx) => actions.doneid(b, ctx),
  bulk: (b, { render, toast }) => { const el = document.getElementById('bulk'); const add = parseBulk(el && el.value); if (add.length) { S.day.appts.push(...add); saveDay(); render(); toast('Added ' + add.length + ' appointment' + (add.length > 1 ? 's' : '') + '.'); } else toast('Couldn’t read those lines. Try “2:30 pm Rehearsal 90”.'); }
};
export const forms = {
  addChore: (v, { render }) => { S.day.chores.push({ id: rid(), t: String(v.get('t')).trim(), min: Math.max(5, +v.get('min') || 30), at: String(v.get('at') || ''), remind: +v.get('remind') || 0, done: false }); saveDay(); render(); },
  addAppt: (v, { render }) => { S.day.appts.push({ id: rid(), t: String(v.get('t')).trim(), at: String(v.get('at')), min: Math.max(5, +v.get('min') || 60), done: false }); saveDay(); render(); }
};
export { defDay };

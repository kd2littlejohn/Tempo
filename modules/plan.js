// Plan: This month, Week & meals, Make a Plan, Trackers (75 Hard and the device-only cycle log).
import { S, CAL } from '../core/state.js';
import { esc, pad, nice, fmt, toMin, today, addDays, DAYS, weekKey, rid } from '../core/util.js';
import { savePlan, saveMeals, saveHard, saveCycle, loadDay } from '../core/docs.js';
import * as cal from '../core/calendar.js';
import * as store from '../core/store.js';

function monthView() {
  const [y, m] = S.month.split('-').map(Number), first = new Date(y, m - 1, 1), lead = (first.getDay() + 6) % 7, dim = new Date(y, m, 0).getDate();
  const has = new Set(S.plan.events.map(e => e.date)); const t = today();
  let cells = DAYS.map(d => `<div class="dh">${d[0]}</div>`).join('') + '<div></div>'.repeat(lead);
  for (let i = 1; i <= dim; i++) { const ds = y + '-' + pad(m) + '-' + pad(i); cells += `<button data-act="pday" data-d="${ds}" class="${ds === S.pday ? 'sel' : ''} ${ds === t ? 'today' : ''}" aria-label="${esc(nice(ds))}">${i}<i class="${has.has(ds) ? '' : 'none'}"></i></button>`; }
  const items = S.plan.events.filter(e => e.date === S.pday);
  const up = S.plan.events.filter(e => e.date >= t).sort((a, b) => (a.date + (a.time || '')).localeCompare(b.date + (b.time || ''))).slice(0, 8);
  const typeLbl = { event: 'Event', deadline: 'Deadline', personal: 'Personal' };
  return `<div class="cols"><div class="col"><div class="card"><div class="row2" style="justify-content:space-between;margin-bottom:10px"><button class="ghost small" data-act="mon" data-n="-1" aria-label="Previous month">‹</button><h2 style="margin:0">${esc(first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }))}</h2><button class="ghost small" data-act="mon" data-n="1" aria-label="Next month">›</button></div><div class="grid7">${cells}</div></div>
  <div class="card"><h2>Coming up</h2>${up.length ? up.map(e => `<div class="item" style="padding:8px 0"><b>${esc(nice(e.date))}</b> · ${esc(e.title)}</div>`).join('') : '<p class="muted">No upcoming plans yet.</p>'}</div></div>
  <div class="col"><div class="card"><h2>${esc(nice(S.pday))}</h2>${items.length ? items.map(e => `<div class="item"><div class="row2" style="justify-content:space-between"><b>${esc(e.title)}</b><span class="tag">${typeLbl[e.type] || 'Event'}${e.time ? ' · ' + esc(fmt(toMin(e.time))) : ''}</span></div>${e.prep ? `<div class="muted">Start preparing ${esc(nice(e.prep))}: ${esc(e.action || 'no next action yet')}${e.actionDone ? ' (done)' : ''}</div>` : ''}<div class="row2" style="margin-top:6px"><button class="ghost small" data-act="evcal" data-id="${esc(e.id)}">Add to calendar</button><button class="ghost small" data-act="evdel" data-id="${esc(e.id)}">Delete</button></div></div>`).join('') : '<p class="muted">Nothing planned this day.</p>'}
  <form id="addEvent" class="stack" style="margin-top:12px"><div class="addgrid"><label class="full"><span class="lbl">What</span><input name="title" required placeholder="Album release, tax deadline, girls’ trip"></label><label><span class="lbl">Type</span><select name="type"><option value="event">Event</option><option value="deadline">Deadline</option><option value="personal">Personal</option></select></label><label><span class="lbl">Time (optional)</span><input name="time" type="time"></label><label><span class="lbl">Start preparing by</span><input name="prep" type="date"></label><label class="full"><span class="lbl">Next action</span><input name="action" placeholder="Book the rehearsal space"></label></div><button type="submit">Add to ${esc(nice(S.pday))}</button></form></div></div></div>`;
}

function buildWeek(render) {
  const from = S.date, days = []; for (let i = 0; i < 7; i++) days.push(addDays(from, i));
  const W = { from, days, appts: {}, g: 'loading', gd: {}, gad: {}, sq: {} };
  days.forEach(d => { const dd = d === S.date ? S.day : loadDay(d); W.appts[d] = [...(dd.appts || []).map(a => ({ t: a.t, s: toMin(a.at) })), ...(dd.chores || []).filter(c => c.at && !c.status).map(c => ({ t: c.t, s: toMin(c.at) }))]; });
  CAL.week = W; cal.loadWeekCal(W, () => { if (S.tab === 'plan' && S.sub === 'week') render(); });
  return W;
}
function weekView(render) {
  const W = CAL.week && CAL.week.from === S.date ? CAL.week : buildWeek(render);
  const list = W.days.map(d => {
    const its = [...W.appts[d].map(a => ({ s: a.s, t: a.t })), ...(W.gd[d] || []).map(e => ({ s: e.s, t: e.t })), ...(W.sq[d] || []).map(e => ({ s: e.s, t: e.t })), ...S.plan.events.filter(e => e.date === d).map(e => ({ s: toMin(e.time), t: (e.type === 'deadline' ? 'Deadline: ' : '') + e.title }))].sort((a, b) => (a.s ?? -1) - (b.s ?? -1));
    const ad = (W.gad[d] || []);
    return `<div class="wkday"><b>${esc(nice(d))}</b>${ad.map(t => `<div>All day · ${esc(t)}</div>`).join('')}${its.length ? its.map(x => `<div>${x.s != null ? esc(fmt(x.s)) + ' · ' : ''}${esc(x.t)}</div>`).join('') : ad.length ? '' : '<div class="muted">Open</div>'}</div>`;
  }).join('');
  const k = weekKey(S.date), M = S.meals, used = new Set(M.dinners.map(x => x.n.trim().toLowerCase()).filter(Boolean));
  const bank = S.plan.mealBank.filter(b => !used.has(String(b.n).toLowerCase())).slice(-12).reverse();
  const nightOpt = (v, i) => `<select data-ml="nights.${i}" aria-label="${DAYS[i]} dinner"><option value="" ${!v ? 'selected' : ''}>—</option><option value="cook" ${v === 'cook' ? 'selected' : ''}>Cook</option><option value="left" ${v === 'left' ? 'selected' : ''}>Leftovers</option><option value="out" ${v === 'out' ? 'selected' : ''}>Eat out</option></select>`;
  return `<div class="cols"><div class="col"><div class="card"><h2>Coming week</h2><p class="muted" style="margin-top:-6px">Appointments and deadlines from ${esc(nice(W.days[0]))}.${W.g === 'ok' ? ' Includes Google Calendar.' : W.g === 'loading' && store.getMode() === 'acct' ? ' Checking Google Calendar…' : ''}</p>${list}</div></div>
  <div class="col"><div class="card"><h2>Dinners this week</h2><p class="muted" style="margin-top:-6px">Week of ${esc(nice(k))}</p>
  ${M.dinners.map((x, i) => `<div class="stack" style="margin-bottom:12px"><input data-ml="dinners.${i}.n" data-bank="1" value="${esc(x.n)}" placeholder="Dinner ${i + 1}" aria-label="Dinner ${i + 1}"><div class="row2" style="flex-wrap:nowrap"><input data-ml="dinners.${i}.ing" data-bank="1" value="${esc(x.ing)}" placeholder="Ingredients, separated by commas" aria-label="Ingredients"><button class="ghost small" data-act="toGro" data-i="${i}" style="flex:none" ${x.ing ? '' : 'disabled'}>To list</button></div></div>`).join('')}
  ${bank.length ? `<h3>Reuse a meal</h3><div class="row2">${bank.map(b => `<button class="chip" data-act="reuse" data-n="${esc(b.n)}">${esc(b.n)}</button>`).join('')}</div>` : ''}
  <h3>Each night</h3><div class="stack">${M.nights.map((v, i) => `<label class="row2" style="flex-wrap:nowrap"><span style="width:44px;flex:none;font-weight:700">${DAYS[i]}</span>${nightOpt(v, i)}</label>`).join('')}</div></div>
  <div class="card"><h2>Grocery list</h2>${M.grocery.map((g, i) => `<div class="chk item" style="padding:8px 0"><input type="checkbox" data-act="gro" data-i="${i}" ${g.done ? 'checked' : ''} aria-label="Got it"><input data-ml="grocery.${i}.t" value="${esc(g.t)}" class="${g.done ? 'done-t' : ''}" aria-label="Item"><button class="ghost small" data-act="grodel" data-i="${i}" aria-label="Remove">✕</button></div>`).join('') || '<p class="muted">Add items, or send ingredients from a dinner.</p>'}
  <form id="addGro" class="row2" style="flex-wrap:nowrap;margin-top:10px"><input name="t" placeholder="Add an item" aria-label="Add grocery item"><button type="submit" style="flex:none">Add</button></form>${M.grocery.some(g => g.done) ? '<button class="ghost small" style="margin-top:10px" data-act="groclear">Clear checked items</button>' : ''}</div></div></div>`;
}
function makePlanView() {
  return `<div class="card"><h2>Make a Plan</h2><p class="muted" style="margin-top:-6px">Things you want to do but haven’t put on a date yet.</p>
  ${S.plan.makePlan.map(x => `<div class="item"><b>${esc(x.t)}</b>${x.from ? `<div class="muted">From your journal, ${esc(nice(x.from))}</div>` : ''}<div class="row2" style="margin-top:6px"><button class="small" data-act="mpdate" data-id="${esc(x.id)}">Pick a date</button><button class="ghost small" data-act="mpdel" data-id="${esc(x.id)}">Remove</button></div></div>`).join('') || '<p class="muted">Nothing here yet.</p>'}
  <form id="addMP" class="row2" style="flex-wrap:nowrap;margin-top:12px"><input name="t" placeholder="Something to look forward to" aria-label="New idea"><button type="submit" style="flex:none">Add</button></form></div>`;
}
function hardView() {
  const H = S.hard;
  if (!H.on) return `<div class="card"><h2>75 Hard</h2><p class="muted" style="margin-top:-6px">Optional. Your tracker is private to you.</p><label><span class="lbl">Start date</span><input type="date" id="hardstart" value="${esc(S.date)}"></label><button style="margin-top:10px" data-act="hardon">Start 75 Hard</button></div>`;
  const n = Math.floor((new Date(S.date + 'T12:00') - new Date(H.start + 'T12:00')) / 864e5) + 1;
  const log = H.log[S.date] || []; const before = n < 1, after = n > 75;
  const streak = (() => { let c = 0; for (let i = 0; i < 75; i++) { const dd = addDays(H.start, i); if (dd > S.date) break; const l = H.log[dd] || []; if (H.items.every((_, j) => l[j])) c++; else c = 0; } return c; })();
  return `<div class="card"><h2>75 Hard</h2><p style="font-family:Outfit;font-size:28px;font-weight:800;margin:0">${before ? 'Starts ' + esc(nice(H.start)) : after ? 'Complete' : 'Day ' + n + ' of 75'}</p><p class="muted">${streak} full day${streak === 1 ? '' : 's'} in a row · started ${esc(nice(H.start))}</p>
  ${before || after ? '' : `<div class="stack">${H.items.map((t, j) => `<div class="chk"><input type="checkbox" data-act="hardchk" data-i="${j}" ${log[j] ? 'checked' : ''} aria-label="${esc(t)}"><span class="${log[j] ? 'done-t' : ''}">${esc(t)}</span></div>`).join('')}</div>`}
  <details style="margin-top:14px"><summary class="muted" style="cursor:pointer;min-height:44px;display:flex;align-items:center">Edit checklist</summary><div class="stack">${H.items.map((t, j) => `<div class="row2" style="flex-wrap:nowrap"><input data-h="items.${j}" value="${esc(t)}" aria-label="Item ${j + 1}"><button class="ghost small" data-act="hardrm" data-i="${j}" style="flex:none" aria-label="Remove">✕</button></div>`).join('')}<button class="ghost small" data-act="hardadd">Add item</button><label><span class="lbl">Start date</span><input type="date" data-h="start" data-re="1" value="${esc(H.start)}"></label><button class="ghost small" data-act="hardoff">Stop tracking</button></div></details></div>`;
}
function cycleView() {
  if (store.getMode() === 'none') return `<div class="card"><h2>Cycle log</h2><p class="muted" style="margin:0">This browser won’t let Tempo save on this device (private browsing may be on), so the cycle log is hidden.</p></div>`;
  const es = S.cycle.entries.slice().sort((a, b) => b.start.localeCompare(a.start));
  const last = es[0], dayN = last ? Math.floor((new Date(today() + 'T12:00') - new Date(last.start + 'T12:00')) / 864e5) + 1 : null;
  return `<div class="card"><h2>Cycle log</h2><p class="muted" style="margin-top:-6px">Private to you. Stored only on this device, never sent anywhere, even when you’re signed in. It never appears on the timeline, in calendar exports or in reminders. It is included in backup files you save yourself.</p>
  ${last ? `<p style="font-family:Outfit;font-size:22px;font-weight:700;margin:0 0 6px">Day ${dayN} since your last period started</p>` : ''}
  <form id="addCycle" class="stack"><div class="addgrid"><label><span class="lbl">First day of last period</span><input name="start" type="date" required></label><label><span class="lbl">End date (optional)</span><input name="end" type="date"></label><label class="full"><span class="lbl">Notes (optional)</span><input name="notes"></label></div><button type="submit">Save entry</button></form>
  ${es.map(e => `<div class="item"><div class="row2" style="justify-content:space-between"><b>${esc(nice(e.start))}${e.end ? ' – ' + esc(nice(e.end)) : ''}</b><button class="ghost small" data-act="cydel" data-id="${esc(e.id)}">Delete</button></div>${e.notes ? `<div class="muted">${esc(e.notes)}</div>` : ''}</div>`).join('')}</div>`;
}
export function planView(render) {
  const subs = [['month', 'This month'], ['week', 'Week & meals'], ['mp', 'Make a Plan'], ['track', 'Trackers']];
  return `<div class="seg">${subs.map(([k, l]) => `<button data-sub="${k}" class="${S.sub === k ? 'on' : ''}">${l}</button>`).join('')}</div>` +
    (S.sub === 'month' ? monthView() : S.sub === 'week' ? weekView(render) : S.sub === 'mp' ? makePlanView() : `<div class="cols"><div class="col">${hardView()}</div><div class="col">${cycleView()}</div></div>`);
}

function bankMeals() { S.meals.dinners.forEach(x => { const n = x.n.trim(); if (!n) return; const b = S.plan.mealBank.find(y => String(y.n).toLowerCase() === n.toLowerCase()); if (b) b.ing = x.ing || b.ing; else S.plan.mealBank.push({ n, ing: x.ing || '' }); }); savePlan(); }
export const onChange = t => { if (t.dataset.bank) bankMeals(); };

export const actions = {
  mon: (b, { render }) => { const [y, m] = S.month.split('-').map(Number); const dt = new Date(y, m - 1 + (+b.dataset.n), 1); S.month = dt.getFullYear() + '-' + pad(dt.getMonth() + 1); render(); },
  pday: (b, { render }) => { S.pday = b.dataset.d; render(); },
  evdel: (b, { confirm }) => { const ev = S.plan.events.find(x => x.id === b.dataset.id); if (!ev) return; confirm('Delete “' + ev.title + '”?', 'Delete', ({ render }) => { S.plan.events = S.plan.events.filter(x => x.id !== ev.id); savePlan(); render(); }); },
  evcal: b => { const ev = S.plan.events.find(x => x.id === b.dataset.id); if (ev) S.dlg = { type: 'cal', step: 2, title: ev.title, date: ev.date, time: ev.time || '', min: 60 }; },
  mpdate: b => { const x = S.plan.makePlan.find(m => m.id === b.dataset.id); if (x) S.dlg = { type: 'cal', step: 1, title: x.t, date: '', time: '', min: 60, src: { type: 'mp', id: x.id } }; },
  mpdel: (b, { render }) => { S.plan.makePlan = S.plan.makePlan.filter(m => m.id !== b.dataset.id); savePlan(); render(); },
  toGro: (b, { render }) => { const M = S.meals, x = M.dinners[+b.dataset.i]; String(x.ing || '').split(',').map(s => s.trim()).filter(Boolean).forEach(s => { if (!M.grocery.some(g => g.t.toLowerCase() === s.toLowerCase())) M.grocery.push({ t: s, done: false }); }); saveMeals(); render(); },
  reuse: (b, { render, toast }) => { const M = S.meals, bk = S.plan.mealBank.find(x => x.n === b.dataset.n), slot = M.dinners.findIndex(x => !x.n.trim()); if (bk && slot >= 0) { M.dinners[slot] = { n: bk.n, ing: bk.ing || '' }; saveMeals(); render(); } else if (slot < 0) toast('All three dinners are set. Clear one to reuse a meal.'); },
  gro: (b, { render }) => { S.meals.grocery[+b.dataset.i].done = b.checked; saveMeals(); render(); },
  grodel: (b, { render }) => { S.meals.grocery.splice(+b.dataset.i, 1); saveMeals(); render(); },
  groclear: (b, { render }) => { S.meals.grocery = S.meals.grocery.filter(g => !g.done); saveMeals(); render(); },
  hardon: (b, { render }) => { S.hard.on = true; S.hard.start = (document.getElementById('hardstart') || {}).value || S.date; saveHard(); render(); },
  hardoff: (b, { confirm }) => confirm('Stop tracking 75 Hard? Your checklist and history are kept.', 'Stop tracking', ({ render }) => { S.hard.on = false; saveHard(); render(); }),
  hardchk: (b, { render }) => { const l = S.hard.log[S.date] = S.hard.log[S.date] || []; l[+b.dataset.i] = b.checked; saveHard(); render(); },
  hardadd: (b, { render }) => { S.hard.items.push('New item'); saveHard(); render(); },
  hardrm: (b, { render }) => { const j = +b.dataset.i; S.hard.items.splice(j, 1); Object.values(S.hard.log).forEach(l => l.splice(j, 1)); saveHard(); render(); },
  cydel: (b, { confirm }) => confirm('Delete this cycle entry?', 'Delete', ({ render }) => { S.cycle.entries = S.cycle.entries.filter(x => x.id !== b.dataset.id); saveCycle(); render(); })
};
export const forms = {
  addEvent: (v, { render }) => { S.plan.events.push({ id: rid(), title: String(v.get('title')).trim(), type: String(v.get('type')), date: S.pday, time: String(v.get('time') || ''), prep: String(v.get('prep') || ''), action: String(v.get('action') || '').trim(), actionDone: false }); savePlan(); render(); },
  addMP: (v, { render }) => { const t = String(v.get('t') || '').trim(); if (t) { S.plan.makePlan.push({ id: rid(), t }); savePlan(); } render(); },
  addGro: (v, { render }) => { const t = String(v.get('t') || '').trim(); if (t) { S.meals.grocery.push({ t, done: false }); saveMeals(); } render(); },
  addCycle: (v, { render }) => { S.cycle.entries.push({ id: rid(), start: String(v.get('start')), end: String(v.get('end') || ''), notes: String(v.get('notes') || '') }); saveCycle(); render(); }
};

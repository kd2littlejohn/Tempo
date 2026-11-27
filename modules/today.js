// Today: logo, greeting, today's spin, goal, prep cards, My five and the morning hour.
import { S, quoteFor } from '../core/state.js';
import { esc, pad, nice } from '../core/util.js';
import { plan, whatsNext, prepsFor, routineMinutes } from '../core/schedule.js';
import { saveDay, savePlan } from '../core/docs.js';
import { avatar } from './profile.js';

export const goalShow = () => S.day.goal ? `<div class="goalshow"><b>Today’s goal</b>${esc(S.day.goal)}</div>` : '';
export function prioRows(a, z) {
  let h = '';
  for (let i = a; i < z; i++) {
    const p = S.day.prio[i];
    if (p.status) { h += `<div class="chk"><input type="checkbox" disabled aria-label="Moved"><div style="flex:1"><span class="done-t">${esc(p.t)}</span><div class="note">${p.status === 'moved' ? 'Moved to ' + esc(nice(p.to)) : 'Let go'}</div></div></div>`; continue; }
    h += `<div class="chk"><input type="checkbox" data-act="prio" data-i="${i}" ${p.done ? 'checked' : ''} aria-label="Done"><input data-k="prio.${i}.t" value="${esc(p.t)}" placeholder="${i < 2 ? 'Must get done' : 'Call or email'}" class="${p.done ? 'done-t' : ''}" aria-label="Priority ${i + 1}"><input class="mins" type="number" min="0" step="5" inputmode="numeric" data-k="prio.${i}.min" data-re="1" value="${p.min || ''}" placeholder="min" aria-label="Minutes"></div>${p.from ? `<div class="muted" style="margin:-4px 0 0 48px">Moved from ${esc(nice(p.from))}</div>` : ''}`;
  }
  return h;
}
const fiveCard = () => `<h3 style="margin-top:0">Must get done</h3><div class="stack">${prioRows(0, 2)}</div><h3>Calls &amp; emails</h3><div class="stack">${prioRows(2, 5)}</div>`;
export function prepCards() {
  const ps = prepsFor(S.date); if (!ps.length) return '';
  return ps.map(e => `<div class="prep"><span class="muted">Prep for ${esc(e.title)} · ${esc(nice(e.date))}</span><b>${esc(e.action)}</b><div class="row2" style="margin-top:8px"><button class="small sage" data-act="prep5" data-id="${esc(e.id)}">Add to my five</button><button class="ghost small" data-act="prepdone" data-id="${esc(e.id)}">Done</button></div></div>`).join('');
}
function lookRows() {
  const pr = S.settings.prompts, d = S.day;
  return d.look.map((v, i) => `<div class="row2" style="flex-wrap:nowrap"><input data-k="look.${i}" value="${esc(v)}" placeholder="${i + 1}." aria-label="${esc(pr.look)} ${i + 1}" style="flex:1">${d.lookPlanned && d.lookPlanned[i] ? `<span class="tag">${esc(d.lookPlanned[i])}</span>` : `<button class="ghost small" data-act="look" data-i="${i}" ${v ? '' : 'disabled'} style="flex:none">Add to calendar</button>`}</div>`).join('');
}
function stepBody(i) {
  const pr = S.settings.prompts, kind = S.settings.blocks[i].kind, l3 = k => S.day[k].map((v, j) => `<input data-k="${k}.${j}" value="${esc(v)}" placeholder="${j + 1}." aria-label="${esc(pr[k])} ${j + 1}">`).join('');
  if (kind === 'journal') return `<h3>${esc(pr.grat)}</h3><div class="stack">${l3('grat')}</div><h3>${esc(pr.intent)}</h3><div class="stack">${l3('intent')}</div><h3>${esc(pr.look)}</h3><div class="stack">${lookRows()}</div><h3>${esc(pr.free)}</h3><textarea data-k="free" aria-label="${esc(pr.free)}">${esc(S.day.free)}</textarea>`;
  if (kind === 'prio') return `<p class="muted" style="margin:0">Choose your five above and add minutes so Tempo can fit them in.</p>`;
  if (kind === 'schedule') return `<p class="muted" style="margin-top:0">Add appointments and chores on My day. Tempo keeps set times in place and fits the rest around them.</p><button class="ghost" data-tab="day">Open My day</button>`;
  if (kind === 'start') { const w = whatsNext(plan()); return `<div class="next" style="margin:0"><div><div class="lab">${esc(w.lab)}</div><div class="what">${esc(w.what)}</div><div class="when">${esc(w.when)}</div></div></div>`; }
  return `<p class="muted" style="margin:0">Enjoy this track. Tempo chimes when it’s time for the next one.</p>`;
}
export function routine() {
  const st = S.settings, b = st.blocks, n = b.length, d = S.day, tm = d.timer;
  if (tm.idx >= n) tm.idx = n - 1; if ((d.step || 0) >= n) d.step = n - 1;
  const i = d.step || 0, tot = (+b[tm.idx].min || 1) * 60, left = tm.left ?? tot, frac = Math.max(0, left / tot);
  const label = d.routineDone ? 'Routine complete' : tm.running ? 'Pause' : (tm.left != null && tm.left < tot) ? 'Resume' : 'Start my hour';
  const open = S.openRoutine || tm.running;
  return `<details class="card" id="routine" ${open ? 'open' : ''}><summary><h2>My morning hour</h2><span class="tag">${tm.running ? 'Playing · ' + Math.floor(left / 60) + ' min left' : d.routineDone ? 'Done' : routineMinutes() + ' min'}</span></summary>
  <div class="timer" style="margin-top:14px"><div class="rec ${tm.running ? 'spin' : ''}"><div class="label"></div><svg viewBox="0 0 100 100" aria-hidden="true"><circle cx="50" cy="50" r="46" fill="none" stroke="#ffffff22" stroke-width="5"/><circle id="arc" cx="50" cy="50" r="46" fill="none" stroke="#BFCDAE" stroke-width="5" stroke-linecap="round" stroke-dasharray="289" stroke-dashoffset="${289 * (1 - frac)}"/></svg></div>
  <div class="stack" style="flex:1;min-width:160px"><div class="clock" id="clock">${Math.floor(left / 60)}:${pad(left % 60)}</div><div class="muted">${esc(b[tm.idx].name)} · track ${tm.idx + 1} of ${n}</div>
  <label class="row2" style="gap:8px"><span class="lbl" style="margin:0">Wake-up</span><input type="time" data-s="wake" value="${esc(st.wake)}" style="width:auto"></label>
  <div class="row2"><button class="sage" data-act="go" ${d.routineDone ? 'disabled' : ''}>${label}</button><button class="ghost small" data-act="reset">Reset</button></div></div></div>
  <div class="tracks" style="grid-template-columns:repeat(${Math.min(n, 4)},minmax(0,1fr))">${b.map((x, k) => `<button data-act="step" data-i="${k}" class="${k === i ? 'on' : ''}">${esc(x.name)}<br>${esc(x.min)} min</button>`).join('')}</div>
  <h3>${esc(b[i].name)}</h3>${stepBody(i)}
  <div class="row2" style="margin-top:16px;justify-content:space-between">${i > 0 ? `<button class="ghost" data-act="step" data-i="${i - 1}">Back</button>` : '<span></span>'}${i < n - 1 ? `<button data-act="step" data-i="${i + 1}">Next</button>` : `<button data-tab="day">See my day</button>`}</div></details>`;
}
function greet() { const h = new Date().getHours(), w = h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening', n = S.settings.profile.name; return `<div class="hello">${avatar()}<h1>${esc(w)}${n ? ', ' + esc(n) : ''}</h1></div>`; }

export function todayView() {
  const d = S.day;
  return `<div class="cols"><div class="col">
  <img class="biglogo" src="tempo-logo.jpg" alt="Tempo logo: a vinyl record with the words Get things done. Love on yourself." width="720" height="720">
  ${greet()}
  <div class="card quote"><p>${esc(quoteFor(S.date))}</p><small>Today’s spin</small></div>
  <div class="card"><label for="goal"><h2 style="margin-bottom:8px">What’s your goal for today?</h2></label><input id="goal" data-k="goal" value="${esc(d.goal)}" placeholder="One thing that would make today a win"></div>
  ${prepCards()}
  <div class="card" id="five"><h2>My five for today</h2>${fiveCard()}</div></div>
  <div class="col">${routine()}</div></div>`;
}

// ---------- timer ----------
export function syncTimer() {
  const t = S.day.timer, b = S.settings.blocks, n = b.length; if (!t.running) return false;
  let left = Math.round((t.endsAt - Date.now()) / 1000), ch = false;
  while (left <= 0 && t.running) { ch = true; if (t.idx < n - 1) { t.idx++; S.day.step = t.idx; left += (+b[t.idx].min || 1) * 60; t.endsAt = Date.now() + left * 1000; } else { t.running = false; left = 0; S.day.routineDone = true; } }
  t.left = Math.max(0, left); return ch;
}
let audio = null;
export function chime() { try { if (!audio) return; [0, .25].forEach((dl, k) => { const o = audio.createOscillator(), g = audio.createGain(); o.frequency.value = k ? 880 : 660; g.gain.setValueAtTime(.2, audio.currentTime + dl); g.gain.exponentialRampToValueAtTime(.001, audio.currentTime + dl + 1); o.connect(g).connect(audio.destination); o.start(audio.currentTime + dl); o.stop(audio.currentTime + dl + 1); }); } catch (e) {} }
export const unlockAudio = () => { try { audio = audio || new AudioContext(); if (audio.state === 'suspended') audio.resume(); } catch (x) {} };
export function tick(render) {
  const t = S.day.timer; if (!t.running) return;
  if (syncTimer()) { chime(); saveDay(true); if (S.tab === 'today' && !S.dlg) render(); return; }
  const c = document.getElementById('clock'), a = document.getElementById('arc');
  if (c) c.textContent = Math.floor(t.left / 60) + ':' + pad(t.left % 60);
  if (a) a.setAttribute('stroke-dashoffset', 289 * (1 - t.left / ((+S.settings.blocks[t.idx].min || 1) * 60)));
}

export const actions = {
  go: (b, { render }) => { unlockAudio(); const d = S.day, t = d.timer;
    if (t.running) { syncTimer(); t.running = false; } else { if (t.left == null) t.left = (+S.settings.blocks[t.idx].min || 1) * 60; t.running = true; t.endsAt = Date.now() + t.left * 1000; S.openRoutine = true; }
    saveDay(true); render(); },
  reset: (b, { render }) => { const d = S.day; d.timer = { idx: d.step || 0, left: null, running: false, endsAt: 0 }; d.routineDone = false; saveDay(true); render(); },
  step: (b, { render }) => { const d = S.day, t = d.timer; d.step = +b.dataset.i; if (!t.running) { t.idx = d.step; t.left = null; } S.openRoutine = true; saveDay(); render(); },
  prio: (b, { render }) => { S.day.prio[+b.dataset.i].done = b.checked; saveDay(); render(); },
  prep5: (b, { render, toast }) => { const ev = S.plan.events.find(x => x.id === b.dataset.id); if (!ev) return; const slot = S.day.prio.findIndex(p => !p.t && !p.status); if (slot < 0) { toast('Your five are full. Finish or move one first.'); return; } S.day.prio[slot] = { t: ev.action, min: 0, done: false }; ev.actionDone = true; saveDay(); savePlan(); render(); },
  prepdone: (b, { render }) => { const ev = S.plan.events.find(x => x.id === b.dataset.id); if (ev) { ev.actionDone = true; savePlan(); render(); } },
  look: b => { const i = +b.dataset.i; S.dlg = { type: 'cal', step: 1, title: S.day.look[i], date: '', time: '', min: 60, src: { type: 'look', i } }; }
};

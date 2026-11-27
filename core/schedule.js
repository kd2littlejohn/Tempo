// Tempo's automatic timeline: fixed times stay put, flexible work is fitted around them.
// Logic carried over from Tempo 1 unchanged, except the routine length now follows the blocks.
import { S, CAL } from './state.js';
import { toMin, today, nowMin, fmt } from './util.js';

export const live = x => !x.status;
export const routineMinutes = () => S.settings.blocks.reduce((a, x) => a + (+x.min || 0), 0);

export function plan() {
  const st = S.settings, d = S.day, ds = toMin(st.wake) ?? 420, de = toMin(st.dayEnd) ?? 1260, b = Math.max(0, +st.buffer || 0);
  const isToday = S.date === today(), n = isToday ? nowMin() : -1;
  const rt = routineMinutes();
  const fixed = [{ id: 'routine', title: 'Morning routine', kind: 'routine', start: ds, end: ds + rt, done: d.routineDone, fixed: true }];
  d.appts.forEach(a => { const s = toMin(a.at); if (s != null) fixed.push({ id: a.id, title: a.t, kind: 'appt', start: s, end: s + Math.max(5, +a.min || 30), done: a.done, fixed: true }); });
  [['g', CAL.g], ['sq', CAL.sq]].forEach(([k, c]) => { if (c.date === S.date) c.events.forEach(ev => fixed.push({ id: ev.id, title: ev.t, kind: k === 'g' ? 'cal' : 'square', start: ev.s, end: Math.max(ev.e, ev.s + 5), done: !!(d.calDone || {})[ev.id], fixed: true })); });
  d.chores.filter(live).forEach(c => { const s = toMin(c.at); if (s != null) fixed.push({ id: c.id, title: c.t, kind: 'pinned', start: s, end: s + Math.max(5, +c.min || 15), done: c.done, fixed: true }); });
  fixed.sort((x, y) => x.start - y.start);
  const conflicts = [];
  for (let i = 0; i < fixed.length; i++) for (let j = i + 1; j < fixed.length; j++) if (fixed[j].start < fixed[i].end) conflicts.push([fixed[i].title, fixed[j].title]);
  const flex = [];
  d.prio.forEach((p, i) => { if (live(p) && p.t && +p.min > 0 && !p.done) flex.push({ id: 'p' + i, title: p.t, kind: i < 2 ? 'must' : 'call', min: +p.min }); });
  d.chores.filter(live).forEach(c => { if (toMin(c.at) == null && !c.done) flex.push({ id: c.id, title: c.t, kind: 'chore', min: Math.max(5, +c.min || 15) }); });
  const busyIv = fixed.map(f => [f.start - b, f.end + b]);
  let cursor = Math.max(ds, isToday ? Math.ceil(n / 5) * 5 : ds);
  const placed = [], nofit = [];
  flex.forEach(t => {
    let s = cursor, moved = true;
    while (moved) { moved = false; for (const [x, y] of busyIv) { if (s < y && s + t.min > x) { s = y; moved = true; } } }
    if (s + t.min <= de) { placed.push({ ...t, start: s, end: s + t.min }); busyIv.push([s, s + t.min + b]); cursor = s + t.min + b; }
    else nofit.push(t);
  });
  const timeline = [...fixed, ...placed].sort((x, y) => x.start - y.start);
  const late = isToday ? timeline.filter(t => t.fixed && !t.done && t.end <= n && t.kind !== 'routine') : [];
  const over = fixed.filter(f => f.kind !== 'routine' && f.end > de);
  return { timeline, nofit, conflicts, late, over, isToday, n };
}
export function whatsNext(p) {
  const it = p.timeline.find(t => !t.done && t.end > p.n);
  if (!it) return p.nofit.length ? { lab: 'What’s next?', what: 'Your open time is full', when: p.nofit.length + ' item' + (p.nofit.length > 1 ? 's' : '') + ' won’t fit. Move something on My day.' } : { lab: 'What’s next?', what: 'You’re all clear', when: 'Add a priority, chore or appointment.' };
  const now = p.isToday && it.start <= p.n;
  return { lab: now ? 'Right now' : 'What’s next?', what: it.title, when: now ? 'Until ' + fmt(it.end) : 'At ' + fmt(it.start) + ' · ' + (it.end - it.start) + ' min', id: it.id };
}
export const prepsFor = dt => S.plan.events.filter(e => e.prep && e.action && !e.actionDone && e.prep <= dt && dt <= e.date);

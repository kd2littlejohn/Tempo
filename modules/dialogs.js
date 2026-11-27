// Pop-up dialogs: add to calendar, confirm, move entries into an account, import a backup.
import { S } from '../core/state.js';
import { esc, nice, fmt, toMin, rid } from '../core/util.js';
import { gLink, downloadIcs } from '../core/ics.js';
import { saveDay, savePlan } from '../core/docs.js';
import { welcomeHTML } from './profile.js';

const wrap = (label, inner, center) => `<div class="dlg" role="dialog" aria-modal="true" aria-label="${esc(label)}"${center ? ' style="align-items:center"' : ''}>${inner}</div>`;
export function dlgHTML() {
  const x = S.dlg;
  if (!x) return S.welcomeOpen ? welcomeHTML() : '';
  if (x.type === 'confirm') return wrap('Confirm', `<div class="card stack"><h2 style="margin:0">Are you sure?</h2><p style="margin:0">${esc(x.msg)}</p><button data-act="dlgok">${esc(x.ok)}</button><button class="ghost" data-act="dlgclose">Cancel</button></div>`, true);
  if (x.type === 'move') return wrap('Move entries', `<div class="card stack"><h2 style="margin:0">Bring your entries along?</h2><p style="margin:0">This device already has Tempo entries saved without an account. Move them into <b>${esc(x.email)}</b> so they sync to your other devices?</p><p class="muted" style="margin:0">If the account already has an entry for the same day, the most recently edited copy is used and the other is kept safely on the server. Your cycle log moves too, but stays on this device only.</p><button class="sage" data-act="movey">Move them into my account</button><button class="ghost" data-act="moven">Keep them separate</button></div>`, true);
  if (x.type === 'import') return wrap('Import', `<div class="card stack"><h2 style="margin:0">Import ${esc(x.count)} item${x.count === 1 ? '' : 's'}</h2><p style="margin:0">From a backup saved ${esc(x.saved ? new Date(x.saved).toLocaleString() : 'earlier')}.</p><p class="muted" style="margin:0"><b>Add to what’s here</b> keeps everything already in Tempo and fills in the rest. <b>Replace everything</b> makes Tempo match the file exactly. Either way you can undo it from More.</p><button class="sage" data-act="impmerge">Add to what’s here</button><button class="ghost" data-act="impreplace">Replace everything</button><button class="ghost" data-act="dlgclose">Cancel</button></div>`, true);
  if (x.type === 'cal' && x.step === 2) return wrap('Added', `<div class="card"><h2>Added to Tempo</h2><p style="margin-top:0"><b>${esc(x.title)}</b><br>${esc(nice(x.date))}${x.time ? ' at ' + esc(fmt(toMin(x.time))) : ''}</p><p class="muted">Also put it on your phone or Google Calendar:</p><div class="stack"><a class="btn sage" href="${esc(gLink(x))}" target="_blank" rel="noopener">Open in Google Calendar</a><button class="ghost" data-act="dlgics">Download calendar event</button><button class="ghost" data-act="dlgclose">Done</button></div></div>`);
  return wrap('Add to calendar', `<form class="card stack" id="dlgform"><h2 style="margin:0">Add to calendar</h2>
  <label><span class="lbl">What</span><input name="title" required value="${esc(x.title)}"></label>
  <div class="addgrid"><label><span class="lbl">Date</span><input name="date" type="date" value="${esc(x.date || '')}"></label><label><span class="lbl">Time (optional)</span><input name="time" type="time" value="${esc(x.time || '')}"></label><label><span class="lbl">Minutes</span><input name="min" type="number" min="15" step="15" value="${esc(x.min || 60)}"></label></div>
  <p class="muted" style="margin:0">No date yet? Save it to Make a Plan and pick one later.</p>
  <button type="submit" name="go" value="add">Confirm and add</button>${x.src && x.src.type === 'mp' ? '' : '<button type="submit" class="ghost" name="go" value="mp" formnovalidate>Save to Make a Plan</button>'}<button type="button" class="ghost" data-act="dlgclose">Cancel</button></form>`);
}

let moveResolve = null;
export const askMove = email => new Promise(res => { moveResolve = res; S.dlg = { type: 'move', email }; document.dispatchEvent(new Event('tempo:render')); });

export const actions = {
  dlgclose: (b, { render }) => { S.dlg = null; render(); },
  dlgics: () => { if (S.dlg) downloadIcs(S.dlg); },
  dlgok: (b, ctx) => { const x = S.dlg; S.dlg = null; if (x && x.fn) x.fn(ctx); ctx.render(); },
  movey: (b, { render }) => { S.dlg = null; render(); if (moveResolve) { moveResolve(true); moveResolve = null; } },
  moven: (b, { render }) => { S.dlg = null; render(); if (moveResolve) { moveResolve(false); moveResolve = null; } }
};
export const forms = {
  dlgform: (v, { render, toast }, e) => {
    const x = S.dlg, d = S.day, P = S.plan, go = (e.submitter && e.submitter.value) || 'add', title = String(v.get('title') || x.title).trim(), date = String(v.get('date') || ''), time = String(v.get('time') || ''), min = +v.get('min') || 60;
    if (go === 'mp' || !date) {
      if (x.src && x.src.type === 'mp' && !date) { toast('Pick a date to add it to your calendar.'); return; }
      P.makePlan.push({ id: rid(), t: title, from: S.date }); if (x.src && x.src.type === 'look') { d.lookPlanned[x.src.i] = 'In Make a Plan'; saveDay(); } savePlan(); S.dlg = null; render(); return;
    }
    P.events.push({ id: rid(), title, type: 'personal', date, time, prep: '', action: '', actionDone: false });
    if (x.src && x.src.type === 'look') { d.lookPlanned[x.src.i] = nice(date); saveDay(); }
    if (x.src && x.src.type === 'mp') P.makePlan = P.makePlan.filter(m => m.id !== x.src.id);
    savePlan(); S.dlg = { type: 'cal', step: 2, title, date, time, min }; render();
  }
};

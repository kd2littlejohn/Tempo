// More: profile, account & sync, people (owner), past days, routine, prompts, day settings, your data, privacy.
import { S, BLOCK_KINDS, defDay, sampleDay } from '../core/state.js';
import { esc, nice, okPhoto, today } from '../core/util.js';
import { saveSettings, saveDay, openDate, importDocs, loadAll, flushAll } from '../core/docs.js';
import { saveFile } from '../core/ics.js';
import * as store from '../core/store.js';
import * as auth from '../core/auth.js';
import { cfg, setCfg, clearCfg, setupLink, call, errText } from '../core/api.js';
import { avatar } from './profile.js';

export const ACC = { devices: null, people: null, busy: '', msg: '' };
const VERSION = '2.0.0';

export function syncLine() {
  const s = store.SYNC, m = store.getMode();
  if (m === 'none') return 'Not saving in this browser. Private browsing may be on.';
  if (m === 'guest') return 'Saved on this device.';
  if (s.st === 'expired') return '⚠ Signed out on this device. Sign in again to keep syncing. Your entries are safe here.';
  if (s.st === 'error') return '⚠ ' + (s.err || 'Couldn’t sync') + (s.pending ? ' · ' + s.pending + ' waiting' : '');
  if (s.st === 'offline') return 'Offline. Changes are saved here and will sync' + (s.pending ? ' (' + s.pending + ' waiting)' : '') + '.';
  if (s.st === 'connecting') return 'Connecting…';
  if (s.pending) return 'Saving…';
  return 'Synced' + (s.at ? ' ' + new Date(s.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '') + ' · ' + esc((store.account() || {}).email || '');
}

function accountCard() {
  const c = cfg(), a = store.account(), m = store.getMode();
  let body;
  if (m === 'none') body = '<p class="muted" style="margin:0">This browser isn’t letting Tempo save anything, so sign-in is off. Open Tempo in a normal (not private) window.</p>';
  else if (!c) body = `<p class="muted" style="margin-top:0">Sign in to back up your entries and sync them across your phone, tablet and computer. This device needs Tempo’s two connection values first. Open the setup link Shan sent you, or paste the values here.</p>
    <label><span class="lbl">Apps Script web app URL</span><input id="cfgurl" placeholder="https://script.google.com/macros/s/…/exec" inputmode="url" autocomplete="off"></label>
    <label style="margin-top:8px;display:block"><span class="lbl">Google client ID</span><input id="cfgcid" placeholder="…apps.googleusercontent.com" autocomplete="off"></label>
    <button style="margin-top:10px" data-act="cfgsave">Connect this device</button><p class="muted">Both values are public by design. Tempo’s secrets stay inside Apps Script.</p>`;
  else if (!a) body = `<p class="muted" style="margin-top:0">Sign in with Google to back up your entries and sync them across your devices. You can keep using Tempo without an account; entries then stay on this device only.</p><div id="gbtn" class="gbtn"></div>${ACC.msg ? `<p class="note">${esc(ACC.msg)}</p>` : ''}
    <details style="margin-top:10px"><summary class="muted" style="cursor:pointer">Connection settings</summary><p class="muted">This device is connected to Tempo’s server.</p><button class="ghost small" data-act="cfgclear">Disconnect this device</button></details>`;
  else {
    const exp = store.SYNC.st === 'expired';
    body = `<div class="row2" style="flex-wrap:nowrap">${avatar()}<div><b>${esc(a.name || S.settings.profile.name || 'Signed in')}</b><div class="muted">${esc(a.email)}${a.owner ? ' · owner' : ''}</div></div></div>
    <p class="muted" id="syncline">${syncLine()}</p>
    ${exp ? `<div id="gbtn" class="gbtn"></div>${ACC.msg ? `<p class="note">${esc(ACC.msg)}</p>` : ''}` : ''}
    <div class="row2"><button class="small" data-act="syncnow" ${ACC.busy ? 'disabled' : ''}>${ACC.busy === 'sync' ? 'Syncing…' : 'Sync now'}</button><button class="ghost small" data-act="devices">Signed-in devices</button><button class="ghost small" data-act="copysetup">Copy setup link</button></div>
    ${ACC.devices ? `<div class="stack" style="margin-top:10px">${ACC.devices.map(d => `<div class="row2 item" style="justify-content:space-between;flex-wrap:nowrap"><span><b>${esc(d.label)}</b><br><span class="muted">${d.current ? 'This device · ' : ''}last used ${esc(new Date(d.last).toLocaleDateString())}</span></span>${d.current ? '' : `<button class="ghost small" data-act="revoke" data-id="${esc(d.sid)}">Sign out</button>`}</div>`).join('')}</div>` : ''}
    <div class="row2" style="margin-top:12px"><button class="ghost small" data-act="signout">Sign out</button><button class="ghost small" data-act="signoutwipe">Sign out &amp; remove from this device</button></div>
    <p class="muted">Use “remove from this device” on a shared tablet or computer. Your entries stay safe in your account. The cycle log is never removed by signing out because it lives only on this device.</p>`;
  }
  return `<div class="card" id="acct"><h2>Account &amp; sync</h2>${body}</div>`;
}
function peopleCard() {
  const a = store.account(); if (!a || !a.owner) return '';
  const P = ACC.people;
  return `<div class="card"><h2>People who can use Tempo</h2><p class="muted" style="margin-top:-6px">Only these Google accounts can sign in. Each person’s entries are separate and private to her inside Tempo.</p>
  ${P ? P.map(p => `<div class="row2 item" style="justify-content:space-between;flex-wrap:nowrap"><span><b>${esc(p.email)}</b><br><span class="muted">${p.owner ? 'Owner' : p.joined ? 'Signed in' : 'Not signed in yet'}</span></span>${p.owner ? '' : `<button class="ghost small" data-act="pplrm" data-id="${esc(p.email)}">Remove</button>`}</div>`).join('') : '<p class="muted">Loading…</p>'}
  <form id="addPerson" class="row2" style="flex-wrap:nowrap;margin-top:10px"><input name="email" type="email" required placeholder="Their Google account email" aria-label="Email to add"><button type="submit" style="flex:none">Add</button></form>
  <p class="muted">Then send them the setup link (Account &amp; sync › Copy setup link). Removing someone signs them out everywhere; their entries stay in the sheet until you delete them.</p>
  <div class="row2"><button class="ghost small" data-act="drivebackup">Back up everyone to Drive now</button></div></div>`;
}
function routineCard() {
  const b = S.settings.blocks;
  return `<div class="card"><h2>Morning routine</h2><div class="stack">${b.map((x, i) => `<div class="row2" style="flex-wrap:nowrap"><input data-s="blocks.${i}.name" value="${esc(x.name)}" style="flex:1" aria-label="Block ${i + 1} name"><input class="mins" type="number" min="1" data-s="blocks.${i}.min" value="${esc(x.min)}" aria-label="Minutes"><button class="ghost small" data-act="blkrm" data-i="${i}" ${b.length < 2 ? 'disabled' : ''} aria-label="Remove ${esc(x.name)}" style="flex:none">✕</button></div>
  <label class="row2" style="margin:-4px 0 6px;gap:8px"><span class="lbl" style="margin:0">Shows</span><select data-s="blocks.${i}.kind" data-re="1" style="width:auto">${Object.entries(BLOCK_KINDS).map(([k, l]) => `<option value="${k}" ${x.kind === k ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select></label>`).join('')}</div>
  <div class="row2"><button class="ghost small" data-act="blkadd" ${b.length >= 8 ? 'disabled' : ''}>Add a block</button></div><p class="muted">Total ${b.reduce((a, x) => a + (+x.min || 0), 0)} min</p></div>`;
}
export function moreView() {
  const st = S.settings, past = st.dates.filter(d => d !== S.date).slice(-21).reverse(), m = store.getMode();
  const privacy = m === 'acct' ? 'You’re signed in, so your entries are saved on this device and synced to Tempo’s private Google Sheet, which belongs to Shan’s Google account. Tempo only ever shows each person her own entries, and every request is checked on the server. Because the sheet is in Shan’s Google Drive, Shan could open it there directly. The cycle log is never sent; it stays on this device.'
    : m === 'guest' ? 'Everything you enter stays on this device only. Nothing is sent anywhere. Entries are lost if you delete Tempo from your home screen, clear your browser data, or switch phones, so sign in to sync, or make a backup now and then.'
    : 'Saving isn’t available in this browser, so entries clear when you close it.';
  return `<div class="cols"><div class="col">
  <div class="card"><h2>Profile</h2><div class="row2" style="flex-wrap:nowrap;align-items:center">${avatar(true)}<div class="stack" style="flex:1"><label><span class="lbl">Name on your welcome screen</span><input data-s="profile.name" data-re="1" maxlength="40" value="${esc(st.profile.name)}" placeholder="Your name"></label><div class="row2"><label class="btn ghost small" style="cursor:pointer">${okPhoto(S.photo) ? 'Change photo' : 'Add photo'}<input type="file" accept="image/*" class="photoIn" style="display:none"></label>${okPhoto(S.photo) ? '<button class="ghost small" data-act="nophoto">Remove photo</button>' : ''}</div></div></div><p class="muted">Your name and photo stay with your own entries, so each person sets her own.</p></div>
  ${accountCard()}${peopleCard()}
  <div class="card"><h2>Past days</h2><div class="past">${past.length ? past.map(d => `<button class="ghost small" data-act="goto" data-d="${esc(d)}">${esc(nice(d))}</button>`).join('') : '<span class="muted">Days you’ve saved show here. You can also pick any date at the top.</span>'}</div></div>
  <div class="card"><h2>Your data</h2><p class="muted" style="margin-top:0">A backup file holds all your entries, including the cycle log. Keep it somewhere private.</p>
  <div class="row2" style="margin-bottom:10px"><button class="small" data-act="backup">Back up my entries</button><label class="btn ghost small" style="cursor:pointer">Import a backup<input type="file" id="restore" accept=".json,application/json" style="display:none"></label>${store.hasSnapshot() ? '<button class="ghost small" data-act="undoimport">Undo last import</button>' : ''}</div>
  <p class="muted">Moving from the first Tempo? Open the old Tempo, choose More › Back up my entries, then import that file here.</p>
  <div class="row2"><button class="ghost small" data-act="sample">Load sample day</button><button class="ghost small" data-act="clear">Clear this day</button></div></div>
  </div><div class="col">
  ${routineCard()}
  <div class="card"><h2>Journal prompts</h2><div class="stack">${['grat', 'intent', 'look', 'free'].map(k => `<input data-s="prompts.${k}" value="${esc(st.prompts[k])}" aria-label="Prompt name">`).join('')}</div></div>
  <div class="card"><h2>My day</h2><div class="addgrid"><label><span class="lbl">Wake-up</span><input type="time" data-s="wake" value="${esc(st.wake)}"></label><label><span class="lbl">Day ends</span><input type="time" data-s="dayEnd" value="${esc(st.dayEnd)}"></label><label><span class="lbl">Buffer (min)</span><input type="number" min="0" step="5" data-s="buffer" value="${esc(st.buffer)}"></label></div></div>
  <div class="card"><h2>Calendars</h2><p class="muted" style="margin-top:0">${m === 'acct' ? 'Connect Google Calendar from the Calendars card on My day. Tempo only reads it; it never changes your calendars.' : 'Sign in to show your Google Calendar on My day.'} To send a plan to your phone calendar, use Add to calendar; it opens Google Calendar or downloads a calendar event.</p></div>
  <div class="card"><h2>Saving &amp; privacy</h2><p class="muted" style="margin-top:0">${privacy}</p></div>
  <p class="muted" style="text-align:center">Tempo ${VERSION}</p></div></div>`;
}
export function afterRender() { const el = document.getElementById('gbtn'); if (el) auth.renderButton(el, (store.account() || {}).email); }
export function loadOwnerData(render) { const a = store.account(); if (S.tab === 'more' && a && a.owner && !ACC.people && store.SYNC.st !== 'expired') call('people').then(r => { ACC.people = r.people || []; render(); }).catch(() => { ACC.people = []; render(); }); }

let pendingImport = null;
export async function onRestoreFile(file, { render, toast }) {
  try { const j = JSON.parse(await file.text()); const docs = store.parseBackup(j); const n = Object.keys(docs).length; if (!n) throw 0; pendingImport = docs; S.dlg = { type: 'import', count: n, saved: j.saved }; render(); }
  catch (x) { toast('That file isn’t a Tempo backup.'); }
}
const arm = (b, label) => { if (b.dataset.armed) return true; b.dataset.armed = 1; const o = b.textContent; b.textContent = label; setTimeout(() => { if (b.isConnected) { delete b.dataset.armed; b.textContent = o; } }, 3500); return false; };

export const actions = {
  goto: (b, { render }) => { openDate(b.dataset.d); S.tab = 'today'; render(); },
  blkadd: (b, { render }) => { if (S.settings.blocks.length >= 8) return; S.settings.blocks.push({ name: 'New block', min: 10, kind: 'custom' }); saveSettings(); render(); },
  blkrm: (b, { render }) => { const bl = S.settings.blocks; if (bl.length < 2) return; bl.splice(+b.dataset.i, 1); const t = S.day.timer; if (!t.running) { t.idx = 0; t.left = null; S.day.step = 0; } saveSettings(); saveDay(); render(); },
  backup: (b, { toast }) => { flushAll(); saveFile('tempo-backup-' + today() + '.json', JSON.stringify(store.exportAll())); toast('Backup saved to your Files or Downloads.'); },
  impmerge: (b, ctx) => { if (!pendingImport) return; importDocs(pendingImport, 'merge'); pendingImport = null; S.dlg = null; ctx.render(); ctx.toast('Imported. Everything already here was kept.'); ctx.afterData(); },
  impreplace: (b, ctx) => { if (!pendingImport) return; importDocs(pendingImport, 'replace'); pendingImport = null; S.dlg = null; ctx.render(); ctx.toast('Imported. Tempo now matches the backup.'); ctx.afterData(); },
  undoimport: (b, ctx) => ctx.confirm('Put Tempo back the way it was before the last import?', 'Undo import', c => { const j = store.takeSnapshot(); if (!j) return; importDocs(store.parseBackup(j), 'replace'); store.takeSnapshot(); c.toast('Import undone.'); c.afterData(); }),
  sample: (b, ctx) => ctx.confirm('Replace this day with a sample day? What’s on ' + nice(S.date) + ' now will be replaced.', 'Load sample day', c => { const keep = S.day.timer; S.day = sampleDay(); S.day.timer = keep; saveDay(true); S.tab = 'day'; }),
  clear: (b, ctx) => ctx.confirm('Clear everything on ' + nice(S.date) + '? This can’t be undone unless you have a backup.', 'Clear this day', () => { S.day = defDay(); saveDay(true); }),
  cfgsave: (b, { render, toast }) => { try { setCfg(document.getElementById('cfgurl').value.trim(), document.getElementById('cfgcid').value.trim()); ACC.msg = ''; render(); toast('This device is connected. Sign in with Google.'); } catch (e) { toast(errText(e)); } },
  cfgclear: (b, { render }) => { if (!arm(b, 'Tap again to disconnect')) return; clearCfg(); render(); },
  copysetup: async (b, { toast }) => { const l = setupLink(); try { await navigator.clipboard.writeText(l); toast('Setup link copied. Send it to anyone you’ve added.'); } catch (e) { toast(l); } },
  syncnow: async (b, { render }) => { ACC.busy = 'sync'; render(); await store.syncNow(); ACC.busy = ''; render(); },
  devices: async (b, { render, toast }) => { if (ACC.devices) { ACC.devices = null; render(); return; } try { ACC.devices = (await call('sessions')).sessions || []; render(); } catch (e) { toast(errText(e)); } },
  revoke: async (b, { render, toast }) => { try { await call('session_revoke', { sid: b.dataset.id }); ACC.devices = (await call('sessions')).sessions || []; render(); } catch (e) { toast(errText(e)); } },
  signout: async (b, ctx) => { await auth.signOut(false); ACC.devices = null; ACC.people = null; loadAll(); ctx.render(); ctx.toast('Signed out. Your account’s entries are still saved on this device for when you sign back in.'); },
  signoutwipe: async (b, ctx) => { if (!arm(b, 'Tap again: remove my entries from this device')) return; try { await auth.signOut(true); ACC.devices = null; ACC.people = null; loadAll(); ctx.render(); ctx.toast('Signed out and removed from this device.'); } catch (e) { ctx.toast(e.code === 'unsynced' ? 'Some changes haven’t reached your account yet. Connect to the internet and try again.' : errText(e)); } },
  pplrm: (b, ctx) => ctx.confirm('Remove ' + b.dataset.id + '? They’ll be signed out everywhere and won’t be able to sign in.', 'Remove', async c => { try { ACC.people = (await call('people_remove', { email: b.dataset.id })).people; c.render(); } catch (e) { c.toast(errText(e)); } }),
  drivebackup: async (b, { toast }) => { b.disabled = true; try { const r = await call('backup_now'); toast('Backed up ' + (r.files || 0) + ' account' + (r.files === 1 ? '' : 's') + ' to Drive.'); } catch (e) { toast(errText(e)); } b.disabled = false; }
};
export const forms = {
  addPerson: async (v, { render, toast }) => { try { ACC.people = (await call('people_add', { email: String(v.get('email') || '').trim() })).people; render(); toast('Added. Send them the setup link.'); } catch (e) { toast(errText(e)); } }
};

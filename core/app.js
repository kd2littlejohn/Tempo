// Tempo app shell: rendering, navigation, events, sync timing and start-up.
import { S, CAL } from './state.js';
import { $, esc, fmt, toMin, setPath, isTyping, today } from './util.js';
import { plan } from './schedule.js';
import * as store from './store.js';
import * as auth from './auth.js';
import * as cal from './calendar.js';
import { readSetupLink, cfg, call } from './api.js';
import { loadAll, saveDay, saveSettings, savePlan, saveHard, saveMeals, openDate, applyRemote, flushAll } from './docs.js';
import * as today_ from '../modules/today.js';
import * as day from '../modules/day.js';
import * as checkin from '../modules/checkin.js';
import * as planMod from '../modules/plan.js';
import * as more from '../modules/more.js';
import * as profile from '../modules/profile.js';
import * as dialogs from '../modules/dialogs.js';

const ICONS = { today: '<path d="M12 3v2M5 12H3M21 12h-2M6 6l1.4 1.4M18 6l-1.4 1.4M4 17h16M7 17a5 5 0 0 1 10 0"/>', day: '<path d="M5 6h14M5 12h14M5 18h9"/>', plan: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>', checkin: '<circle cx="12" cy="12" r="8"/><path d="M12 8v4l3 2"/>', more: '<circle cx="6" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="18" cy="12" r="1.5"/>' };
const TABS = [['today', 'Today'], ['day', 'My day'], ['plan', 'Plan'], ['checkin', 'Check-in'], ['more', 'More']];
const VIEWS = { today: today_.todayView, day: day.dayView, plan: () => planMod.planView(render), checkin: checkin.checkinView, more: more.moreView };
const ACTIONS = { ...today_.actions, ...day.actions, ...checkin.actions, ...planMod.actions, ...more.actions, ...profile.actions, ...dialogs.actions };
const FORMS = { ...day.forms, ...planMod.forms, ...more.forms, ...profile.forms, ...dialogs.forms };
const notified = {};
let toastT = null, deferred = false;

function renderNav() { $('#nav').innerHTML = TABS.map(([k, l]) => `<button data-tab="${k}" class="${S.tab === k ? 'on' : ''}" aria-current="${S.tab === k ? 'page' : 'false'}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[k]}</svg>${l}</button>`).join(''); }
export function renderTop() {
  const p = plan(); let h = '';
  if (store.SYNC.st === 'expired') h += `<div class="banner">Signed out on this device. Your entries are safe here.<button class="small" data-tab="more" data-goto="acct">Sign in</button></div>`;
  if (p.isToday && !S.day.ci.done && p.n >= (toMin(S.settings.checkin) ?? 720) && S.tab !== 'checkin') h += `<div class="banner">It’s check-in time<button class="small" data-tab="checkin">Check in</button></div>`;
  if (p.isToday) S.day.chores.filter(c => !c.status).forEach(c => { const s = toMin(c.at); if (s == null || c.done || !(+c.remind)) return; if (p.n >= s - c.remind && p.n < s + (+c.min || 15)) { if (!notified[c.id]) { notified[c.id] = 1; today_.chime(); } h += `<div class="banner">Reminder: ${esc(c.t)} at ${esc(fmt(s))}<button class="small" data-act="chdone" data-id="${esc(c.id)}">Done</button></div>`; } });
  $('#top').innerHTML = h;
}
export function paintStatus() {
  const s = store.SYNC, m = store.getMode();
  const dot = m !== 'acct' ? 'local' : s.st === 'expired' || s.st === 'error' ? 'err' : s.st === 'offline' ? 'off' : s.pending || s.st === 'connecting' ? 'busy' : 'ok';
  const el = $('#status'); if (el) { el.innerHTML = `<span class="dot ${dot}" aria-hidden="true"></span>${more.syncLine()}`; el.dataset.state = dot; }
  const sl = document.getElementById('syncline'); if (sl) sl.innerHTML = more.syncLine();
}
export function render() {
  if (S.ready && !S.settings.profile.name && !S.dlg && !S.welcomeOpen && !S.skipWelcome) S.welcomeOpen = true;
  if (S.welcomeOpen && S.settings.profile.name) S.welcomeOpen = false;
  deferred = false;
  renderNav(); renderTop();
  $('#main').innerHTML = VIEWS[S.tab]();
  $('#date').value = S.date; renderDlg(); paintStatus(); more.afterRender(); more.loadOwnerData(render);
}
function renderDlg() { $('#dlg').innerHTML = dialogs.dlgHTML(); }
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4200); }
function confirm(msg, ok, fn) { S.dlg = { type: 'confirm', msg, ok, fn }; renderDlg(); }
const ctx = { render, renderTop, renderDlg, toast, confirm, afterData: () => { if (store.getMode() === 'acct') store.push(); } };

// ---------- events ----------
document.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.k) { setPath(S.day, t.dataset.k, t.type === 'number' ? (+t.value || 0) : t.value); saveDay(); if (/^look\./.test(t.dataset.k)) { const b = t.parentElement.querySelector('button[data-act=look]'); if (b) b.disabled = !t.value; } }
  if (t.dataset.s) { let v = t.value; if (t.type === 'number') v = Math.max(t.dataset.s === 'buffer' ? 0 : 1, +v || 0); setPath(S.settings, t.dataset.s, v); saveSettings(); }
  if (t.dataset.ml) { setPath(S.meals, t.dataset.ml, t.value); saveMeals(); if (/\.ing$/.test(t.dataset.ml)) { const b = t.parentElement.querySelector('button[data-act=toGro]'); if (b) b.disabled = !t.value; } }
  if (t.dataset.h) { setPath(S.hard, t.dataset.h, t.value); saveHard(); }
});
document.addEventListener('change', e => {
  const t = e.target;
  planMod.onChange(t);
  if (t.id === 'restore' && t.files && t.files[0]) { more.onRestoreFile(t.files[0], ctx); t.value = ''; return; }
  if (t.classList && t.classList.contains('photoIn') && t.files && t.files[0]) { profile.onPhoto(t.files[0], ctx); return; }
  if (t.id === 'date') { if (t.value) { openDate(t.value); render(); cal.loadCal(render); } return; }
  // Redraw after a setting changes, but never while the person has moved on to type in another field.
  if (t.dataset.re || t.dataset.s || (t.dataset.ml && t.tagName === 'SELECT')) setTimeout(() => { if (isTyping()) deferred = true; else render(); }, 0);
});
document.addEventListener('focusout', () => { setTimeout(() => { if (deferred && !isTyping()) render(); }, 50); });
document.addEventListener('toggle', e => { if (e.target.id === 'routine') S.openRoutine = e.target.open; }, true);
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-tab],[data-act],[data-sub]'); if (!b) return;
  if (b.dataset.tab) { S.tab = b.dataset.tab; S.moving = null; render(); if (b.dataset.goto) { const g = document.getElementById(b.dataset.goto); if (g) g.scrollIntoView(); } else scrollTo(0, 0); return; }
  if (b.dataset.sub) { S.sub = b.dataset.sub; render(); return; }
  const fn = ACTIONS[b.dataset.act]; if (!fn) return;
  await fn(b, ctx);
  renderDlg();
});
document.addEventListener('submit', async e => {
  const f = e.target, fn = FORMS[f.id]; e.preventDefault(); if (!fn) return;
  await fn(new FormData(f), ctx, e);
});
document.addEventListener('tempo:render', () => render());

// ---------- timers ----------
setInterval(() => today_.tick(render), 1000);
setInterval(() => { if (!isTyping()) renderTop(); }, 20000);

// ---------- sync ----------
function onRemote(keys) { applyRemote(keys); if (isTyping() || S.dlg) deferred = true; else { const y = scrollY; render(); scrollTo(0, y); } }
store.on('change', onRemote);
store.on('status', paintStatus);
async function syncCycle() { if (store.getMode() !== 'acct' || store.SYNC.st === 'expired') return; await store.pull(); await store.push(); }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') { syncCycle(); cal.loadCal(render); } else { flushAll(); store.push(); } });
addEventListener('online', () => syncCycle());
addEventListener('pagehide', () => flushAll());
setInterval(() => { if (document.visibilityState === 'visible') syncCycle(); }, 60000);

auth.setHooks({
  askMove: email => dialogs.askMove(email),
  done: async () => { more.ACC.msg = ''; more.ACC.people = null; loadAll(); render(); toast('Signed in. Syncing your entries…'); await store.syncNow(); loadAll(); render(); cal.loadCal(render); },
  fail: msg => { more.ACC.msg = msg; S.tab = 'more'; render(); toast(msg); }
});

// ---------- start ----------
export async function start() {
  const mode = store.init();
  const connected = readSetupLink();
  if (connected || store.getMode() === 'acct') S.skipWelcome = true;   // a new device joining an account gets its name from the account
  loadAll(); S.ready = true;
  render();
  if (connected) { S.tab = 'more'; render(); toast('Tempo is connected on this device. Sign in with Google to sync.'); }
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  if (auth.resumeRedirect()) { toast('Finishing sign-in…'); return; }
  if (mode === 'acct' && cfg()) {
    paintStatus();
    try { const r = await call('me'); store.updateAccount(r.me); } catch (e) {}
    await syncCycle(); cal.loadCal(render);
  }
}

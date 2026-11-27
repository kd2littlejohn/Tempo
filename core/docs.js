// Loading and saving Tempo's documents, plus one-time upgrades from Tempo 1.
import { S, CAL, defPlan, defHard, defMeals, normSettings, normDay } from './state.js';
import * as store from './store.js';
import { weekKey, okPhoto, today } from './util.js';

const timers = {};
// Saves are batched per document so typing doesn't write on every key press.
function save(key, getObj, now) {
  clearTimeout(timers[key]);
  const run = () => { delete timers[key]; store.set(key, getObj()); };
  if (now) run(); else timers[key] = setTimeout(run, 400);
}
export function flushAll() { Object.keys(timers).forEach(k => { clearTimeout(timers[k]); }); const ks = Object.keys(timers); ks.forEach(k => delete timers[k]); saveAllOpen(ks); }
function saveAllOpen(keys) {
  keys.forEach(k => {
    if (k === 'settings') store.set(k, S.settings); else if (k === 'plan') store.set(k, S.plan); else if (k === 'hard75') store.set(k, S.hard);
    else if (k === 'cycle') store.set(k, S.cycle); else if (k === 'photo') store.set(k, { d: S.photo });
    else if (k.startsWith('day-') && k === 'day-' + S.date) store.set(k, S.day);
    else if (k.startsWith('meals-') && k === 'meals-' + weekKey(S.date)) store.set(k, S.meals);
  });
}
export const hasPending = () => Object.keys(timers).length > 0;

export function markDate(k) { if (!S.settings.dates.includes(k)) { S.settings.dates.push(k); S.settings.dates.sort(); saveSettings(); } }
export const saveSettings = now => save('settings', () => S.settings, now);
export function saveDay(now) { markDate(S.date); const k = 'day-' + S.date, d = S.day; save(k, () => d, now); }
export const savePlan = now => save('plan', () => S.plan, now);
export const saveHard = now => save('hard75', () => S.hard, now);
export const saveCycle = () => save('cycle', () => S.cycle, true);
export const savePhoto = () => { if (S.photo) save('photo', () => ({ d: S.photo }), true); else store.del('photo'); };
export function saveMeals(now) { const k = 'meals-' + weekKey(S.date), m = S.meals; save(k, () => m, now); }
export const saveDayFor = (date, obj) => { store.set('day-' + date, obj); markDate(date); };
export const loadDay = date => normDay(store.get('day-' + date));
export const loadMeals = wk => ({ ...defMeals(), ...(store.get('meals-' + wk) || {}) });

export function openDate(dt) {
  flushAll();
  S.date = dt; S.month = dt.slice(0, 7); S.pday = dt; S.day = loadDay(dt); S.meals = loadMeals(weekKey(dt)); S.moving = null; CAL.week = null;
}

// Loads everything for the current space and upgrades Tempo 1 data in place.
export function loadAll() {
  const st = store.get('settings');
  S.settings = normSettings(st);
  // Tempo 1 kept the profile photo inside settings; it now has its own document (stored in Drive when synced).
  if (st && st.profile && okPhoto(st.profile.photo) && !store.get('photo')) store.set('photo', { d: st.profile.photo });
  if (st && st.profile && st.profile.photo) store.set('settings', S.settings);
  const ph = store.get('photo'); S.photo = ph && okPhoto(ph.d) ? ph.d : '';
  const pl = store.get('plan');
  S.plan = { ...defPlan(), ...(pl || {}) };
  // Tempo 1 kept every week's meals in one ever-growing plan document; each week now has its own.
  if (pl && pl.meals && typeof pl.meals === 'object') {
    Object.entries(pl.meals).forEach(([wk, m]) => { if (/^\d{4}-\d{2}-\d{2}$/.test(wk) && !store.get('meals-' + wk)) store.set('meals-' + wk, { ...defMeals(), ...m }); });
    delete S.plan.meals; store.set('plan', S.plan);
  }
  S.hard = { ...defHard(), ...(store.get('hard75') || {}) };
  const cy = store.get('cycle'); S.cycle = cy && Array.isArray(cy.entries) ? cy : { entries: [] };
  openDate(S.date || today());
}

// Another device changed some documents: refresh what's on screen.
export function applyRemote(keys) {
  const k = new Set(keys);
  if (k.has('settings')) S.settings = normSettings(store.get('settings'));
  if (k.has('plan')) S.plan = { ...defPlan(), ...(store.get('plan') || {}) };
  if (k.has('hard75')) S.hard = { ...defHard(), ...(store.get('hard75') || {}) };
  if (k.has('photo')) { const ph = store.get('photo'); S.photo = ph && okPhoto(ph.d) ? ph.d : ''; }
  if (k.has('day-' + S.date) && !timers['day-' + S.date]) S.day = loadDay(S.date);
  if (k.has('meals-' + weekKey(S.date)) && !timers['meals-' + weekKey(S.date)]) S.meals = loadMeals(weekKey(S.date));
  if ([...k].some(x => x.startsWith('day-'))) CAL.week = null;
}

// Writes a parsed backup into the current space. mode: 'merge' keeps what's here and adds/updates from the file.
export function importDocs(docs, mode) {
  store.snapshot();
  if (mode === 'replace') store.docKeys().forEach(k => { if (!(k in docs)) store.del(k); });
  Object.entries(docs).forEach(([k, v]) => {
    if (mode === 'merge') {
      const cur = store.get(k);
      if (k === 'settings' && cur) { v = { ...cur, ...v, dates: [...new Set([...(cur.dates || []), ...(v.dates || [])])].sort() }; }
      else if (k === 'cycle' && cur) { const ids = new Set((cur.entries || []).map(e => e.id)); v = { entries: (cur.entries || []).concat((v.entries || []).filter(e => !ids.has(e.id))) }; }
      else if (k === 'plan' && cur) { const ids = new Set((cur.events || []).map(e => e.id)), mp = new Set((cur.makePlan || []).map(e => e.id)), mb = new Set((cur.mealBank || []).map(e => String(e.n).toLowerCase()));
        v = { ...cur, events: (cur.events || []).concat((v.events || []).filter(e => !ids.has(e.id))), makePlan: (cur.makePlan || []).concat((v.makePlan || []).filter(e => !mp.has(e.id))), mealBank: (cur.mealBank || []).concat((v.mealBank || []).filter(e => !mb.has(String(e.n).toLowerCase()))), meals: v.meals }; }
      else if (cur && k.startsWith('day-')) return; // a day already on this device wins over the file
    }
    store.set(k, v);
  });
  loadAll();
}

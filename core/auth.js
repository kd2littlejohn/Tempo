// Google sign-in.
// The Google button returns a signed ID token; Tempo's Apps Script checks it with Google,
// checks the account is on Tempo's list, and gives this device its own session.
// iPhone and iPad home-screen apps can't use the popup, so they use Google's redirect:
// Google posts the token to the Apps Script, which sends the person back with a one-time code.
import { cfg, call, errText } from './api.js';
import * as store from './store.js';
import { randToken } from './util.js';

const NONCE = 'tempo-nonce';
export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const deviceLabel = () => { const u = navigator.userAgent; return (/iPad/.test(u) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'iPad' : /iPhone/.test(u) ? 'iPhone' : /Android/.test(u) ? 'Android' : /Mac/.test(u) ? 'Mac' : /Windows/.test(u) ? 'Windows PC' : 'Device') + (matchMedia('(display-mode: standalone)').matches || navigator.standalone ? ' · Home Screen' : ''); };

function loadGis() {
  if (window.google && google.accounts && google.accounts.id) return Promise.resolve();
  return new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'https://accounts.google.com/gsi/client'; s.async = true; s.onload = ok; s.onerror = () => no({ code: 'offline' }); document.head.appendChild(s); });
}

let hooks = { askMove: async () => true, done: () => {}, fail: () => {} };
export const setHooks = h => { hooks = { ...hooks, ...h }; };

export async function renderButton(el, hint) {
  const c = cfg(); if (!c || !el) return;
  try { await loadGis(); } catch (e) { el.innerHTML = '<p class="muted">Couldn’t load Google sign-in. Check your connection.</p>'; return; }
  const nonce = randToken(18); try { localStorage.setItem(NONCE, nonce); } catch (e) {}
  google.accounts.id.initialize({ client_id: c.clientId, nonce, ux_mode: isIOS() ? 'redirect' : 'popup', login_uri: c.url, login_hint: hint || undefined, auto_select: false, itp_support: true,
    callback: r => finish(call('auth_google', { credential: r.credential, nonce, label: deviceLabel() }, { session: false })) });
  el.innerHTML = '';
  google.accounts.id.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 280 });
}

// Called at start-up: finishes an iPhone/iPad redirect sign-in (#tcode=…).
export function resumeRedirect() {
  const code = (location.hash.match(/tcode=([A-Za-z0-9_-]+)/) || [])[1]; if (!code) return false;
  history.replaceState(null, '', location.pathname + location.search);
  const nonce = localStorage.getItem(NONCE) || '';
  finish(call('auth_code', { code, nonce, label: deviceLabel() }, { session: false }));
  return true;
}

async function finish(p) {
  try {
    const r = await p, me = r.me, cur = store.account();
    if (cur && cur.sub === me.sub) { store.renewSession(r.s); store.updateAccount(me); }
    else {
      if (cur) store.signOutLocal(false);
      const d = store.device(); const declined = d.declined || [];
      let move = false;
      if (store.guestHasData() && !declined.includes(me.sub)) { move = await hooks.askMove(me.email); if (!move) { d.declined = declined.concat(me.sub); store.saveDevice(d); } }
      store.signIn(me, r.s, move);
    }
    try { localStorage.removeItem(NONCE); } catch (e) {}
    hooks.done(me);
  } catch (e) { hooks.fail(errText(e)); }
}

export async function signOut(wipe) {
  if (wipe) { await store.syncNow(); if (store.pendingCount()) throw { code: 'unsynced' }; }
  else { try { await store.push(); } catch (e) {} }
  try { await call('signout'); } catch (e) {}
  store.signOutLocal(!!wipe);
}

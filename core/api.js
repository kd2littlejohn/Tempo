// Talks to Tempo's own Google Apps Script web app.
// Requests are POSTed as text/plain so the browser sends them without a CORS preflight,
// which Apps Script can't answer. The session token travels in the body, never in a header.
import { TEMPO_DEFAULTS } from '../config.js';

const CFG_KEY = 'tempo-google';
export const URL_RE = /^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/;
export const CID_RE = /^[\w-]+\.apps\.googleusercontent\.com$/;

export function cfg() {
  try { const c = JSON.parse(localStorage.getItem(CFG_KEY) || 'null'); if (c && URL_RE.test(c.url) && CID_RE.test(c.clientId)) return c; } catch (e) {}
  const d = TEMPO_DEFAULTS || {}; return URL_RE.test(d.url || '') && CID_RE.test(d.clientId || '') ? { url: d.url, clientId: d.clientId } : null;
}
export function setCfg(url, clientId) {
  if (!URL_RE.test(url)) throw { code: 'bad_url' };
  if (!CID_RE.test(clientId)) throw { code: 'bad_client' };
  localStorage.setItem(CFG_KEY, JSON.stringify({ url, clientId }));
}
export function clearCfg() { localStorage.removeItem(CFG_KEY); }
export function setupLink() {
  const c = cfg(); if (!c) return '';
  return location.origin + location.pathname + '?tsetup=' + btoa(JSON.stringify({ url: c.url, clientId: c.clientId })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
// Reads ?tsetup=… from a setup link. Returns true when it connected this device.
export function readSetupLink() {
  const v = new URLSearchParams(location.search).get('tsetup'); if (!v) return false;
  let ok = false;
  try { const c = JSON.parse(atob(v.replace(/-/g, '+').replace(/_/g, '/'))); setCfg(String(c.url || ''), String(c.clientId || '')); ok = true; } catch (e) {}
  const q = new URLSearchParams(location.search); q.delete('tsetup');
  history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
  return ok;
}

export const ERR = {
  not_invited: 'This Google account isn’t on Tempo’s list yet. Ask Shan to add it under More › People who can use Tempo.',
  signed_out: 'You’ve been signed out on this device. Sign in again. Your entries are safe on this device.',
  bad_token: 'Google sign-in couldn’t be verified. Try again.', bad_audience: 'This Tempo isn’t set up for that Google sign-in. Check the setup values.',
  token_expired: 'That sign-in took too long. Try again.', email_not_verified: 'That Google account’s email isn’t verified.',
  not_configured: 'Tempo’s server isn’t finished being set up yet.', code_expired: 'That sign-in link expired or was already used. Sign in again.',
  bad_nonce: 'That sign-in didn’t start on this device. Try again here.', owner_only: 'Only Tempo’s owner can do that.',
  bad_email: 'That doesn’t look like an email address.', is_owner: 'The owner can’t be removed.', too_large: 'One of your entries is too big to save. Shorten it and try again.',
  bad_key: 'Tempo tried to save something it shouldn’t. Nothing was saved.', busy: 'Tempo’s server is busy. It will try again shortly.',
  cal_not_connected: 'Google Calendar isn’t connected.', cal_reconnect: 'Google Calendar needs to be reconnected.', sq_not_connected: 'Square isn’t connected.', sq_reconnect: 'Square needs to be reconnected.',
  sq_not_set_up: 'Square isn’t set up on Tempo’s server yet.', cal_not_set_up: 'Google Calendar isn’t set up on Tempo’s server yet.',
  offline: 'Can’t reach Tempo’s server. Check your connection.', bad_url: 'That doesn’t look like an Apps Script web app URL (it ends in /exec).',
  bad_client: 'That doesn’t look like a Google client ID (it ends in .apps.googleusercontent.com).', bad_reply: 'Tempo’s server sent an unexpected reply. Check that the web app is deployed with access set to Anyone.'
};
export const errText = e => { const m = String((e && (e.code || e.message)) || e || ''); return ERR[m] || (/fetch|network|offline/i.test(m) ? ERR.offline : 'Something went wrong (' + m.slice(0, 80) + ').'); };

let onExpired = null;
export const setExpiredHandler = fn => { onExpired = fn; };
let sessionGetter = () => null;
export const setSessionGetter = fn => { sessionGetter = fn; };

export async function call(op, args, opts) {
  const c = cfg(); if (!c) throw { code: 'not_configured' };
  const useSession = !(opts && opts.session === false), s = useSession ? sessionGetter() : null;
  const body = JSON.stringify(Object.assign({ op }, s ? { s } : {}, args || {}));
  let r;
  try { r = await fetch(c.url, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' }, body, redirect: 'follow', cache: 'no-store' }); }
  catch (e) { throw { code: 'offline' }; }
  let j; try { j = await r.json(); } catch (e) { throw { code: 'bad_reply' }; }
  if (j && j.error) { if (j.error === 'signed_out' && useSession && onExpired) onExpired(); throw { code: j.error, message: j.message || j.error }; }
  return j;
}

// Name and photo: avatar, welcome screen and photo handling.
import { S } from '../core/state.js';
import { esc, okPhoto } from '../core/util.js';
import { saveSettings, savePhoto } from '../core/docs.js';

export function avatar(big) { return `<div class="avatar ${big ? 'big' : ''}" aria-hidden="true">${okPhoto(S.photo) ? `<img src="${S.photo}" alt="">` : esc((S.settings.profile.name || '').trim().charAt(0).toUpperCase() || '♪')}</div>`; }

// Crops to a 200 px square JPEG, small enough to sync quickly.
export function readPhoto(file) {
  return new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => { const im = new Image(); im.onload = () => { const c = document.createElement('canvas'); c.width = c.height = 200; const k = Math.min(im.width, im.height); c.getContext('2d').drawImage(im, (im.width - k) / 2, (im.height - k) / 2, k, k, 0, 0, 200, 200); res(c.toDataURL('image/jpeg', 0.82)); }; im.onerror = rej; im.src = fr.result; }; fr.onerror = rej; fr.readAsDataURL(file); });
}
export function welcomeHTML() {
  return `<div class="dlg" role="dialog" aria-modal="true" aria-label="Welcome" style="align-items:center"><form class="card stack" id="welcomeForm" style="text-align:center"><img src="tempo-logo.jpg" alt="Tempo logo" style="width:160px;height:160px;margin:0 auto"><h2 style="margin:0">Welcome to Tempo</h2>${okPhoto(S.photo) ? `<div style="justify-self:center">${avatar(true)}</div>` : ''}<p class="muted" style="margin:0">What should we call you?</p><input name="name" required maxlength="40" placeholder="Your name" value="${esc(S.settings.profile.name)}" aria-label="Your name" style="text-align:center"><label class="btn ghost small" style="cursor:pointer;justify-self:center">${okPhoto(S.photo) ? 'Change photo' : 'Add a photo (optional)'}<input type="file" accept="image/*" class="photoIn" style="display:none"></label><button type="submit" class="sage">Let’s go</button>
  <p class="muted" style="margin:0">Already use Tempo on another device?</p><button type="button" class="ghost small" data-act="welcomesignin" style="justify-self:center">Sign in instead</button></form></div>`;
}
export const forms = {
  welcomeForm: (v, { render }) => { const n = String(v.get('name') || '').trim().slice(0, 40); if (!n) return; S.settings.profile.name = n; saveSettings(true); S.welcomeOpen = false; render(); }
};
export async function onPhoto(file, { render, toast }) {
  try { const u = await readPhoto(file); if (!okPhoto(u)) throw 0; const keep = S.welcomeOpen ? (document.querySelector('#welcomeForm input[name=name]') || {}).value : null; S.photo = u; savePhoto(); render(); if (keep != null) { const i = document.querySelector('#welcomeForm input[name=name]'); if (i) i.value = keep; } }
  catch (x) { toast('Couldn’t use that photo. Try another one.'); }
}
export const actions = {
  welcomesignin: (b, { render }) => { S.welcomeOpen = false; S.skipWelcome = true; S.tab = 'more'; render(); const g = document.getElementById('acct'); if (g) g.scrollIntoView(); },
  nophoto: (b, { render }) => { S.photo = ''; savePhoto(); render(); } };

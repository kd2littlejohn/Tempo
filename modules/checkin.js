// Check-in: the daily midday questions and reschedule.
import { S } from '../core/state.js';
import { esc } from '../core/util.js';
import { plan } from '../core/schedule.js';
import { saveDay } from '../core/docs.js';
import { goalShow } from './today.js';
import { moveCard } from './day.js';

export function checkinView() {
  const p = plan(), c = S.day.ci;
  return `<div class="cols"><div class="col"><div class="card"><h2>Check-in</h2><label class="row2"><span class="lbl" style="margin:0">Daily check-in time</span><input type="time" data-s="checkin" value="${esc(S.settings.checkin)}" style="width:auto"></label></div>
  ${S.day.goal ? goalShow() : '<div class="goalshow"><b>Today’s goal</b>Not set yet. Add it on Today.</div>'}
  <div class="card stack"><label><span class="lbl">What did you finish?</span><textarea data-k="ci.fin">${esc(c.fin)}</textarea></label>
  <label><span class="lbl">What’s one step you can still take toward your goal?</span><textarea data-k="ci.step">${esc(c.step)}</textarea></label>
  <label><span class="lbl">What needs to move?</span><textarea data-k="ci.move" placeholder="${esc(p.nofit.map(t => t.title).join(', '))}">${esc(c.move)}</textarea></label>
  <div class="chk"><input type="checkbox" id="cid" data-act="cidone" ${c.done ? 'checked' : ''}><label for="cid">I checked in today</label></div></div></div>
  <div class="col"><div class="card"><h2>Midday reschedule</h2>${moveCard()}</div></div></div>`;
}
export const actions = { cidone: (b, { renderTop }) => { S.day.ci.done = b.checked; saveDay(); renderTop(); } };

// "Add to calendar": a Google Calendar link or a downloadable .ics event (from Tempo 1).
import { toMin, addDays, pad, rid, tz } from './util.js';

export function gLink(x) {
  const d = x.date.replace(/-/g, ''); let dates;
  if (x.time) { const s = toMin(x.time), e = s + (+x.min || 60), f = m => { const dd = m >= 1440 ? addDays(x.date, 1).replace(/-/g, '') : d, mm = m % 1440; return dd + 'T' + pad(Math.floor(mm / 60)) + pad(mm % 60) + '00'; }; dates = f(s) + '/' + f(e); }
  else dates = d + '/' + addDays(x.date, 1).replace(/-/g, '');
  return 'https://calendar.google.com/calendar/render?action=TEMPLATE&text=' + encodeURIComponent(x.title) + '&dates=' + dates + (tz ? '&ctz=' + encodeURIComponent(tz) : '');
}
export function icsFor(x) {
  const d = x.date.replace(/-/g, ''), t = String(x.title).replace(/[\\,;]/g, c => '\\' + c).replace(/\n/g, ' ');
  const now = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z';
  const L = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Tempo//EN', 'BEGIN:VEVENT', 'UID:' + rid() + '@tempo', 'DTSTAMP:' + now];
  if (x.time) { const s = toMin(x.time), e = s + (+x.min || 60), f = m => { const dd = m >= 1440 ? addDays(x.date, 1).replace(/-/g, '') : d, mm = m % 1440; return dd + 'T' + pad(Math.floor(mm / 60)) + pad(mm % 60) + '00'; }; L.push('DTSTART:' + f(s), 'DTEND:' + f(e)); }
  else L.push('DTSTART;VALUE=DATE:' + d, 'DTEND;VALUE=DATE:' + addDays(x.date, 1).replace(/-/g, ''));
  L.push('SUMMARY:' + t); if (x.remind) L.push('BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + t, 'TRIGGER:-PT' + x.remind + 'M', 'END:VALARM');
  L.push('END:VEVENT', 'END:VCALENDAR'); return L.join('\r\n');
}
export function saveFile(filename, data, type) {
  const u = URL.createObjectURL(new Blob([data], { type: type || (filename.endsWith('.ics') ? 'text/calendar' : 'application/json') }));
  const a = document.createElement('a'); a.href = u; a.download = filename; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 4000);
}
export const downloadIcs = x => saveFile('tempo-' + String(x.title).replace(/[^a-z0-9]+/gi, '-').toLowerCase().slice(0, 40) + '.ics', icsFor(x));

// App state and the default shapes of every saved document.
import { today, rid } from './util.js';

export const QUOTES = ['Slow is still moving. Keep your rhythm.', 'You don’t have to do it all today, just the next right thing.', 'Start where you are. Your pace is your power.', 'Rest is part of the song, not a break from it.', 'Small steps, played every day, become a whole album.', 'Be proud of the work and gentle with the woman doing it.', 'Your goals deserve your best hours. So do you.', 'Finish one thing and let it count.', 'Today, choose progress over perfect.', 'Make room for joy before the to-do list takes it.', 'You set the tempo. Nobody else gets to.', 'Show up for yourself the way you show up for everyone else.', 'A clear plan is a kindness to your future self.', 'Hum your own tune and keep going.', 'Done with love beats rushed and stressed.', 'Protect your peace like it’s a deadline.', 'One verse at a time. The chorus will come.', 'Every check mark is a promise you kept to yourself.', 'You are allowed to take up time.', 'Breathe first. Then build.', 'Plant something today your next season will thank you for.', 'Let the easy wins warm you up.', 'Your energy is the budget. Spend it on what matters.', 'Creative work needs space. Give it some.', 'Gratitude first, then the grind.', 'It’s not a race. It’s a groove.', 'Do the hard thing early, then celebrate it.', 'Leave a little room in the day for surprises.', 'You’re building something. Keep laying bricks.', 'Love on yourself out loud today.', 'Begin before you feel ready.'];
export const quoteFor = d => { const n = Math.round(new Date(d + 'T12:00').getTime() / 864e5); return QUOTES[((n % QUOTES.length) + QUOTES.length) % QUOTES.length]; };

// Each morning-routine block has a "kind" so any number of blocks can be used.
export const BLOCK_KINDS = { journal: 'Journal', prio: 'Choose priorities', schedule: 'Schedule my day', start: 'Start first task', custom: 'Timer only' };
export const defBlocks = () => [{ name: 'Journal', min: 15, kind: 'journal' }, { name: 'Choose priorities', min: 15, kind: 'prio' }, { name: 'Schedule my day', min: 20, kind: 'schedule' }, { name: 'Start first task', min: 10, kind: 'start' }];
export const defSettings = () => ({ wake: '07:00', dayEnd: '21:00', buffer: 5, checkin: '12:00', profile: { name: '' }, blocks: defBlocks(),
  prompts: { grat: 'I’m grateful for', intent: 'My intentions', look: 'I’m looking forward to', free: 'Free write' }, dates: [] });
export const defDay = () => ({ goal: '', grat: ['', '', ''], intent: ['', '', ''], look: ['', '', ''], lookPlanned: [null, null, null], free: '',
  prio: [0, 1, 2, 3, 4].map(() => ({ t: '', min: 0, done: false })), chores: [], appts: [], calDone: {}, changes: [],
  ci: { fin: '', step: '', move: '', done: false }, step: 0, routineDone: false, timer: { idx: 0, left: null, running: false, endsAt: 0 } });
export const defPlan = () => ({ events: [], makePlan: [], mealBank: [] });
export const defMeals = () => ({ dinners: [{ n: '', ing: '' }, { n: '', ing: '' }, { n: '', ing: '' }], nights: ['', '', '', '', '', '', ''], grocery: [] });
export const HARD_ITEMS = ['Workout 1 (45 min)', 'Workout 2, outdoors (45 min)', 'Follow my eating plan, no alcohol', 'Drink a gallon of water', 'Read 10 pages', 'Progress photo'];
export const defHard = () => ({ on: false, start: '', items: HARD_ITEMS.slice(), log: {} });
export const sampleDay = () => { const d = defDay();
  d.goal = 'Finish the new song demo and send the Black Friday email';
  d.grat = ['My kids', 'A creative morning', 'Clients who trust me']; d.intent = ['Stay focused', 'Drink water', 'Finish what I start']; d.look = ['Dinner with Tashana', 'A quiet evening', 'Sunday brunch'];
  d.prio = [{ t: 'Record vocal take for the demo', min: 60, done: false }, { t: 'Send Black Friday email', min: 30, done: false }, { t: 'Call the venue about Saturday', min: 15, done: false }, { t: 'Email photographer', min: 10, done: false }, { t: 'Reply to lender', min: 10, done: false }];
  d.appts = [{ id: rid(), t: 'Studio session', at: '10:00', min: 60, done: false }];
  d.chores = [{ id: rid(), t: 'Laundry', min: 30, at: '13:00', remind: 10, done: false }, { id: rid(), t: 'Grocery run', min: 45, at: '', remind: 0, done: false }];
  return d; };

// Brings any saved settings (including Tempo 1 settings) up to the current shape.
export function normSettings(st) {
  const ds = defSettings(); if (!st) return ds;
  const out = { ...ds, ...st, prompts: { ...ds.prompts, ...(st.prompts || {}) }, profile: { name: (st.profile && st.profile.name) || '' } };
  const kinds = ['journal', 'prio', 'schedule', 'start'];
  out.blocks = (Array.isArray(st.blocks) && st.blocks.length ? st.blocks : ds.blocks).slice(0, 8).map((b, i) => ({ name: String(b.name || 'Block ' + (i + 1)), min: Math.max(1, +b.min || 1), kind: BLOCK_KINDS[b.kind] ? b.kind : (kinds[i] || 'custom') }));
  out.dates = Array.isArray(st.dates) ? st.dates.filter(d => /^\d{4}-\d{2}-\d{2}$/.test(d)) : [];
  return out;
}
export const normDay = d => { const x = { ...defDay(), ...(d || {}) }; x.timer = { ...defDay().timer, ...(x.timer || {}) }; x.ci = { ...defDay().ci, ...(x.ci || {}) }; return x; };

export const S = { settings: defSettings(), day: defDay(), plan: defPlan(), meals: defMeals(), hard: defHard(), cycle: { entries: [] }, photo: '',
  date: today(), tab: 'today', sub: 'month', month: today().slice(0, 7), pday: today(), openRoutine: false, moving: null, dlg: null, ready: false, welcomeOpen: false };

// Live calendar results for the open day and week (never saved).
export const CAL = { g: { state: 'off', events: [], allDay: [], date: null, msg: '' }, sq: { state: 'off', events: [], date: null }, week: null };

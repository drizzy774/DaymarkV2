// Run with: node test-schedules.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const load = (name) => require(path.join(__dirname, name));
load('config.js');
load('graphs.js');
const app = load('app.js');
const G = globalThis.DayMarkGraphs;
const pad = (n) => String(n).padStart(2, '0');
const ago = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const weekday = (k) => new Date(`${k}T12:00:00`).getDay();
const habit = (id, extra) => ({ id, label: id, created: '2026-03-01', ...extra }); // 2026-03-01 is a Sunday

// 80% goal
const five = { items: ['a', 'b', 'c', 'd', 'e'].map((id) => habit(id)), completions: { '2026-03-02': ['a', 'b', 'c', 'd'], '2026-03-03': ['a', 'b', 'c'] } };
assert.equal(G.isStreakDay(five, '2026-03-02'), true, '4 of 5 is 80%');
assert.equal(G.isStreakDay(five, '2026-03-03'), false);
assert.equal(G.stillNeeded(five, '2026-03-03'), 1);
five.streakGoal = 100;
assert.equal(G.isStreakDay(five, '2026-03-02'), false, 'the goal can be changed');

// certain days: Mon, Wed, Fri
const mwf = { items: [habit('gym', { days: [1, 3, 5] })], completions: { '2026-03-03': ['gym'] } };
assert.deepEqual(G.dayCount(mwf, '2026-03-02'), { done: 0, total: 1 }, 'due on Monday');
assert.deepEqual(G.dayCount(mwf, '2026-03-03'), { done: 0, total: 0 }, 'an extra day does not count');

// three times a week
const flex = { items: [habit('run', { perWeek: 3 })], completions: { '2026-03-02': ['run'] } };
assert.deepEqual(G.dayCount(flex, '2026-03-02'), { done: 1, total: 1 }, 'counts on a day it is done');
assert.deepEqual(G.dayCount(flex, '2026-03-04'), { done: 0, total: 0 }, 'not due while there is time left');
assert.deepEqual(G.dayCount(flex, '2026-03-05'), { done: 0, total: 0 });
assert.deepEqual(G.dayCount(flex, '2026-03-06'), { done: 0, total: 1 }, 'due once two are left and two days remain');
assert.equal(G.weekCount(flex, flex.items[0], '2026-03-06'), 1);

// rest days neither add to a streak nor break it
const wd = weekday(ago(1)), rest = { items: [{ ...habit('x'), created: ago(3), days: [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== wd) }], completions: { [ago(3)]: ['x'], [ago(2)]: ['x'], [ago(0)]: ['x'] } };
G.recordDays(rest, ago(0));
assert.deepEqual(G.streaks(rest), { current: 3, best: 3 });
assert.equal(G.habitStreak(rest, rest.items[0]).n, 3);
rest.completions[ago(2)] = [];
assert.equal(G.streaks(rest).current, 1, 'a missed day still breaks it');
rest.completions[ago(0)] = [];
assert.equal(G.streaks(rest).current, 0);

// a day the app was never opened counts as missed, even after the schedule changes
let state = app.addChecklistItem(app.createInitialState(), 'personal', 'Read', 'r');
state.lists.personal.items[0].created = ago(10);
state.lists.personal.completions = { [ago(10)]: ['r'] };
G.recordDays(state.lists.personal, ago(0));
const others = [0, 1, 2, 3, 4, 5, 6].filter((d) => d !== weekday(ago(2)));
state = app.updateChecklistItem(state, 'personal', 'r', 'Read', { days: others });
G.recordDays(state.lists.personal, ago(0));
assert.deepEqual(G.dayCount(state.lists.personal, ago(2)), { done: 0, total: 1 }, 'old days keep the old schedule');

// so do past days of a times-a-week habit
const old = app.addChecklistItem(app.createInitialState(), 'personal', 'Run', 'r', { perWeek: 2 });
old.lists.personal.items[0].created = ago(20);
[15, 13, 9, 3].forEach((n) => { old.lists.personal.completions[ago(n)] = ['r']; });
G.recordDays(old.lists.personal, ago(0));
const changed = app.updateChecklistItem(old, 'personal', 'r', 'Run', { perWeek: 5 });
for (let n = 1; n <= 20; n += 1) assert.deepEqual(G.dayCount(changed.lists.personal, ago(n)), G.dayCount(old.lists.personal, ago(n)), `day ${n} is unchanged`);

// patterns: only clear differences are shown
const make = (score) => {
  const s = app.createInitialState(), l = s.lists.personal;
  l.items = ['a', 'b', 'c', 'd'].map((id) => ({ ...habit(id), created: ago(60) }));
  for (let n = 60; n >= 0; n -= 1) { if (n % 3 === 0) s.substance.counts[ago(n)] = { shots: 2 }; l.completions[ago(n)] = ['a', 'b', 'c', 'd'].slice(0, score(n)); }
  G.recordDays(l, ago(0));
  return G.patterns(s, ago(0));
};
const clear = make((n) => ((n + 1) % 3 === 0 ? 1 : 3 + (n % 2)));
assert.equal(clear.links.length, 1);
assert.equal(clear.links[0].kind, 'drinks');
assert.ok(clear.links[0].a < clear.links[0].b);
assert.equal(make((n) => 2 + (n % 2)).links.length, 0, 'no difference, no claim');
console.log('schedule, streak and pattern checks passed');

// Run with: node test-backup.cjs
const assert = require('node:assert/strict');
const path = require('node:path');
const load = (name) => require(path.join(__dirname, name));
load('config.js');
load('graphs.js');
const app = load('app.js');
const { dayCount, isStreakDay, streaks } = globalThis.DayMarkGraphs;
const copy = (v) => JSON.parse(JSON.stringify(v));

// backups survive a round trip
const state = load('mock-data.js').buildState(new Date());
assert.deepEqual(app.readBackup(JSON.stringify(app.makeBackup(state, new Date()))), state, 'export then import gives back the same data');
assert.deepEqual(app.readBackup(JSON.stringify(state)), state, 'a bare save is accepted too');
assert.ok(app.readState(app.createInitialState()), 'an empty app is valid');

// older saves still load
const old = app.createInitialState();
delete old.substance;
old.nights = [{ startedAt: new Date(2026, 0, 5, 22).getTime(), counts: { shots: 2 } }];
assert.equal(app.readState(old).substance.counts['2026-01-05'].shots, 2, 'old night logs are migrated');

// bad data is refused
for (const text of ['', 'hello', 'null', '[]', '{}', '{"version":2}', '{"version":1}', '{"app":"daymark"}']) assert.throws(() => app.readBackup(text), `refuses ${text}`);
const broken = (change) => { const s = copy(state); change(s); return () => app.readState(s); };
assert.throws(broken((s) => { s.lists.personal.items = null; }));
assert.throws(broken((s) => { s.lists.personal.items[0].label = 5; }));
assert.throws(broken((s) => { s.lists.personal.items[0].goalMin = '"><img>'; }), 'text where a number belongs is refused');
assert.throws(broken((s) => { s.journal = { '2026-01-01': [null] }; }));
assert.throws(broken((s) => { delete s.lists.personal; }));
assert.throws(broken((s) => { s.lists.personal.items[0].perWeek = -1; }));
const withWorkout = copy(state); withWorkout.lists.workout = { items: [], completions: {} };
assert.ok(app.readState(withWorkout), 'older saves with a workout list still load');

// profile
const withProfile = (profile) => broken((s) => { s.profile = profile; });
assert.ok(withProfile({ name: 'Sam', photo: 'data:image/jpeg;base64,AAAA', theme: 'light', accent: 'green' })(), 'a profile is part of the backup');
assert.throws(withProfile({ name: 5 }));
assert.throws(withProfile({ photo: 'https://example.com/a.png' }), 'photos must be stored in the file, never linked');
assert.throws(withProfile({ photo: 'data:image/svg+xml;base64,AAAA' }));

// scoring counts only habits that existed that day
const list = {
  streakGoal: 100,
  items: [{ id: 'a', label: 'A', created: '2026-01-01' }, { id: 'b', label: 'B', created: '2026-01-01' }, { id: 'c', label: 'C', created: '2026-01-10' }],
  totals: { '2026-01-05': 2, '2026-01-06': 2, '2026-01-07': 3 },
  completions: { '2026-01-05': ['a', 'c'], '2026-01-06': ['a', 'b'], '2026-01-07': ['a', 'b', 'deleted'], '2026-01-08': ['a', 'b'] }
};
assert.deepEqual(dayCount(list, '2026-01-05'), { done: 1, total: 2 }, 'a newer habit does not replace a missed one');
assert.equal(isStreakDay(list, '2026-01-05'), false);
assert.equal(isStreakDay(list, '2026-01-06'), true, 'a real full day counts');
assert.equal(isStreakDay(list, '2026-01-07'), true, 'habits deleted since then keep their credit');
assert.equal(isStreakDay(list, '2026-01-08'), true, 'a day with no recorded total uses the habits that existed');
assert.equal(streaks(list).best, 3);
console.log('backup and day-scoring checks passed');

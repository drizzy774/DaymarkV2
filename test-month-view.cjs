const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const dir = __dirname;
const context = { Intl, Date, Math, String, Array, Object, Number };
context.globalThis = context;
context.DayMarkConfig = require(path.join(dir, 'config.js'));
vm.runInNewContext(fs.readFileSync(path.join(dir, 'graphs.js'), 'utf8'), context);
const state = require(path.join(dir, 'mock-data.js')).buildState(new Date());
const now = new Date();
const monthLast = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
const futureDate = new Date(now.getFullYear(), now.getMonth(), Math.min(monthLast, now.getDate() + 1));
const yesterday = new Date(now);
yesterday.setDate(yesterday.getDate() - 1);
const dateKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const todayKey = dateKey(now), yesterdayKey = dateKey(yesterday);
state.lists.personal.completions[todayKey] = ['m1'];
state.lists.personal.completions[yesterdayKey] = ['m1'];
for (let daysAgo = 2; daysAgo < 8; daysAgo += 1) {
  const date = new Date(now); date.setDate(date.getDate() - daysAgo);
  const key = dateKey(date);
  state.lists.personal.completions[key] = (state.lists.personal.completions[key] || []).filter((id) => id !== 'm1');
}
state.lists.workout.items.push({ id: 'w1', label: 'Test workout', created: todayKey });
state.lists.workout.completions[todayKey] = ['w1'];
if (futureDate.getDate() > now.getDate()) {
  const key = `${futureDate.getFullYear()}-${String(futureDate.getMonth() + 1).padStart(2, '0')}-${String(futureDate.getDate()).padStart(2, '0')}`;
  state.substance.doses[key] = { caffeine: [9999], weed: [9999] };
  state.substance.counts[key] = { shots: 99, superLights: 0, jackAndCoke: 0, cigarettes: 0, zyn: 0 };
}
const el = {
  innerHTML: '',
  querySelectorAll: (selector) => selector === '[data-range]' ? rangeButtons : selector === '[data-streak-slot]' ? streakPickers : []
};
const rangeButtons = ['7D', 'Month', 'Year'].map((range) => ({ dataset: { range }, onclick: null }));
const streakPickers = Array.from({ length: 3 }, (_, slot) => ({ dataset: { streakSlot: String(slot) }, value: '', onchange: null }));
let savedPrefs;
context.DayMarkGraphs.render(el, state, { onChange: (prefs) => { savedPrefs = prefs; } });
rangeButtons.find((button) => button.dataset.range === 'Month').onclick();
const html = el.innerHTML;
assert.match(html, /data-range="Month"[^>]*aria-pressed="true"/, 'Month can be selected');
assert.doesNotMatch(html, /data-range="30D"/, 'timeframe control no longer exposes 30D');
assert.match(html, /<text class="ax"[^>]*>1<\/text>/, 'month chart begins with day 1');
assert.match(html, /<text class="ax"[^>]*>5<\/text>/, 'month chart labels day 5');
assert.match(html, /<text class="ax"[^>]*>10<\/text>/, 'month chart labels day 10');
assert.match(html, new RegExp(`<text class="ax"[^>]*>${monthLast}<\\/text>`), 'month chart labels its actual final day');
assert.doesNotMatch(html, /9999/, 'future-day substance values are excluded');
assert.match(html, /class="tline"/, 'reference/target lines remain visible');
assert.match(html, /400 mg Target/, 'caffeine target remains visible');
assert.match(html, /Target ≤ 2/, 'drinks target remains visible');
assert.match(html, /Dry Days · Avg:/, 'drinks summary includes dry days and average intake');
assert.doesNotMatch(html, /class="vl/, 'substance charts do not render floating bar value labels');
assert.match(html, /This Month/, 'Consistency Score receives the selected month range');
assert.equal((html.match(/class="habit-streak-slot"/g) || []).length, 3, 'three streak slots render above the heatmap');
assert.match(html, /2d streak/, 'a selected habit shows its consecutive completion streak');
assert.match(html, /workout:w1/, 'picker can select a Workout habit');
streakPickers[1].value = 'workout:w1';
streakPickers[1].onchange();
assert.equal(savedPrefs.habitSlots[1], 'workout:w1', 'selected habit IDs are persisted through data preferences');
assert.match(html, /class="chart-grid"/, 'substance cards are grouped in a responsive chart grid');
assert.match(html, /<svg viewBox="0 0 170 160"/, 'charts use a compact SVG viewBox for mobile readability');
const cardOrder = ['aria-label="Consistency Score"', 'aria-label="Caffeine Intake', 'aria-label="Drinks (Alcohol)"', 'aria-label="Nicotine"', 'aria-label="Weed"'].map((label) => html.indexOf(label));
assert.ok(cardOrder.every((index) => index >= 0), 'all five Data cards remain visible');
assert.deepEqual(cardOrder, [...cardOrder].sort((a, b) => a - b), 'Consistency remains first, followed by Caffeine, Drinks, Nicotine, and Weed');
assert.doesNotMatch(html, /clean|sober/i, 'Data cards do not introduce sobriety badges');
const css = fs.readFileSync(path.join(dir, 'theme.css'), 'utf8');
assert.match(css, /\.chart-grid\s*\{[^}]*grid-template-columns:\s*repeat\(2,\s*minmax\(0,\s*1fr\)\)/s, 'charts use two equal columns');
assert.match(css, /--scroll-pad-bottom:\s*calc\(var\(--nav-h\) \+ var\(--nav-gap\) \+ var\(--safe-bottom\)/, 'existing tab-bar and safe-area scroll clearance is preserved');
console.log('month-view, habit-streak, and chart-grid checks passed');

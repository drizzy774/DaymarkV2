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
const card = (name) => html.slice(html.indexOf(`<section class="glass chart-card`, html.indexOf(`aria-label="${name}"`) - 60)).split('</section>')[0];
const caffeine = card('Caffeine');
const labels = [...caffeine.split('class="xaxis"')[1].matchAll(/<span>(\d*)<\/span>/g)].map((m) => m[1]);
assert.equal(labels.length, monthLast, 'month chart has a slot for every day');
[1, 5, 10, monthLast].forEach((day) => assert.equal(labels[day - 1], String(day), `month chart labels day ${day}`));
const values = [...caffeine.matchAll(/data-value="([\d.]+)"/g)].map((m) => Number(m[1]));
assert.equal(values.length, now.getDate(), 'days that have not happened yet have no value');
assert.ok(Math.max(...values) < 9999, 'future-day values are left out');
assert.match(caffeine, /data-readout="caffeine"><b>[\d,.]+ mg<\/b> a day/, 'an open chart shows the daily average');
state.dataPrefs = { collapsed: { caffeine: true } };
const closed = { innerHTML: '', querySelectorAll: () => [] };
context.DayMarkGraphs.render(closed, state, {});
assert.match(closed.innerHTML, /data-readout="caffeine"><b>300 mg<\/b> today/, "a closed chart shows today's amount");
delete state.dataPrefs;
assert.doesNotMatch(html, /Avg|Total|legend|Dry Days/, 'charts carry one number each, with no captions or legends');
assert.equal((html.match(/class="habit-streak-slot"/g) || []).length, 3, 'three streak slots render above the heatmap');
assert.match(html, /🔥 2d</, 'a selected habit shows its consecutive completion streak');
assert.match(html, /personal:e1/, 'picker can select any habit');
streakPickers[1].value = 'personal:e1';
streakPickers[1].onchange();
assert.equal(savedPrefs.habitSlots[1], 'personal:e1', 'selected habit IDs are persisted through data preferences');
assert.match(html, /class="chart-grid"/, 'substance cards are grouped in a responsive chart grid');
const cardOrder = ['aria-label="Consistency Score"', 'aria-label="Caffeine"', 'aria-label="Drinks"', 'aria-label="Nicotine"', 'aria-label="Weed"'].map((label) => html.indexOf(label));
assert.ok(cardOrder.every((index) => index >= 0), 'all five Data cards remain visible');
assert.deepEqual(cardOrder, [...cardOrder].sort((a, b) => a - b), 'Consistency remains first, followed by Caffeine, Drinks, Nicotine, and Weed');
assert.doesNotMatch(html, /clean|sober/i, 'Data cards do not introduce sobriety badges');
const css = fs.readFileSync(path.join(dir, 'theme.css'), 'utf8');
assert.match(css, /--scroll-pad-bottom:\s*calc\(var\(--nav-h\) \+ var\(--nav-gap\) \+ var\(--safe-bottom\)/, 'existing tab-bar and safe-area scroll clearance is preserved');
console.log('month-view, habit-streak, and chart-grid checks passed');

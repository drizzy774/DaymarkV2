// Day Mark Data tab: Consistency Score, then one bar chart card each for Caffeine, Drinks, Nicotine and Weed, then Patterns.
// Use: DayMarkGraphs.render(element, state, { onChange(prefs), look(item) })
// Every color comes from theme.css (classes and CSS variables); every threshold comes from config.js.
(function (root) {
  'use strict';
  const CFG = root.DayMarkConfig;
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const noon = (y, m, d) => new Date(y, m, d, 12);
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => String(Math.round(n * 10) / 10);
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);
  const svg = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;

  const RANGES = ['7D', 'Month', 'Year'];
  const VS = { '7D': 'last week', Month: 'last month', Year: 'last year' };
  const CARDS = { consistency: 'Consistency Score', caffeine: 'Caffeine', drinks: 'Drinks', nicotine: 'Nicotine', weed: 'Weed' };
  const DEFAULT_ORDER = ['consistency', 'caffeine', 'drinks', 'nicotine', 'weed'];
  const SUBS = {
    drinks: { name: 'Drinks', unit: 'drinks', cls: 'c-drinks', tone: 'blue', icon: svg('<path d="M6 3h12l-1.2 7.5a4.8 4.8 0 01-9.6 0z"/><path d="M12 15.3v5.2M8.5 21h7"/>') },
    nicotine: { name: 'Nicotine', unit: 'units', cls: 'c-nicotine', tone: 'violet', icon: svg('<path d="M3 15.5h12.5v3H3z"/><path d="M18 15.5h2v3h-2M17 12.5c1-1 1-2 0-3M20.5 12c1-1 1-1.8 0-2.8"/>') },
    caffeine: { name: 'Caffeine', unit: 'mg', cls: 'c-caffeine', tone: 'gold', icon: svg('<path d="M5 9h11v5a5 5 0 01-5 5h-1a5 5 0 01-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 010 5H16M8 3.5v2M12 3.5v2"/>') },
    weed: { name: 'Weed', unit: 'mg', cls: 'c-weed', tone: 'green', icon: svg('<path d="M12 21v-9"/><path d="M12 14.5c-4 0-7-3-7-7 4 0 7 3 7 7zM12 12c0-4 3-7 7-7 0 4-3 7-7 7z"/>') }
  };
  const SUB_ORDER = ['drinks', 'nicotine', 'caffeine', 'weed'];
  let range = '7D';
  let editing = false;

  // ----- periods -----
  function periods(r, today) {
    const y = today.getFullYear();
    const span = (start, n) => Array.from({ length: n }, (_, i) => addDays(start, i));
    if (r === '7D') return { days: span(addDays(today, -6), 7), prev: span(addDays(today, -13), 7) };
    if (r === 'Month') {
      const start = noon(y, today.getMonth(), 1);
      const daysInMonth = new Date(y, today.getMonth() + 1, 0).getDate();
      const prevStart = noon(y, today.getMonth() - 1, 1);
      const prevDays = new Date(y, today.getMonth(), 0).getDate();
      return { days: span(start, daysInMonth), prev: span(prevStart, prevDays) };
    }
    const len = (yy) => (new Date(yy, 1, 29).getMonth() === 1 ? 366 : 365);
    return { days: span(noon(y, 0, 1), len(y)), prev: span(noon(y - 1, 0, 1), len(y - 1)) };
  }

  // ----- data helpers -----
  const toDate = (k) => new Date(`${k}T12:00:00`);
  const shift = (k, n) => key(addDays(toDate(k), n));
  const goalsOf = (state) => { const own = (state.settings || {}).goals || {}; return Object.fromEntries(Object.entries(CFG.goals).map(([k, v]) => [k, typeof own[k] === 'number' ? own[k] : v])); };

  // ----- schedules -----
  // A habit is daily, on set weekdays (item.days, 0 = Sunday), or a number of times a week on any days (item.perWeek).
  // list.due[date] records which daily and set-day habits were due, so changing a schedule never rewrites old days.
  // Days saved before schedules existed only have a count, in list.totals[date].
  const existedOn = (item, date) => !item.created || item.created <= date;
  const doneOn = (list, item, date) => (list.completions[date] || []).includes(item.id);
  const onWeekday = (item, date) => !item.days || item.days.includes(toDate(date).getDay());
  const fixedDue = (list, date) => list.items.filter((item) => !item.perWeek && existedOn(item, date) && onWeekday(item, date)).map((item) => item.id);
  const countOnly = (list, date) => !(list.due || {})[date] && (list.totals || {})[date] !== undefined;
  const flexFrom = (item) => item.since || item.created || '';

  function weekCount(list, item, date, days = 7) {
    const start = shift(date, -toDate(date).getDay());
    let n = 0;
    for (let i = 0; i < days; i += 1) if (doneOn(list, item, shift(start, i))) n += 1;
    return n;
  }

  // A times-a-week habit counts on days it is done, and on days when it can no longer be put off.
  function flexCounts(list, item, date) {
    if (!item.perWeek || !existedOn(item, date) || date < flexFrom(item)) return false;
    if (doneOn(list, item, date)) return true;
    const weekday = toDate(date).getDay();
    if (flexFrom(item) > shift(date, -weekday)) return false; // no pressure in the week it was set up
    const need = item.perWeek - weekCount(list, item, date, weekday);
    return need > 0 && need >= 7 - weekday;
  }

  // Is this habit part of the day's score?
  function scoredOn(list, item, date) {
    if (countOnly(list, date)) return existedOn(item, date);
    const due = (list.due || {})[date];
    return (due ? due.includes(item.id) : !item.perWeek && existedOn(item, date) && onWeekday(item, date)) || flexCounts(list, item, date);
  }
  // Would ticking it on this day count?
  const canCount = (list, item, date) => scoredOn(list, item, date) || (!!item.perWeek && existedOn(item, date) && date >= flexFrom(item));

  function dayCount(list, date) {
    const ticked = list.completions[date] || [];
    if (countOnly(list, date)) {
      const late = list.items.filter((item) => !existedOn(item, date)).map((item) => item.id);
      const total = list.totals[date];
      return { done: Math.min(total, ticked.filter((id) => !late.includes(id)).length), total };
    }
    const ids = new Set((list.due || {})[date] || fixedDue(list, date));
    list.items.forEach((item) => { if (flexCounts(list, item, date)) ids.add(item.id); });
    return { done: ticked.filter((id) => ids.has(id)).length, total: ids.size };
  }

  // Called on every save: writes down what was due today, and on any days the app wasn't opened.
  function recordDays(list, today) {
    list.due = list.due || {};
    const recorded = Object.keys(list.due).sort();
    const tracked = trackedDays(list);
    let day = recorded.length ? shift(recorded[recorded.length - 1], 1) : tracked[0] || today;
    for (let i = 0; day < today && i < 3650; i += 1) {
      if (!list.due[day] && !countOnly(list, day)) list.due[day] = fixedDue(list, day);
      day = shift(day, 1);
    }
    list.due[today] = fixedDue(list, today);
  }

  // Before a times-a-week habit is deleted or rescheduled, write its past days down so old scores don't change.
  function keepPast(list, item, today) {
    if (!item.perWeek) return;
    list.due = list.due || {};
    let day = flexFrom(item) || trackedDays(list)[0] || today;
    const past = [];
    for (let i = 0; day < today && i < 3650; i += 1) { if (!countOnly(list, day) && flexCounts(list, item, day)) past.push(day); day = shift(day, 1); }
    past.forEach((date) => { const due = list.due[date] = list.due[date] || fixedDue(list, date); if (!due.includes(item.id)) due.push(item.id); });
  }

  const trackedDays = (list) => [...new Set([...Object.keys(list.completions), ...Object.keys(list.totals || {}), ...Object.keys(list.due || {})])].filter((k) => /^\d{4}-\d\d-\d\d$/.test(k)).sort();

  const WEEKDAYS = Array.from({ length: 7 }, (_, i) => new Date(2023, 0, 1 + i, 12).toLocaleDateString(undefined, { weekday: 'short' }));
  function scheduleText(list, item, date) {
    if (item.perWeek) return `${weekCount(list, item, date)} of ${item.perWeek} this week`;
    if (!item.days) return 'Daily';
    const days = item.days.join('');
    return days === '12345' ? 'Weekdays' : days === '06' ? 'Weekends' : item.days.map((d) => WEEKDAYS[d]).join(', ');
  }

  // ----- streaks -----
  const streakGoal = (list) => list.streakGoal || CFG.streakGoal;
  const pct = (list, date) => { const { done, total } = dayCount(list, date); return total ? done / total * 100 : null; };
  const averagePct = (list, days) => mean(days.map((d) => pct(list, key(d))).filter((v) => v !== null));
  // How many more habits make this a streak day.
  const stillNeeded = (list, date) => { const { done, total } = dayCount(list, date); return Math.max(0, Math.ceil(streakGoal(list) * total / 100) - done); };
  const isStreakDay = (list, date) => dayCount(list, date).total > 0 && stillNeeded(list, date) === 0;

  // Days with nothing due are skipped: they don't add to a streak or break it.
  function streaks(list) {
    const today = key(new Date());
    let day = trackedDays(list)[0], run = 0, best = 0;
    for (let i = 0; day && day <= today && i < 3650; i += 1) {
      if (isStreakDay(list, day)) { run += 1; best = Math.max(best, run); }
      else if (day !== today && dayCount(list, day).total > 0) run = 0;
      day = shift(day, 1);
    }
    return { current: run, best };
  }

  function habitStreak(list, item) {
    const today = key(new Date());
    const first = Object.keys(list.completions).filter((d) => doneOn(list, item, d)).sort()[0];
    let n = 0;
    if (first && item.perWeek) {
      let day = today;
      if (weekCount(list, item, day) >= item.perWeek) n += 1;
      for (day = shift(day, -7); weekCount(list, item, day) >= item.perWeek; day = shift(day, -7)) n += 1;
    } else if (first) {
      for (let day = today; day >= first; day = shift(day, -1)) {
        const due = (list.due || {})[day];
        if (!(due ? due.includes(item.id) : onWeekday(item, day))) continue;
        if (doneOn(list, item, day)) n += 1; else if (day !== today) break;
      }
    }
    if (item.perWeek) return { n, short: `${n}w`, long: `${n} week streak` };
    return item.days ? { n, short: `${n}×`, long: `${n} in a row` } : { n, short: `${n}d`, long: `${n} day streak` };
  }

  const habitChoices = (state) => state.lists.personal.items.map((item) => ({ key: `personal:${item.id}`, item }));

  const streakHtml = (streak) => `<span aria-label="${streak.long}">🔥 ${streak.short}</span>`;
  function streakSlots(state, slots, look) {
    const choices = habitChoices(state);
    return `<div class="habit-streak-slots" aria-label="Featured habit streaks">${slots.map((slot, index) => {
      const choice = choices.find((entry) => entry.key === slot);
      const item = choice && choice.item;
      const lk = item ? (look ? look(item) : { tone: 'blue', inner: `<b>${esc(item.label.trim().charAt(0).toUpperCase())}</b>` }) : { tone: 'blue', inner: '<span>+</span>' };
      const name = item ? esc(item.label) : 'Choose a habit';
      const options = choices.map((entry) => `<option value="${esc(entry.key)}" ${entry.key === slot ? 'selected' : ''}>${esc(entry.item.label)}</option>`).join('');
      return `<article class="habit-streak-slot"><div class="hicon xs tone-${lk.tone}" aria-hidden="true">${lk.inner}</div><label class="habit-streak-picker"><span aria-hidden="true">✎</span><select data-streak-slot="${index}" aria-label="Choose habit for streak slot ${index + 1}"><option value="" ${slot ? '' : 'selected'}>No habit selected</option>${options}</select></label><div class="habit-streak-copy"><b title="${name}">${name}</b>${item ? streakHtml(habitStreak(state.lists.personal, item)) : ''}</div></article>`;
    }).join('')}</div>`;
  }

  function firstTracked(state) {
    const l = state.lists.personal;
    const keys = [...Object.keys(l.completions), ...Object.keys(l.totals || {}), ...Object.keys(state.substance.counts || {}), ...Object.keys(state.substance.doses || {})];
    return keys.length ? keys.sort()[0] : null;
  }

  function subDay(state, k) {
    const sub = state.substance, day = (sub.counts || {})[k] || {}, doses = (sub.doses || {})[k] || {};
    const group = (g) => sub.items.filter((i) => i.group === g).reduce((s, i) => s + (day[i.id] || 0), 0);
    const mg = (kind) => (doses[kind] || []).reduce((a, b) => a + b, 0);
    return { drinks: group('drinks'), nicotine: group('nicotine'), caffeine: mg('caffeine'), weed: mg('weed') };
  }

  function build(state) {
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const todayKey = key(today), first = firstTracked(state);
    const p = periods(range, today);
    const live = (days) => days.filter((d) => first && key(d) >= first && key(d) <= todayKey);
    return { today, todayKey, first, p, cur: live(p.days), prv: live(p.prev), list: state.lists.personal };
  }

  const deltaHtml = (now, before) => {
    const diff = now === null || before === null ? 0 : Math.round(now - before);
    return diff ? `<span class="delta ${diff > 0 ? 'good' : 'bad'}" role="img" aria-label="${diff > 0 ? 'Up' : 'Down'} ${Math.abs(diff)} points from ${VS[range]}">${diff > 0 ? '▲' : '▼'} ${Math.abs(diff)}</span>` : '';
  };

  // Day-of-month labels: 1, 5, 10 … and the last day, dropping any that would touch the last one.
  const monthLabel = (d, i, days) => {
    const day = d.getDate(), last = days.length;
    return day === last || day === 1 || (day % 5 === 0 && last - day > 2) ? String(day) : '';
  };

  // ----- Consistency Score -----
  function consistency(state, c, look, habitSlots) {
    const l = c.list;
    const score = averagePct(l, c.cur);
    const before = averagePct(l, c.prv);
    const st = streaks(l);
    const months = range === 'Year';
    const cols = months ? 12 : c.p.days.length;
    const shape = range === '7D' ? { gap: '5px', h: '22px' } : range === 'Month' ? { gap: '2px', h: '16px' } : { gap: '5px', h: '22px' };
    const labels = months
      ? Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleDateString(undefined, { month: 'narrow' }))
      : c.p.days.map((d, i) => (range === '7D' ? d.toLocaleDateString(undefined, { weekday: 'narrow' }) : monthLabel(d, i, c.p.days)));
    const rows = l.items.map((item) => {
      const live = (d) => key(d) <= c.todayKey;
      const done = (d) => live(d) && doneOn(l, item, key(d));
      const due = (d) => live(d) && c.first && key(d) >= c.first && scoredOn(l, item, key(d));
      let cells;
      if (months) {
        cells = Array.from({ length: 12 }, (_, m) => {
          const ds = c.p.days.filter((d) => d.getMonth() === m && due(d));
          if (!ds.length) return '<i class="hm-cell na"></i>';
          const r = ds.filter(done).length / ds.length;
          return `<i class="hm-cell ${r === 0 ? '' : r < 0.34 ? 'l1' : r < 0.67 ? 'l2' : r < 0.99 ? 'l3' : 'l4'}" title="${Math.round(r * 100)}%"></i>`;
        });
      } else {
        cells = c.p.days.map((d) => `<i class="hm-cell ${done(d) ? 'l4' : due(d) ? '' : 'na'}"></i>`);
      }
      const dueDays = c.p.days.filter(due);
      const tally = `${dueDays.filter(done).length}/${dueDays.length}`;
      const lk = look ? look(item) : { tone: 'blue', inner: `<b>${esc(item.label.charAt(0))}</b>` };
      return `<div class="hm-habit"><div class="hm-name"><span class="hicon xs tone-${lk.tone}" aria-hidden="true">${lk.inner}</span><b>${esc(item.label)}</b><small>${tally}</small></div><div class="hm-row" role="img" aria-label="${esc(item.label)}: done ${tally} due days">${cells.join('')}</div></div>`;
    }).join('');
    const body = l.items.length
      ? `<div class="hm ${range === '7D' ? 'week' : ''}" style="--cols:${cols};--hm-gap:${shape.gap};--hm-h:${shape.h}"><div class="hm-row hm-head">${labels.map((t) => `<span class="hm-label">${t}</span>`).join('')}</div>${rows}</div>`
      : '<p class="muted">No habits yet.</p>';
    return `<section class="glass" aria-label="Consistency Score"><h3 class="dtitle">Consistency</h3>
      <div class="cs-row"><div class="cs-score">${score === null ? '—' : Math.round(score) + '%'}${deltaHtml(score, before)}</div>
        <div class="cs-meta"><span>🔥 <b>${st.current} ${st.current === 1 ? 'day' : 'days'}</b></span><span>Best <b>${st.best}</b></span></div></div>${streakSlots(state, habitSlots, look)}${body}</section>`;
  }

  // ----- Patterns: how habits go the day after each substance -----
  const PATTERN_DAYS = 90, MIN_DAYS = 5;
  const AFTER = { drinks: 'drinking', nicotine: 'nicotine', caffeine: 'caffeine', weed: 'weed' };

  function patterns(state, todayKey) {
    const l = state.lists.personal;
    const any = (k) => (l.completions[k] || []).length > 0 || ((state.journal || {})[k] || []).length > 0 || Object.values(subDay(state, k)).some((v) => v > 0);
    // Only compare days the app was used, and leave out today because it isn't finished.
    const days = [];
    for (let i = 1; i <= PATTERN_DAYS; i += 1) {
      const k = shift(todayKey, -i), before = shift(k, -1), score = pct(l, k);
      if (score !== null && any(k) && any(before)) days.push({ score, weekday: toDate(k).getDay(), used: subDay(state, before) });
    }
    const spread = (a) => { const m = mean(a); return a.reduce((s, v) => s + (v - m) ** 2, 0) / (a.length - 1) / a.length; };
    let compared = 0;
    const links = SUB_ORDER.map((kind) => {
      const split = (limit) => [days.filter((d) => d.used[kind] > limit), days.filter((d) => d.used[kind] <= limit)].map((side) => side.map((d) => d.score));
      let limit = 0, [after, other] = split(0);
      if (other.length < MIN_DAYS) { // used almost every day: compare heavier days with lighter ones
        const sorted = days.map((d) => d.used[kind]).sort((a, b) => a - b);
        limit = sorted[Math.floor((sorted.length - 1) / 2)] || 0;
        [after, other] = split(limit);
      }
      if (after.length < MIN_DAYS || other.length < MIN_DAYS) return null;
      compared += 1;
      const a = mean(after), b = mean(other);
      // Skip small gaps and gaps that could easily be chance (under two standard errors).
      if (Math.abs(a - b) < 8 || Math.abs(a - b) < 2 * Math.sqrt(spread(after) + spread(other))) return null;
      return { kind, what: limit ? `over ${amount(kind, limit)} ${kind === 'drinks' ? 'drinks' : AFTER[kind]}` : AFTER[kind], a, b, na: after.length, nb: other.length };
    }).filter(Boolean).sort((x, y) => Math.abs(y.a - y.b) - Math.abs(x.a - x.b));
    const week = WEEKDAYS.map((name, i) => { const s = days.filter((d) => d.weekday === i).map((d) => d.score); return { name, n: s.length, score: mean(s) }; });
    let weekdays = null;
    if (week.every((d) => d.n >= 3)) { const r = [...week].sort((x, y) => y.score - x.score); if (r[0].score - r[6].score >= 10) weekdays = { best: r[0], worst: r[6] }; }
    return { compared, links, weekdays };
  }

  // Left out entirely until there is something clear to show.
  function patternsCard(state, todayKey) {
    const p = patterns(state, todayKey);
    if (!p.links.length && !p.weekdays) return '';
    const bar = (name, v, cls) => `<div class="pt-bar"><span>${name}</span><i><em class="${cls}" style="width:${v}%"></em></i><b>${Math.round(v)}%</b></div>`;
    const links = p.links.map((r) => `<div class="pt ${SUBS[r.kind].cls}">${bar(`Day after ${r.what}`, r.a, 'hit')}${bar('Other days', r.b, '')}</div>`).join('');
    const w = p.weekdays;
    const week = w ? `<div class="pt">${bar(`Best: ${w.best.name}`, w.best.score, '')}${bar(`Hardest: ${w.worst.name}`, w.worst.score, '')}</div>` : '';
    return `<section class="glass" aria-label="Patterns"><h3 class="dtitle">Habits finished</h3>${links}${week}</section>`;
  }

  // ----- Substance charts: one full-width bar chart card per substance -----
  const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  function amount(kind, v) {
    const mg = SUBS[kind].unit === 'mg';
    return `${mg && v >= 10 ? Math.round(v).toLocaleString() : fmt(v)}${mg ? ' mg' : ''}`;
  }
  const readout = (kind, v, when) => `<b>${amount(kind, v)}</b> ${when}`;

  function chartCard(kind, state, c, collapsed) {
    const s = SUBS[kind];
    const target = goalsOf(state)[kind];
    const valueOn = (d) => subDay(state, key(d))[kind];
    const avg = mean(c.cur.map(valueOn)) || 0; // shown while the chart is open; a closed card shows today's amount
    const bars = range === 'Year'
      ? Array.from({ length: 12 }, (_, m) => {
        const ds = c.cur.filter((d) => d.getMonth() === m), month = new Date(2000, m, 1);
        return { label: month.toLocaleDateString(undefined, { month: 'narrow' }), when: `a day in ${month.toLocaleDateString(undefined, { month: 'short' })}`, value: ds.length ? mean(ds.map(valueOn)) : null };
      })
      : c.p.days.map((d, i) => ({
        label: range === '7D' ? d.toLocaleDateString(undefined, { weekday: 'narrow' }) : monthLabel(d, i, c.p.days),
        when: `${WEEKDAYS[d.getDay()]} ${d.getDate()}`,
        value: key(d) <= c.todayKey ? valueOn(d) : null
      }));
    const peak = Math.max(0, ...bars.map((b) => b.value || 0));
    const peakAt = bars.findIndex((b) => b.value === peak);
    // The target line only appears when the bars get near it; otherwise it would squash them flat.
    const showTarget = target > 0 && peak >= target / 2;
    const max = Math.max(peak, showTarget ? target : 0);
    const heading = `<h3 class="ctitle"><button class="chart-toggle" ${peak ? `data-collapse="${kind}" aria-expanded="${!collapsed}" aria-controls="chart-${kind}"` : 'disabled'}><span class="hicon sm tone-${s.tone}" aria-hidden="true">${s.icon}</span><span class="ct-name">${s.name}</span><span class="ct-value" data-readout="${kind}">${peak && !collapsed ? readout(kind, avg, 'a day') : readout(kind, valueOn(c.today), 'today')}</span>${peak ? `<span class="chev" aria-hidden="true">${CHEV}</span>` : ''}</button></h3>`;
    if (!peak) return `<section class="glass chart-card" aria-label="${s.name}">${heading}</section>`; // nothing logged: just the header
    const spoken = bars.filter((b) => b.value).map((b) => `${b.when}: ${amount(kind, b.value)}`).join(', ');
    return `<section class="glass chart-card ${s.cls}" aria-label="${s.name}">${heading}
      <div class="chart-body" id="chart-${kind}" ${collapsed ? 'hidden' : ''}>
        <div class="plot ${showTarget ? 'has-target' : ''}" data-plot="${kind}" style="--n:${bars.length}" role="img" aria-label="${esc(`${s.name}. ${spoken}${showTarget ? `. Target ${amount(kind, target)}` : ''}`)}">
          <div class="cols">${bars.map((b, i) => `<div class="col" ${b.value === null ? '' : `data-value="${b.value}" data-when="${esc(b.when)}"`}>${b.value ? `<i style="height:${b.value / max * 100}%">${i === peakAt ? `<span>${amount(kind, b.value).replace(' mg', '')}</span>` : ''}</i>` : ''}</div>`).join('')}
          ${showTarget ? `<div class="tline" style="bottom:${target / max * 100}%"><span>≤${target.toLocaleString()}</span></div>` : ''}</div>
          <div class="xaxis">${bars.map((b) => `<span>${b.label}</span>`).join('')}</div>
        </div>
      </div></section>`;
  }

  // Tap, drag or hover a chart to read one bar; the number at the top changes to match.
  function bindPlots(el) {
    el.querySelectorAll('[data-plot]').forEach((plot) => {
      const kind = plot.dataset.plot, out = el.querySelector(`[data-readout="${kind}"]`), normal = out.innerHTML;
      const cols = [...plot.querySelectorAll('.col')];
      let picked = null;
      const pick = (col) => {
        picked = col && col.dataset.value !== undefined ? col : null;
        cols.forEach((other) => other.classList.toggle('picked', other === picked));
        plot.classList.toggle('picking', !!picked);
        out.innerHTML = picked ? readout(kind, Number(picked.dataset.value), esc(picked.dataset.when)) : normal;
      };
      const under = (event) => { const box = plot.querySelector('.cols').getBoundingClientRect(); return cols[Math.floor((event.clientX - box.left) / box.width * cols.length)]; };
      plot.onpointerdown = (event) => { const col = under(event); pick(event.pointerType !== 'mouse' && col === picked ? null : col); };
      plot.onpointermove = (event) => pick(under(event));
      plot.onpointerleave = (event) => { if (event.pointerType === 'mouse') pick(null); };
    });
  }

  // ----- preferences, customize screen, render -----
  function prefsOf(state) {
    const p = state.dataPrefs || {};
    const saved = Array.isArray(p.cards) ? p.cards.filter((k, i, arr) => CARDS[k] && arr.indexOf(k) === i) : [];
    const chartOrder = saved.filter((k) => k !== 'consistency');
    const cards = ['consistency', ...chartOrder, ...DEFAULT_ORDER.filter((k) => k !== 'consistency' && !chartOrder.includes(k))];
    const collapsed = {};
    Object.keys(p.collapsed || {}).forEach((k) => { if (CARDS[k] && p.collapsed[k]) collapsed[k] = true; });
    const choices = habitChoices(state);
    const habitSlots = Array.isArray(p.habitSlots)
      ? Array.from({ length: 3 }, (_, i) => choices.some((choice) => choice.key === p.habitSlots[i]) ? p.habitSlots[i] : null)
      : [...choices.slice(0, 3).map((choice) => choice.key), null, null].slice(0, 3);
    return { cards, collapsed, habitSlots };
  }

  function customizeHtml(prefs) {
    const charts = prefs.cards.filter((id) => id !== 'consistency');
    const rows = `<div class="cust-row cust-pinned"><b class="cust-name">Consistency Score</b><span class="cust-fixed">Pinned</span></div>${charts.map((id, i) => {
      const position = i + 1;
      return `<div class="cust-row"><b class="cust-name">${CARDS[id]}</b><div class="arrows"><button class="reorder" data-c-move="${position}:-1" aria-label="Move ${CARDS[id]} up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="reorder" data-c-move="${position}:1" aria-label="Move ${CARDS[id]} down" ${i === charts.length - 1 ? 'disabled' : ''}>↓</button></div></div>`;
    }).join('')}`;
    return `<div class="screen-head"><div class="chead"><h1>Customize</h1><button class="text-button" id="cust-done">Done</button></div></div>
      <h2 class="sec-title">Card order</h2>${rows}`;
  }

  function render(el, state, opts) {
    const save = (opts && opts.onChange) || (() => {});
    const prefs = prefsOf(state);
    if (editing) {
      el.innerHTML = customizeHtml(prefs);
      el.querySelector('#cust-done').onclick = () => { editing = false; render(el, state, opts); };
      el.querySelectorAll('[data-c-move]').forEach((b) => b.onclick = () => { const [i, d] = b.dataset.cMove.split(':').map(Number); const p = prefsOf(state); [p.cards[i], p.cards[i + d]] = [p.cards[i + d], p.cards[i]]; save(p); });
      return;
    }
    const c = build(state);
    const look = opts && opts.look;
    const pieces = { consistency: consistency(state, c, look, prefs.habitSlots) };
    ['caffeine', 'drinks', 'nicotine', 'weed'].forEach((kind) => { pieces[kind] = chartCard(kind, state, c, !!prefs.collapsed[kind]); });
    const chartOrder = prefs.cards.filter((id) => id !== 'consistency');
    const chartGrid = chartOrder.map((id) => pieces[id]).join('');
    el.innerHTML = `<div class="screen-head"><h1>Data</h1></div>
      <div class="seg" role="group" aria-label="Time range">${RANGES.map((r) => `<button data-range="${r}" aria-pressed="${r === range}" class="${r === range ? 'on' : ''}">${r}</button>`).join('')}</div>
      ${pieces.consistency}<div class="chart-grid" aria-label="Substance charts">${chartGrid}</div>${patternsCard(state, c.todayKey)}`;
    bindPlots(el);
    el.querySelectorAll('[data-range]').forEach((b) => b.onclick = () => { range = b.dataset.range; render(el, state, opts); });
    el.querySelectorAll('[data-streak-slot]').forEach((picker) => picker.onchange = () => {
      const next = prefsOf(state);
      next.habitSlots[Number(picker.dataset.streakSlot)] = picker.value || null;
      save(next);
    });
    el.querySelectorAll('[data-collapse]').forEach((b) => b.onclick = () => {
      const p = prefsOf(state), id = b.dataset.collapse;
      if (p.collapsed[id]) delete p.collapsed[id]; else p.collapsed[id] = true;
      save(p);
    });
  }

  root.DayMarkGraphs = { render, streaks, dayCount, existedOn, scoredOn, canCount, weekCount, recordDays, keepPast, scheduleText, stillNeeded, streakGoal, isStreakDay, habitStreak, goalsOf, patterns, WEEKDAYS, setEditing: (v) => { editing = !!v; }, isEditing: () => editing };
})(typeof window !== 'undefined' ? window : globalThis);

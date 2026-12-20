// Day Mark Data tab: range switcher, summary cards, habit dots, substance chart, insights.
// Use: DayMarkGraphs.render(element, state)
(function (root) {
  'use strict';
  const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const noon = (y, m, d) => new Date(y, m, d, 12);
  const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fmt = (n) => String(Math.round(n * 10) / 10);
  const DRINK = '#60a5fa', NIC = '#a78bfa', CAF = '#2dd4bf', WEED = '#4ade80';
  const VS = { '7D': 'vs last week', '30D': 'vs prior 30 days', Month: 'vs last month', Year: 'vs last year' };
  const THIS = { '7D': 'this week', '30D': 'in the last 30 days', Month: 'this month', Year: 'this year' };
  const RANGES = ['7D', '30D', 'Month', 'Year'];
  let range = '7D';

  function periods(r, today) {
    const y = today.getFullYear(), m = today.getMonth();
    const span = (start, n) => Array.from({ length: n }, (_, i) => addDays(start, i));
    if (r === '7D') return { days: span(addDays(today, -6), 7), prev: span(addDays(today, -13), 7) };
    if (r === '30D') return { days: span(addDays(today, -29), 30), prev: span(addDays(today, -59), 30) };
    if (r === 'Month') return { days: span(noon(y, m, 1), new Date(y, m + 1, 0).getDate()), prev: span(noon(y, m - 1, 1), new Date(y, m, 0).getDate()) };
    const len = (yy) => (new Date(yy, 1, 29).getMonth() === 1 ? 366 : 365);
    return { days: span(noon(y, 0, 1), len(y)), prev: span(noon(y - 1, 0, 1), len(y - 1)) };
  }

  // ----- data helpers -----
  const totalFor = (list, date) => (list.totals && list.totals[date] !== undefined ? list.totals[date] : list.items.length);
  const pct = (list, date) => { const t = totalFor(list, date); return t ? Math.min(100, (list.completions[date] || []).length / t * 100) : 0; };
  const isFull = (list, date) => { const t = totalFor(list, date); return t > 0 && (list.completions[date] || []).length >= t; };

  function streaks(list) {
    const step = (k, n) => key(addDays(new Date(`${k}T12:00:00`), n));
    const today = key(new Date());
    let day = isFull(list, today) ? today : step(today, -1), current = 0;
    while (isFull(list, day) && current < 3650) { current += 1; day = step(day, -1); }
    let best = 0, run = 0, prev = null;
    Object.keys(list.completions).filter((d) => isFull(list, d)).sort().forEach((d) => { run = prev && step(prev, 1) === d ? run + 1 : 1; best = Math.max(best, run); prev = d; });
    return { current, best: Math.max(best, current) };
  }

  function firstTracked(state) {
    const l = state.lists.personal;
    const keys = [...Object.keys(l.completions), ...Object.keys(l.totals || {}), ...Object.keys(state.substance.counts)];
    return keys.length ? keys.sort()[0] : null;
  }

  const idsOf = (state, group) => state.substance.items.filter((i) => i.group === group).map((i) => i.id);
  const groupSum = (state, date, group) => { const day = state.substance.counts[date] || {}; return idsOf(state, group).reduce((s, id) => s + (day[id] || 0), 0); };
  const mean = (a) => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);

  function build(state) {
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const todayKey = key(today), first = firstTracked(state);
    const p = periods(range, today);
    const live = (days) => days.filter((d) => first && key(d) >= first && key(d) <= todayKey);
    const cur = live(p.days), prv = live(p.prev);
    const list = state.lists.personal;
    return { today, todayKey, first, p, cur, prv, list };
  }

  // ----- sections -----
  // ----- customizable summary squares -----
  const SQUARES = { habit: 'Habit Score', streak: 'Streak', best: 'Best Streak', substance: 'Substance (drinks · nic)', drinks: 'Drinks', nicotine: 'Nicotine', caffeine: 'Caffeine', weed: 'Weed', none: 'Hidden' };
  const GRAPHS = { habits: 'Habit Consistency', substance: 'Substance Intake', caffeine: 'Caffeine', weed: 'Weed' };
  const DEFAULTS = { squares: ['habit', 'streak', 'substance'], graphs: ['habits', 'substance', 'caffeine', 'weed'] };
  let editing = false;

  function prefsOf(state) {
    const p = state.dataPrefs || {};
    const squares = Array.isArray(p.squares) && p.squares.length === 3 && p.squares.every((k) => SQUARES[k]) ? p.squares : DEFAULTS.squares;
    const saved = Array.isArray(p.graphs) ? p.graphs.filter((k, i, a) => GRAPHS[k] && a.indexOf(k) === i) : [];
    const graphs = [...saved, ...DEFAULTS.graphs.filter((k) => !saved.includes(k))];
    return { squares: [...squares], graphs };
  }

  const perDay = (days, get) => (days.length ? days.reduce((t, d) => t + get(key(d)), 0) / days.length : null);

  function changeLine(now, before) {
    if (now === null || !before) return '<span class="delta">No earlier data</span>';
    const ch = Math.round(Math.abs(now - before) / before * 100);
    if (ch === 0) return '<span class="delta">Same as before</span>';
    return `<span class="delta ${now < before ? 'good' : 'bad'}">${ch}% ${now < before ? 'lower' : 'higher'}</span>`;
  }

  function square(kind, state, c) {
    const box = (label, value, sub, small) => `<div class="stat"><span class="k">${label}</span><b${small ? ' class="small"' : ''}>${value}</b>${sub}</div>`;
    const metric = (label, get, unit) => { const now = perDay(c.cur, get), before = c.prv.length ? perDay(c.prv, get) : null; return box(label, now === null ? '—' : `${fmt(now)}${unit}`, changeLine(now, before)); };
    if (kind === 'habit') {
      const score = mean(c.cur.map((d) => pct(c.list, key(d))));
      const prevScore = mean(c.prv.map((d) => pct(c.list, key(d))));
      let delta = '<span class="delta">No earlier data</span>';
      if (score !== null && prevScore !== null) { const diff = Math.round(score - prevScore); delta = `<span class="delta ${diff >= 0 ? 'good' : 'bad'}">${diff >= 0 ? '+' : ''}${diff}% ${VS[range]}</span>`; }
      return box('Habit Score', score === null ? '—' : Math.round(score) + '%', delta);
    }
    if (kind === 'streak' || kind === 'best') {
      const st = streaks(c.list);
      return kind === 'streak'
        ? box('Streak <i aria-hidden="true">🔥</i>', `${st.current} ${st.current === 1 ? 'day' : 'days'}`, `<span class="delta">Best ${st.best}</span>`)
        : box('Best Streak', `${st.best} ${st.best === 1 ? 'day' : 'days'}`, `<span class="delta">Current ${st.current}</span>`);
    }
    if (kind === 'substance') {
      const dr = perDay(c.cur, (k) => groupSum(state, k, 'drinks')), ni = perDay(c.cur, (k) => groupSum(state, k, 'nicotine'));
      const total = (k) => groupSum(state, k, 'drinks') + groupSum(state, k, 'nicotine');
      const now = dr === null ? null : dr + ni, before = c.prv.length ? perDay(c.prv, total) : null;
      return box('Substance', dr === null ? '—' : `${fmt(dr)} drinks · ${fmt(ni)} nic`, changeLine(now, before), true);
    }
    if (kind === 'drinks') return metric('Drinks / day', (k) => groupSum(state, k, 'drinks'), '');
    if (kind === 'nicotine') return metric('Nicotine / day', (k) => groupSum(state, k, 'nicotine'), '');
    if (kind === 'caffeine') return metric('Caffeine / day', (k) => doseMg(state, k, 'caffeine'), ' mg');
    return metric('Weed / day', (k) => doseMg(state, k, 'weed'), ' mg');
  }

  function stats(state, c) {
    const shown = prefsOf(state).squares.filter((k) => k !== 'none');
    if (!shown.length) return '';
    return `<div class="stats" style="grid-template-columns:repeat(${shown.length},1fr)">${shown.map((k) => square(k, state, c)).join('')}</div>`;
  }

  function habits(state, c) {
    const l = c.list;
    const rows = l.items.map((item) => {
      let start = item.created || c.first;
      if (start < c.first) start = c.first;
      const dots = c.p.days.map((d) => {
        const k = key(d);
        if (k > c.todayKey) return range === '7D' ? '' : '<i class="dot na"></i>';
        if (!c.first || k < start) return '<i class="dot na"></i>';
        return `<i class="dot ${(l.completions[k] || []).includes(item.id) ? 'on' : 'off'}"></i>`;
      }).join('');
      const eligible = c.cur.filter((d) => key(d) >= start);
      const done = eligible.filter((d) => (l.completions[key(d)] || []).includes(item.id)).length;
      const percent = eligible.length ? Math.round(done / eligible.length * 100) : null;
      const bar = `<div class="hbar"><div style="width:${percent || 0}%"></div></div>`;
      const long = range !== '7D';
      return { item, percent, done, total: eligible.length, html: `<div class="habit ${long ? 'long' : ''}">
        <div class="hname"><b>${esc(item.label)}</b><small>${done} of ${eligible.length} days</small></div>
        <div class="hvis">${range === 'Year' ? bar : `<div class="dots ${long ? 'tiny' : ''}">${dots}</div>`}</div>
        <div class="hpct">${percent === null ? '—' : percent + '%'}</div></div>` };
    });
    const body = rows.length ? rows.map((r) => r.html).join('') : '<p class="muted">Add habits on the Personal tab and they will show up here.</p>';
    return { rows, html: `<section class="glass"><h3 class="big">Habit Consistency (${{ '7D': '7 Days', '30D': '30 Days', Month: 'This Month', Year: 'This Year' }[range]})</h3>${body}</section>` };
  }

  const doseMg = (state, k, kind) => ((((state.substance.doses || {})[k]) || {})[kind] || []).reduce((a, b) => a + b, 0);
  const PERIOD = { '7D': '7 Days', '30D': '30 Days', Month: 'This Month', Year: 'This Year' };

  function niceStep(top) {
    const steps = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000];
    return steps.find((st) => top / st <= 5) || 5000;
  }

  // series: [{ name, color, get(dateKey) }] drawn stacked from the bottom up.
  function barChart(title, subtitle, c, series, legend) {
    const bars = [];
    const sumOf = (days, s) => days.reduce((t, d) => t + s.get(key(d)), 0);
    if (range === 'Year') {
      for (let m = 0; m < 12; m++) {
        const ds = c.p.days.filter((d) => d.getMonth() === m);
        bars.push({ label: new Date(2000, m, 1).toLocaleDateString(undefined, { month: 'short' }), vals: series.map((s) => sumOf(ds, s)) });
      }
    } else {
      c.p.days.forEach((d, i) => {
        let label = '';
        if (range === '7D') label = d.toLocaleDateString(undefined, { weekday: 'short' });
        else if (range === '30D') label = i % 5 === 0 ? d.getDate() : '';
        else label = (d.getDate() === 1 || d.getDate() % 5 === 0) ? d.getDate() : '';
        bars.push({ label, vals: series.map((s) => s.get(key(d))) });
      });
    }
    const top = Math.max(0, ...bars.map((b) => b.vals.reduce((a, v) => a + v, 0)));
    const step = Math.max(niceStep(Math.max(top, 4)), top <= 8 ? 2 : 1);
    const max = Math.max(step * 2, Math.ceil(top / step) * step);
    const X0 = 34, W = 296, Y0 = 10, H = 150, slot = W / bars.length, bw = Math.min(30, slot * 0.7);
    const yv = (v) => Y0 + H - v / max * H;
    let svg = '';
    for (let v = 0; v <= max; v += step) svg += `<line x1="${X0}" x2="${X0 + W}" y1="${yv(v)}" y2="${yv(v)}" stroke="rgba(255,255,255,.10)"/><text x="${X0 - 6}" y="${yv(v) + 4}" text-anchor="end" font-size="11" fill="#a6afd3">${v}</text>`;
    bars.forEach((b, i) => {
      const x = X0 + i * slot + (slot - bw) / 2;
      let acc = 0;
      const last = b.vals.map((v, j) => (v ? j : -1)).reduce((a, j) => Math.max(a, j), -1);
      b.vals.forEach((v, j) => {
        if (!v) return;
        svg += `<rect x="${x}" y="${yv(acc + v)}" width="${bw}" height="${v / max * H}" fill="${series[j].color}" rx="${j === last ? 3 : 0}"/>`;
        acc += v;
      });
      if (b.label !== '') svg += `<text x="${x + bw / 2}" y="${Y0 + H + 18}" text-anchor="middle" font-size="11" fill="#a6afd3">${b.label}</text>`;
    });
    return `<section class="glass"><h3 class="big">${title} (${PERIOD[range]})</h3>
      <p class="muted">${subtitle}${range === 'Year' ? ', total per month' : ''}</p>
      <svg viewBox="0 0 340 190" width="100%" role="img" aria-label="${esc(title)} bar chart">${svg}</svg>
      <div class="legend">${legend}</div></section>`;
  }

  function charts(state, c) {
    const names = (grp) => idsOf(state, grp).map((id) => esc(state.substance.items.find((i) => i.id === id).label)).join(', ');
    const dot = (color) => `<i style="background:${color}"></i>`;
    return {
      substance: barChart('Substance Intake', 'Drinks vs Nicotine', c,
        [{ color: DRINK, get: (k) => groupSum(state, k, 'drinks') }, { color: NIC, get: (k) => groupSum(state, k, 'nicotine') }],
        `<span>${dot(DRINK)}Drinks (${names('drinks') || 'none'})</span><span>${dot(NIC)}Nicotine (${names('nicotine') || 'none'})</span>`),
      caffeine: barChart('Caffeine Intake', 'Milligrams (mg)', c, [{ color: CAF, get: (k) => doseMg(state, k, 'caffeine') }], `<span>${dot(CAF)}Caffeine (mg)</span>`),
      weed: barChart('Weed Intake', 'Milligrams (mg)', c, [{ color: WEED, get: (k) => doseMg(state, k, 'weed') }], `<span>${dot(WEED)}Weed (mg)</span>`)
    };
  }

  function insights(state, c, rows) {
    const out = [];
    const l = c.list, days = c.cur;
    const loggedAny = days.some((d) => groupSum(state, key(d), 'drinks') + groupSum(state, key(d), 'nicotine') > 0);
    const zero = days.filter((d) => groupSum(state, key(d), 'drinks') === 0).map((d) => pct(l, key(d)));
    const some = days.filter((d) => groupSum(state, key(d), 'drinks') > 0).map((d) => pct(l, key(d)));
    if (loggedAny && zero.length >= 2 && some.length >= 2 && mean(some) > 0) {
      const diff = Math.round((mean(zero) - mean(some)) / mean(some) * 100);
      out.push(Math.abs(diff) < 5 ? 'Habit completion looks about the same on drink and no-drink days.' : `Habit completion is ${Math.abs(diff)}% ${diff > 0 ? 'higher' : 'lower'} on zero-drink days.`);
    }
    const ranked = rows.filter((r) => r.percent !== null && r.total >= 3).sort((a, b) => b.percent - a.percent);
    const detail = [];
    if (ranked.length) detail.push(`${esc(ranked[0].item.label)} is your most consistent habit ${THIS[range]} (${ranked[0].percent}%).`);
    if (ranked.length > 1 && ranked[ranked.length - 1].percent < ranked[0].percent) detail.push(`${esc(ranked[ranked.length - 1].item.label)} has the most room to grow (${ranked[ranked.length - 1].percent}%).`);
    if (!out.length && !detail.length) return `<section class="glass"><div class="ihead"><h3 class="big">Patterns &amp; Insights</h3><span class="pill">INSIGHT</span></div><p class="muted">Keep logging. Patterns show up after a few days of data.</p></section>`;
    const first = out.length ? out.shift() : detail.shift();
    return `<section class="glass"><div class="ihead"><h3 class="big">Patterns &amp; Insights</h3><span class="pill">INSIGHT</span></div>
      <p class="lead"><span aria-hidden="true">⚡</span> ${first}</p>${[...out, ...detail].map((t) => `<p class="muted">${t}</p>`).join('')}</section>`;
  }

  function customizeHtml(prefs) {
    const sq = prefs.squares.map((kind, i) => `<div class="glass cust-row"><div class="arrows"><button class="reorder" data-sq-move="${i}:-1" aria-label="Move square ${i + 1} left" ${i === 0 ? 'disabled' : ''}>‹</button><button class="reorder" data-sq-move="${i}:1" aria-label="Move square ${i + 1} right" ${i === 2 ? 'disabled' : ''}>›</button></div><select class="dose-select" data-sq="${i}" aria-label="Square ${i + 1}">${Object.entries(SQUARES).map(([k, label]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${label}</option>`).join('')}</select></div>`).join('');
    const gr = prefs.graphs.map((id, i) => `<div class="glass cust-row"><b class="cust-name">${GRAPHS[id]}</b><div class="arrows"><button class="reorder" data-g-move="${i}:-1" aria-label="Move ${GRAPHS[id]} up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="reorder" data-g-move="${i}:1" aria-label="Move ${GRAPHS[id]} down" ${i === prefs.graphs.length - 1 ? 'disabled' : ''}>↓</button></div></div>`).join('');
    return `<div class="screen-head"><div class="eyebrow">DAY MARK <span>·</span> INSIGHTS</div><div class="chead"><h1>Customize</h1><button class="text-button" id="cust-done">Done</button></div></div>
      <h2 class="sec-title">Summary squares</h2>${sq}
      <h2 class="sec-title">Graphs</h2>${gr}
      <p class="muted" style="margin-top:10px">Patterns &amp; Insights always stays at the bottom.</p>`;
  }

  function render(el, state, opts) {
    const save = (opts && opts.onChange) || (() => {});
    const prefs = prefsOf(state);
    if (editing) {
      el.innerHTML = customizeHtml(prefs);
      el.querySelector('#cust-done').onclick = () => { editing = false; render(el, state, opts); };
      el.querySelectorAll('[data-sq]').forEach((s) => s.onchange = () => { const p = prefsOf(state); p.squares[Number(s.dataset.sq)] = s.value; save(p); });
      el.querySelectorAll('[data-sq-move]').forEach((b) => b.onclick = () => { const [i, d] = b.dataset.sqMove.split(':').map(Number); const p = prefsOf(state); [p.squares[i], p.squares[i + d]] = [p.squares[i + d], p.squares[i]]; save(p); });
      el.querySelectorAll('[data-g-move]').forEach((b) => b.onclick = () => { const [i, d] = b.dataset.gMove.split(':').map(Number); const p = prefsOf(state); [p.graphs[i], p.graphs[i + d]] = [p.graphs[i + d], p.graphs[i]]; save(p); });
      return;
    }
    const c = build(state);
    const h = habits(state, c);
    const pieces = { habits: h.html, ...charts(state, c) };
    el.innerHTML = `<div class="screen-head"><div class="eyebrow">DAY MARK <span>·</span> INSIGHTS</div><h1>Data</h1></div>
      <div class="seg" role="group" aria-label="Time range">${RANGES.map((r) => `<button data-range="${r}" aria-pressed="${r === range}" class="${r === range ? 'on' : ''}">${r}</button>`).join('')}</div>
      ${stats(state, c)}${prefs.graphs.map((id) => pieces[id]).join('')}${insights(state, c, h.rows)}`;
    el.querySelectorAll('[data-range]').forEach((b) => b.onclick = () => { range = b.dataset.range; render(el, state, opts); });
  }

  root.DayMarkGraphs = { render, streaks, setEditing: (v) => { editing = !!v; }, isEditing: () => editing };
})(window);

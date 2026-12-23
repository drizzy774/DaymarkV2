// Day Mark Data tab: Consistency Score, Correlation Insights, Weekly Trends, Substance Breakdown.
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

  const RANGES = ['7D', '30D', 'Year'];
  const VS = { '7D': 'vs last week', '30D': 'vs prior 30 days', Year: 'vs last year' };
  const LABEL = { '7D': '7 Days', '30D': '30 Days', Year: 'This Year' };
  const CARDS = { consistency: 'Consistency Score', correlation: 'Correlation Insights', trends: 'Weekly Trends', breakdown: 'Substance Breakdown' };
  const DEFAULT_ORDER = ['consistency', 'correlation', 'trends', 'breakdown'];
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
    if (r === '30D') return { days: span(addDays(today, -29), 30), prev: span(addDays(today, -59), 30) };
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

  const head = (title, sub, right) => `<div class="dhead"><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${right || ''}</div>`;
  const deltaHtml = (now, before, suffix, lowerIsGood) => {
    if (now === null || before === null) return '<span class="delta">No earlier data</span>';
    const diff = Math.round(now - before);
    const good = lowerIsGood ? diff <= 0 : diff >= 0;
    return `<span class="delta ${diff === 0 ? '' : good ? 'good' : 'bad'}">${diff > 0 ? '+' : ''}${diff}${suffix} ${VS[range]}</span>`;
  };

  // ----- Consistency Score -----
  function consistency(state, c, look) {
    const l = c.list;
    const score = mean(c.cur.map((d) => pct(l, key(d))));
    const before = mean(c.prv.map((d) => pct(l, key(d))));
    const st = streaks(l);
    const months = range === 'Year';
    const cols = months ? 12 : c.p.days.length;
    const shape = range === '7D' ? { gap: '8px', h: '22px' } : range === '30D' ? { gap: '2px', h: '16px' } : { gap: '5px', h: '22px' };
    const labels = months
      ? Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleDateString(undefined, { month: 'narrow' }))
      : c.p.days.map((d, i) => (range === '7D' ? d.toLocaleDateString(undefined, { weekday: 'narrow' }) : (i % 5 === 0 ? d.getDate() : '')));
    const rows = l.items.map((item) => {
      const start = item.created && item.created > (c.first || '') ? item.created : c.first;
      const eligible = (d) => c.first && key(d) >= start && key(d) <= c.todayKey;
      const doneOn = (d) => (l.completions[key(d)] || []).includes(item.id);
      let cells;
      if (months) {
        cells = Array.from({ length: 12 }, (_, m) => {
          const ds = c.p.days.filter((d) => d.getMonth() === m && eligible(d));
          if (!ds.length) return '<i class="hm-cell na"></i>';
          const r = ds.filter(doneOn).length / ds.length;
          return `<i class="hm-cell ${r === 0 ? '' : r < 0.34 ? 'l1' : r < 0.67 ? 'l2' : r < 0.99 ? 'l3' : 'l4'}" title="${Math.round(r * 100)}%"></i>`;
        });
      } else {
        cells = c.p.days.map((d) => (!eligible(d) ? '<i class="hm-cell na"></i>' : `<i class="hm-cell ${doneOn(d) ? 'l4' : ''}"></i>`));
      }
      const lk = look ? look(item) : { tone: 'blue', inner: `<b>${esc(item.label.charAt(0))}</b>` };
      return `<div class="hm-row" role="img" aria-label="${esc(item.label)} history"><span class="hicon xs tone-${lk.tone}">${lk.inner}</span>${cells.join('')}</div>`;
    }).join('');
    const body = l.items.length
      ? `<div class="hm" style="--cols:${cols};--hm-gap:${shape.gap};--hm-h:${shape.h}"><div class="hm-row"><span></span>${labels.map((t) => `<span class="hm-label">${t}</span>`).join('')}</div>${rows}</div>
         <div class="hm-legend">Less ${['', 'l1', 'l2', 'l3', 'l4'].map((cl) => `<i class="hm-cell ${cl}"></i>`).join('')} More</div>`
      : '<p class="muted">Add habits on the Personal tab and they will show up here.</p>';
    return `<section class="glass" aria-label="Consistency Score">${head('Consistency Score', LABEL[range], deltaHtml(score, before, '%', false))}
      <div class="cs-row"><div class="cs-score">${score === null ? '—' : Math.round(score) + '%'}</div>
        <div class="cs-meta"><span>🔥 Current <b>${st.current} ${st.current === 1 ? 'day' : 'days'}</b></span><span>Peak <b>${st.best} ${st.best === 1 ? 'day' : 'days'}</b></span></div></div>${body}</section>`;
  }

  // ----- Correlation Insights -----
  function correlation(state, c) {
    const high = CFG.caffeineHighMg;
    const rules = [
      { kind: 'drinks', test: (t) => t.drinks >= 1, on: 'drink days', off: 'zero-drink days', title: 'Drinks' },
      { kind: 'nicotine', test: (t) => t.nicotine >= 1, on: 'nicotine days', off: 'nicotine-free days', title: 'Nicotine' },
      { kind: 'caffeine', test: (t) => t.caffeine >= high, on: `${high}+ mg days`, off: 'lower-caffeine days', title: `Caffeine ${high}+ mg` },
      { kind: 'weed', test: (t) => t.weed >= 1, on: 'weed days', off: 'weed-free days', title: 'Weed' }
    ];
    const days = c.cur.map((d) => ({ h: pct(c.list, key(d)), t: subDay(state, key(d)) }));
    const rows = rules.map((r) => {
      const withDays = days.filter((d) => r.test(d.t)).map((d) => d.h);
      const without = days.filter((d) => !r.test(d.t)).map((d) => d.h);
      const s = SUBS[r.kind];
      const icon = `<span class="hicon sm tone-${s.tone}">${s.icon}</span>`;
      if (withDays.length < CFG.minDaysToCompare || without.length < CFG.minDaysToCompare) {
        return `<div class="corr">${icon}<div class="corr-text"><b>${r.title}</b><small>Not enough ${withDays.length < CFG.minDaysToCompare ? r.on : r.off} to compare yet</small></div><span class="corr-chip">—</span></div>`;
      }
      const a = mean(without), b = mean(withDays), diff = Math.round(a - b);
      const cls = Math.abs(diff) < 3 ? '' : diff > 0 ? 'good' : 'bad';
      return `<div class="corr">${icon}<div class="corr-text"><b>${r.title}</b><small>Habits ${Math.round(a)}% on ${r.off} vs ${Math.round(b)}% on ${r.on}</small>
        <div class="corr-bars" aria-hidden="true"><i class="a" style="width:${Math.max(3, a)}%"></i><i class="b" style="width:${Math.max(3, b)}%"></i></div></div>
        <span class="corr-chip ${cls}">${diff > 0 ? '+' : ''}${diff} pts</span></div>`;
    }).join('');
    return `<section class="glass" aria-label="Correlation Insights">${head('Correlation Insights', 'Habits vs. Substances')}${rows}
      <p class="note-foot">Days with nothing logged count as substance-free. These are patterns in your numbers, not proof of cause.</p></section>`;
  }

  // ----- Weekly Trends -----
  function trends(state, c) {
    const goals = CFG.goals;
    const by = Array.from({ length: 7 }, () => ({ h: [], s: [] }));
    c.cur.forEach((d) => {
      const i = (d.getDay() + 6) % 7, t = subDay(state, key(d));
      by[i].h.push(pct(c.list, key(d)));
      by[i].s.push(Math.min(100, Math.max(t.drinks / goals.drinks, t.nicotine / goals.nicotine, t.caffeine / goals.caffeine, t.weed / goals.weed) * 100));
    });
    const days = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const X0 = 34, W = 296, Y0 = 10, H = 150, slot = W / 7, bw = 20, yv = (v) => Y0 + H - v / 100 * H;
    let out = '<defs><linearGradient id="bh" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--chart-habits-a)"/><stop offset="1" style="stop-color:var(--chart-habits-b)"/></linearGradient></defs>';
    [0, 25, 50, 75, 100].forEach((v) => { out += `<line class="gl" x1="${X0}" x2="${X0 + W}" y1="${yv(v)}" y2="${yv(v)}"/><text class="ax" x="${X0 - 6}" y="${yv(v) + 4}" text-anchor="end">${v}%</text>`; });
    const pts = [];
    by.forEach((b, i) => {
      const cx = X0 + i * slot + slot / 2;
      const h = mean(b.h), s = mean(b.s);
      if (h !== null && h > 0) out += `<rect class="bar-habits" x="${cx - bw / 2}" y="${yv(h)}" width="${bw}" height="${h / 100 * H}" rx="4"/>`;
      if (s !== null) pts.push([cx, yv(s)]);
      out += `<text class="ax" x="${cx}" y="${Y0 + H + 18}" text-anchor="middle">${days[i]}</text>`;
    });
    if (pts.length > 1) out += `<polyline class="line-sub" points="${pts.map((p) => p.join(',')).join(' ')}"/>`;
    pts.forEach(([x, y]) => { out += `<circle class="dot-sub" cx="${x}" cy="${y}" r="3.5"/>`; });
    const sub = range === '7D' ? 'This week, Mon to Sun' : `Average by weekday, ${LABEL[range].toLowerCase()}`;
    return `<section class="glass" aria-label="Weekly Trends">${head('Weekly Trends', sub)}
      <svg viewBox="0 0 340 190" width="100%" role="img" aria-label="Habits completed and substance level by weekday">${out}</svg>
      <div class="legend"><span><i style="background:var(--chart-habits-a)"></i>Habits completed</span><span><i style="background:var(--chart-substance)"></i>Substance level</span></div>
      <p class="note-foot">Substance level is your highest category compared with its daily reference.</p></section>`;
  }

  // ----- Substance Breakdown -----
  function breakdown(state, c) {
    const rows = SUB_ORDER.map((kind) => {
      const s = SUBS[kind];
      const vals = c.cur.map((d) => subDay(state, key(d))[kind]);
      const avg = mean(vals);
      const prevAvg = c.prv.length ? mean(c.prv.map((d) => subDay(state, key(d))[kind])) : null;
      let delta = '<span class="delta">No earlier data</span>';
      if (avg !== null && prevAvg) {
        const ch = Math.round(Math.abs(avg - prevAvg) / prevAvg * 100);
        delta = ch === 0 ? '<span class="delta">Same as before</span>' : `<span class="delta ${avg < prevAvg ? 'good' : 'bad'}">${avg < prevAvg ? '↓' : '↑'} ${ch}% ${VS[range]}</span>`;
      }
      // clean streak: consecutive days with none, counting back from today
      let clean = 0;
      for (let d = new Date(c.today); c.first && key(d) >= c.first && clean < 3650; d = addDays(d, -1)) { if (subDay(state, key(d))[kind] > 0) break; clean += 1; }
      const cleanDays = vals.filter((v) => v === 0).length;
      // sparkline: one bar per day (per month for the year view)
      let bars;
      if (range === 'Year') {
        bars = Array.from({ length: 12 }, (_, m) => { const ds = c.cur.filter((d) => d.getMonth() === m); return ds.length ? mean(ds.map((d) => subDay(state, key(d))[kind])) : 0; });
      } else {
        bars = c.p.days.map((d) => (key(d) <= c.todayKey ? subDay(state, key(d))[kind] : 0));
      }
      const top = Math.max(...bars, 0);
      const spark = bars.map((v) => `<i class="${v ? '' : 'z'}" style="height:${top ? Math.max(8, v / top * 100) : 8}%"></i>`).join('');
      return `<div class="brk ${s.cls}"><span class="hicon sm tone-${s.tone}">${s.icon}</span>
        <div class="brk-name"><b>${s.name}</b><small>${avg === null ? '—' : `${fmt(avg)} ${s.unit}/day`}</small>${delta}</div>
        <span class="brk-clean ${clean > 0 ? 'on' : ''}">${clean > 0 ? `${clean} clean ${clean === 1 ? 'day' : 'days'}` : 'Not clean today'}</span>
        <div class="brk-spark" role="img" aria-label="${s.name} per day">${spark}</div>
        <small class="delta" style="grid-column:3;text-align:right">${cleanDays} clean in ${LABEL[range].toLowerCase()}</small></div>`;
    }).join('');
    return `<section class="glass" aria-label="Substance Breakdown">${head('Substance Breakdown', `Daily averages, ${LABEL[range].toLowerCase()}`)}${rows}</section>`;
  }

  // ----- preferences, customize screen, render -----
  function prefsOf(state) {
    const saved = Array.isArray((state.dataPrefs || {}).cards) ? state.dataPrefs.cards.filter((k, i, a) => CARDS[k] && a.indexOf(k) === i) : [];
    return { cards: [...saved, ...DEFAULT_ORDER.filter((k) => !saved.includes(k))] };
  }

  function customizeHtml(prefs) {
    const rows = prefs.cards.map((id, i) => `<div class="cust-row"><b class="cust-name">${CARDS[id]}</b><div class="arrows"><button class="reorder" data-c-move="${i}:-1" aria-label="Move ${CARDS[id]} up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="reorder" data-c-move="${i}:1" aria-label="Move ${CARDS[id]} down" ${i === prefs.cards.length - 1 ? 'disabled' : ''}>↓</button></div></div>`).join('');
    return `<div class="screen-head"><div class="eyebrow">DAY MARK <span>·</span> INSIGHTS</div><div class="chead"><h1>Customize</h1><button class="text-button" id="cust-done">Done</button></div></div>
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
    const pieces = { consistency: consistency(state, c, look), correlation: correlation(state, c), trends: trends(state, c), breakdown: breakdown(state, c) };
    const chip = `${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(c.today)}`;
    el.innerHTML = `<div class="screen-head"><div class="eyebrow">DAY MARK <span>·</span> INSIGHTS</div><div class="titlerow"><h1>Data</h1><span class="datechip">Today · ${chip}</span></div></div>
      <div class="seg" role="group" aria-label="Time range">${RANGES.map((r) => `<button data-range="${r}" aria-pressed="${r === range}" class="${r === range ? 'on' : ''}">${r}</button>`).join('')}</div>
      ${prefs.cards.map((id) => pieces[id]).join('')}`;
    el.querySelectorAll('[data-range]').forEach((b) => b.onclick = () => { range = b.dataset.range; render(el, state, opts); });
  }

  root.DayMarkGraphs = { render, streaks, setEditing: (v) => { editing = !!v; }, isEditing: () => editing };
})(typeof window !== 'undefined' ? window : globalThis);

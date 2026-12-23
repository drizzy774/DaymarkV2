// Day Mark Data tab: Consistency Score, then one bar chart card each for Caffeine, Drinks, Nicotine and Weed.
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
  const VS = { '7D': 'vs last week', Month: 'vs last month', Year: 'vs last year' };
  const LABEL = { '7D': '7 Days', Month: 'This Month', Year: 'This Year' };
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

  function habitChoices(state) {
    return ['personal', 'workout'].flatMap((listKey) => {
      const list = state.lists[listKey];
      return (list.items || []).map((item) => ({ key: `${listKey}:${item.id}`, listKey, list, item }));
    });
  }

  function habitStreak(list, id, todayKey) {
    const has = (date) => (list.completions[date] || []).includes(id);
    let day = has(todayKey) ? todayKey : key(addDays(new Date(`${todayKey}T12:00:00`), -1));
    let count = 0;
    while (has(day) && count < 3650) { count += 1; day = key(addDays(new Date(`${day}T12:00:00`), -1)); }
    return count;
  }

  function streakSlots(state, slots, look, todayKey) {
    const choices = habitChoices(state);
    return `<div class="habit-streak-slots" aria-label="Featured habit streaks">${slots.map((slot, index) => {
      const choice = choices.find((entry) => entry.key === slot);
      const item = choice && choice.item;
      const lk = item ? (look ? look(item) : { tone: 'blue', inner: `<b>${esc(item.label.trim().charAt(0).toUpperCase())}</b>` }) : { tone: 'blue', inner: '<span>+</span>' };
      const name = item ? esc(item.label) : 'Choose a habit';
      const count = choice ? habitStreak(choice.list, item.id, todayKey) : 0;
      const options = ['personal', 'workout'].map((listKey) => {
        const group = choices.filter((entry) => entry.listKey === listKey);
        return group.length ? `<optgroup label="${listKey === 'personal' ? 'Personal' : 'Workout'}">${group.map((entry) => `<option value="${esc(entry.key)}" ${entry.key === slot ? 'selected' : ''}>${esc(entry.item.label)}</option>`).join('')}</optgroup>` : '';
      }).join('');
      return `<article class="habit-streak-slot"><div class="hicon xs tone-${lk.tone}" aria-hidden="true">${lk.inner}</div><div class="habit-streak-copy"><b title="${name}">${name}</b><span>${count}d streak</span></div><label class="habit-streak-picker"><span aria-hidden="true">✎</span><select data-streak-slot="${index}" aria-label="Choose habit for streak slot ${index + 1}"><option value="" ${slot ? '' : 'selected'}>No habit selected</option>${options}</select></label></article>`;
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

  const head = (title, sub, right) => `<div class="dhead"><div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>${right || ''}</div>`;
  const deltaHtml = (now, before, suffix, lowerIsGood) => {
    if (now === null || before === null) return '<span class="delta">No earlier data</span>';
    const diff = Math.round(now - before);
    const good = lowerIsGood ? diff <= 0 : diff >= 0;
    return `<span class="delta ${diff === 0 ? '' : good ? 'good' : 'bad'}">${diff > 0 ? '+' : ''}${diff}${suffix} ${VS[range]}</span>`;
  };

  // ----- Consistency Score -----
  function consistency(state, c, look, habitSlots) {
    const l = c.list;
    const score = mean(c.cur.map((d) => pct(l, key(d))));
    const before = mean(c.prv.map((d) => pct(l, key(d))));
    const st = streaks(l);
    const months = range === 'Year';
    const cols = months ? 12 : c.p.days.length;
    const shape = range === '7D' ? { gap: '8px', h: '22px' } : range === 'Month' ? { gap: '2px', h: '16px' } : { gap: '5px', h: '22px' };
    const monthLabel = (d, i, days) => {
      const day = d.getDate();
      return (day === 1 || day % 5 === 0 || i === days.length - 1) ? String(day) : '';
    };
    const labels = months
      ? Array.from({ length: 12 }, (_, m) => new Date(2000, m, 1).toLocaleDateString(undefined, { month: 'narrow' }))
      : c.p.days.map((d, i) => (range === '7D' ? d.toLocaleDateString(undefined, { weekday: 'narrow' }) : monthLabel(d, i, c.p.days)));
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
        <div class="cs-meta"><span>🔥 Current <b>${st.current} ${st.current === 1 ? 'day' : 'days'}</b></span><span>Peak <b>${st.best} ${st.best === 1 ? 'day' : 'days'}</b></span></div></div>${streakSlots(state, habitSlots, look, c.todayKey)}${body}</section>`;
  }

  // ----- Substance charts: one vertical bar chart card per substance -----
  const CHART_TOKEN = { caffeine: 'caf', drinks: 'drinks', nicotine: 'nic', weed: 'weed' };
  const niceStep = (top) => [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500, 1000, 2000, 5000].find((s) => top / s <= 4) || 10000;
  const whole = (n) => Math.round(n).toLocaleString();
  const CHEV = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 5l7 7-7 7"/></svg>';
  const weedSessions = (state, k) => ((((state.substance.doses || {})[k]) || {}).weed || []).length;

  function chartCard(kind, state, c, collapsed) {
    const s = SUBS[kind], tk = CHART_TOKEN[kind];
    const goals = CFG.goals;
    const valueOn = (k) => subDay(state, k)[kind];
    const target = kind === 'caffeine' ? goals.caffeine : kind === 'drinks' ? goals.drinks : null;
    const targetText = kind === 'caffeine' ? `${goals.caffeine} mg Target` : `Target ≤ ${goals.drinks}`;
    const live = c.cur.map((d) => valueOn(key(d)));
    const total = live.reduce((a, b) => a + b, 0);
    const avg = mean(live);

    // header text
    const title = kind === 'caffeine' ? (range === '7D' ? 'Weekly Caffeine Intake' : `Caffeine Intake · ${LABEL[range]}`) : kind === 'drinks' ? 'Drinks (Alcohol)' : s.name;
    let summary = 'No data yet';
    if (avg !== null) {
      if (kind === 'caffeine') summary = `Avg: ${whole(avg)}\u00a0mg/day · ${range === '7D' ? 'Weekly ' : ''}Total: ${whole(total)}\u00a0mg`;
      else if (kind === 'drinks') summary = `${live.filter((v) => v === 0).length} of ${live.length} Dry Days · Avg: ${fmt(avg)}/day`;
      else if (kind === 'nicotine') summary = `Avg: ${fmt(avg)} units/day · Total: ${whole(total)}`;
      else { const n = c.cur.reduce((sum, d) => sum + weedSessions(state, key(d)), 0); summary = `${whole(total)}\u00a0mg THC · ${n} ${n === 1 ? 'session' : 'sessions'}`; }
    }

    // bars
    let bars;
    if (range === 'Year') {
      bars = Array.from({ length: 12 }, (_, m) => {
        const ds = c.cur.filter((d) => d.getMonth() === m);
        return { label: new Date(2000, m, 1).toLocaleDateString(undefined, { month: 'short' }), value: ds.length ? mean(ds.map((d) => valueOn(key(d)))) : null };
      });
    } else {
      bars = c.p.days.map((d, i) => ({
        label: range === '7D' ? d.toLocaleDateString(undefined, { weekday: 'short' }) : (() => {
          const day = d.getDate();
          return day === 1 || day % 5 === 0 || i === c.p.days.length - 1 ? String(day) : '';
        })(),
        value: key(d) <= c.todayKey ? valueOn(key(d)) : null
      }));
    }
    const numbers = bars.map((b) => b.value).filter((v) => v !== null);
    const empty = !numbers.some((v) => v > 0);
    const top = Math.max(1, ...numbers, target || 0);
    const step = Math.max(niceStep(top), top <= 8 ? 1 : 0) || 1;
    const max = Math.max(step * 2, Math.ceil(top / step) * step);
    const X0 = 30, W = 136, Y0 = 16, H = 110, slot = W / bars.length, bw = Math.min(16, slot * 0.68);
    const yv = (v) => Y0 + H - v / max * H;
    let out = `<defs><linearGradient id="gb-${kind}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" style="stop-color:var(--sub-${tk}-a)"/><stop offset="1" style="stop-color:var(--sub-${tk}-b)"/></linearGradient></defs>`;
    for (let v = 0; v <= max; v += step) out += `<line class="gl" x1="${X0}" x2="${X0 + W}" y1="${yv(v)}" y2="${yv(v)}"/><text class="ax" x="${X0 - 6}" y="${yv(v) + 4}" text-anchor="end">${v}</text>`;
    bars.forEach((b, i) => {
      const cx = X0 + i * slot + slot / 2;
      if (b.value !== null && b.value > 0) out += `<rect style="fill:url(#gb-${kind})" x="${cx - bw / 2}" y="${yv(b.value)}" width="${bw}" height="${b.value / max * H}" rx="${Math.min(5, bw / 2)}"/>`;
      if (b.label !== '') out += `<text class="ax" x="${cx}" y="${Y0 + H + 16}" text-anchor="middle">${b.label}</text>`;
    });
    if (target) {
      const ty = yv(target);
      out += `<line class="tline" x1="${X0}" x2="${X0 + W}" y1="${ty}" y2="${ty}"/>`;
      if (ty - 5 > Y0) out += `<text class="tl" x="${X0 + W}" y="${ty - 5}" text-anchor="end">${targetText}</text>`;
      else out += `<text class="tl" x="${X0 + 4}" y="${ty + 12}" text-anchor="start">${targetText}</text>`;
    }
    if (empty) out += `<text class="empty-note" x="${X0 + W / 2}" y="${Y0 + H / 2 + 4}">Nothing logged in this period</text>`;

    const legendName = { caffeine: 'Caffeine (mg)', drinks: 'Drinks (standard units)', nicotine: 'Nicotine (units)', weed: 'Weed (mg THC)' }[kind];
    const unitNote = range === 'Year' ? ' · per-day average each month' : '';
    return `<section class="glass chart-card" aria-label="${esc(title)}">
      <h3 class="ctitle"><button class="chart-toggle" data-collapse="${kind}" aria-expanded="${!collapsed}" aria-controls="chart-${kind}"><span class="hicon sm tone-${s.tone}" aria-hidden="true">${s.icon}</span><span class="ct-text"><b>${esc(title)}</b><small>${esc(summary)}</small></span><span class="chev" aria-hidden="true">${CHEV}</span></button></h3>
      <div class="chart-body" id="chart-${kind}" ${collapsed ? 'hidden' : ''}>
        <svg viewBox="0 0 170 160" width="100%" role="img" aria-label="${esc(title)} bar chart. ${esc(summary)}">${out}</svg>
        <div class="legend"><span><i style="background:var(--sub-${tk}-a)"></i>${legendName}${unitNote}</span>${target ? `<span><i class="dash"></i>${targetText}</span>` : ''}</div>
      </div></section>`;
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
    const rows = `<div class="cust-row cust-pinned"><b class="cust-name">Consistency Score</b><span class="cust-fixed">Always above the chart grid</span></div>${charts.map((id, i) => {
      const position = i + 1;
      return `<div class="cust-row"><b class="cust-name">${CARDS[id]}</b><div class="arrows"><button class="reorder" data-c-move="${position}:-1" aria-label="Move ${CARDS[id]} up" ${i === 0 ? 'disabled' : ''}>↑</button><button class="reorder" data-c-move="${position}:1" aria-label="Move ${CARDS[id]} down" ${i === charts.length - 1 ? 'disabled' : ''}>↓</button></div></div>`;
    }).join('')}`;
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
    const pieces = { consistency: consistency(state, c, look, prefs.habitSlots) };
    ['caffeine', 'drinks', 'nicotine', 'weed'].forEach((kind) => { pieces[kind] = chartCard(kind, state, c, !!prefs.collapsed[kind]); });
    const chartOrder = prefs.cards.filter((id) => id !== 'consistency');
    const chartGrid = chartOrder.map((id) => pieces[id]).join('');
    const chip = `${new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(c.today)}`;
    el.innerHTML = `<div class="screen-head"><div class="eyebrow">DAY MARK <span>·</span> INSIGHTS</div><div class="titlerow"><h1>Data</h1><span class="datechip">Today · ${chip}</span></div></div>
      <div class="seg" role="group" aria-label="Time range">${RANGES.map((r) => `<button data-range="${r}" aria-pressed="${r === range}" class="${r === range ? 'on' : ''}">${r}</button>`).join('')}</div>
      ${pieces.consistency}<div class="chart-grid" aria-label="Substance charts">${chartGrid}</div>`;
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

  root.DayMarkGraphs = { render, streaks, setEditing: (v) => { editing = !!v; }, isEditing: () => editing };
})(typeof window !== 'undefined' ? window : globalThis);
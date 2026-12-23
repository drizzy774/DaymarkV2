(function (root) {
  'use strict';

  const groups = { drinks: 'Drinks', nicotine: 'Nicotine' };
  const copy = (value) => JSON.parse(JSON.stringify(value));
  const CFG = root.DayMarkConfig;
  if (!CFG) throw new Error('config.js must load before app.js');

  function createInitialState() {
    return {
      version: 1,
      lists: {
        personal: { items: [], completions: {} },
        workout: { items: [], completions: {} }
      },
      substance: defaultSubstance()
    };
  }

  function cleanExtra(extra) {
    const out = {};
    ['section', 'tag', 'note'].forEach((k) => { const v = String((extra && extra[k]) || '').trim().slice(0, 40); if (v) out[k] = v; });
    const goal = Math.round(Number(extra && extra.goalMin));
    if (goal > 0 && goal <= 600) out.goalMin = goal;
    return out;
  }

  function addChecklistItem(state, listKey, label, id, extra) {
    if (!['personal', 'workout'].includes(listKey)) throw new Error('Unknown checklist');
    const text = String(label || '').trim();
    if (!text) return state;
    const next = copy(state);
    next.lists[listKey].items.push({ id: id || `item-${Date.now()}`, label: text, ...cleanExtra(extra) });
    return next;
  }

  function renameChecklistItem(state, listKey, itemId, label) {
    if (!['personal', 'workout'].includes(listKey)) throw new Error('Unknown checklist');
    const text = String(label || '').trim();
    if (!text) return state;
    const next = copy(state);
    const item = next.lists[listKey].items.find((entry) => entry.id === itemId);
    if (item) item.label = text;
    return next;
  }

  function updateChecklistItem(state, listKey, itemId, label, extra) {
    const text = String(label || '').trim();
    if (!text) return state;
    const next = copy(state);
    const item = next.lists[listKey].items.find((entry) => entry.id === itemId);
    if (!item) return state;
    item.label = text;
    delete item.section; delete item.tag; delete item.note; delete item.goalMin;
    Object.assign(item, cleanExtra(extra));
    return next;
  }

  function toggleChecklistItem(state, listKey, date, itemId) {
    if (!['personal', 'workout'].includes(listKey)) throw new Error('Unknown checklist');
    const next = copy(state);
    const done = next.lists[listKey].completions[date] || [];
    next.lists[listKey].completions[date] = done.includes(itemId)
      ? done.filter((id) => id !== itemId)
      : [...done, itemId];
    return next;
  }

  function defaultSubstance() {
    return {
      items: [
        { id: 'shots', label: 'Shots', group: 'drinks' },
        { id: 'superLights', label: 'Super Lights', group: 'drinks' },
        { id: 'jackAndCoke', label: 'Jack & Coke', group: 'drinks' },
        { id: 'cigarettes', label: 'Cigarettes', group: 'nicotine' },
        { id: 'zyn', label: 'Zyn', group: 'nicotine' }
      ],
      counts: {}
    };
  }

  function dayKey(date) {
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${date.getFullYear()}-${m}-${d}`;
  }

  // Moves old night logs onto the date each night started. The old records are kept as a backup.
  function migrate(state) {
    if (state.substance) return state;
    const next = copy(state);
    next.substance = defaultSubstance();
    [...(next.nights || []), next.activeNight].filter(Boolean).forEach((night) => {
      const date = dayKey(new Date(night.startedAt));
      const day = next.substance.counts[date] || {};
      Object.entries(night.counts).forEach(([id, n]) => { day[id] = (day[id] || 0) + n; });
      next.substance.counts[date] = day;
    });
    return next;
  }

  const DOSES = {
    caffeine: { label: 'Caffeine', options: [60, 100] },
    weed: { label: 'Weed', options: [5, 10, 15] }
  };

  function addDose(state, date, kind, mg) {
    if (!DOSES[kind] || !DOSES[kind].options.includes(mg)) return state;
    const next = copy(state);
    next.substance.doses = next.substance.doses || {};
    const day = next.substance.doses[date] || {};
    day[kind] = [...(day[kind] || []), mg];
    next.substance.doses[date] = day;
    return next;
  }

  function removeDose(state, date, kind, index) {
    const next = copy(state);
    const list = (((next.substance.doses || {})[date] || {})[kind]) || [];
    if (index >= 0 && index < list.length) list.splice(index, 1);
    return next;
  }

  function adjustCount(state, date, id, amount) {
    const next = copy(state);
    const day = next.substance.counts[date] || {};
    day[id] = Math.max(0, (day[id] || 0) + amount);
    next.substance.counts[date] = day;
    return next;
  }

  // ---- Substance logging: timestamped entries kept in step with the totals the Data tab reads ----
  const SUBSTANCE_GOALS = CFG.goals; // ring targets (caffeine is a daily cap); edit in config.js
  const WEED_STEP_MG = CFG.weedStepMg;
  const WEED_SESSION_MG = CFG.weedSessionMg;
  const SUB_KINDS = { drinks: { group: 'drinks' }, nicotine: { group: 'nicotine' }, caffeine: { mg: true }, weed: { mg: true } };
  const SUB_EXTRA_ITEMS = [{ id: 'otherDrinks', label: 'Other', group: 'drinks' }];

  function subTotals(sub, date) {
    const items = sub.items || [];
    const day = (sub.counts || {})[date] || {};
    const doses = (sub.doses || {})[date] || {};
    const sumGroup = (group) => items.filter((item) => item.group === group).reduce((sum, item) => sum + (day[item.id] || 0), 0);
    const mg = (kind) => (doses[kind] || []).reduce((a, b) => a + b, 0);
    return { drinks: sumGroup('drinks'), nicotine: sumGroup('nicotine'), caffeine: mg('caffeine'), weed: mg('weed') };
  }

  const subEntries = (sub, date, kind) => ((((sub || {}).log || {})[date]) || []).filter((entry) => entry.kind === kind);

  function prepSubstance(next) {
    const sub = next.substance;
    sub.items = sub.items || [];
    sub.counts = sub.counts || {};
    sub.doses = sub.doses || {};
    sub.log = sub.log || {};
    return sub;
  }

  // entry: { label, t?, item + amount (drinks, nicotine) or mg (caffeine, weed) }
  function logSubstance(state, date, kind, entry) {
    if (!SUB_KINDS[kind]) return state;
    const next = copy(state);
    const sub = prepSubstance(next);
    const t = entry.t || Date.now();
    if (SUB_KINDS[kind].mg) {
      const mg = Math.round(Number(entry.mg));
      if (!(mg > 0)) return state;
      const day = sub.doses[date] = sub.doses[date] || {};
      day[kind] = [...(day[kind] || []), mg];
      (sub.log[date] = sub.log[date] || []).push({ kind, label: entry.label, mg, t });
    } else {
      const amount = Math.floor(Number(entry.amount));
      if (!(amount > 0)) return state;
      if (!sub.items.some((item) => item.id === entry.item)) {
        const extra = SUB_EXTRA_ITEMS.find((item) => item.id === entry.item);
        if (!extra) return state;
        sub.items.push({ ...extra });
      }
      const day = sub.counts[date] = sub.counts[date] || {};
      day[entry.item] = (day[entry.item] || 0) + amount;
      (sub.log[date] = sub.log[date] || []).push({ kind, item: entry.item, label: entry.label, amount, t });
    }
    return next;
  }

  // Removes the latest entry of a kind. For mg kinds, a stepMg takes off just that much of the latest dose.
  function undoSubstance(state, date, kind, stepMg) {
    if (!SUB_KINDS[kind]) return state;
    const next = copy(state);
    const sub = prepSubstance(next);
    const log = sub.log[date] || [];
    let at = -1;
    for (let i = log.length - 1; i >= 0; i -= 1) { if (log[i].kind === kind) { at = i; break; } }
    if (SUB_KINDS[kind].mg) {
      const doses = ((sub.doses[date] || {})[kind]) || [];
      if (!doses.length) return state;
      const last = doses[doses.length - 1];
      const cut = stepMg && last > stepMg ? stepMg : last;
      if (cut < last) doses[doses.length - 1] = last - cut; else doses.pop();
      if (at >= 0) { if (cut < log[at].mg) log[at].mg -= cut; else log.splice(at, 1); }
    } else {
      const day = sub.counts[date] || {};
      if (at >= 0) {
        const entry = log[at];
        day[entry.item] = Math.max(0, (day[entry.item] || 0) - entry.amount);
        log.splice(at, 1);
      } else { // older data with no log: take one off the biggest count in this group
        const ids = sub.items.filter((item) => item.group === SUB_KINDS[kind].group).map((item) => item.id);
        const best = ids.sort((a, b) => (day[b] || 0) - (day[a] || 0))[0];
        if (!best || !(day[best] > 0)) return state;
        day[best] -= 1;
      }
    }
    return next;
  }

  // ---- Timed habits and journal (saved with the rest of the state) ----
  function goalOf(item) {
    const set = Number(item && item.goalMin);
    if (set > 0) return set;
    const m = /(\d+)\s*min/i.exec((item && item.label) || '');
    return m ? Number(m[1]) : 0;
  }

  function addProgress(state, date, id, seconds) {
    const next = copy(state);
    const list = next.lists.personal;
    list.progress = list.progress || {};
    const day = list.progress[date] = list.progress[date] || {};
    day[id] = Math.max(0, (day[id] || 0) + Math.round(seconds));
    return next;
  }

  function startTimer(state, id, now) {
    if (((state.lists.personal.timers || {})[id])) return state;
    const next = copy(state);
    next.lists.personal.timers = next.lists.personal.timers || {};
    next.lists.personal.timers[id] = { t: now, date: dayKey(new Date(now)) };
    return next;
  }

  function stopTimer(state, id, now) {
    const running = (state.lists.personal.timers || {})[id];
    if (!running) return state;
    const next = addProgress(state, running.date, id, Math.max(0, now - running.t) / 1000);
    delete next.lists.personal.timers[id];
    return next;
  }

  function addJournal(state, date, text, t, id) {
    const clean = String(text || '').trim().slice(0, 2000);
    if (!clean) return state;
    const next = copy(state);
    next.journal = next.journal || {};
    (next.journal[date] = next.journal[date] || []).push({ id: id || `j-${t}`, t, text: clean });
    return next;
  }

  function removeJournal(state, date, id) {
    const next = copy(state);
    if (next.journal && next.journal[date]) next.journal[date] = next.journal[date].filter((entry) => entry.id !== id);
    return next;
  }

  const api = { goalOf, addProgress, startTimer, stopTimer, addJournal, removeJournal, logSubstance, undoSubstance, subTotals, createInitialState, addChecklistItem, renameChecklistItem, updateChecklistItem, toggleChecklistItem, migrate, adjustCount, addDose, removeDose, DOSES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.DayMarkDomain = api;

  if (typeof document === 'undefined') return;

  const STORAGE_KEY = 'daymark-prototype-v1';
  const $ = (selector) => document.querySelector(selector);
  // The only two places the app reads or writes saved data. Demo mode (address ends in ?demo=1)
  // swaps in placeholder data from mock-data.js and never writes anything.
  const demo = typeof URLSearchParams !== 'undefined' && new URLSearchParams(root.location ? root.location.search : '').has('demo') && !!root.DayMarkMock;
  const store = demo ? { load: () => migrate(root.DayMarkMock.buildState()), save() {} } : { load: loadFromDevice, save: saveToDevice };
  if (demo) document.body.classList.add('demo');
  let state = store.load();
  let selectedTab = 'personal';
  let selectedDate = localDateKey(new Date());
  let editMode = false;
  let addMode = false;
  let editingId = null;
  let menuOpen = false;

  function loadFromDevice() {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (!saved) return createInitialState();
      const parsed = JSON.parse(saved);
      return parsed && parsed.version === 1 ? migrate(parsed) : createInitialState();
    } catch (_) { return createInitialState(); }
  }

  function saveToDevice() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function save() { store.save(state); }

  function localDateKey(date) {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, '0');
    const d = String(date.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }

  function formatDate(dateKey, options = { weekday: 'long', month: 'long', day: 'numeric' }) {
    return new Intl.DateTimeFormat(undefined, options).format(new Date(`${dateKey}T12:00:00`));
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  function snapshot(next) {
    const today = localDateKey(new Date());
    Object.values(next.lists).forEach((list) => {
      list.totals = list.totals || {};
      Object.keys(list.completions).forEach((date) => { if (list.totals[date] === undefined) list.totals[date] = list.items.length; });
      list.totals[today] = list.items.length;
      list.items.forEach((item) => {
        if (item.created) return;
        const days = Object.keys(list.completions).filter((d) => list.completions[d].includes(item.id)).sort();
        item.created = days.length ? days[0] : today;
      });
    });
  }

  function commit(next) { snapshot(next); state = next; save(); render(); }

  function render() {
    document.querySelectorAll('[data-tab]').forEach((button) => {
      const active = button.dataset.tab === selectedTab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
    renderTabActions();
    if (selectedTab === 'data') DayMarkGraphs.render($('#screen'), state, { look: habitLook, onChange: (prefs) => { const next = copy(state); next.dataPrefs = prefs; commit(next); } });
    else if (selectedTab === 'substance') renderSubstance();
    else renderPersonal();
  }

  // Top-right "⋯" menu. Its actions always apply to the list of the tab that is open.
  function renderTabActions() {
    const container = $('#tab-actions');
    if (selectedTab === 'substance') { menuOpen = false; container.innerHTML = ''; return; }
    if (selectedTab === 'data') {
      container.innerHTML = `
        <button class="more-button" id="more-button" aria-label="Data options" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-controls="tab-menu">⋯</button>
        ${menuOpen ? `<div class="menu" id="tab-menu" role="menu" aria-label="Data options">
          <div class="menu-heading" aria-hidden="true">DATA</div>
          <button class="menu-item" role="menuitem" data-data-menu="customize"><span class="menu-glyph">✎</span>Customize Data</button>
          <button class="menu-item" role="menuitem" data-data-menu="reset"><span class="menu-glyph">↺</span>Reset to default</button>
        </div>` : ''}`;
      $('#more-button').onclick = (event) => { event.stopPropagation(); menuOpen = !menuOpen; render(); if (menuOpen) container.querySelector('.menu-item')?.focus(); };
      container.querySelectorAll('[data-data-menu]').forEach((button) => button.onclick = (event) => {
        event.stopPropagation();
        menuOpen = false;
        if (button.dataset.dataMenu === 'customize') { DayMarkGraphs.setEditing(true); render(); }
        else if (window.confirm('Reset the Data tab card order to default?')) { const next = copy(state); delete next.dataPrefs; commit(next); }
        else render();
      });
      return;
    }
    const title = { personal: 'Personal', workout: 'Workout', substance: 'Substance' }[selectedTab];
    container.innerHTML = `
      <button class="more-button" id="more-button" aria-label="${title} list options" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-controls="tab-menu">⋯</button>
      ${menuOpen ? `<div class="menu" id="tab-menu" role="menu" aria-label="${title} list options">
        <div class="menu-heading" aria-hidden="true">${title.toUpperCase()} LIST</div>
        <button class="menu-item" role="menuitem" data-menu="add"><span class="menu-glyph">+</span>Add an item</button>
        <button class="menu-item" role="menuitem" data-menu="edit"><span class="menu-glyph">✎</span>${editMode ? 'Done editing' : 'Edit list'}</button>
      </div>` : ''}`;
    $('#more-button').onclick = (event) => {
      event.stopPropagation();
      menuOpen = !menuOpen;
      render();
      if (menuOpen) container.querySelector('.menu-item')?.focus();
    };
    container.querySelectorAll('[data-menu]').forEach((button) => button.onclick = (event) => {
      event.stopPropagation();
      menuOpen = false;
      if (button.dataset.menu === 'add') { addMode = true; editMode = false; render(); $('#new-item')?.focus(); }
      else { editMode = !editMode; addMode = false; render(); }
    });
  }

  function closeMenu(focusButton) {
    if (!menuOpen) return;
    menuOpen = false;
    render();
    if (focusButton) $('#more-button')?.focus();
  }

  function isFull(list, date) {
    const total = list.totals && list.totals[date] !== undefined ? list.totals[date] : list.items.length;
    return total > 0 && (list.completions[date] || []).length >= total;
  }

  function streaks(list) {
    const step = (key, n) => { const d = new Date(`${key}T12:00:00`); d.setDate(d.getDate() + n); return localDateKey(d); };
    const today = localDateKey(new Date());
    let day = isFull(list, today) ? today : step(today, -1);
    let current = 0;
    while (isFull(list, day) && current < 3650) { current += 1; day = step(day, -1); }
    let best = 0, run = 0, prev = null;
    Object.keys(list.completions).filter((date) => isFull(list, date)).sort().forEach((date) => {
      run = prev && step(prev, 1) === date ? run + 1 : 1;
      best = Math.max(best, run);
      prev = date;
    });
    return { current, best: Math.max(best, current) };
  }

  let audioCtx = null;
  function playChime() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      audioCtx = audioCtx || new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t = audioCtx.currentTime;
      [[659.25, 0], [987.77, 0.09]].forEach(([freq, delay]) => {
        const osc = audioCtx.createOscillator(), gain = audioCtx.createGain();
        osc.type = 'sine'; osc.frequency.value = freq;
        gain.gain.setValueAtTime(0.0001, t + delay);
        gain.gain.exponentialRampToValueAtTime(0.18, t + delay + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.4);
        osc.connect(gain); gain.connect(audioCtx.destination);
        osc.start(t + delay); osc.stop(t + delay + 0.45);
      });
    } catch (error) { /* sound is optional */ }
  }

  // Slide every habit row from where it was to where it is now. A habit being completed falls
  // behind the other cards and bounces once at the bottom; a habit being un-checked rises in front.
  function capturePositions() {
    return new Map([...document.querySelectorAll('.hcard[data-id]')].map((card) => [card.dataset.id, card.getBoundingClientRect()]));
  }

  function animateMoves(before, movedId, completed) {
    if (!before || (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches)) return;
    const rows = [...document.querySelectorAll('.hcard[data-id]')];
    const cards = [...document.querySelectorAll('.rcard')];
    const movedRow = rows.find((row) => row.dataset.id === movedId);
    const movedCard = movedRow ? movedRow.closest('.rcard') : null;
    let pending = 0;
    const restore = () => cards.forEach((card) => { card.style.position = ''; card.style.zIndex = ''; });
    const settle = () => { pending -= 1; if (pending <= 0) restore(); };
    cards.forEach((card) => { card.style.position = 'relative'; card.style.zIndex = card === movedCard ? (completed ? '0' : '3') : (completed ? '1' : '2'); });
    rows.forEach((row) => {
      if (!row.animate) return;
      const old = before.get(row.dataset.id);
      if (!old) return;
      const now = row.getBoundingClientRect();
      const dx = old.left - now.left, dy = old.top - now.top;
      const moved = row.dataset.id === movedId;
      if (!dx && !dy && !moved) return;
      let slide;
      if (moved && completed) {
        slide = row.animate([
          { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: 1, easing: 'cubic-bezier(.5, 0, .9, .5)' },
          { offset: 0.78, transform: 'translate(0, 0) scale(.96)', opacity: 0.8, easing: 'ease-out' },
          { offset: 0.9, transform: 'translate(0, -6px) scale(1)', opacity: 1, easing: 'ease-in' },
          { transform: 'translate(0, 0) scale(1)', opacity: 1 }
        ], { duration: 800 });
      } else {
        slide = row.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'translate(0, 0)' }], { duration: moved ? 650 : 450, easing: 'cubic-bezier(.2, .8, .2, 1)' });
      }
      pending += 1;
      slide.onfinish = settle;
      slide.oncancel = settle;
      if (moved && completed) {
        const circle = row.querySelector('.hcircle');
        if (circle && circle.animate) circle.animate([{ transform: 'scale(.6)' }, { transform: 'scale(1.25)' }, { transform: 'scale(1)' }], { duration: 400, easing: 'ease-out' });
      }
    });
    if (pending === 0) restore();
  }

  // ---- Personal tab ----
  // Purely visual: an icon and a tone (colors live in theme.css) for each habit, picked from its words.
  const ICONS = {
    pill: '<g transform="rotate(-45 12 12)"><rect x="3" y="8" width="18" height="8" rx="4"/><path d="M12 8v8"/></g>',
    dumbbell: '<path d="M6.5 7v10M3.5 9.5v5M17.5 7v10M20.5 9.5v5M6.5 12h11"/>',
    shaker: '<path d="M8.5 3.5h7l-1 4v11.2a1.8 1.8 0 01-1.8 1.8h-1.4a1.8 1.8 0 01-1.8-1.8V7.5zM8.5 8.5h7"/>',
    drop: '<path d="M12 3.5s6 6.3 6 10.8a6 6 0 01-12 0C6 9.8 12 3.5 12 3.5z"/>',
    book: '<path d="M12 6.5C10.5 5 8 4.5 4 4.5v13c4 0 6.5.5 8 2 1.5-1.5 4-2 8-2v-13c-4 0-6.5.5-8 2zM12 6.5v13"/>',
    house: '<path d="M4 11l8-7 8 7M6 9.5V20h12V9.5M10 20v-6h4v6"/>',
    moon: '<path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6L7 7M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4"/>',
    sunHigh: '<circle cx="12" cy="9" r="3.5"/><path d="M12 2.5v1.5M4.5 9H6M18 9h1.5M6.3 3.3l1 1M17.7 3.3l-1 1M3 16.5h18M6 20.5h12"/>',
    target: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4"/><circle cx="12" cy="12" r=".8"/>',
    list: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
    pen: '<path d="M5 4h11a3 3 0 013 3v13H8a3 3 0 01-3-3zM8 4v16M11 8h5"/>',
    check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
    shield: '<path d="M12 3l7 3v5.5c0 4.3-3 7.7-7 9.5-4-1.8-7-5.2-7-9.5V6z"/>',
    heart: '<path d="M12 20s-7.5-4.6-7.5-10.2A4.2 4.2 0 0112 7.4a4.2 4.2 0 017.5 2.4C19.5 15.4 12 20 12 20z"/>'
  };
  const ICON_RULES = [
    [/no fap|quit|avoid|sober|clean/, 'shield'],
    [/supplement|vitamin|capsule|pill|\bmeds?\b|medicat/, 'pill'],
    [/workout|gym|lift|exercise|\brun|train|fitness|cardio|stretch/, 'dumbbell'],
    [/gainer|protein|shake|creatine/, 'shaker'],
    [/water|hydrat|drink/, 'drop'],
    [/read|book|study|learn|journal|mindset/, 'book'],
    [/license|real.?estate|career|\bwork\b|job|business/, 'house'],
    [/sleep|bed|night|nap/, 'moon'],
    [/morning|wake|sunrise/, 'sun'],
    [/health/, 'heart']
  ];
  const TAG_TONES = { health: 'blue', fitness: 'orange', mindset: 'teal', career: 'gold' };
  const TONES = ['blue', 'orange', 'teal', 'gold', 'violet', 'pink'];
  const glyph = (name) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
  function habitLook(item) {
    const label = item.label.toLowerCase();
    const group = `${item.tag || ''} ${item.section || ''}`.toLowerCase();
    const hit = ICON_RULES.find(([re]) => re.test(label)) || ICON_RULES.find(([re]) => re.test(group));
    const seed = (item.tag || item.label).toLowerCase();
    let h = 0;
    for (const ch of seed) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const tone = TAG_TONES[(item.tag || '').toLowerCase()] || TONES[h % TONES.length];
    const inner = hit ? glyph(hit[1]) : `<b>${escapeHtml(item.label.trim().charAt(0).toUpperCase())}</b>`;
    return { tone, inner };
  }
  function routineLook(name) {
    const n = name.toLowerCase();
    if (/morning|wake|sunrise/.test(n)) return { tone: 'gold', icon: glyph('sun') };
    if (/afternoon|midday|noon/.test(n)) return { tone: 'orange', icon: glyph('sunHigh') };
    if (/evening|night|bed|wind/.test(n)) return { tone: 'violet', icon: glyph('moon') };
    if (/focus|growth|work|career|study/.test(n)) return { tone: 'teal', icon: glyph('target') };
    return { tone: 'blue', icon: glyph('list') };
  }
  const routineRank = (name) => (/morning|wake|sunrise/i.test(name) ? 0 : /afternoon|midday|noon/i.test(name) ? 1 : /evening|night|bed|wind/i.test(name) ? 2 : 3);
  const FLAME = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3c.5 3-1.5 4.5-3 6.5S6.5 13 8 16.5C9 19 10.8 20.5 12 20.5c3.5 0 6-2.7 6-6 0-3-1.8-4.5-3-6-.5 1.5-1.5 2.5-2.5 2.5C13.5 8.5 13.5 5 12 3z"/></svg>';
  const SPARK = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/></svg>';
  const ARROW = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
  const STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  let journalOpen = false;

  function habitStreak(list, id) {
    const today = localDateKey(new Date());
    const has = (date) => (list.completions[date] || []).includes(id);
    const d = new Date(`${today}T12:00:00`);
    if (!has(today)) d.setDate(d.getDate() - 1);
    let n = 0;
    while (has(localDateKey(d)) && n < 3650) { n += 1; d.setDate(d.getDate() - 1); }
    return n;
  }

  // Saves a progress change; if it reaches the habit's target minutes, the habit is checked off too.
  function applyProgress(next, id, date) {
    const list = next.lists.personal;
    const item = list.items.find((entry) => entry.id === id);
    const reached = item && goalOf(item) && (((list.progress || {})[date] || {})[id] || 0) >= goalOf(item) * 60;
    const finished = (list.completions[date] || []).includes(id);
    if (reached && !finished && date === selectedDate) {
      const before = capturePositions();
      commit(toggleChecklistItem(next, 'personal', date, id));
      playChime();
      animateMoves(before, id, true);
    } else commit(next);
  }

  function renderPersonal() {
    const key = 'personal';
    const list = state.lists[key];
    const todayKey = localDateKey(new Date());
    const isToday = selectedDate === todayKey;
    const done = list.completions[selectedDate] || [];
    const completed = list.items.filter((item) => done.includes(item.id)).length;
    const total = list.items.length;
    const pctDone = total ? completed / total * 100 : 0;
    const st = streaks(list);
    const progressToday = (list.progress || {})[selectedDate] || {};

    // week strip (Sunday to Saturday) around the selected day
    const sel = new Date(`${selectedDate}T12:00:00`);
    const start = new Date(sel); start.setDate(sel.getDate() - sel.getDay());
    const week = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
    const nextStart = new Date(start); nextStart.setDate(start.getDate() + 7);
    const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const strip = week.map((d, i) => {
      const k = localDateKey(d);
      const future = k > todayKey, isSel = k === selectedDate, full = !future && isFull(list, k);
      const dot = k === todayKey ? 'now' : future ? 'ghost' : full ? 'on' : '';
      return `<button class="wd ${isSel ? 'sel' : ''}" data-day="${k}" ${future ? 'disabled' : ''} aria-label="${escapeHtml(formatDate(k))}${full ? ', all habits done' : ''}" aria-pressed="${isSel}"><small>${letters[i]}</small><b>${d.getDate()}</b>${isSel && k === todayKey ? '<span class="sub">Today</span>' : ''}<i class="wdot ${dot}" aria-hidden="true"></i></button>`;
    }).join('');
    const weekDots = week.map((d, i) => {
      const k = localDateKey(d);
      return `<span class="wkc ${k <= todayKey && isFull(list, k) ? 'on' : ''}">${letters[i]}</span>`;
    }).join('');

    // routines: habits grouped by section, standard routines in time-of-day order
    const pool = editMode ? list.items : list.items.filter((item) => !done.includes(item.id));
    const routines = [];
    pool.forEach((item) => {
      const name = item.section || 'Habits';
      let group = routines.find((g) => g.name === name);
      if (!group) { group = { name, items: [] }; routines.push(group); }
      group.items.push(item);
    });
    routines.sort((a, b) => routineRank(a.name) - routineRank(b.name));
    const finished = editMode ? [] : list.items.filter((item) => done.includes(item.id));
    const nextUp = routines.flatMap((g) => g.items)[0];

    const message = !total ? 'Add your first habit below.' : completed === total ? 'All habits done. Great work!' : `${completed} of ${total} habits completed ${isToday ? 'today' : 'that day'} · Keep it up!`;
    const chip = !total ? `${SPARK}<span>Add your first habit to begin</span>` : completed === total ? `${SPARK}<span><b>All done</b> · Your streak is safe</span>` : `${ARROW}<span><b>Next up</b> · ${escapeHtml(nextUp ? nextUp.label : '')}</span>`;
    const dateChip = `${isToday ? 'Today' : formatDate(selectedDate, { weekday: 'short' })} · ${formatDate(selectedDate, { month: 'short', day: 'numeric' })}`;
    const title = isToday ? "Today's Focus" : `${formatDate(selectedDate, { weekday: 'long' })}'s Focus`;
    const sectionNames = [...new Set([...CFG.routineNames, ...list.items.map((i) => i.section).filter(Boolean)])];

    const form = (item) => `<form class="hform" id="${item ? 'edit-form' : 'add-form'}" data-id="${item ? escapeHtml(item.id) : ''}">
        <input id="${item ? 'edit-name' : 'new-item'}" maxlength="70" placeholder="Habit name" aria-label="Habit name" autocomplete="off" value="${item ? escapeHtml(item.label) : ''}">
        <div class="row2"><input name="section" list="sections" maxlength="40" placeholder="Routine (Morning Routine…)" aria-label="Routine" value="${item ? escapeHtml(item.section || '') : ''}"><input name="tag" maxlength="40" placeholder="Tag (Health…)" aria-label="Tag" value="${item ? escapeHtml(item.tag || '') : ''}"></div>
        <div class="row2"><input name="goalMin" type="number" inputmode="numeric" min="1" max="600" placeholder="Target minutes (optional)" aria-label="Target minutes" value="${item && item.goalMin ? item.goalMin : ''}"><input name="note" maxlength="40" placeholder="Note (1 capsule…)" aria-label="Note" value="${item ? escapeHtml(item.note || '') : ''}"></div>
        <div class="actions"><button type="button" class="cancel" data-cancel>Cancel</button><button type="submit" class="save">${item ? 'Save' : 'Add habit'}</button></div>
      </form>`;

    const row = (item, index, peers, inCompleted) => {
      const checked = done.includes(item.id);
      const name = escapeHtml(item.label);
      const id = escapeHtml(item.id);
      const streak = habitStreak(list, item.id);
      const look = habitLook(item);
      const goal = goalOf(item);
      const secs = progressToday[item.id] || 0;
      const running = (list.timers || {})[item.id];
      const edit = editMode
        ? `<div class="hedit"><button class="reorder" data-shift="-1" data-id="${id}" aria-label="Move ${name} up" ${index === 0 ? 'disabled' : ''}>↑</button><button class="reorder" data-shift="1" data-id="${id}" aria-label="Move ${name} down" ${index === peers.length - 1 ? 'disabled' : ''}>↓</button><button class="reorder" data-edit="${id}" aria-label="Edit ${name}">✎</button><button class="delete-item" data-delete="${id}" aria-label="Delete ${name}">×</button></div>`
        : '';
      const note = !editMode && item.note ? `<span class="hnote">${escapeHtml(item.note)}</span>` : '';
      const where = inCompleted && item.section ? `${escapeHtml(item.section)} · ` : '';
      const extra = goal && !editMode && !checked
        ? `<div class="hextra"><div class="hprog"><div class="hbar2"><i style="width:${Math.min(100, secs / 60 / goal * 100)}%"></i></div><span class="hmin" data-prog="${id}" data-base="${secs}" data-goal="${goal}">${Math.floor(secs / 60)} / ${goal} min</span></div>
            <div class="hbtns"><button class="mini ${running ? 'run' : ''}" data-timer="${id}" ${!isToday && !running ? 'disabled' : ''}>${running ? `${STOP}Stop <span data-live="${id}">${clock(Date.now() - running.t)}</span>` : `${PLAY}Start Timer`}</button><button class="mini" data-addmin="${id}">+${CFG.timerStepMin}m</button></div></div>`
        : '';
      return `<div class="hcard tone-${look.tone} ${checked ? 'checked' : ''} ${editMode ? 'editing' : ''}" data-id="${id}">
          <div class="hline"><button class="htoggle" data-check="${id}" aria-pressed="${checked}" aria-label="${checked ? 'Mark incomplete' : 'Mark complete'}: ${name}"><span class="hicon" aria-hidden="true">${look.inner}</span>
            <span class="htext"><span class="hrow"><span class="hname2">${name}</span>${note}</span><span class="hmeta">${where}Daily${streak ? ` · ${streak} day streak` : ''}${item.tag ? ` <i class="tag">${escapeHtml(item.tag)}</i>` : ''}</span></span><span class="hcircle">${checked ? '✓' : ''}</span></button>
          ${edit}</div>${extra}</div>${editingId === item.id ? form(item) : ''}`;
    };

    const routineCard = (g) => {
      const look = routineLook(g.name);
      const members = list.items.filter((i) => (i.section || 'Habits') === g.name);
      const dn = members.filter((i) => done.includes(i.id)).length;
      return `<section class="rcard" aria-label="${escapeHtml(g.name)}"><div class="rhead"><span class="hicon sm tone-${look.tone}" aria-hidden="true">${look.icon}</span><h2>${escapeHtml(g.name)}</h2><span class="rcount ${dn === members.length ? 'full' : ''}">${dn}/${members.length}</span></div>${g.items.map((item, i) => row(item, i, g.items, false)).join('')}</section>`;
    };

    const entries = (state.journal || {})[selectedDate] || [];
    const stampOf = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const journalCard = `<section class="rcard jcard" aria-label="Journal"><div class="rhead"><span class="hicon sm tone-pink" aria-hidden="true">${glyph('pen')}</span><h2>Journal</h2><span class="rcount">${entries.length} ${entries.length === 1 ? 'entry' : 'entries'}</span></div>
        ${entries.length ? `<div class="jentries">${entries.slice(-3).reverse().map((e) => `<div class="jentry"><div style="flex:1;min-width:0"><small>${stampOf(e.t)}</small><p>${escapeHtml(e.text)}</p></div><button class="delete-item" data-jdel="${escapeHtml(e.id)}" aria-label="Delete journal entry">×</button></div>`).join('')}</div>` : '<p class="jbody">How did the day go? Capture a thought, a win, or something to change.</p>'}
        ${journalOpen ? `<form class="jform" id="journal-form"><textarea id="journal-text" maxlength="2000" placeholder="Write an entry…" aria-label="Journal entry"></textarea><div class="jactions"><button type="button" class="btn ghost" data-jcancel>Cancel</button><button type="submit" class="btn">Save entry</button></div></form>` : '<button class="btn jlog" id="log-entry">Log Entry</button>'}</section>`;

    $('#screen').innerHTML = `
      <div class="screen-head">
        <div class="eyebrow">DAY MARK <span>·</span> ${isToday ? 'TODAY' : 'PAST DAY'}</div>
        <div class="titlerow"><h1>Personal</h1><span class="datechip">${dateChip}</span></div>
      </div>
      <div class="weekstrip"><button class="arrow" id="prev-week" aria-label="Previous week">‹</button>${strip}<button class="arrow" id="next-week" aria-label="Next week" ${localDateKey(nextStart) > todayKey ? 'disabled' : ''}>›</button></div>
      <section class="focus" aria-label="${title}">
        <div class="fhead"><h2>${title}</h2><p class="fmsg">${message}</p></div>
        <div class="fgrid">
          <div class="ring" role="img" aria-label="${completed} of ${total} habits done, ${Math.round(pctDone)} percent"><svg viewBox="0 0 100 100"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--ring-a)"/><stop offset=".55" style="stop-color:var(--ring-b)"/><stop offset="1" style="stop-color:var(--ring-c)"/></linearGradient></defs><circle class="rtrack" cx="50" cy="50" r="41" fill="none" stroke-width="9"/><circle cx="50" cy="50" r="41" fill="none" stroke="url(#ringGrad)" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.max(pctDone, 0.01)} 100" transform="rotate(-90 50 50)"/></svg><span>${completed}/${total}<i>${Math.round(pctDone)}%</i></span></div>
          <div class="fbody streakbox"><div class="sbrow"><span class="flame">${FLAME}</span><div><b>${st.current} Day Streak</b><small>Best: ${st.best} ${st.best === 1 ? 'day' : 'days'}</small></div></div><div class="wkcircles" aria-hidden="true">${weekDots}</div></div>
        </div>
        <div class="fchip">${chip}</div>
      </section>
      ${editMode ? '<div class="list-summary"><span>Editing list</span><button id="done-editing" class="text-button">Done</button></div>' : ''}
      ${routines.map(routineCard).join('')}
      ${editMode ? '' : journalCard}
      ${finished.length ? `<section class="rcard completed-section" aria-label="Completed"><div class="rhead"><span class="hicon sm tone-green" aria-hidden="true">${glyph('check')}</span><h2>Completed</h2><span class="rcount full">${finished.length}</span></div>${finished.map((item, i) => row(item, i, finished, true)).join('')}</section>` : ''}
      ${total ? '' : '<p class="muted" style="text-align:center">Your list starts here.</p>'}
      <datalist id="sections">${sectionNames.map((n) => `<option value="${escapeHtml(n)}">`).join('')}</datalist>
      ${addMode ? form(null) : '<button class="addpill" id="add-habit"><span aria-hidden="true">⊕</span> Add Habit</button>'}`;

    document.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { selectedDate = b.dataset.day; render(); });
    const shiftWeek = (n) => { const d = new Date(`${selectedDate}T12:00:00`); d.setDate(d.getDate() + n * 7); const k = localDateKey(d); selectedDate = k > todayKey ? todayKey : k; render(); };
    $('#prev-week').onclick = () => shiftWeek(-1);
    $('#next-week').onclick = () => shiftWeek(1);
    $('#done-editing')?.addEventListener('click', () => { editMode = false; editingId = null; render(); });
    $('#add-habit')?.addEventListener('click', () => { addMode = true; editMode = false; editingId = null; render(); $('#new-item')?.focus(); });
    document.querySelectorAll('[data-cancel]').forEach((b) => b.onclick = () => { addMode = false; editingId = null; render(); });
    const read = (formEl) => ({ label: formEl.querySelector('input[placeholder="Habit name"]').value, extra: { section: formEl.querySelector('[name=section]').value, tag: formEl.querySelector('[name=tag]').value, note: formEl.querySelector('[name=note]').value, goalMin: formEl.querySelector('[name=goalMin]').value } });
    if ($('#add-form')) $('#add-form').onsubmit = (event) => {
      event.preventDefault();
      const { label, extra } = read(event.target);
      if (!label.trim()) return $('#new-item').focus();
      addMode = false;
      commit(addChecklistItem(state, key, label, undefined, extra));
    };
    if ($('#edit-form')) $('#edit-form').onsubmit = (event) => {
      event.preventDefault();
      const { label, extra } = read(event.target);
      if (!label.trim()) return $('#edit-name').focus();
      const id = event.target.dataset.id; editingId = null;
      commit(updateChecklistItem(state, key, id, label, extra));
    };
    document.querySelectorAll('[data-check]').forEach((b) => b.onclick = () => {
      const id = b.dataset.check;
      const becomesDone = !(list.completions[selectedDate] || []).includes(id);
      const before = capturePositions();
      commit(toggleChecklistItem(state, key, selectedDate, id));
      if (becomesDone) playChime();
      animateMoves(before, id, becomesDone);
    });
    document.querySelectorAll('[data-timer]').forEach((b) => b.onclick = () => {
      const id = b.dataset.timer;
      const running = (list.timers || {})[id];
      if (running) applyProgress(stopTimer(state, id, Date.now()), id, running.date);
      else commit(startTimer(state, id, Date.now()));
    });
    document.querySelectorAll('[data-addmin]').forEach((b) => b.onclick = () => applyProgress(addProgress(state, selectedDate, b.dataset.addmin, CFG.timerStepMin * 60), b.dataset.addmin, selectedDate));
    $('#log-entry')?.addEventListener('click', () => { journalOpen = true; render(); $('#journal-text')?.focus(); });
    document.querySelectorAll('[data-jcancel]').forEach((b) => b.onclick = () => { journalOpen = false; render(); });
    if ($('#journal-form')) $('#journal-form').onsubmit = (event) => {
      event.preventDefault();
      const text = $('#journal-text').value;
      if (!text.trim()) return $('#journal-text').focus();
      journalOpen = false;
      commit(addJournal(state, selectedDate, text, Date.now()));
    };
    document.querySelectorAll('[data-jdel]').forEach((b) => b.onclick = () => { if (window.confirm('Delete this journal entry?')) commit(removeJournal(state, selectedDate, b.dataset.jdel)); });
    document.querySelectorAll('[data-edit]').forEach((b) => b.onclick = () => { editingId = editingId === b.dataset.edit ? null : b.dataset.edit; render(); $('#edit-name')?.focus(); });
    document.querySelectorAll('[data-shift]').forEach((b) => b.onclick = () => {
      const next = copy(state);
      const items = next.lists[key].items;
      const item = items.find((e) => e.id === b.dataset.id);
      const peers = items.filter((e) => (e.section || '') === (item.section || ''));
      const other = peers[peers.indexOf(item) + Number(b.dataset.shift)];
      if (!other) return;
      const a = items.indexOf(item), c = items.indexOf(other);
      [items[a], items[c]] = [other, item];
      commit(next);
    });
    document.querySelectorAll('[data-delete]').forEach((b) => b.onclick = () => {
      if (!window.confirm('Delete this habit? Past days keep their history.')) return;
      const next = copy(state);
      next.lists[key].items = next.lists[key].items.filter((item) => item.id !== b.dataset.delete);
      if (next.lists[key].completions[todayKey]) next.lists[key].completions[todayKey] = next.lists[key].completions[todayKey].filter((id) => id !== b.dataset.delete);
      commit(next);
    });
  }

  // Keep running timers ticking on screen (the real start time is saved, so a reload never loses one).
  setInterval(() => {
    const timers = state.lists.personal.timers || {};
    document.querySelectorAll('[data-live]').forEach((el) => { const tm = timers[el.dataset.live]; if (tm) el.textContent = clock(Date.now() - tm.t); });
    document.querySelectorAll('[data-prog]').forEach((el) => {
      const tm = timers[el.dataset.prog];
      if (!tm) return;
      const secs = Number(el.dataset.base) + (Date.now() - tm.t) / 1000, goal = Number(el.dataset.goal);
      el.textContent = `${Math.floor(secs / 60)} / ${goal} min`;
      const bar = el.parentElement.querySelector('.hbar2 i');
      if (bar) bar.style.width = `${Math.min(100, secs / 60 / goal * 100)}%`;
    });
  }, 1000);

  function shiftDate(delta) {
    const date = new Date(`${selectedDate}T12:00:00`);
    date.setDate(date.getDate() + delta);
    const next = localDateKey(date);
    if (next <= localDateKey(new Date())) { selectedDate = next; render(); }
  }

  function weekStripHtml() {
    const todayKey = localDateKey(new Date());
    const sel = new Date(`${selectedDate}T12:00:00`);
    const start = new Date(sel); start.setDate(sel.getDate() - sel.getDay());
    const nextStart = new Date(start); nextStart.setDate(start.getDate() + 7);
    const letters = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
    const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; }).map((d, i) => {
      const k = localDateKey(d);
      const isSel = k === selectedDate;
      return `<button class="wd ${isSel ? 'sel' : ''}" data-day="${k}" ${k > todayKey ? 'disabled' : ''} aria-label="${escapeHtml(formatDate(k))}" aria-pressed="${isSel}"><small>${letters[i]}</small><b>${d.getDate()}</b>${isSel && k === todayKey ? '<span class="sub">Today</span>' : ''}<i class="wdot ${k === todayKey ? 'now' : 'ghost'}" aria-hidden="true"></i></button>`;
    }).join('');
    return `<div class="weekstrip"><button class="arrow" id="prev-week" aria-label="Previous week">‹</button>${days}<button class="arrow" id="next-week" aria-label="Next week" ${localDateKey(nextStart) > todayKey ? 'disabled' : ''}>›</button></div>`;
  }

  function bindWeekStrip() {
    const todayKey = localDateKey(new Date());
    document.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { selectedDate = b.dataset.day; render(); });
    const shiftWeek = (n) => { const d = new Date(`${selectedDate}T12:00:00`); d.setDate(d.getDate() + n * 7); const k = localDateKey(d); selectedDate = k > todayKey ? todayKey : k; render(); };
    $('#prev-week').onclick = () => shiftWeek(-1);
    $('#next-week').onclick = () => shiftWeek(1);
  }

  // ---- Substance tab ----
  const SVG = (paths) => `<svg viewBox="0 0 24 24" aria-hidden="true">${paths}</svg>`;
  const SUB_UI = {
    drinks: {
      title: 'Drinks', cls: 'c-drinks',
      icon: SVG('<path d="M6 3h12l-1.2 7.5a4.8 4.8 0 01-9.6 0z"/><path d="M12 15.3v5.2M8.5 21h7"/>'),
      presets: [
        { text: '+1 Shot', label: 'Shot', item: 'shots', amount: 1 },
        { text: '+1 Beer', label: 'Beer', item: 'superLights', amount: 1 },
        { text: '+1 Cocktail', label: 'Cocktail', item: 'jackAndCoke', amount: 1 }
      ],
      custom: { ask: 'How many standard drinks?', def: '1', max: 20, label: 'Drinks', item: 'otherDrinks', unit: 'amount' },
      stepAdd: { label: 'Drink', item: 'otherDrinks', amount: 1 }
    },
    caffeine: {
      title: 'Caffeine', cls: 'c-caffeine',
      icon: SVG('<path d="M5 9h11v5a5 5 0 01-5 5h-1a5 5 0 01-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 010 5H16M8 3.5v2M12 3.5v2"/>'),
      presets: [
        { text: '+95 mg Coffee', label: 'Coffee', mg: 95 },
        { text: '+150 mg Energy', label: 'Energy', mg: 150 },
        { text: '+45 mg Tea', label: 'Tea', mg: 45 }
      ],
      custom: { ask: 'Caffeine in mg?', def: '100', max: 1000, label: 'Custom', unit: 'mg' }
    },
    nicotine: {
      title: 'Nicotine', cls: 'c-nicotine',
      icon: SVG('<path d="M3 15.5h12.5v3H3z"/><path d="M18 15.5h2v3h-2M17 12.5c1-1 1-2 0-3M20.5 12c1-1 1-1.8 0-2.8"/>'),
      presets: [
        { text: '+1 Pouch', label: 'Pouch', item: 'zyn', amount: 1 },
        { text: '+1 Cigarette', label: 'Cigarette', item: 'cigarettes', amount: 1 },
        { text: '+2 mg', label: 'Pouch 2 mg', item: 'zyn', amount: 1 }
      ],
      stepAdd: { label: 'Pouch', item: 'zyn', amount: 1 }
    },
    weed: {
      title: 'Weed', cls: 'c-weed',
      icon: SVG('<path d="M12 21v-9"/><path d="M12 14.5c-4 0-7-3-7-7 4 0 7 3 7 7zM12 12c0-4 3-7 7-7 0 4-3 7-7 7z"/>'),
      presets: [
        { text: '+5 mg Edible', label: 'Edible', mg: 5 },
        { text: `+1 Session`, label: 'Session', mg: WEED_SESSION_MG }
      ],
      custom: { ask: 'THC in mg?', def: '5', max: 200, label: 'Custom', unit: 'mg' },
      stepAdd: { label: 'Manual', mg: WEED_STEP_MG }
    }
  };
  const SUB_ORDER = ['drinks', 'caffeine', 'nicotine', 'weed'];

  function renderSubstance() {
    editMode = false; addMode = false; // the Substance list is fixed; only Personal can be edited
    const todayKey = localDateKey(new Date());
    const isToday = selectedDate === todayKey;
    const sub = state.substance;
    const totals = subTotals(sub, selectedDate);
    const doseList = (kind) => ((((sub.doses || {})[selectedDate]) || {})[kind]) || [];
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = () => {
      if (isToday) return Date.now();
      const n = new Date();
      return new Date(`${selectedDate}T${pad(n.getHours())}:${pad(n.getMinutes())}:${pad(n.getSeconds())}`).getTime();
    };
    const when = (t) => {
      if (!isToday) return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
      const minutes = Math.max(0, Math.floor((Date.now() - t) / 60000));
      if (minutes < 1) return 'just now';
      if (minutes < 60) return `${minutes}m ago`;
      return `${Math.floor(minutes / 60)}h ago`;
    };
    const lastEntry = (kind) => { const list = subEntries(sub, selectedDate, kind); return list[list.length - 1]; };
    const plural = (n, one, many) => (n === 1 ? one : many);
    const goal = SUBSTANCE_GOALS;

    // --- summary rings ---
    const rings = [
      { kind: 'drinks', name: 'Drinks', value: totals.drinks, frac: totals.drinks / goal.drinks, over: totals.drinks > goal.drinks, text: `${totals.drinks} standard ${plural(totals.drinks, 'unit', 'units')}` },
      { kind: 'nicotine', name: 'Nicotine', value: totals.nicotine, frac: totals.nicotine / goal.nicotine, over: false, text: `${totals.nicotine} ${plural(totals.nicotine, 'unit', 'units')}` },
      { kind: 'caffeine', name: 'Caffeine', value: totals.caffeine, frac: totals.caffeine / goal.caffeine, over: totals.caffeine > goal.caffeine, text: totals.caffeine ? `${totals.caffeine} / ${goal.caffeine} mg` : '0 mg' },
      { kind: 'weed', name: 'Weed', value: totals.weed, frac: totals.weed / goal.weed, over: false, text: `${totals.weed} mg` }
    ].map((r) => {
      const on = r.value > 0;
      const pct = Math.min(1, r.frac) * 100;
      const last = on ? lastEntry(r.kind) : null;
      const id = `rg-${r.kind}`;
      return `<div class="rgitem"><div class="rg ${SUB_UI[r.kind].cls} ${on ? 'on' : 'zero'} ${r.over ? 'over' : ''}" role="img" aria-label="${r.name}: ${escapeHtml(r.text)}"><svg viewBox="0 0 64 64"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--ra)"/><stop offset="1" style="stop-color:var(--rb)"/></linearGradient></defs><circle class="rg-track" cx="32" cy="32" r="26" fill="none" stroke-width="6"/>${on ? `<circle cx="32" cy="32" r="26" fill="none" stroke="url(#${id})" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.max(pct, 1)} 100" transform="rotate(-90 32 32)"/>` : ''}</svg><span class="rgv">${r.value}</span></div>
        <b class="rgn">${r.name}</b><small class="rgs">${escapeHtml(r.text)}</small>${last ? `<small class="rgl">Last: ${when(last.t)}</small>` : ''}</div>`;
    }).join('');

    // --- category cards ---
    const pills = (kind) => {
      const ui = SUB_UI[kind];
      return `<div class="qpills">${ui.presets.map((p, i) => `<button class="qpill" data-preset="${kind}:${i}">${escapeHtml(p.text)}</button>`).join('')}${ui.custom ? `<button class="qpill custom" data-custom="${kind}">+Custom</button>` : ''}</div>`;
    };
    const stepper = (kind, display) => `<div class="stepper"><button data-step="${kind}:-" aria-label="Remove one ${SUB_UI[kind].title} entry" ${totals[kind] === 0 ? 'disabled' : ''}>−</button><output aria-label="${SUB_UI[kind].title} total">${display}</output><button data-step="${kind}:+" aria-label="Add to ${SUB_UI[kind].title}">+</button></div>`;
    const note = (kind) => {
      const list = subEntries(sub, selectedDate, kind);
      const undo = list.length ? `<button data-undo-sub="${kind}" aria-label="Undo last ${SUB_UI[kind].title} entry">Undo</button>` : '';
      let text;
      if (SUB_KINDS[kind].mg) {
        const shown = list.length ? list.slice(-3).map((e) => `${escapeHtml(e.label)} (${e.mg}mg)`) : doseList(kind).slice(-3).map((mg) => `${mg}mg`);
        const count = list.length || doseList(kind).length;
        text = count ? `${count} ${plural(count, 'entry', 'entries')}: ${shown.join(', ')}${count > 3 ? `, +${count - 3} more` : ''}` : 'Nothing logged yet';
      } else if (list.length) {
        const last = list[list.length - 1];
        text = `Last: ${escapeHtml(last.label)} · ${when(last.t)}`;
      } else {
        text = totals[kind] ? `${totals[kind]} logged earlier` : 'Nothing logged yet';
      }
      return `<div class="sc-note"><span>${text}</span>${undo}</div>`;
    };
    const card = (kind, subtitle, control, extra, warn) => `<section class="subcard ${SUB_UI[kind].cls} ${kind === 'caffeine' && totals.caffeine > 0 ? 'active' : ''}" aria-label="${SUB_UI[kind].title}">
        <div class="sc-head"><span class="hicon" aria-hidden="true">${SUB_UI[kind].icon}</span><div class="sc-title"><h2>${SUB_UI[kind].title}</h2><p class="${warn ? 'warn' : ''}">${subtitle}</p></div>${control}</div>
        ${extra}${pills(kind)}${note(kind)}</section>`;
    const capPct = Math.min(100, totals.caffeine / goal.caffeine * 100);
    const cards = {
      drinks: card('drinks', `${totals.drinks} ${isToday ? 'today' : 'that day'} · Target: ≤&nbsp;${goal.drinks}`, stepper('drinks', totals.drinks), '', totals.drinks > goal.drinks),
      caffeine: card('caffeine', `${totals.caffeine} mg / ${goal.caffeine} mg daily cap`, '', `<div class="capbar ${totals.caffeine > goal.caffeine ? 'over' : ''}" role="progressbar" aria-label="Caffeine toward daily cap" aria-valuemin="0" aria-valuemax="${goal.caffeine}" aria-valuenow="${totals.caffeine}"><i style="width:${capPct}%"></i></div>`, totals.caffeine > goal.caffeine),
      nicotine: card('nicotine', `${totals.nicotine} ${plural(totals.nicotine, 'unit', 'units')} ${isToday ? 'today' : 'that day'}`, stepper('nicotine', totals.nicotine), ''),
      weed: card('weed', `${totals.weed} mg THC`, stepper('weed', `${totals.weed} mg`), '')
    };

    $('#screen').innerHTML = `
      <div class="screen-head">
        <div class="eyebrow">DAY MARK <span>·</span> ${isToday ? 'TODAY' : 'PAST DAY'}</div>
        <div class="titlerow"><h1>Substance</h1><span class="datechip">${isToday ? 'Today' : formatDate(selectedDate, { weekday: 'short' })} · ${formatDate(selectedDate, { month: 'short', day: 'numeric' })}</span></div>
      </div>
      ${weekStripHtml()}
      <section class="sumcard" aria-label="Summary"><h2>${isToday ? "Today's Summary" : `${formatDate(selectedDate, { weekday: 'long' })}'s Summary`}</h2><div class="rings">${rings}</div></section>
      <h2 class="sec-title">Quick Log</h2>
      <div class="sublist">${SUB_ORDER.map((kind) => cards[kind]).join('')}</div>`;

    bindWeekStrip();
    document.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => {
      const [kind, i] = b.dataset.preset.split(':');
      commit(logSubstance(state, selectedDate, kind, { ...SUB_UI[kind].presets[Number(i)], t: stamp() }));
    });
    document.querySelectorAll('[data-custom]').forEach((b) => b.onclick = () => {
      const kind = b.dataset.custom, cfg = SUB_UI[kind].custom;
      const raw = window.prompt(cfg.ask, cfg.def);
      if (raw === null) return;
      const n = Math.round(Number(String(raw).replace(',', '.')));
      if (!(n > 0) || n > cfg.max) { window.alert(`Enter a whole number from 1 to ${cfg.max}.`); return; }
      const entry = cfg.unit === 'mg' ? { label: cfg.label, mg: n } : { label: cfg.label, item: cfg.item, amount: n };
      commit(logSubstance(state, selectedDate, kind, { ...entry, t: stamp() }));
    });
    document.querySelectorAll('[data-step]').forEach((b) => b.onclick = () => {
      const [kind, dir] = b.dataset.step.split(':');
      if (dir === '+') commit(logSubstance(state, selectedDate, kind, { ...SUB_UI[kind].stepAdd, t: stamp() }));
      else commit(undoSubstance(state, selectedDate, kind, kind === 'weed' ? WEED_STEP_MG : undefined));
    });
    document.querySelectorAll('[data-undo-sub]').forEach((b) => b.onclick = () => commit(undoSubstance(state, selectedDate, b.dataset.undoSub)));
  }

  // Keep the bottom scroll padding equal to the floating tab bar's real height.
  (function trackNavHeight() {
    const nav = document.querySelector('.bottom-nav');
    if (!nav) return;
    const apply = () => document.documentElement.style.setProperty('--nav-h', `${nav.offsetHeight}px`);
    apply();
    window.addEventListener('resize', apply);
    window.addEventListener('orientationchange', apply);
    if (window.ResizeObserver) new ResizeObserver(apply).observe(nav);
  })();

  // If the app stays open past midnight, move "today" forward.
  let knownToday = selectedDate;
  function checkDay() {
    const today = localDateKey(new Date());
    if (today === knownToday) return;
    if (selectedDate === knownToday) selectedDate = today;
    knownToday = today;
    snapshot(state); save();
    render();
  }
  document.addEventListener('visibilitychange', checkDay);
  setInterval(checkDay, 30000);

  document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => { selectedTab = button.dataset.tab; editMode = false; addMode = false; editingId = null; DayMarkGraphs.setEditing(false); menuOpen = false; render(); }));

  // Swipe left or right to change tabs (tapping the tab bar still works).
  (function enableSwipe() {
    const order = [...document.querySelectorAll('[data-tab]')].map((button) => button.dataset.tab);
    let start = null;
    document.addEventListener('touchstart', (event) => {
      start = event.touches.length === 1 ? { x: event.touches[0].clientX, y: event.touches[0].clientY, target: event.target } : null;
    }, { passive: true });
    document.addEventListener('touchcancel', () => { start = null; }, { passive: true });
    document.addEventListener('touchend', (event) => {
      if (!start) return;
      const touch = event.changedTouches[0];
      const dx = touch.clientX - start.x, dy = touch.clientY - start.y;
      const target = start.target;
      start = null;
      if (Math.abs(dx) < 70 || Math.abs(dx) < Math.abs(dy) * 1.5) return;                 // must be a clear horizontal swipe
      if (target.closest && target.closest('input, select, textarea, .seg, .menu')) return;  // leave controls alone
      if (editMode || addMode || editingId || menuOpen || DayMarkGraphs.isEditing()) return; // not while editing
      const next = order.indexOf(selectedTab) + (dx < 0 ? 1 : -1);
      if (next < 0 || next >= order.length) return;
      document.querySelector(`[data-tab="${order[next]}"]`).click();
      const screen = $('#screen');
      const calm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      if (screen.animate && !calm) screen.animate([{ transform: `translateX(${dx < 0 ? 32 : -32}px)`, opacity: 0 }, { transform: 'translateX(0)', opacity: 1 }], { duration: 240, easing: 'ease-out' });
    }, { passive: true });
  })();
  document.addEventListener('click', (event) => { if (menuOpen && !event.target.closest('#tab-actions')) closeMenu(false); });
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape' && menuOpen) closeMenu(true); });
  snapshot(state); save();
  render();
})(typeof window !== 'undefined' ? window : globalThis);

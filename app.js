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
        personal: { items: [], completions: {} }
      },
      substance: defaultSubstance()
    };
  }

  function cleanExtra(extra) {
    const out = {};
    ['section', 'tag', 'note'].forEach((k) => { const v = String((extra && extra[k]) || '').trim().slice(0, 40); if (v) out[k] = v; });
    const goal = Math.round(Number(extra && extra.goalMin));
    if (goal > 0 && goal <= 600) out.goalMin = goal;
    const perWeek = Math.round(Number(extra && extra.perWeek));
    const days = [...new Set((extra && extra.days) || [])].map(Number).filter((d) => d >= 0 && d <= 6).sort();
    if (perWeek >= 1 && perWeek <= 6) out.perWeek = perWeek;
    else if (days.length && days.length < 7) out.days = days;
    return out;
  }

  function addChecklistItem(state, listKey, label, id, extra) {
    if (listKey !== 'personal') throw new Error('Unknown checklist');
    const text = String(label || '').trim();
    if (!text) return state;
    const next = copy(state);
    next.lists[listKey].items.push({ id: id || `item-${Date.now()}`, label: text, ...cleanExtra(extra) });
    return next;
  }

  function renameChecklistItem(state, listKey, itemId, label) {
    if (listKey !== 'personal') throw new Error('Unknown checklist');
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
    const fields = cleanExtra(extra);
    if (JSON.stringify([item.perWeek, item.days]) !== JSON.stringify([fields.perWeek, fields.days])) {
      const today = dayKey(new Date());
      root.DayMarkGraphs.keepPast(next.lists[listKey], item, today);
      item.since = today; // the new schedule starts now; past days keep the old one
    }
    item.label = text;
    ['section', 'tag', 'note', 'goalMin', 'perWeek', 'days'].forEach((k) => { delete item[k]; });
    Object.assign(item, fields);
    return next;
  }

  function toggleChecklistItem(state, listKey, date, itemId) {
    if (listKey !== 'personal') throw new Error('Unknown checklist');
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
  const WEED_STEP_MG = CFG.weedStepMg;
  const WEED_SESSION_MG = CFG.weedSessionMg;
  const SUB_KINDS = { drinks: { group: 'drinks' }, nicotine: { group: 'nicotine' }, caffeine: { mg: true }, weed: { mg: true } };
  const SUB_EXTRA_ITEMS = [{ id: 'otherDrinks', label: 'Other', group: 'drinks' }, { id: 'otherNicotine', label: 'Other', group: 'nicotine' }];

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

  // ---- Checking saved data ----
  // Returns a usable state, or throws if the data is damaged or isn't Day Mark data. Used for loading and for restoring backups.
  function readState(value) {
    const isRecord = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
    const need = (ok) => { if (!ok) throw new Error('Not valid Day Mark data'); };
    const text = (v) => need(typeof v === 'string');
    const num = (v) => need(v === undefined || v === null || typeof v === 'number');
    const words = (v, names) => names.forEach((name) => { if (v[name] !== undefined) text(v[name]); });
    const each = (v, check) => { if (v === undefined) return; need(isRecord(v)); Object.values(v).forEach(check); };
    const all = (v, check) => { need(Array.isArray(v)); v.forEach(check); };
    const rows = (v, check) => all(v, (entry) => { need(isRecord(entry)); check(entry); });

    need(isRecord(value) && value.version === 1 && isRecord(value.lists));
    need(isRecord(value.lists.personal));
    Object.values(value.lists).forEach((list) => { // older saves may also hold a workout list, which is kept but not used
      need(isRecord(list) && isRecord(list.completions));
      rows(list.items, (item) => { text(item.id); text(item.label); words(item, ['section', 'tag', 'note', 'created']); num(item.goalMin);
        words(item, ['since']);
        need(item.perWeek === undefined || (item.perWeek >= 1 && item.perWeek <= 6));
        if (item.days !== undefined) all(item.days, (d) => need(Number.isInteger(d) && d >= 0 && d <= 6));
      });
      each(list.due, (ids) => all(ids, text));
      need(list.streakGoal === undefined || (list.streakGoal > 0 && list.streakGoal <= 100));
      each(list.completions, (ids) => all(ids, text));
      each(list.totals, num);
      each(list.progress, (day) => each(day, num));
      each(list.timers, (timer) => { need(isRecord(timer) && typeof timer.t === 'number'); text(timer.date); });
    });
    const sub = value.substance;
    if (sub !== undefined) {
      need(isRecord(sub));
      rows(sub.items, (item) => { text(item.id); text(item.label); text(item.group); });
      each(sub.counts, (day) => each(day, num));
      each(sub.doses, (day) => each(day, (list) => all(list, num)));
      each(sub.log, (day) => rows(day, (entry) => { text(entry.kind); words(entry, ['label', 'item']); num(entry.t); num(entry.amount); num(entry.mg); }));
    }
    each(value.journal, (day) => rows(day, (entry) => { text(entry.id); text(entry.text); num(entry.t); }));
    if (value.settings !== undefined) {
      need(isRecord(value.settings));
      each(value.settings.goals, num);
      each(value.settings.presets, (list) => rows(list, (p) => { text(p.label); words(p, ['item']); num(p.mg); num(p.amount); }));
    }
    if (value.profile !== undefined) {
      need(isRecord(value.profile));
      words(value.profile, ['name', 'photo', 'theme', 'accent']);
      need(!value.profile.photo || (value.profile.photo.length < 400000 && /^data:image\/(jpeg|png);base64,[A-Za-z0-9+/=]+$/.test(value.profile.photo)));
    }
    words(value, ['lastBackup', 'savedAt']);
    need(value.dataPrefs === undefined || isRecord(value.dataPrefs));
    return migrate(value);
  }

  const makeBackup = (state, now) => ({ app: 'daymark', exportedAt: now.toISOString(), state });
  const readBackup = (text) => {
    const file = JSON.parse(text);
    return readState(file && file.app === 'daymark' ? file.state : file);
  };

  const api = { readState, makeBackup, readBackup, goalOf, addProgress, startTimer, stopTimer, addJournal, removeJournal, logSubstance, undoSubstance, subTotals, createInitialState, addChecklistItem, renameChecklistItem, updateChecklistItem, toggleChecklistItem, migrate, adjustCount, addDose, removeDose, DOSES };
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
  let notice = null;        // message bar under the header: { text, actions: [{ label, run }], undo? }
  let saveBlocked = false;  // true only when a damaged save couldn't be copied, so it must not be overwritten
  let state = store.load();
  let selectedTab = 'personal';
  let selectedDate = localDateKey(new Date());
  let editMode = false;
  let addMode = false;
  let editingId = null;
  let menuOpen = false;
  let goalOpen = false;      // streak goal card on Personal
  let editingButtons = false; // buttons and targets screen on Substance

  function loadFromDevice() {
    let saved = null;
    try { saved = localStorage.getItem(STORAGE_KEY); } catch (_) { return createInitialState(); }
    if (!saved) return createInitialState();
    try { return readState(JSON.parse(saved)); } catch (_) { keepDamagedSave(saved); return createInitialState(); }
  }

  // Never throw away a save the app can't read: set a copy aside before starting fresh.
  function keepDamagedSave(saved) {
    try { localStorage.setItem(`${STORAGE_KEY}-damaged-${Date.now()}`, saved); } catch (_) { saveBlocked = true; }
    notice = {
      text: saveBlocked
        ? "Your saved data couldn't be read. It has been left alone, so nothing new will be saved until you restore a backup."
        : "Your saved data couldn't be read, so Day Mark started fresh. A copy of the old data was kept.",
      actions: [{ label: 'Download copy', run: () => saveFile(saved, `daymark-damaged-${localDateKey(new Date())}.txt`, 'text/plain') }]
    };
  }

  function saveToDevice() {
    if (saveBlocked) return;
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
    const list = next.lists.personal;
    list.items.forEach((item) => {
      if (item.created) return;
      const days = Object.keys(list.completions).filter((d) => list.completions[d].includes(item.id)).sort();
      item.created = days.length ? days[0] : today;
    });
    DayMarkGraphs.recordDays(list, today);
  }

  function commit(next) { if (notice && notice.undo) notice = null; snapshot(next); next.savedAt = new Date().toISOString(); state = next; save(); render(); }

  // ---- Backup and restore ----
  // On iPhone and iPad, files go through the share sheet (Save to Files, AirDrop, Mail), because downloads are unreliable
  // in home screen apps. Everywhere else they download. Returns false if the person cancels.
  const onApple = /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  async function saveFile(text, name, type) {
    if (onApple && navigator.canShare) {
      try {
        const files = [new File([text], name, { type })];
        if (navigator.canShare({ files })) { await navigator.share({ files }); return true; }
      } catch (error) { if (error && error.name === 'AbortError') return false; }
    }
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url; link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
    return true;
  }

  async function exportBackup() {
    const now = new Date(), lastBackup = now.toISOString();
    const text = JSON.stringify(makeBackup({ ...state, lastBackup }, now), null, 2);
    if (await saveFile(text, `daymark-backup-${localDateKey(now)}.json`, 'application/json')) commit({ ...copy(state), lastBackup });
  }

  // ---- Dialogs in the app's own style, instead of the browser's pop-ups ----
  // Resolves to true (or the typed text) when confirmed, and null when cancelled.
  function ask({ title, text = '', ok = 'OK', cancel = 'Cancel', danger = false, input = null }) {
    return new Promise((resolve) => {
      const box = document.createElement('dialog');
      box.className = 'dlg';
      box.setAttribute('aria-labelledby', 'dlg-title');
      box.innerHTML = `<form method="dialog" novalidate><h2 id="dlg-title">${escapeHtml(title)}</h2>${text ? `<p>${escapeHtml(text)}</p>` : ''}
        ${input ? `<input aria-label="${escapeHtml(input.label || title)}" autocomplete="off" autocapitalize="off" ${input.number ? 'type="number" inputmode="numeric"' : 'type="text"'} value="${escapeHtml(input.value || '')}"><p class="dlg-error" role="alert" hidden></p>` : ''}
        <div class="dlg-actions">${cancel ? `<button type="button" class="btn ghost" data-dlg="cancel">${escapeHtml(cancel)}</button>` : ''}<button type="submit" class="btn ${danger ? 'danger' : ''}" data-dlg="ok">${escapeHtml(ok)}</button></div></form>`;
      const field = box.querySelector('input');
      let answer = null;
      box.querySelector('form').onsubmit = (event) => {
        const problem = field && input.check ? input.check(field.value) : '';
        if (problem) {
          event.preventDefault();
          const error = box.querySelector('.dlg-error');
          error.textContent = problem; error.hidden = false;
          field.focus();
          return;
        }
        answer = field ? field.value : true;
      };
      if (cancel) box.querySelector('[data-dlg=cancel]').onclick = () => box.close();
      box.onclick = (event) => { if (event.target === box) box.close(); }; // a tap outside cancels
      box.onclose = () => { box.remove(); resolve(answer); };
      document.body.appendChild(box);
      box.showModal();
      if (field) { field.select(); field.oninput = () => { box.querySelector('.dlg-error').hidden = true; }; }
    });
  }
  const tell = (title, text) => ask({ title, text, cancel: '' });

  function importBackup() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = '.json,application/json';
    input.onchange = async () => {
      const file = input.files[0];
      if (!file) return;
      let next;
      try { next = readBackup(await file.text()); } catch (_) { tell("Couldn't open that file", "It isn't a Day Mark backup, or it's damaged. Nothing was changed."); return; }
      const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
      const size = (s) => count(s.lists.personal.items.length, 'habit');
      const days = Object.values(next.lists.personal.completions).filter((ids) => ids.length).length;
      if (!await ask({ title: 'Replace your data?', text: `This backup has ${size(next)} and ${count(days, 'day')} of history. It replaces everything in the app now (${size(state)}, plus your substance log, journal and profile).`, ok: 'Replace' })) return;
      const before = state;
      if (state.profile && !next.profile) next.profile = state.profile; // older backups have no profile
      if (replaceState(next)) { notice = { undo: true, actions: [{ label: 'Undo', run: () => { if (replaceState(before)) notice = null; } }] }; render(); }
    };
    input.click();
  }

  function replaceState(next) {
    const before = state, wasBlocked = saveBlocked;
    try { snapshot(next); state = next; saveBlocked = false; save(); } catch (_) {
      state = before; saveBlocked = wasBlocked;
      tell('Not enough storage', 'Nothing was changed.');
      return false;
    }
    selectedDate = localDateKey(new Date());
    editMode = false; addMode = false; editingId = null; journalOpen = false; goalOpen = false; editingButtons = false;
    return true;
  }

  function renderNotice() {
    const bar = $('#notice');
    bar.hidden = !notice;
    bar.innerHTML = notice ? `<p>${escapeHtml(notice.text)}</p><div>${notice.actions.map((action, i) => `<button class="text-button" data-notice="${i}">${escapeHtml(action.label)}</button>`).join('')}<button class="text-button" data-notice="close">Dismiss</button></div>` : '';
    bar.querySelectorAll('[data-notice]').forEach((button) => button.onclick = () => {
      if (button.dataset.notice === 'close') notice = null; else notice.actions[Number(button.dataset.notice)].run();
      render();
    });
  }

  function render() {
    applyLook();
    document.querySelectorAll('[data-tab]').forEach((button) => {
      const active = button.dataset.tab === selectedTab;
      button.classList.toggle('active', active);
      button.setAttribute('aria-selected', String(active));
    });
    renderTabActions();
    renderNotice();
    if (selectedTab === 'data') DayMarkGraphs.render($('#screen'), state, { look: habitLook, onChange: (prefs) => { const next = copy(state); next.dataPrefs = prefs; commit(next); } });
    else if (selectedTab === 'substance') renderSubstance();
    else if (selectedTab === 'profile') renderProfile();
    else renderPersonal();
  }

  // Top-right "⋯" menu. Its actions always apply to the list of the tab that is open.
  function renderTabActions() {
    const container = $('#tab-actions');
    if (selectedTab === 'profile') { menuOpen = false; container.innerHTML = ''; return; }
    if (selectedTab === 'substance') {
      container.innerHTML = `
        <button class="more-button" id="more-button" aria-label="Substance options" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-controls="tab-menu">⋯</button>
        ${menuOpen ? `<div class="menu" id="tab-menu" role="menu" aria-label="Substance options">
          <div class="menu-heading" aria-hidden="true">SUBSTANCE</div>
          <button class="menu-item" role="menuitem" data-sub-menu><span class="menu-glyph">✎</span>Buttons &amp; targets</button>
        </div>` : ''}`;
      $('#more-button').onclick = (event) => { event.stopPropagation(); menuOpen = !menuOpen; render(); if (menuOpen) container.querySelector('.menu-item')?.focus(); };
      const edit = container.querySelector('[data-sub-menu]');
      if (edit) edit.onclick = (event) => { event.stopPropagation(); menuOpen = false; editingButtons = true; render(); window.scrollTo(0, 0); };
      return;
    }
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
        else {
          render();
          ask({ title: 'Reset the Data tab?', text: 'Card order and streak picks go back to default.', ok: 'Reset' }).then((yes) => { if (!yes) return; const next = copy(state); delete next.dataPrefs; commit(next); });
        }
      });
      return;
    }
    const title = 'Personal';
    container.innerHTML = `
      <button class="more-button" id="more-button" aria-label="${title} list options" aria-haspopup="menu" aria-expanded="${menuOpen}" aria-controls="tab-menu">⋯</button>
      ${menuOpen ? `<div class="menu" id="tab-menu" role="menu" aria-label="${title} list options">
        <div class="menu-heading" aria-hidden="true">${title.toUpperCase()} LIST</div>
        <button class="menu-item" role="menuitem" data-menu="add"><span class="menu-glyph">+</span>Add an item</button>
        <button class="menu-item" role="menuitem" data-menu="edit"><span class="menu-glyph">✎</span>${editMode ? 'Done editing' : 'Edit list'}</button>
        <button class="menu-item" role="menuitem" data-menu="goal"><span class="menu-glyph">◎</span>Streak goal · ${streakGoal(state.lists.personal)}%</button>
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
      else if (button.dataset.menu === 'goal') { goalOpen = true; render(); $('#streak-goal')?.focus(); }
      else { editMode = !editMode; addMode = false; render(); }
    });
  }

  function closeMenu(focusButton) {
    if (!menuOpen) return;
    menuOpen = false;
    render();
    if (focusButton) $('#more-button')?.focus();
  }

  const { streaks, dayCount, existedOn, scoredOn, canCount, weekCount, stillNeeded, streakGoal, isStreakDay, habitStreak, scheduleText, goalsOf } = DayMarkGraphs; // same scoring as the Data tab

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
  const PLAY = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M7 4.5v15l12-7.5z"/></svg>';
  const STOP = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2"/></svg>';
  const clock = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
  let journalOpen = false;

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

  function greetingFor(hour) { return hour >= 5 && hour < 12 ? 'Good morning' : hour >= 12 && hour < 17 ? 'Good afternoon' : 'Good evening'; }

  // "Good morning," over the first name, or just the greeting when no name is set.
  function greetingHtml() {
    const hello = greetingFor(new Date().getHours());
    const first = String((state.profile || {}).name || '').trim().split(/\s+/)[0];
    return first ? `<small>${hello},</small> ${escapeHtml(first)}` : `<span>${hello}</span>`;
  }

  function renderPersonal() {
    const key = 'personal';
    const list = state.lists[key];
    const todayKey = localDateKey(new Date());
    const isToday = selectedDate === todayKey;
    const done = list.completions[selectedDate] || [];
    const { done: completed, total } = dayCount(list, selectedDate);
    const hasHabits = list.items.length > 0;
    const needed = stillNeeded(list, selectedDate);
    // Not due: not scheduled, already done enough times this week, or added after this day. Still tickable.
    const isOff = (item) => !canCount(list, item, selectedDate) || (!!item.perWeek && weekCount(list, item, selectedDate) >= item.perWeek);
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
      const future = k > todayKey, isSel = k === selectedDate, full = !future && isStreakDay(list, k);
      const dot = k === todayKey ? 'now' : future ? 'ghost' : full ? 'on' : '';
      return `<button class="wd ${isSel ? 'sel' : ''}" data-day="${k}" ${future ? 'disabled' : ''} aria-label="${escapeHtml(formatDate(k))}${full ? ', streak day' : ''}" aria-pressed="${isSel}"><small>${letters[i]}</small><b>${d.getDate()}</b><i class="wdot ${dot}" aria-hidden="true"></i></button>`;
    }).join('');
    // routines: habits grouped by section, standard routines in time-of-day order
    const open = list.items.filter((item) => !done.includes(item.id));
    const pool = editMode ? list.items : open.filter((item) => !isOff(item));
    const off = editMode ? [] : open.filter(isOff);
    const routines = [];
    pool.forEach((item) => {
      const name = item.section || 'Habits';
      let group = routines.find((g) => g.name === name);
      if (!group) { group = { name, items: [] }; routines.push(group); }
      group.items.push(item);
    });
    routines.sort((a, b) => routineRank(a.name) - routineRank(b.name));
    const finished = editMode ? [] : list.items.filter((item) => done.includes(item.id));

    const status = !total ? (list.items.some((item) => existedOn(item, selectedDate)) ? 'Rest day' : 'No habits yet')
      : completed === total ? 'All done' : needed ? `${needed} more to go` : 'Goal met';
    const dateChip = formatDate(selectedDate, { month: 'short', day: 'numeric' });
    const sectionNames = [...new Set([...CFG.routineNames, ...list.items.map((i) => i.section).filter(Boolean)])];

    const repeatOf = (item) => (item && item.perWeek ? 'week' : item && item.days ? 'days' : 'daily');
    const form = (item) => `<form class="hform" id="${item ? 'edit-form' : 'add-form'}" data-id="${item ? escapeHtml(item.id) : ''}">
        <input id="${item ? 'edit-name' : 'new-item'}" maxlength="70" placeholder="Habit name" aria-label="Habit name" autocomplete="off" value="${item ? escapeHtml(item.label) : ''}">
        <div class="row2"><input name="section" list="sections" maxlength="40" placeholder="Routine" aria-label="Routine" value="${item ? escapeHtml(item.section || '') : ''}"><input name="tag" maxlength="40" placeholder="Tag" aria-label="Tag" value="${item ? escapeHtml(item.tag || '') : ''}"></div>
        <div class="row2"><input name="goalMin" type="number" inputmode="numeric" min="1" max="600" placeholder="Minutes" aria-label="Target minutes" value="${item && item.goalMin ? item.goalMin : ''}"><input name="note" maxlength="40" placeholder="Note" aria-label="Note" value="${item ? escapeHtml(item.note || '') : ''}"></div>
        <div class="sched"><select name="repeat" class="dose-select" aria-label="How often">${[['daily', 'Every day'], ['days', 'Certain days'], ['week', 'Times per week']].map(([v, t]) => `<option value="${v}" ${v === repeatOf(item) ? 'selected' : ''}>${t}</option>`).join('')}</select>
          <div class="daypick" data-for="days" role="group" aria-label="Days" ${repeatOf(item) === 'days' ? '' : 'hidden'}>${DayMarkGraphs.WEEKDAYS.map((name, d) => `<label><input type="checkbox" name="day" value="${d}" aria-label="${name}" ${item && item.days && item.days.includes(d) ? 'checked' : ''}><span>${letters[d]}</span></label>`).join('')}</div>
          <label class="perweek" data-for="week" ${repeatOf(item) === 'week' ? '' : 'hidden'}><select name="perWeek" class="dose-select" aria-label="Times per week">${[1, 2, 3, 4, 5, 6].map((n) => `<option ${n === ((item && item.perWeek) || 3) ? 'selected' : ''}>${n}</option>`).join('')}</select><span>times a week</span></label></div>
        <div class="actions"><button type="button" class="cancel" data-cancel>Cancel</button><button type="submit" class="save">${item ? 'Save' : 'Add habit'}</button></div>
      </form>`;

    const row = (item, index, peers) => {
      const checked = done.includes(item.id);
      const name = escapeHtml(item.label);
      const id = escapeHtml(item.id);
      const streak = habitStreak(list, item);
      const look = habitLook(item);
      const goal = goalOf(item);
      const secs = progressToday[item.id] || 0;
      const running = (list.timers || {})[item.id];
      const edit = editMode
        ? `<div class="hedit"><button class="reorder" data-shift="-1" data-id="${id}" aria-label="Move ${name} up" ${index === 0 ? 'disabled' : ''}>↑</button><button class="reorder" data-shift="1" data-id="${id}" aria-label="Move ${name} down" ${index === peers.length - 1 ? 'disabled' : ''}>↓</button><button class="reorder" data-edit="${id}" aria-label="Edit ${name}">✎</button><button class="delete-item" data-delete="${id}" aria-label="Delete ${name}">×</button></div>`
        : '';
      const note = !editMode && !checked && item.note ? `<span class="hnote">${escapeHtml(item.note)}</span>` : '';
      const facts = [
        item.perWeek || item.days ? scheduleText(list, item, selectedDate) : '',
        streak.n ? `<span aria-label="${streak.long}">🔥 ${streak.short}</span>` : '',
        !existedOn(item, selectedDate) || (checked && !canCount(list, item, selectedDate)) ? 'Not counted' : ''
      ].filter(Boolean).join(' · ');
      const meta = editMode ? '' : checked ? (facts.endsWith('Not counted') ? 'Not counted' : '') : `${facts}${item.tag ? ` <i class="tag">${escapeHtml(item.tag)}</i>` : ''}`;
      const extra = goal && !editMode && !checked
        ? `<div class="hextra"><div class="hprog"><div class="hbar2"><i style="width:${Math.min(100, secs / 60 / goal * 100)}%"></i></div><span class="hmin" data-prog="${id}" data-base="${secs}" data-goal="${goal}">${Math.floor(secs / 60)} / ${goal} min</span></div>
            <div class="hbtns"><button class="mini ${running ? 'run' : ''}" data-timer="${id}" ${!isToday && !running ? 'disabled' : ''}>${running ? `${STOP}Stop <span data-live="${id}">${clock(Date.now() - running.t)}</span>` : `${PLAY}Start`}</button><button class="mini" data-addmin="${id}">+${CFG.timerStepMin}m</button></div></div>`
        : '';
      return `<div class="hcard tone-${look.tone} ${checked ? 'checked' : ''} ${editMode ? 'editing' : ''}" data-id="${id}">
          <div class="hline"><button class="htoggle" data-check="${id}" aria-pressed="${checked}" aria-label="${checked ? 'Mark incomplete' : 'Mark complete'}: ${name}"><span class="hicon" aria-hidden="true">${look.inner}</span>
            <span class="htext"><span class="hrow"><span class="hname2">${name}</span>${note}</span>${meta ? `<span class="hmeta">${meta}</span>` : ''}</span><span class="hcircle">${checked ? '✓' : ''}</span></button>
          ${edit}</div>${extra}</div>${editingId === item.id ? form(item) : ''}`;
    };

    const routineCard = (g) => {
      const look = routineLook(g.name);
      const members = list.items.filter((i) => (i.section || 'Habits') === g.name && scoredOn(list, i, selectedDate));
      const dn = members.filter((i) => done.includes(i.id)).length;
      return `<section class="rcard" aria-label="${escapeHtml(g.name)}"><div class="rhead"><span class="hicon sm tone-${look.tone}" aria-hidden="true">${look.icon}</span><h2>${escapeHtml(g.name)}</h2>${members.length ? `<span class="rcount ${dn === members.length ? 'full' : ''}">${dn}/${members.length}</span>` : ''}</div>${g.items.map((item, i) => row(item, i, g.items)).join('')}</section>`;
    };

    const entries = (state.journal || {})[selectedDate] || [];
    const stampOf = (t) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const journalCard = `<section class="rcard jcard" aria-label="Journal"><div class="rhead"><span class="hicon sm tone-pink" aria-hidden="true">${glyph('pen')}</span><h2>Journal</h2>${journalOpen ? '' : '<button class="mini" id="log-entry">Write</button>'}</div>
        ${entries.length ? `<div class="jentries">${[...entries].reverse().map((e) => `<div class="jentry"><div style="flex:1;min-width:0"><small>${stampOf(e.t)}</small><p>${escapeHtml(e.text)}</p></div><button class="delete-item" data-jdel="${escapeHtml(e.id)}" aria-label="Delete journal entry">×</button></div>`).join('')}</div>` : ''}
        ${journalOpen ? `<form class="jform" id="journal-form"><textarea id="journal-text" maxlength="2000" placeholder="Write an entry…" aria-label="Journal entry"></textarea><div class="jactions"><button type="button" class="btn ghost" data-jcancel>Cancel</button><button type="submit" class="btn">Save</button></div></form>` : ''}</section>`;

    $('#screen').innerHTML = `
      <div class="screen-head">
        <div class="titlerow">${isToday ? `<h1 class="hello" id="greeting">${greetingHtml()}</h1>` : '<h1>Personal</h1>'}<span class="datechip">${dateChip}</span></div>
      </div>
      <div class="weekstrip"><button class="arrow" id="prev-week" aria-label="Previous week">‹</button>${strip}<button class="arrow" id="next-week" aria-label="Next week" ${localDateKey(nextStart) > todayKey ? 'disabled' : ''}>›</button></div>
      ${hasHabits ? `<section class="focus" aria-label="Progress">
        <div class="fgrid">
          <div class="ring" role="img" aria-label="${completed} of ${total} habits done, ${Math.round(pctDone)} percent"><svg viewBox="0 0 100 100"><defs><linearGradient id="ringGrad" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--ring-a)"/><stop offset=".55" style="stop-color:var(--ring-b)"/><stop offset="1" style="stop-color:var(--ring-c)"/></linearGradient></defs><circle class="rtrack" cx="50" cy="50" r="41" fill="none" stroke-width="9"/><circle cx="50" cy="50" r="41" fill="none" stroke="url(#ringGrad)" stroke-width="9" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.max(pctDone, 0.01)} 100" transform="rotate(-90 50 50)"/></svg><span>${completed}/${total}</span></div>
          <div class="sbrow"><span class="flame">${FLAME}</span><div><b>${st.current} day streak</b><small>Best ${st.best}</small>${status ? `<small class="${needed || !total ? '' : 'met'}">${status}</small>` : ''}</div></div>
        </div>
      </section>` : ''}
      ${goalOpen ? `<section class="glass goalcard" aria-label="Streak goal"><h2>Streak goal</h2><p>How much of a day's habits to finish. Also changes past days.</p><select id="streak-goal" class="dose-select" aria-label="Share of habits needed">${[...new Set([50, 60, 70, 80, 90, 100, streakGoal(list)])].sort((x, y) => x - y).map((n) => `<option value="${n}" ${n === streakGoal(list) ? 'selected' : ''}>${n}%${n === 100 ? ' (every habit)' : ''}</option>`).join('')}</select><button class="text-button" id="goal-done">Done</button></section>` : ''}
      ${editMode ? '<div class="list-summary"><span></span><button id="done-editing" class="text-button">Done</button></div>' : ''}
      ${routines.map(routineCard).join('')}
      ${off.length ? `<section class="rcard offcard" aria-label="Not due"><div class="rhead"><span class="hicon sm tone-blue" aria-hidden="true">${glyph('moon')}</span><h2>Not due</h2></div>${off.map((item, i) => row(item, i, off)).join('')}</section>` : ''}
      ${editMode ? '' : journalCard}
      ${finished.length ? `<section class="rcard completed-section" aria-label="Completed"><div class="rhead"><span class="hicon sm tone-green" aria-hidden="true">${glyph('check')}</span><h2>Completed</h2><span class="rcount full">${finished.length}</span></div>${finished.map((item, i) => row(item, i, finished)).join('')}</section>` : ''}
      <datalist id="sections">${sectionNames.map((n) => `<option value="${escapeHtml(n)}">`).join('')}</datalist>
      ${addMode ? form(null) : '<button class="addpill" id="add-habit"><span aria-hidden="true">⊕</span> Add Habit</button>'}`;

    document.querySelectorAll('[data-day]').forEach((b) => b.onclick = () => { selectedDate = b.dataset.day; render(); });
    const shiftWeek = (n) => { const d = new Date(`${selectedDate}T12:00:00`); d.setDate(d.getDate() + n * 7); const k = localDateKey(d); selectedDate = k > todayKey ? todayKey : k; render(); };
    $('#prev-week').onclick = () => shiftWeek(-1);
    $('#next-week').onclick = () => shiftWeek(1);
    $('#done-editing')?.addEventListener('click', () => { editMode = false; editingId = null; render(); });
    $('#add-habit')?.addEventListener('click', () => { addMode = true; editMode = false; editingId = null; render(); $('#new-item')?.focus(); });
    if ($('#goal-done')) {
      $('#goal-done').onclick = () => { goalOpen = false; render(); };
      $('#streak-goal').onchange = (event) => { const next = copy(state); next.lists.personal.streakGoal = Number(event.target.value); commit(next); $('#streak-goal')?.focus(); };
    }
    document.querySelectorAll('[name=repeat]').forEach((select) => select.onchange = () => select.closest('form').querySelectorAll('[data-for]').forEach((part) => { part.hidden = part.dataset.for !== select.value; }));
    document.querySelectorAll('[data-cancel]').forEach((b) => b.onclick = () => { addMode = false; editingId = null; render(); });
    const read = (formEl) => {
      const field = (name) => formEl.querySelector(`[name=${name}]`).value;
      const repeat = field('repeat');
      const days = repeat === 'days' ? [...formEl.querySelectorAll('[name=day]:checked')].map((box) => Number(box.value)) : [];
      return { label: formEl.querySelector('input[placeholder="Habit name"]').value, noDays: repeat === 'days' && !days.length, extra: { section: field('section'), tag: field('tag'), note: field('note'), goalMin: field('goalMin'), days, perWeek: repeat === 'week' ? field('perWeek') : 0 } };
    };
    if ($('#add-form')) $('#add-form').onsubmit = (event) => {
      event.preventDefault();
      const { label, extra, noDays } = read(event.target);
      if (!label.trim()) return $('#new-item').focus();
      if (noDays) return tell('Pick at least one day');
      addMode = false;
      commit(addChecklistItem(state, key, label, undefined, extra));
    };
    if ($('#edit-form')) $('#edit-form').onsubmit = (event) => {
      event.preventDefault();
      const { label, extra, noDays } = read(event.target);
      if (!label.trim()) return $('#edit-name').focus();
      if (noDays) return tell('Pick at least one day');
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
    document.querySelectorAll('[data-jdel]').forEach((b) => b.onclick = async () => { if (await ask({ title: 'Delete this entry?', ok: 'Delete', danger: true })) commit(removeJournal(state, selectedDate, b.dataset.jdel)); });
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
    document.querySelectorAll('[data-delete]').forEach((b) => b.onclick = async () => {
      if (!await ask({ title: 'Delete this habit?', text: 'Past days keep their history.', ok: 'Delete', danger: true })) return;
      const next = copy(state);
      DayMarkGraphs.keepPast(next.lists[key], next.lists[key].items.find((item) => item.id === b.dataset.delete), todayKey);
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
      return `<button class="wd ${isSel ? 'sel' : ''}" data-day="${k}" ${k > todayKey ? 'disabled' : ''} aria-label="${escapeHtml(formatDate(k))}" aria-pressed="${isSel}"><small>${letters[i]}</small><b>${d.getDate()}</b><i class="wdot ${k === todayKey ? 'now' : 'ghost'}" aria-hidden="true"></i></button>`;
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
        { label: 'Shot', item: 'shots', amount: 1 },
        { label: 'Beer', item: 'superLights', amount: 1 },
        { label: 'Cocktail', item: 'jackAndCoke', amount: 1 }
      ],
      custom: { ask: 'How many standard drinks?', def: '1', max: 20, label: 'Drinks', item: 'otherDrinks', unit: 'amount' },
      stepAdd: { label: 'Drink', item: 'otherDrinks', amount: 1 }
    },
    caffeine: {
      title: 'Caffeine', cls: 'c-caffeine',
      icon: SVG('<path d="M5 9h11v5a5 5 0 01-5 5h-1a5 5 0 01-5-5z"/><path d="M16 10h1.5a2.5 2.5 0 010 5H16M8 3.5v2M12 3.5v2"/>'),
      presets: [
        { label: 'Coffee', mg: 95 },
        { label: 'Energy', mg: 150 },
        { label: 'Tea', mg: 45 }
      ],
      custom: { ask: 'Caffeine in mg?', def: '100', max: 1000, label: 'Custom', unit: 'mg' }
    },
    nicotine: {
      title: 'Nicotine', cls: 'c-nicotine',
      icon: SVG('<path d="M3 15.5h12.5v3H3z"/><path d="M18 15.5h2v3h-2M17 12.5c1-1 1-2 0-3M20.5 12c1-1 1-1.8 0-2.8"/>'),
      presets: [
        { label: 'Pouch', item: 'zyn', amount: 1 },
        { label: 'Cigarette', item: 'cigarettes', amount: 1 }
      ],
      stepAdd: { label: 'Pouch', item: 'zyn', amount: 1 }
    },
    weed: {
      title: 'Weed', cls: 'c-weed',
      icon: SVG('<path d="M12 21v-9"/><path d="M12 14.5c-4 0-7-3-7-7 4 0 7 3 7 7zM12 12c0-4 3-7 7-7 0 4-3 7-7 7z"/>'),
      presets: [
        { label: 'Edible', mg: 5 },
        { label: 'Session', mg: WEED_SESSION_MG }
      ],
      custom: { ask: 'THC in mg?', def: '5', max: 200, label: 'Custom', unit: 'mg' },
      stepAdd: { label: 'Manual', mg: WEED_STEP_MG }
    }
  };
  const SUB_ORDER = ['drinks', 'caffeine', 'nicotine', 'weed'];

  // ---- Your own quick-log buttons and targets (saved in state.settings; the lists above are the defaults) ----
  const presetsOf = (kind) => ((state.settings || {}).presets || {})[kind] || SUB_UI[kind].presets;
  const isMg = (kind) => !!SUB_KINDS[kind].mg;
  const presetText = (kind, p) => (isMg(kind) ? `+${p.mg} mg ${p.label}` : `+${p.amount} ${p.label}`);
  const UNIT = { drinks: 'drinks', nicotine: 'units', caffeine: 'mg', weed: 'mg' };
  const MAX_AMOUNT = { drinks: 20, nicotine: 20, caffeine: 1000, weed: 200 };
  const MAX_TARGET = { drinks: 50, nicotine: 100, caffeine: 5000, weed: 2000 };
  const MAX_BUTTONS = 8;

  function renderButtonEditor() {
    const goals = goalsOf(state);
    const row = (kind, p) => `<div class="brow" data-item="${escapeHtml((p && p.item) || '')}"><input name="label" maxlength="20" placeholder="Name" aria-label="Button name" autocomplete="off" value="${p ? escapeHtml(p.label) : ''}"><input name="amount" type="number" inputmode="numeric" min="1" max="${MAX_AMOUNT[kind]}" placeholder="0" aria-label="Amount in ${UNIT[kind]}" value="${p ? Number(p.mg || p.amount) : ''}"><span>${UNIT[kind]}</span><button type="button" class="delete-item" data-remove aria-label="Remove button">×</button></div>`;
    $('#screen').innerHTML = `<div class="screen-head"><h1>Buttons &amp; targets</h1></div>
      <form id="button-form" novalidate><div class="sublist">${SUB_ORDER.map((kind) => `<section class="subcard ${SUB_UI[kind].cls}" data-kind="${kind}" aria-label="${SUB_UI[kind].title}">
        <div class="sc-head"><span class="hicon" aria-hidden="true">${SUB_UI[kind].icon}</span><div class="sc-title"><h2>${SUB_UI[kind].title}</h2></div></div>
        <label class="brow target"><span>Daily target</span><input name="target" type="number" inputmode="numeric" min="0" max="${MAX_TARGET[kind]}" aria-label="${SUB_UI[kind].title} daily target in ${UNIT[kind]}" value="${goals[kind]}"><span>${UNIT[kind]}</span></label>
        <div class="brows">${presetsOf(kind).map((p) => row(kind, p)).join('')}</div>
        <button type="button" class="qpill custom" data-add-button>+ Add button</button></section>`).join('')}</div>
        <div class="bactions"><button type="button" class="text-button" id="buttons-reset">Use defaults</button><button type="button" class="btn ghost" id="buttons-cancel">Cancel</button><button type="submit" class="btn">Save</button></div></form>`;

    const form = $('#button-form');
    const close = () => { editingButtons = false; window.scrollTo(0, 0); };
    form.onclick = (event) => {
      const remove = event.target.closest('[data-remove]'), add = event.target.closest('[data-add-button]');
      if (remove) remove.closest('.brow').remove();
      if (!add) return;
      const card = add.closest('[data-kind]'), box = card.querySelector('.brows');
      if (box.children.length >= MAX_BUTTONS) { tell(`You can have up to ${MAX_BUTTONS} buttons here`); return; }
      box.insertAdjacentHTML('beforeend', row(card.dataset.kind));
      box.lastElementChild.querySelector('input').focus();
    };
    $('#buttons-cancel').onclick = () => { close(); render(); };
    $('#buttons-reset').onclick = async () => {
      if (!await ask({ title: 'Use the default buttons and targets?', text: 'Your history stays the same.', ok: 'Use defaults' })) return;
      const next = copy(state); delete next.settings; close(); commit(next);
    };
    form.onsubmit = (event) => {
      event.preventDefault();
      const goals = {}, presets = {};
      const stop = (input, message) => { tell(message).then(() => input.focus()); };
      const whole = (input, min, max) => { const n = Number(input.value); return input.value.trim() !== '' && Number.isInteger(n) && n >= min && n <= max ? n : null; };
      for (const card of form.querySelectorAll('[data-kind]')) {
        const kind = card.dataset.kind, name = SUB_UI[kind].title;
        const target = card.querySelector('[name=target]');
        goals[kind] = whole(target, 0, MAX_TARGET[kind]);
        if (goals[kind] === null) return stop(target, `${name}: the target must be a whole number from 0 to ${MAX_TARGET[kind]}.`);
        presets[kind] = [];
        for (const line of card.querySelectorAll('.brows .brow')) {
          const label = line.querySelector('[name=label]'), amount = line.querySelector('[name=amount]');
          const text = label.value.trim();
          if (!text && !amount.value.trim()) continue; // an empty row is ignored
          if (!text) return stop(label, `${name}: give each button a name.`);
          const n = whole(amount, 1, MAX_AMOUNT[kind]);
          if (n === null) return stop(amount, `${name}: "${text}" needs a whole number from 1 to ${MAX_AMOUNT[kind]}.`);
          presets[kind].push(isMg(kind) ? { label: text, mg: n } : { label: text, item: line.dataset.item || (kind === 'drinks' ? 'otherDrinks' : 'otherNicotine'), amount: n });
        }
      }
      const next = copy(state);
      next.settings = { ...next.settings, goals, presets };
      close();
      commit(next);
    };
  }

  function renderSubstance() {
    editMode = false; addMode = false; // list editing is only for Personal
    if (editingButtons) { renderButtonEditor(); return; }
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
    const goal = goalsOf(state);
    const share = (kind) => (goal[kind] ? totals[kind] / goal[kind] : totals[kind] ? 1 : 0); // a target of 0 fills the ring at the first entry

    // --- summary rings ---
    const over = (kind) => totals[kind] > goal[kind];
    const ofTarget = (kind) => `${totals[kind].toLocaleString()} / ${goal[kind].toLocaleString()}${isMg(kind) ? ' mg' : ''}`;
    const rings = ['drinks', 'nicotine', 'caffeine', 'weed'].map((kind) => {
      const r = { kind, name: SUB_UI[kind].title, value: totals[kind], frac: share(kind), over: over(kind), text: ofTarget(kind) };
      const on = r.value > 0;
      const pct = Math.min(1, r.frac) * 100;
      const id = `rg-${r.kind}`;
      return `<div class="rgitem"><div class="rg ${SUB_UI[r.kind].cls} ${on ? 'on' : 'zero'} ${r.over ? 'over' : ''}" role="img" aria-label="${r.name}: ${escapeHtml(r.text)}"><svg viewBox="0 0 64 64"><defs><linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" style="stop-color:var(--ra)"/><stop offset="1" style="stop-color:var(--rb)"/></linearGradient></defs><circle class="rg-track" cx="32" cy="32" r="26" fill="none" stroke-width="6"/>${on ? `<circle cx="32" cy="32" r="26" fill="none" stroke="url(#${id})" stroke-width="6" stroke-linecap="round" pathLength="100" stroke-dasharray="${Math.max(pct, 1)} 100" transform="rotate(-90 32 32)"/>` : ''}</svg><span class="rgv">${r.value}</span></div>
        <b class="rgn">${r.name}</b></div>`;
    }).join('');

    // --- category cards ---
    const pills = (kind) => {
      const ui = SUB_UI[kind];
      return `<div class="qpills">${presetsOf(kind).map((p, i) => `<button class="qpill" data-preset="${kind}:${i}">${escapeHtml(presetText(kind, p))}</button>`).join('')}${ui.custom ? `<button class="qpill custom" data-custom="${kind}">Other</button>` : ''}</div>`;
    };
    const stepper = (kind) => `<div class="stepper"><button data-step="${kind}:-" aria-label="Remove one ${SUB_UI[kind].title} entry" ${totals[kind] === 0 ? 'disabled' : ''}>−</button><button data-step="${kind}:+" aria-label="Add to ${SUB_UI[kind].title}">+</button></div>`;
    const note = (kind) => {
      const list = subEntries(sub, selectedDate, kind);
      const undo = list.length ? `<button data-undo-sub="${kind}" aria-label="Undo last ${SUB_UI[kind].title} entry">Undo</button>` : '';
      let text;
      if (!totals[kind]) return '';
      if (isMg(kind)) {
        const all = list.length ? list.map((e) => `${escapeHtml(e.label)} ${e.mg} mg`) : doseList(kind).map((mg) => `${mg} mg`);
        text = `${all.length > 3 ? `+${all.length - 3} · ` : ''}${all.slice(-3).join(' · ')}`;
      } else {
        const last = list[list.length - 1];
        text = last ? `${escapeHtml(last.label)} · ${when(last.t)}` : '';
      }
      if (!text && !undo) return '';
      return `<div class="sc-note"><span>${text}</span>${undo}</div>`;
    };
    const card = (kind) => `<section class="subcard ${SUB_UI[kind].cls}" aria-label="${SUB_UI[kind].title}">
        <div class="sc-head"><span class="hicon" aria-hidden="true">${SUB_UI[kind].icon}</span><div class="sc-title"><h2>${SUB_UI[kind].title}</h2><p class="${over(kind) ? 'warn' : ''}">${ofTarget(kind)}</p></div>${SUB_UI[kind].stepAdd ? stepper(kind) : ''}</div>
        ${pills(kind)}${note(kind)}</section>`;

    $('#screen').innerHTML = `
      <div class="screen-head">
        <div class="titlerow"><h1>Substance</h1><span class="datechip">${formatDate(selectedDate, { month: 'short', day: 'numeric' })}</span></div>
      </div>
      ${weekStripHtml()}
      <section class="sumcard" aria-label="Summary"><div class="rings">${rings}</div></section>
      <div class="sublist">${SUB_ORDER.map(card).join('')}</div>`;

    bindWeekStrip();
    document.querySelectorAll('[data-preset]').forEach((b) => b.onclick = () => {
      const [kind, i] = b.dataset.preset.split(':');
      commit(logSubstance(state, selectedDate, kind, { ...presetsOf(kind)[Number(i)], t: stamp() }));
    });
    document.querySelectorAll('[data-custom]').forEach((b) => b.onclick = async () => {
      const kind = b.dataset.custom, cfg = SUB_UI[kind].custom;
      const amountOf = (text) => Math.round(Number(String(text).replace(',', '.')));
      const raw = await ask({ title: cfg.ask, ok: 'Add', input: { value: cfg.def, number: true, check: (text) => { const n = amountOf(text); return n > 0 && n <= cfg.max ? '' : `Enter a whole number from 1 to ${cfg.max}.`; } } });
      if (raw === null) return;
      const n = amountOf(raw);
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

  // ---- Profile tab ----
  // Saved in state.profile: { name, photo, theme, accent }. Colors for each theme and accent live in theme.css.
  const THEMES = [['dark', 'Dark'], ['light', 'Light'], ['auto', 'Auto']];
  const ACCENTS = [['blue', 'Blue'], ['purple', 'Purple'], ['pink', 'Pink'], ['orange', 'Orange'], ['green', 'Green']];
  const prefersLight = window.matchMedia ? window.matchMedia('(prefers-color-scheme: light)') : null;
  const themeOf = () => { const t = (state.profile || {}).theme; return THEMES.some(([id]) => id === t) ? t : 'dark'; };
  const accentOf = () => { const a = (state.profile || {}).accent; return ACCENTS.some(([id]) => id === a) ? a : 'blue'; };

  function applyLook() {
    const theme = themeOf() === 'auto' ? (prefersLight && prefersLight.matches ? 'light' : 'dark') : themeOf();
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.accent = accentOf();
    $('meta[name=theme-color]').content = theme === 'light' ? '#f6f7ff' : '#0a1030';
  }
  if (prefersLight && prefersLight.addEventListener) prefersLight.addEventListener('change', applyLook);

  function withProfile(part) {
    const next = copy(state);
    next.profile = { ...next.profile, ...part };
    return next;
  }

  function daysTracked() {
    const some = (map, used) => Object.keys(map || {}).filter((date) => used(map[date]));
    const sub = state.substance;
    return new Set([
      ...some(state.lists.personal.completions, (ids) => ids.length),
      ...some(state.journal, (entries) => entries.length),
      ...some(sub.counts, (day) => Object.values(day).some((n) => n > 0)),
      ...some(sub.doses, (day) => Object.values(day).some((list) => list.length))
    ]).size;
  }

  const PERSON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4.500 21c0-4 3.400-6.200 7.500-6.200s7.500 2.200 7.500 6.200"/></svg>';
  function avatarHtml() {
    const { photo, name } = state.profile || {};
    if (photo) return `<img src="${escapeHtml(photo)}" alt="">`;
    const initials = String(name || '').trim().split(/\s+/).filter(Boolean).slice(0, 2).map((word) => Array.from(word)[0].toUpperCase()).join('');
    return initials ? `<b>${escapeHtml(initials)}</b>` : PERSON;
  }

  // Crops to a square and shrinks to 256px, so the photo is small enough to save with everything else.
  function choosePhoto() {
    const input = document.createElement('input');
    input.type = 'file'; input.accept = 'image/*';
    input.onchange = () => {
      const file = input.files[0];
      if (!file) return;
      const url = URL.createObjectURL(file), image = new Image();
      image.onerror = () => { URL.revokeObjectURL(url); tell("Couldn't open that picture", 'Try a JPG or PNG.'); };
      image.onload = () => {
        const side = Math.min(image.naturalWidth, image.naturalHeight), canvas = document.createElement('canvas');
        canvas.width = 256; canvas.height = 256;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 256, 256); // see-through pictures get a plain background
        ctx.drawImage(image, (image.naturalWidth - side) / 2, (image.naturalHeight - side) / 2, side, side, 0, 0, 256, 256);
        URL.revokeObjectURL(url);
        const before = state;
        try { commit(withProfile({ photo: canvas.toDataURL('image/jpeg', 0.85) })); } catch (_) { state = before; render(); tell('Not enough storage to save that picture'); }
      };
      image.src = url;
    };
    input.click();
  }

  async function deleteEverything() {
    const typed = await ask({
      title: 'Delete everything?', ok: 'Delete', danger: true,
      text: "This permanently deletes your habits, history, substance log, journal and profile from this device. It can't be undone, so export a backup first if you might want them back. Type DELETE to confirm.",
      input: { label: 'Type DELETE to confirm', check: (text) => (text.trim().toUpperCase() === 'DELETE' ? '' : 'Type DELETE to confirm.') }
    });
    if (typed === null) return;
    if (!demo) Object.keys(localStorage).filter((name) => name.startsWith(STORAGE_KEY)).forEach((name) => localStorage.removeItem(name)); // includes copies kept of damaged saves
    if (replaceState(createInitialState())) notice = { text: 'Everything was deleted.', actions: [] };
    render();
  }

  function renderProfile() {
    const profile = state.profile || {};
    const st = streaks(state.lists.personal);
    const stat = (value, name) => `<div><b>${value.toLocaleString()}</b><small>${name}</small></div>`;
    const lastBackup = state.lastBackup ? new Date(state.lastBackup) : null;
    const backedUp = lastBackup && !Number.isNaN(lastBackup.getTime()) ? `Last: ${formatDate(localDateKey(lastBackup), { month: 'short', day: 'numeric' })}` : 'Never';
    $('#screen').innerHTML = `
      <div class="screen-head"><h1>Profile</h1></div>
      <section class="glass pcard" aria-label="You">
        <button class="avatar" id="photo" aria-label="${profile.photo ? 'Change photo' : 'Add photo'}">${avatarHtml()}</button>
        <div class="pname"><input id="profile-name" maxlength="40" placeholder="Your name" aria-label="Your name" autocomplete="name" enterkeyhint="done" value="${escapeHtml(profile.name || '')}">
          <button class="text-button" id="photo-action">${profile.photo ? 'Remove photo' : 'Add photo'}</button></div>
      </section>
      <section class="glass pstats" aria-label="Stats">${stat(st.current, 'Streak')}${stat(st.best, 'Best')}${stat(daysTracked(), 'Days tracked')}</section>
      <section class="glass" aria-label="Appearance"><h2 class="dtitle">Appearance</h2>
        <div class="seg" role="group" aria-label="Theme">${THEMES.map(([id, name]) => `<button data-theme-pick="${id}" aria-pressed="${id === themeOf()}" class="${id === themeOf() ? 'on' : ''}">${name}</button>`).join('')}</div>
        <div class="swatches" role="group" aria-label="Accent color">${ACCENTS.map(([id, name]) => `<button class="swatch" data-accent="${id}" aria-pressed="${id === accentOf()}" aria-label="${name}">${id === accentOf() ? '✓' : ''}</button>`).join('')}</div></section>
      <section class="glass plist" aria-label="Your data"><h2 class="dtitle">Your data</h2>
        <button id="export-backup"><span>Export backup</span><small>${backedUp}</small></button>
        <button id="import-backup"><span>Import backup</span></button>
        <button id="delete-all" class="danger"><span>Delete everything</span></button></section>
      <p class="pfoot">Your data is saved only on this device.</p>`;

    $('#photo').onclick = choosePhoto;
    $('#photo-action').onclick = () => { if (profile.photo) commit(withProfile({ photo: '' })); else choosePhoto(); };
    const name = $('#profile-name');
    name.onkeydown = (event) => { if (event.key === 'Enter') name.blur(); };
    // Saves without redrawing, so tapping another button straight after typing still works.
    name.onchange = () => {
      if (notice && notice.undo) { notice = null; renderNotice(); }
      state = withProfile({ name: name.value.trim() });
      state.savedAt = new Date().toISOString();
      save();
      $('#photo').innerHTML = avatarHtml();
    };
    document.querySelectorAll('[data-theme-pick]').forEach((b) => b.onclick = () => { commit(withProfile({ theme: b.dataset.themePick })); $(`[data-theme-pick="${b.dataset.themePick}"]`).focus(); });
    document.querySelectorAll('.swatch').forEach((b) => b.onclick = () => { commit(withProfile({ accent: b.dataset.accent })); $(`.swatch[data-accent="${b.dataset.accent}"]`).focus(); });
    $('#export-backup').onclick = exportBackup;
    $('#import-backup').onclick = importBackup;
    $('#delete-all').onclick = deleteEverything;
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
    const greeting = $('#greeting');
    if (greeting && greeting.innerHTML !== greetingHtml()) greeting.innerHTML = greetingHtml(); // morning turns to afternoon while the app is open
    const today = localDateKey(new Date());
    if (today === knownToday) return;
    if (selectedDate === knownToday) selectedDate = today;
    knownToday = today;
    snapshot(state); save();
    render();
  }
  document.addEventListener('visibilitychange', checkDay);
  setInterval(checkDay, 30000);

  document.querySelectorAll('[data-tab]').forEach((button) => button.addEventListener('click', () => {
    if (selectedTab === button.dataset.tab && window.scrollY > 0) { window.scrollTo({ top: 0, behavior: 'smooth' }); return; } // tapping the open tab goes back to the top
    selectedTab = button.dataset.tab; editMode = false; addMode = false; editingId = null; goalOpen = false; editingButtons = false; DayMarkGraphs.setEditing(false); menuOpen = false; render();
    window.scrollTo(0, 0);
  }));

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
      if (target.closest && target.closest('input, select, textarea, .seg, .menu, .plot')) return;  // leave controls alone
      if (editMode || addMode || editingId || menuOpen || editingButtons || DayMarkGraphs.isEditing()) return; // not while editing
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

  // Offline use, and a request that the browser not clear saved data to free up space. Needs a real web address.
  if (root.location.protocol.startsWith('http')) {
    if (navigator.serviceWorker) navigator.serviceWorker.register('sw.js').catch(() => {});
    if (!demo && navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
  }
})(typeof window !== 'undefined' ? window : globalThis);

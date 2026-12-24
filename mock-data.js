// Placeholder data for previews only. It is never read unless the address ends in ?demo=1,
// and in that mode nothing is written to storage. Your real data goes through the "store"
// object in app.js (load / save), so swapping demo data for live data is a one-line choice there.
(function (root) {
  function buildState(today = new Date()) {
    const key = (n) => { const d = new Date(today); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
    let seed = 11;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const items = [
      { id: 'm1', label: 'Supplements', section: 'Morning Routine', tag: 'Health' },
      { id: 'm2', label: 'Make bed', section: 'Morning Routine', tag: 'Mindset' },
      { id: 'a1', label: 'Work on Real-estate License', section: 'Afternoon Routine', tag: 'Career', goalMin: 60 },
      { id: 'a2', label: 'Workout', section: 'Afternoon Routine', tag: 'Fitness', days: [1, 3, 5] },
      { id: 'e1', label: 'Read for 20min', section: 'Evening Routine', tag: 'Mindset', goalMin: 20 },
      { id: 'e2', label: 'Stretch', section: 'Evening Routine', tag: 'Fitness', perWeek: 3 }
    ];
    items.forEach((item) => { item.created = key(59); });
    const completions = {}, progress = {}, counts = {}, doses = {}, log = {};
    let drank = false;
    for (let n = 59; n >= 0; n -= 1) { // oldest first, so a day can depend on the one before it
      const date = key(n), weekday = new Date(`${date}T12:00:00`).getDay();
      const rate = drank ? 0.5 : 0.88; // makes the Patterns card have something to show
      completions[date] = items.filter((i) => rnd() < (i.perWeek ? rate * 0.55 : rate) && (!i.days || i.days.includes(weekday))).map((i) => i.id);
      const shots = rnd() < 0.35 ? Math.ceil(rnd() * 3) : 0;
      drank = shots > 0;
      counts[date] = { shots, superLights: rnd() < 0.2 ? 1 : 0, cigarettes: rnd() < 0.4 ? Math.ceil(rnd() * 4) : 0, zyn: rnd() < 0.3 ? Math.ceil(rnd() * 3) : 0 };
      doses[date] = { caffeine: rnd() < 0.8 ? [95, ...(rnd() < 0.5 ? [150] : [])] : [], weed: rnd() < 0.25 ? [5] : [] };
    }
    completions[key(0)] = ['m1', 'm2', 'e2'];
    progress[key(0)] = { e1: 5 * 60 };
    counts[key(0)] = { shots: 1, superLights: 0, cigarettes: 2, zyn: 0 };
    doses[key(0)] = { caffeine: [95, 205], weed: [] };
    const t0 = today.getTime();
    log[key(0)] = [
      { kind: 'drinks', item: 'shots', label: 'Shot', amount: 1, t: t0 - 6 * 3600e3 },
      { kind: 'nicotine', item: 'cigarettes', label: 'Cigarette', amount: 2, t: t0 - 2 * 3600e3 },
      { kind: 'caffeine', label: 'Coffee', mg: 95, t: t0 - 5 * 3600e3 },
      { kind: 'caffeine', label: 'Custom', mg: 205, t: t0 - 3 * 3600e3 }
    ];
    return {
      version: 1,
      profile: { name: 'Demo User' },
      lists: { personal: { items, completions, progress, timers: {} } },
      journal: { [key(0)]: [{ id: 'j1', t: t0 - 4 * 3600e3, text: 'Felt focused after the morning routine.' }] },
      substance: {
        items: [
          { id: 'shots', label: 'Shots', group: 'drinks' }, { id: 'superLights', label: 'Super Lights', group: 'drinks' }, { id: 'jackAndCoke', label: 'Jack & Coke', group: 'drinks' },
          { id: 'cigarettes', label: 'Cigarettes', group: 'nicotine' }, { id: 'zyn', label: 'Zyn', group: 'nicotine' }
        ],
        counts, doses, log
      }
    };
  }
  if (typeof module !== 'undefined' && module.exports) module.exports = { buildState };
  root.DayMarkMock = { buildState };
})(typeof window !== 'undefined' ? window : globalThis);

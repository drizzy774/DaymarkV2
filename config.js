// Day Mark shared settings. Change a number here and every tab picks it up.
(function (root) {
  const config = {
    // Substance targets. Drinks is a daily target, caffeine is a daily cap; nicotine and weed are just reference points for the rings.
    goals: { drinks: 2, nicotine: 10, caffeine: 400, weed: 30 },
    weedStepMg: 5,         // the weed − / + buttons move by this many mg
    weedSessionMg: 10,     // what "+1 Session" counts as, in mg THC
    caffeineHighMg: 300,   // a "high caffeine" day in Correlation Insights
    timerStepMin: 15,      // the "+15m" button on timed habits
    minDaysToCompare: 2,   // days needed on each side before a correlation is shown
    routineNames: ['Morning Routine', 'Afternoon Routine', 'Evening Routine'] // suggestions when adding a habit
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = config;
  root.DayMarkConfig = config;
})(typeof window !== 'undefined' ? window : globalThis);

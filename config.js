// Day Mark shared settings. Change a number here and every tab picks it up.
(function (root) {
  const config = {
    streakGoal: 80,        // percent of a day's habits needed for a streak day (each person can change it in the app)
    // Starting substance targets (each person can change them in the app). Drinks is a daily target, caffeine is a daily cap; nicotine and weed are just reference points for the rings.
    goals: { drinks: 2, nicotine: 10, caffeine: 400, weed: 30 },
    weedStepMg: 5,         // the weed − / + buttons move by this many mg
    weedSessionMg: 10,     // what "+1 Session" counts as, in mg THC
    timerStepMin: 15,      // the "+15m" button on timed habits
    routineNames: ['Morning Routine', 'Afternoon Routine', 'Evening Routine'] // suggestions when adding a habit
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = config;
  root.DayMarkConfig = config;
})(typeof window !== 'undefined' ? window : globalThis);

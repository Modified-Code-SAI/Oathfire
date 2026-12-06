// The Winter festival: from the first of December to New Year's Day the maps lie under snow, with more falling,
// lanterns and garlands are hung about them, and there are winter challenges. Anyone who would rather not can
// switch it off in the settings, and the maps are as they are the rest of the year.

/** What the festival is called, and when it runs: from its first day to its last, by the player's own calendar. */
export const FESTIVAL = {
  name: 'Winter festival',
  /** Month (1 to 12) and day of its first day, and of its last. */
  from: { month: 12, day: 1 },
  to: { month: 1, day: 1 },
  /** Said on the menu while it runs. */
  until: 'until New Year',
} as const;

/** True on the festival's days, by the calendar of the computer the game runs on. */
export const inFestival = (now: Date): boolean => {
  const month = now.getMonth() + 1, day = now.getDate();
  const { from, to } = FESTIVAL;
  // It runs over the turn of the year: from its first day to the year's end, and from the year's start to its last.
  return (month > from.month || (month === from.month && day >= from.day)) || (month < to.month || (month === to.month && day <= to.day));
};

/**
 * True if the festival is to be seen: on its days, unless switched off. `force` stands in for the calendar,
 * so that the festival can be looked at on any day (`?winter` in the address, for testing).
 */
export const festivalOn = (wanted: boolean, now: Date, force = false): boolean => wanted && (force || inFestival(now));

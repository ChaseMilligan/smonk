// Regina stays at UTC-6. Its 6 PM reset is 00:00 UTC the following day.
// Keep daily keys on the ending date and weekly keys on the starting Monday.
export function periodKeys(now = new Date()) {
  const daily = 'day:' + now.toISOString().slice(0, 10);
  const monday = new Date(now);
  monday.setUTCDate(now.getUTCDate() - 1 - ((now.getUTCDay() + 5) % 7));
  const weekly = 'week:' + monday.toISOString().slice(0, 10);
  return { daily, weekly };
}

export function periodKeyFor(cadence, now = new Date()) {
  const keys = periodKeys(now);
  return cadence === 'weekly' ? keys.weekly : keys.daily;
}

export function challengeForPeriod(challenges, cadence, keys = periodKeys()) {
  const candidates = challenges.filter((challenge) => challenge && challenge.cadence === cadence);
  if (!candidates.length) return null;
  const value = keys[cadence === 'weekly' ? 'weekly' : 'daily'].split(':')[1];
  const [year, month, day] = value.split('-').map(Number);
  const dayIndex = Math.floor(Date.UTC(year, month - 1, day) / 86400000);
  const periodIndex = cadence === 'weekly' ? Math.floor(dayIndex / 7) : dayIndex;
  return candidates[((periodIndex % candidates.length) + candidates.length) % candidates.length];
}

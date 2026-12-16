const WEEKDAYS = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

function pad(value) {
  return String(value).padStart(2, '0');
}

export function chicagoDate(now = new Date()) {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/Chicago',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    weekday: 'short',
  }).formatToParts(now);
  const read = (type) => parts.find((part) => part.type === type).value;
  return {
    year: Number(read('year')),
    month: Number(read('month')),
    day: Number(read('day')),
    weekday: read('weekday'),
  };
}

export function periodKeys(now = new Date()) {
  const date = chicagoDate(now);
  const daily = 'day:' + date.year + '-' + pad(date.month) + '-' + pad(date.day);
  const weekday = WEEKDAYS[date.weekday];
  const daysSinceMonday = weekday === 0 ? 6 : weekday - 1;
  const monday = new Date(Date.UTC(date.year, date.month - 1, date.day));
  monday.setUTCDate(monday.getUTCDate() - daysSinceMonday);
  const weekly = 'week:' + monday.getUTCFullYear() + '-' + pad(monday.getUTCMonth() + 1) + '-' + pad(monday.getUTCDate());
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

// Monday 18:00 Regina is Tuesday 00:00 UTC throughout the year.
export function cashWeekStart(now) {
  const start = new Date(now);
  start.setUTCHours(0, 0, 0, 0);
  start.setUTCDate(start.getUTCDate() - (start.getUTCDay() + 5) % 7);
  return start.getTime();
}

export function cashHistory(html) {
  // Use the individual syncs from the public progression chart, not daily totals.
  const match = html.replaceAll('\\"', '"').match(/"syncs":(\[.*?\])/);
  if (!match) return [];
  return JSON.parse(match[1]);
}

export function weeklyCash(syncs, now) {
  const start = cashWeekStart(now);
  const points = new Map();
  for (const { t, cash } of syncs) {
    if (Number.isFinite(t) && t <= now) points.set(t, cash);
  }
  let previous = null;
  let earned = 0;
  for (const [t, cash] of [...points].sort(([a], [b]) => a - b)) {
    if (t >= start && Number.isFinite(previous) && Number.isFinite(cash)) {
      earned += Math.max(0, cash - previous);
    }
    previous = cash;
  }
  return Number.isFinite(previous) ? { start, earned } : null;
}

function count(value) {
  const scale = { K: 1e3, M: 1e6, B: 1e9 };
  const number = value.replace(/,/g, '').replace(/[KMB]$/, '');
  return Math.round(Number(number) * (scale[value.at(-1)] ?? 1));
}

export function parseWeeklyStats(text) {
  const amount = String.raw`(\d[\d,]*(?:\.\d+)?[KMB]?)`;
  const week = text.match(new RegExp('Clan XP this week \\+?\\s*' + amount + ' (\\d+) contributing'));
  if (!week) throw new Error('Could not read weekly XP from the clan page.');
  const challenge = text.match(new RegExp(
    'Weekly challenge Resets Monday (.+?) ' + amount + '\\s*/\\s*' + amount + ' \\+?\\s*' + amount + ' clan XP'
  ));
  if (!challenge) throw new Error('Could not read challenge from the clan page.');
  return {
    weekXp: week[1],
    contributing: Number(week[2]),
    challenge: challenge[1].trim(),
    challengeDone: count(challenge[2]),
    challengeGoal: count(challenge[3]),
    challengeReward: challenge[4],
  };
}

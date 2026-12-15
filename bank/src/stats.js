export const ROLE_METRICS = ['assault', 'medic', 'recon', 'support', 'driver', 'pilot'];
const TOP_METRICS = ['careerXp', 'wardogLevel', 'unlocks'];

export function knownMetric(metric) {
  return TOP_METRICS.includes(metric) || ROLE_METRICS.includes(metric);
}

export function snapshotStats(stats) {
  const source = stats && typeof stats === 'object' ? stats : {};
  const roles = {};
  for (const name of ROLE_METRICS) {
    const role = source.roles && source.roles[name] ? source.roles[name] : {};
    roles[name] = Number(role.level) || 0;
  }
  return {
    careerXp: Number(source.careerXp) || 0,
    wardogLevel: Number(source.wardogLevel) || 0,
    unlocks: Number(source.unlocks) || 0,
    roles,
  };
}

export function metricValue(snapshot, metric) {
  if (!snapshot) return 0;
  if (ROLE_METRICS.includes(metric)) return Number(snapshot.roles && snapshot.roles[metric]) || 0;
  return Number(snapshot[metric]) || 0;
}

export function measureChallenge(challenge, baseline, live) {
  const goal = Number(challenge.goal) || 0;
  const delta = Math.max(0, metricValue(live, challenge.metric) - metricValue(baseline, challenge.metric));
  return { id: challenge.id, delta, goal, ready: delta >= goal };
}

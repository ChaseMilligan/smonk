// Member-only chart. Retain the controls across background profile redraws.
const profileHistory = (() => {
  const dayMs = 86400000;
  const panel = document.createElement('section');
  panel.className = 'performance';
  panel.id = 'performance';
  panel.setAttribute('aria-labelledby', 'history-title');
  let rows = [];
  let metric = 'careerXp';
  let days = 30;
  let loadedAt = 0;
  let pending = false;
  let error = false;
  const regina = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Regina', month: 'short', day: 'numeric', year: 'numeric',
    hour: 'numeric', minute: '2-digit',
  });
  const metrics = {
    careerXp: 'Career XP', wardogLevel: 'Wardog level', unlocks: 'Unlocks',
    cash: 'Cash balance', gains: 'Estimated cash earned', gold: 'Gold bars',
    smonkDollars: '$MONK',
  };

  function options() {
    const option = (key, label) => '<option value="' + key + '"' + (metric === key ? ' selected' : '') + '>' + label + '</option>';
    const group = (key, label) => '<optgroup label="' + label + '">' +
      ROLES.map(([role, title]) => option(key + '.' + role, title + (key === 'roleXp' ? ' XP' : ' level'))).join('') + '</optgroup>';
    return Object.entries(metrics).map(([key, label]) => option(key, label)).join('')
      + group('roleXp', 'Role XP') + group('roles', 'Role levels');
  }

  function series() {
    const today = Math.floor(Date.now() / dayMs);
    const start = days ? today - days + 1 : rows[0]?.day;
    const [field, role] = metric.split('.');
    const points = [];
    let previous;
    let earned = 0;
    for (const row of rows) {
      if (row.day < start || row.day > today) continue;
      let value = role ? row[field]?.[role] : row[field];
      if (metric === 'gains') {
        if (!Number.isFinite(row.cash)) continue;
        if (previous != null) earned += Math.max(0, row.cash - previous);
        previous = row.cash;
        value = earned;
      }
      if (Number.isFinite(value)) points.push({ day: row.day, capturedAt: row.capturedAt, value });
    }
    return points;
  }

  function draw() {
    panel.innerHTML = '<div class="history-heading"><h2 id="history-title">Performance history</h2>'
      + '<span>Only you</span></div><div class="history-tools"><select aria-label="Statistic">' + options() + '</select>'
      + '<div role="group" aria-label="Time range">' + [7, 30, 0].map(n =>
        '<button type="button" data-days="' + n + '" aria-pressed="' + (n === days) + '">' +
        (n ? n + ' days' : 'Lifetime') + '</button>').join('') + '</div></div>';
    const note = message => {
      const p = document.createElement('p');
      p.textContent = message;
      panel.append(p);
    };
    if (error) {
      note('History could not be loaded. Try again or sign in again.');
      panel.insertAdjacentHTML('beforeend', '<button type="button" data-retry>Retry</button>');
      return;
    }
    const points = series();
    if (!points.length || (metric === 'gains' && points.length < 2)) {
      note(pending ? 'Loading daily snapshots…' : metric === 'gains'
        ? 'Two cash balances are needed to estimate earnings. Try a longer range.'
        : rows.length ? 'No readings for this stat in this range. Try a different stat or a longer range.'
          : 'Your first snapshot is pending. The bank checks for synced stats hourly.');
      return;
    }
    const money = ['cash', 'gains', 'smonkDollars'].includes(metric);
    const format = n => (money ? '$' : '') + formatNumber(n);
    const first = points[0];
    const last = points.at(-1);
    const delta = last.value - first.value;
    const difference = (delta > 0 ? '+' : delta < 0 ? '−' : '') + format(Math.abs(delta));
    panel.insertAdjacentHTML('beforeend', '<div class="history-totals"><div>Latest reading<strong>' + format(last.value)
      + '</strong></div><div>Change<strong class="' + (delta < 0 ? 'loss' : 'gain') + '">'
      + (points.length > 1 ? difference : '—') + '</strong></div><div>Readings<strong>' + points.length + '</strong></div></div>');
    if (points.length === 1) {
      note(regina.format(last.capturedAt) + ' Regina time · The graph starts with your second reading.');
      return;
    }
    plot(points, format);
    note('Daily snapshots after the 6 PM Regina reset. Gaps indicate missing readings.');
    if (metric === 'gains') note('Cumulative increases between daily balances. Spending between readings can hide earnings. The weekly board uses more frequent syncs.');
  }

  function plot(points, format) {
    const low = Math.min(...points.map(p => p.value));
    const high = Math.max(...points.map(p => p.value));
    const first = points[0].day;
    const last = points.at(-1).day;
    const x = p => (p.day - first) / (last - first) * 100;
    const y = p => high === low ? 50 : 90 - (p.value - low) / (high - low) * 80;
    const date = p => new Date(p.capturedAt).toLocaleDateString('en-US', {
      timeZone: 'America/Regina', month: 'short', day: 'numeric', year: 'numeric',
    });
    let line = '';
    let area = '';
    let dots = '';
    points.forEach((p, i) => {
      const start = !i || points[i-1].day + 1 !== p.day;
      const end = !points[i+1] || p.day + 1 !== points[i+1].day;
      const coords = x(p) + ' ' + y(p);
      line += (start ? 'M' : 'L') + coords;
      area += (start ? 'M' + x(p) + ' 100' : '') + 'L' + coords + (end ? 'L' + x(p) + ' 100Z' : '');
      if (points.length <= 31 || start || end) dots += '<i style="left:' + x(p) + '%;top:' + y(p) + '%"></i>';
    });
    panel.insertAdjacentHTML('beforeend', '<div class="history-readout"></div><div class="history-chart">'
      + '<div class="history-axis">' + (high === low ? '<span>' + format(low) + '</span>'
        : '<span>' + format(high) + '</span><span>' + format(low) + '</span>') + '</div>'
      + '<div class="history-plot" role="slider" tabindex="0" aria-label="Inspect daily readings" aria-valuemin="1" aria-valuemax="' + points.length + '">'
      + '<svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">'
      + '<defs><linearGradient id="xp-fill" x2="0" y2="1"><stop stop-color="#80ff00" stop-opacity=".25"/><stop offset="1" stop-color="#80ff00" stop-opacity="0"/></linearGradient></defs>'
      + '<path d="' + area + '" fill="url(#xp-fill)"/><path d="' + line + '" fill="none" stroke="currentColor" stroke-width="2.5" vector-effect="non-scaling-stroke"/></svg>'
      + dots + '<div class="history-guide"></div><i class="history-point"></i></div>'
      + '<div class="history-dates"><span>' + date(points[0]) + '</span><span>' + date(points.at(-1)) + '</span></div></div>');
    const graph = panel.querySelector('.history-plot');
    const output = panel.querySelector('.history-readout');
    let index;
    function inspect(i) {
      index = i;
      const p = points[i];
      graph.style.setProperty('--x', x(p) + '%');
      graph.style.setProperty('--y', y(p) + '%');
      output.textContent = regina.format(p.capturedAt) + ' · ' + format(p.value);
      graph.setAttribute('aria-valuenow', i + 1);
      graph.setAttribute('aria-valuetext', output.textContent);
    }
    graph.onpointerdown = graph.onpointermove = event => {
      const bounds = graph.getBoundingClientRect();
      const day = first + (event.clientX - bounds.left) / bounds.width * (last - first);
      inspect(points.reduce((best, p, i) => Math.abs(day - p.day) < Math.abs(day - points[best].day) ? i : best, 0));
    };
    graph.onkeydown = event => {
      const keys = { ArrowLeft: index-1, ArrowDown: index-1, ArrowRight: index+1, ArrowUp: index+1, Home: 0, End: points.length-1 };
      if (!Object.hasOwn(keys, event.key)) return;
      event.preventDefault();
      inspect(Math.min(points.length-1, Math.max(0, keys[event.key])));
    };
    inspect(points.length-1);
  }

  async function load() {
    const session = readSession();
    if (pending || !session || session.steamId !== memberId || !bankState.api) return;
    pending = true;
    error = false;
    if (!rows.length) draw();
    try {
      const data = [];
      let before;
      do {
        const path = '/history?limit=365' + (before ? '&before=' + encodeURIComponent(before) : '');
        const response = await fetch(bankEndpoint(path), {
          cache: 'no-store', headers: { authorization: 'Bearer ' + session.token },
        });
        if (!response.ok) throw new Error('History unavailable');
        const body = await response.json();
        for (const item of body.snapshots) {
          const day = Date.parse(item.day) / dayMs;
          const capturedAt = Date.parse(item.capturedAt);
          if (Number.isInteger(day) && Number.isFinite(capturedAt)) data.push({ ...item, day, capturedAt });
        }
        if (body.nextBefore && before && body.nextBefore >= before) throw new Error('Invalid cursor');
        before = body.nextBefore;
      } while (before);
      rows = data.reverse();
      loadedAt = Date.now();
    } catch {
      error = true;
    } finally {
      pending = false;
      if (readSession()?.steamId === memberId) draw();
      else panel.remove();
    }
  }

  panel.addEventListener('change', event => {
    metric = event.target.value;
    draw();
    panel.querySelector('select').focus({ preventScroll: true });
  });
  panel.addEventListener('click', event => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.hasAttribute('data-retry')) return load();
    days = Number(button.dataset.days);
    draw();
    panel.querySelector('[aria-pressed="true"]').focus({ preventScroll: true });
  });

  return function mount(dossier) {
    if (!memberId || readSession()?.steamId !== memberId || !bankState.api) return;
    dossier.insertBefore(panel, dossier.querySelector('.unlocks, .cosmetics'));
    if (Date.now() - loadedAt >= POLL_MS || Math.floor(loadedAt / dayMs) !== Math.floor(Date.now() / dayMs)) load();
  };
})();

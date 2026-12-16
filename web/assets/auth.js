const panel = document.querySelector('#auth');
const params = new URLSearchParams(window.location.search);
const isCallback = /callback\.html$/.test(window.location.pathname);

function callbackUrl() {
  return new URL('callback.html', window.location.href).href;
}

function returnSteam() {
  return sessionStorage.getItem('wdt_return') || '';
}

function homeUrl(result) {
  const steam = returnSteam();
  sessionStorage.removeItem('wdt_return');
  const destination = steam && /^7656119\d{10}$/.test(steam)
    ? '../member.html?steam=' + encodeURIComponent(steam) + '&' : '../?';
  return destination + 'updated=' + result;
}

function errorMessage(error, code) {
  if (error === 'access_denied') return 'Steam sign-in was cancelled.';
  if (code === 'game_running') return 'Close WARDOGS, then try again. Stats can only be read while the game is closed.';
  if (code === 'servers_down' || code === 'backend_down' || code === 'busy') {
    return 'WARDOGS could not be read just now. Wait a minute and try again.';
  }
  if (error === 'sync_failed') return 'WARDOGS refused the sync. Close the game and try again.';
  if (error === 'server_error') return 'WARDOGS Tracker had a problem finishing the sign-in. Try again.';
  return 'Sign-in did not finish. Try again.';
}

function show(title, paragraphs, extra) {
  const bits = ['<h1></h1>'];
  paragraphs.forEach(() => bits.push('<p></p>'));
  if (extra) bits.push(extra);
  bits.push('<p class="auth-actions"><a class="sync-button" href="start.html">Try again</a></p>');
  panel.innerHTML = bits.join('');
  panel.querySelector('h1').textContent = title;
  panel.querySelectorAll('p:not(.auth-actions)').forEach((node, index) => {
    if (paragraphs[index]) node.textContent = paragraphs[index];
  });
}

function showSetup(url) {
  panel.innerHTML = ''
    + '<h1>Connect Steam sign-in</h1>'
    + '<p>Friends can update their own stats from this page once a public sign-in id is published. The secret key stays off the website. Signing in still updates WARDOGS Tracker, and this board reads the public stats when they come back.</p>'
    + '<ol>'
    + '<li>Open <a href="https://wardogstracker.gg/developers/connect">WARDOGS Tracker sign-in</a> and create a free key.</li>'
    + '<li>Register this exact return address: <code id="return-url"></code></li>'
    + '<li>Put the public client id in <code>connect.json</code> and publish the site again. Do not put the secret key in that file.</li>'
    + '</ol>';
  panel.querySelector('#return-url').textContent = url;
}

async function start() {
  const steam = params.get('steam') || '';
  if (/^7656119\d{10}$/.test(steam)) sessionStorage.setItem('wdt_return', steam);
  let clientId = '';
  try {
    const response = await fetch('../connect.json?v=21', { cache: 'no-store' });
    const data = await response.json();
    clientId = data && typeof data.clientId === 'string' ? data.clientId.trim() : '';
  } catch {
    clientId = '';
  }
  const redirect = callbackUrl();
  if (!clientId) {
    showSetup(redirect);
    return;
  }
  const state = crypto.randomUUID();
  sessionStorage.setItem('wdt_state', state);
  const target = new URL('https://wardogstracker.gg/api/connect');
  target.searchParams.set('client_id', clientId);
  target.searchParams.set('redirect_uri', redirect);
  target.searchParams.set('state', state);
  window.location.replace(target.href);
}

async function openDollarSession(code) {
  let api = '';
  try {
    const response = await fetch('../bank.json', { cache: 'no-store' });
    const data = await response.json();
    api = data && typeof data.api === 'string' ? data.api.replace(/\/$/, '') : '';
  } catch {
    api = '';
  }
  if (!api.startsWith('https://')) return { skipped: true };
  const response = await fetch(api + '/session', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ code, redirectUri: callbackUrl() }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !data.token) {
    return { error: data.error || 'Could not open a SMONK Dollar session.' };
  }
  sessionStorage.setItem('smonk-session', JSON.stringify({
    token: data.token,
    steamId: data.steamId,
    name: data.name || '',
    exp: data.exp,
  }));
  return { ok: true, steamId: data.steamId, bonus: data.bonus, synced: data.synced };
}

async function finish() {
  const expected = sessionStorage.getItem('wdt_state');
  const returned = params.get('state') || '';
  if (!expected || expected !== returned) {
    show('Sign-in did not start here', ['This sign-in did not start on this board.']);
    return;
  }
  sessionStorage.removeItem('wdt_state');
  const error = params.get('error') || '';
  if (error) {
    show('Stats were not updated', [errorMessage(error, params.get('error_code') || '')]);
    return;
  }
  const code = params.get('code') || '';
  let result = 'stale';
  if (code) {
    const session = await openDollarSession(code);
    if (session.error) {
      show('Stats were read, but SMONK Dollars did not sign in', [session.error]);
      return;
    }
    if (session.synced) result = '1';
    if (session.bonus === 50) sessionStorage.setItem('smonk-bonus', session.steamId);
    if (session.steamId && !returnSteam()) sessionStorage.setItem('wdt_return', session.steamId);
  }
  window.location.replace(homeUrl(result));
}

if (isCallback) finish();
else start();

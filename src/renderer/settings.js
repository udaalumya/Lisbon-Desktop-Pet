const mutedEl = document.getElementById('muted');
const volumeEl = document.getElementById('volume');
const volumeValEl = document.getElementById('volumeVal');
const scaleEl = document.getElementById('scale');
const scaleValEl = document.getElementById('scaleVal');
const wakeWordEl = document.getElementById('wakeWord');
const alwaysOnTopEl = document.getElementById('alwaysOnTop');
const openRouterKeyEl = document.getElementById('openRouterKey');
const toggleOpenRouterKeyBtn = document.getElementById('toggleOpenRouterKey');
const saveOpenRouterKeyBtn = document.getElementById('saveOpenRouterKey');
const testOpenRouterBtn = document.getElementById('testOpenRouter');
const clearOpenRouterKeyBtn = document.getElementById('clearOpenRouterKey');
const openRouterStatusEl = document.getElementById('openRouterStatus');
const openRouterModelEl = document.getElementById('openRouterModel');
const routingEnabledEl = document.getElementById('routingEnabled');
const routingLocalSimpleEl = document.getElementById('routingLocalSimple');
const routingFallbackEl = document.getElementById('routingFallback');
const routingResponseLengthEl = document.getElementById('routingResponseLength');
const routingStatsGridEl = document.getElementById('routingStatsGrid');
const openMemoryBtn = document.getElementById('openMemory');
const logFileEl = document.getElementById('logFile');

const refreshAppsBtn = document.getElementById('refreshApps');
const appSearchEl = document.getElementById('appSearch');
const appListEl = document.getElementById('appList');
const appNameEl = document.getElementById('appName');
const appPathEl = document.getElementById('appPath');
const appNickEl = document.getElementById('appNick');
const addAppBtn = document.getElementById('addApp');

let currentSettings = {};
let allApps = [];

const rEls = {
  greetings: document.getElementById('r-greetings'),
  idleSleep: document.getElementById('r-idleSleep'),
  unlockWave: document.getElementById('r-unlockWave'),
  reminders: document.getElementById('r-reminders'),
  sitOnWindow: document.getElementById('r-sitOnWindow'),
  doNotDisturb: document.getElementById('r-doNotDisturb'),
  dndMode: document.getElementById('r-dndMode')
};

function renderApps() {
  const filter = (appSearchEl.value || '').trim().toLowerCase();
  const list = allApps.filter((a) => !filter || a.name.toLowerCase().includes(filter) || a.nicknames.some((n) => n.toLowerCase().includes(filter)));

  appListEl.innerHTML = '';
  list.slice(0, 60).forEach((app) => {
    const row = document.createElement('div');
    row.className = 'row';
    row.style.borderBottom = '1px solid #f2eff8';

    const info = document.createElement('div');
    info.style.flex = '1';
    info.style.fontSize = '12px';
    const nicks = app.nicknames && app.nicknames.length ? ` [${app.nicknames.join(', ')}]` : '';
    info.textContent = `${app.name}${app.isPortable ? ' (portable)' : ''}${nicks}`;
    if (app.hidden) info.style.opacity = '0.5';

    const actions = document.createElement('div');
    actions.className = 'actions';

    const nickInput = document.createElement('input');
    nickInput.type = 'text';
    nickInput.placeholder = 'nicknames';
    nickInput.value = (app.nicknames || []).join(', ');
    nickInput.style.width = '90px';
    nickInput.style.fontSize = '11px';
    nickInput.addEventListener('change', async () => {
      const nextNicks = nickInput.value.split(',').map((s) => s.trim()).filter(Boolean);
      const map = { ...(currentSettings.appNicknames || {}), [app.id]: nextNicks };
      await window.pet.updateSettings({ appNicknames: map });
      allApps = await window.pet.getApps();
      renderApps();
    });

    const hideBtn = document.createElement('button');
    hideBtn.textContent = app.hidden ? 'Unhide' : 'Hide';
    hideBtn.addEventListener('click', async () => {
      const hidden = new Set(currentSettings.hiddenApps || []);
      if (app.hidden) hidden.delete(app.id);
      else hidden.add(app.id);
      await window.pet.updateSettings({ hiddenApps: [...hidden] });
      allApps = await window.pet.getApps();
      renderApps();
    });

    actions.appendChild(nickInput);
    actions.appendChild(hideBtn);

    if (app.isPortable) {
      const rmBtn = document.createElement('button');
      rmBtn.textContent = 'Remove';
      rmBtn.addEventListener('click', async () => {
        const nextPortables = (currentSettings.portableApps || []).filter((p) => (p.id || `portable:${p.name.toLowerCase()}`) !== app.id);
        await window.pet.updateSettings({ portableApps: nextPortables });
        allApps = await window.pet.getApps();
        renderApps();
      });
      actions.appendChild(rmBtn);
    }

    row.appendChild(info);
    row.appendChild(actions);
    appListEl.appendChild(row);
  });
}

function render(settings) {
  currentSettings = settings || {};
  mutedEl.checked = Boolean(settings.muted);
  const vol = settings.volume ?? 100;
  volumeEl.value = String(vol);
  volumeValEl.textContent = `${vol}%`;

  const sc = settings.scale ?? 100;
  scaleEl.value = String(sc);
  scaleValEl.textContent = `${sc}%`;

  wakeWordEl.checked = Boolean(settings.wakeWord);
  alwaysOnTopEl.checked = Boolean(settings.alwaysOnTop);

  openRouterModelEl.value = settings.openRouterModel || 'openai/gpt-4o-mini';
  const ar = settings.aiRouting || {};
  routingEnabledEl.checked = ar.enabled !== false;
  routingLocalSimpleEl.checked = ar.localSimpleEnabled !== false;
  routingFallbackEl.checked = ar.openRouterFallback !== false;
  routingResponseLengthEl.value = ['concise', 'balanced', 'detailed'].includes(ar.responseLength) ? ar.responseLength : 'concise';
  logFileEl.textContent = settings.logFile || 'data/logs/miko.log';

  const r = settings.reactions || {};
  rEls.greetings.checked = r.greetings !== false;
  rEls.idleSleep.checked = r.idleSleep !== false;
  rEls.unlockWave.checked = r.unlockWave !== false;
  rEls.reminders.checked = r.reminders !== false;
  rEls.sitOnWindow.checked = r.sitOnWindow !== false;
  rEls.doNotDisturb.checked = r.doNotDisturb !== false;
  rEls.dndMode.value = r.dndMode === 'hide' ? 'hide' : 'quiet';
}

Promise.all([window.pet.getSettings(), window.pet.getApps()]).then(([s, apps]) => {
  render(s);
  allApps = apps || [];
  renderApps();
});

window.pet.onSettingsUpdated(render);

mutedEl.addEventListener('change', () => window.pet.updateSettings({ muted: mutedEl.checked }));
volumeEl.addEventListener('input', () => {
  const v = Number(volumeEl.value);
  volumeValEl.textContent = `${v}%`;
  window.pet.updateSettings({ volume: v });
});
scaleEl.addEventListener('input', () => {
  const s = Number(scaleEl.value);
  scaleValEl.textContent = `${s}%`;
  window.pet.updateSettings({ scale: s });
});
wakeWordEl.addEventListener('change', () => window.pet.updateSettings({ wakeWord: wakeWordEl.checked }));
alwaysOnTopEl.addEventListener('change', () => window.pet.updateSettings({ alwaysOnTop: alwaysOnTopEl.checked }));
openRouterModelEl.addEventListener('change', () => window.pet.updateSettings({ openRouterModel: openRouterModelEl.value.trim() }));
routingEnabledEl.addEventListener('change', () => window.pet.updateSettings({ aiRouting: { enabled: routingEnabledEl.checked } }));
routingLocalSimpleEl.addEventListener('change', () => window.pet.updateSettings({ aiRouting: { localSimpleEnabled: routingLocalSimpleEl.checked } }));
routingFallbackEl.addEventListener('change', () => window.pet.updateSettings({ aiRouting: { openRouterFallback: routingFallbackEl.checked } }));
routingResponseLengthEl.addEventListener('change', () => window.pet.updateSettings({ aiRouting: { responseLength: routingResponseLengthEl.value } }));
openMemoryBtn.addEventListener('click', () => window.pet.openMemory());

refreshAppsBtn.addEventListener('click', async () => {
  refreshAppsBtn.disabled = true;
  refreshAppsBtn.textContent = 'Refreshing...';
  allApps = await window.pet.refreshApps();
  renderApps();
  refreshAppsBtn.disabled = false;
  refreshAppsBtn.textContent = 'Refresh Apps';
});

appSearchEl.addEventListener('input', renderApps);

addAppBtn.addEventListener('click', async () => {
  const name = appNameEl.value.trim();
  const exePath = appPathEl.value.trim();
  const nicks = appNickEl.value.split(',').map((s) => s.trim()).filter(Boolean);
  if (!name || !exePath) return;
  const next = [
    ...(currentSettings.portableApps || []),
    { id: `portable:${Date.now()}`, name, path: exePath, nicknames: nicks }
  ];
  appNameEl.value = '';
  appPathEl.value = '';
  appNickEl.value = '';
  await window.pet.updateSettings({ portableApps: next });
  allApps = await window.pet.getApps();
  renderApps();
});

for (const key of ['greetings', 'idleSleep', 'unlockWave', 'reminders', 'sitOnWindow', 'doNotDisturb']) {
  rEls[key].addEventListener('change', () => {
    window.pet.updateSettings({ reactions: { [key]: rEls[key].checked } });
  });
}

rEls.dndMode.addEventListener('change', () => {
  window.pet.updateSettings({ reactions: { dndMode: rEls.dndMode.value } });
});

document.querySelectorAll('button[data-test]').forEach((btn) => {
  btn.addEventListener('click', () => {
    window.pet.testReaction(btn.getAttribute('data-test'));
  });
});


function setOpenRouterStatus(message, kind = '') {
  openRouterStatusEl.textContent = message;
  openRouterStatusEl.className = `status ${kind}`.trim();
}

async function refreshOpenRouterStatus() {
  try {
    const status = await window.pet.getOpenRouterStatus();
    setOpenRouterStatus(status.configured
      ? `API key saved (${status.maskedKey}).`
      : 'No API key saved. Add your OpenRouter key to enable AI chat.', status.configured ? 'ok' : '');
  } catch {
    setOpenRouterStatus('Could not read OpenRouter configuration.', 'error');
  }
}

toggleOpenRouterKeyBtn.addEventListener('click', () => {
  const reveal = openRouterKeyEl.type === 'password';
  openRouterKeyEl.type = reveal ? 'text' : 'password';
  toggleOpenRouterKeyBtn.textContent = reveal ? 'Hide' : 'Show';
});

saveOpenRouterKeyBtn.addEventListener('click', async () => {
  const key = openRouterKeyEl.value.trim();
  if (!key) {
    setOpenRouterStatus('Paste your OpenRouter API key before saving.', 'error');
    return;
  }
  saveOpenRouterKeyBtn.disabled = true;
  setOpenRouterStatus('Saving API key securely...');
  try {
    const status = await window.pet.saveOpenRouterApiKey(key);
    openRouterKeyEl.value = '';
    setOpenRouterStatus(`API key saved securely (${status.maskedKey}).`, 'ok');
  } catch (err) {
    setOpenRouterStatus(err && err.message ? err.message : 'Could not save API key.', 'error');
  } finally {
    saveOpenRouterKeyBtn.disabled = false;
  }
});

testOpenRouterBtn.addEventListener('click', async () => {
  testOpenRouterBtn.disabled = true;
  setOpenRouterStatus('Testing OpenRouter connection...');
  try {
    const result = await window.pet.testOpenRouterConnection();
    setOpenRouterStatus(result.message, result.ok ? 'ok' : 'error');
  } catch (err) {
    setOpenRouterStatus(err && err.message ? err.message : 'Connection test failed.', 'error');
  } finally {
    testOpenRouterBtn.disabled = false;
  }
});

clearOpenRouterKeyBtn.addEventListener('click', async () => {
  if (!window.confirm('Remove the saved OpenRouter API key from this device?')) return;
  clearOpenRouterKeyBtn.disabled = true;
  try {
    await window.pet.clearOpenRouterApiKey();
    openRouterKeyEl.value = '';
    setOpenRouterStatus('Saved API key removed.', '');
  } catch (err) {
    setOpenRouterStatus(err && err.message ? err.message : 'Could not remove API key.', 'error');
  } finally {
    clearOpenRouterKeyBtn.disabled = false;
  }
});

// --- AI Usage Monitor ---
const usageLastRefreshedEl = document.getElementById('usageLastRefreshed');
const usageConnBadgeEl = document.getElementById('usageConnBadge');
const refreshUsageBtn = document.getElementById('refreshUsageBtn');
const usageBannerEl = document.getElementById('usageBanner');
const usageRangeTabsEl = document.getElementById('usageRangeTabs');
const usageOverviewGridEl = document.getElementById('usageOverviewGrid');
const usageAccountGridEl = document.getElementById('usageAccountGrid');
const chartDailySpendEl = document.getElementById('chartDailySpend');
const chartTokensEl = document.getElementById('chartTokens');
const chartModelSpendEl = document.getElementById('chartModelSpend');
const usageModelsWrapEl = document.getElementById('usageModelsWrap');
const usageActivityWrapEl = document.getElementById('usageActivityWrap');
const usageAlertsEnabledEl = document.getElementById('usageAlertsEnabled');
const usageDailyLimitEl = document.getElementById('usageDailyLimit');
const usageMonthlyLimitEl = document.getElementById('usageMonthlyLimit');
const saveUsageAlertsBtn = document.getElementById('saveUsageAlertsBtn');
const usageAlertsStatusEl = document.getElementById('usageAlertsStatus');

let currentUsageRange = '30d';
let alertsInitialized = false;

function fmtUsd(val, fallback = 'Unavailable') {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  if (val > 0 && val < 0.01) return `$${val.toFixed(5)}`;
  return `$${val.toFixed(4)}`;
}

function fmtInt(val, fallback = 'Unavailable') {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.round(val).toLocaleString('en-US');
}

function makeKpi(label, value) {
  const box = document.createElement('div');
  box.className = 'kpi-box';
  const lbl = document.createElement('div');
  lbl.className = 'kpi-label';
  lbl.textContent = label;
  const val = document.createElement('div');
  val.className = 'kpi-value';
  val.textContent = value;
  box.appendChild(lbl);
  box.appendChild(val);
  return box;
}

function renderConnectionBadge(status, errorMsg) {
  const map = {
    connected: { text: 'Connected', cls: 'ok' },
    auth_error: { text: 'Auth Error', cls: 'error' },
    rate_limited: { text: 'Rate Limited', cls: 'warn' },
    offline: { text: 'Offline', cls: 'error' },
    unconfigured: { text: 'No API Key', cls: '' },
    error: { text: 'Error', cls: 'error' },
    idle: { text: 'Not checked', cls: '' }
  };
  const info = map[status] || map.idle;
  usageConnBadgeEl.textContent = info.text;
  usageConnBadgeEl.className = `badge ${info.cls}`.trim();
  usageBannerEl.textContent = errorMsg || '';
  usageBannerEl.className = errorMsg ? 'status error' : 'status';
}

function renderBarChartSvg(container, items, { getValue, getLabel, formatVal, color = '#5b4b8a' }) {
  container.innerHTML = '';
  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'No data in selected range.';
    container.appendChild(empty);
    return;
  }

  const slice = items.slice(-14);
  const w = 440;
  const h = 110;
  const padL = 6;
  const padR = 6;
  const padT = 14;
  const padB = 20;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxVal = Math.max(...slice.map(getValue), 0);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

  const slotW = plotW / slice.length;
  const barW = Math.max(6, Math.min(28, slotW * 0.65));

  slice.forEach((item, idx) => {
    const v = getValue(item);
    const barH = maxVal > 0 ? Math.max(2, (v / maxVal) * plotH) : 2;
    const x = padL + idx * slotW + (slotW - barW) / 2;
    const y = padT + plotH - barH;

    const rect = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rect.setAttribute('x', x.toFixed(1));
    rect.setAttribute('y', y.toFixed(1));
    rect.setAttribute('width', barW.toFixed(1));
    rect.setAttribute('height', barH.toFixed(1));
    rect.setAttribute('rx', '2');
    rect.setAttribute('fill', color);

    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = `${getLabel(item)}: ${formatVal(v)}`;
    rect.appendChild(title);
    svg.appendChild(rect);

    if (slice.length <= 8 || idx === 0 || idx === slice.length - 1 || idx % 3 === 0) {
      const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txt.setAttribute('x', (x + barW / 2).toFixed(1));
      txt.setAttribute('y', String(h - 5));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('font-size', '9');
      txt.setAttribute('fill', '#5b5370');
      txt.textContent = getLabel(item).slice(-5);
      svg.appendChild(txt);
    }
  });

  container.appendChild(svg);
}

function renderTokenChartSvg(container, items) {
  container.innerHTML = '';
  if (!items || items.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'No token data in selected range.';
    container.appendChild(empty);
    return;
  }

  const slice = items.slice(-14);
  const w = 440;
  const h = 110;
  const padL = 6;
  const padR = 6;
  const padT = 14;
  const padB = 20;
  const plotW = w - padL - padR;
  const plotH = h - padT - padB;
  const maxTok = Math.max(...slice.map((d) => d.inputTokens + d.outputTokens), 0);

  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', `0 0 ${w} ${h}`);

  const slotW = plotW / slice.length;
  const barW = Math.max(6, Math.min(28, slotW * 0.65));

  slice.forEach((item, idx) => {
    const total = item.inputTokens + item.outputTokens;
    const totalH = maxTok > 0 ? Math.max(2, (total / maxTok) * plotH) : 2;
    const outH = total > 0 ? (item.outputTokens / total) * totalH : 0;
    const inH = totalH - outH;
    const x = padL + idx * slotW + (slotW - barW) / 2;

    const rIn = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rIn.setAttribute('x', x.toFixed(1));
    rIn.setAttribute('y', (padT + plotH - inH).toFixed(1));
    rIn.setAttribute('width', barW.toFixed(1));
    rIn.setAttribute('height', Math.max(0, inH).toFixed(1));
    rIn.setAttribute('fill', '#7c6aad');

    const rOut = document.createElementNS('http://www.w3.org/2000/svg', 'rect');
    rOut.setAttribute('x', x.toFixed(1));
    rOut.setAttribute('y', (padT + plotH - totalH).toFixed(1));
    rOut.setAttribute('width', barW.toFixed(1));
    rOut.setAttribute('height', Math.max(0, outH).toFixed(1));
    rOut.setAttribute('fill', '#2b9e78');

    const title = document.createElementNS('http://www.w3.org/2000/svg', 'title');
    title.textContent = `${item.date}: In ${fmtInt(item.inputTokens)} / Out ${fmtInt(item.outputTokens)}`;
    rIn.appendChild(title);
    svg.appendChild(rIn);
    svg.appendChild(rOut);

    if (slice.length <= 8 || idx === 0 || idx === slice.length - 1 || idx % 3 === 0) {
      const txt = document.createElementNS('http://www.w3.org/2000/svg', 'text');
      txt.setAttribute('x', (x + barW / 2).toFixed(1));
      txt.setAttribute('y', String(h - 5));
      txt.setAttribute('text-anchor', 'middle');
      txt.setAttribute('font-size', '9');
      txt.setAttribute('fill', '#5b5370');
      txt.textContent = item.date.slice(-5);
      svg.appendChild(txt);
    }
  });

  container.appendChild(svg);
}

function renderModelCompareChart(container, models) {
  container.innerHTML = '';
  if (!models || models.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'No model usage in selected range.';
    container.appendChild(empty);
    return;
  }

  const top = models.slice(0, 5);
  const maxCost = Math.max(...top.map((m) => (typeof m.cost === 'number' ? m.cost : 0)), 0);
  const maxTok = Math.max(...top.map((m) => m.totalTokens), 0);
  const useCost = maxCost > 0;

  top.forEach((m) => {
    const row = document.createElement('div');
    row.style.margin = '4px 0';
    const hdr = document.createElement('div');
    hdr.style.display = 'flex';
    hdr.style.justifyContent = 'space-between';
    hdr.style.fontSize = '11px';
    const name = document.createElement('span');
    name.textContent = m.model;
    const val = document.createElement('span');
    val.textContent = useCost ? fmtUsd(m.cost, 'N/A') : `${fmtInt(m.totalTokens)} tok`;
    hdr.appendChild(name);
    hdr.appendChild(val);

    const track = document.createElement('div');
    track.style.height = '6px';
    track.style.background = '#ece8f4';
    track.style.borderRadius = '4px';
    track.style.overflow = 'hidden';
    track.style.marginTop = '2px';

    const fill = document.createElement('div');
    const ratio = useCost
      ? ((typeof m.cost === 'number' ? m.cost : 0) / maxCost)
      : (maxTok > 0 ? m.totalTokens / maxTok : 0);
    fill.style.height = '100%';
    fill.style.width = `${Math.max(2, Math.round(ratio * 100))}%`;
    fill.style.background = '#5b4b8a';
    track.appendChild(fill);

    row.appendChild(hdr);
    row.appendChild(track);
    container.appendChild(row);
  });
}

function renderUsageDashboard(data) {
  if (!data) return;

  usageLastRefreshedEl.textContent = data.lastRefreshedAt
    ? `Last refreshed: ${new Date(data.lastRefreshedAt).toLocaleString()}`
    : 'Last refreshed: Never';

  renderConnectionBadge(data.connectionStatus, data.lastErrorMessage);

  // Overview KPIs
  const ov = data.overview || {};
  usageOverviewGridEl.innerHTML = '';
  usageOverviewGridEl.appendChild(makeKpi("Today's spend", fmtUsd(ov.todaySpend)));
  usageOverviewGridEl.appendChild(makeKpi('This month', fmtUsd(ov.monthSpend)));
  usageOverviewGridEl.appendChild(makeKpi('Total tracked', fmtUsd(ov.totalSpend)));
  usageOverviewGridEl.appendChild(makeKpi('OpenRouter reqs', fmtInt(ov.openRouterRequests ?? ov.totalRequests)));
  usageOverviewGridEl.appendChild(makeKpi('Local responses', fmtInt(ov.localRequests ?? 0)));
  usageOverviewGridEl.appendChild(makeKpi('Input tokens', fmtInt(ov.inputTokens)));
  usageOverviewGridEl.appendChild(makeKpi('Output tokens', fmtInt(ov.outputTokens)));
  usageOverviewGridEl.appendChild(makeKpi('Total tokens', fmtInt(ov.totalTokens)));

  if (routingStatsGridEl) {
    routingStatsGridEl.innerHTML = '';
    const lb = ov.localBreakdown || {};
    const estSaved = ov.estimatedCostSavedUsd === 0
      ? '$0.0000 (est.)'
      : (typeof ov.estimatedCostSavedUsd === 'number' ? `${fmtUsd(ov.estimatedCostSavedUsd)} (est.)` : 'Unavailable');
    routingStatsGridEl.appendChild(makeKpi('Local handled', fmtInt(ov.localRequests ?? 0)));
    routingStatsGridEl.appendChild(makeKpi('Memory QA (local)', fmtInt(lb.memoryQa ?? 0)));
    routingStatsGridEl.appendChild(makeKpi('OpenRouter calls', fmtInt(ov.openRouterRequests ?? ov.totalRequests)));
    routingStatsGridEl.appendChild(makeKpi('Est. cost avoided', estSaved));
  }

  // OpenRouter Account / Free-Tier Limits
  const acct = data.account;
  usageAccountGridEl.innerHTML = '';
  if (!acct) {
    usageAccountGridEl.appendChild(makeKpi('Account tier', 'Unavailable'));
    usageAccountGridEl.appendChild(makeKpi('Key limit', 'Not provided by API'));
    usageAccountGridEl.appendChild(makeKpi('Remaining limit', 'Not provided by API'));
    usageAccountGridEl.appendChild(makeKpi('Free-model requests', 'Not provided by API'));
  } else {
    const tierLabel = acct.isFreeTier === true
      ? 'Free Tier'
      : (acct.isFreeTier === false ? 'Paid / Credits' : 'Not provided by API');
    usageAccountGridEl.appendChild(makeKpi('Account tier', tierLabel));
    usageAccountGridEl.appendChild(makeKpi('Key limit', acct.limit !== null ? fmtUsd(acct.limit) : 'Unlimited / Not set'));
    usageAccountGridEl.appendChild(makeKpi('Remaining limit', acct.limitRemaining !== null ? fmtUsd(acct.limitRemaining) : 'Not provided by API'));
    usageAccountGridEl.appendChild(makeKpi('OR daily usage', acct.usageDaily !== null ? fmtUsd(acct.usageDaily) : 'Not provided by API'));
    usageAccountGridEl.appendChild(makeKpi('OR monthly usage', acct.usageMonthly !== null ? fmtUsd(acct.usageMonthly) : 'Not provided by API'));
    usageAccountGridEl.appendChild(makeKpi('OR total usage', acct.usageTotal !== null ? fmtUsd(acct.usageTotal) : 'Not provided by API'));

    let freeReqText = 'Not provided by API';
    if (acct.freeModelDailyRequests) {
      const fr = acct.freeModelDailyRequests;
      if (fr.remaining !== null && fr.limit !== null) {
        freeReqText = `${fr.remaining} / ${fr.limit} left`;
      } else if (fr.used !== null && fr.limit !== null) {
        freeReqText = `${fr.used} / ${fr.limit} used`;
      }
    }
    usageAccountGridEl.appendChild(makeKpi('Free-model requests', freeReqText));

    let rateText = 'Not provided by API';
    if (acct.rateLimit && typeof acct.rateLimit.requests === 'number') {
      rateText = `${acct.rateLimit.requests} / ${acct.rateLimit.interval || 'window'}`;
    }
    usageAccountGridEl.appendChild(makeKpi('Rate limit', rateText));
  }

  // Charts
  renderBarChartSvg(chartDailySpendEl, data.dailySeries || [], {
    getValue: (d) => d.cost || 0,
    getLabel: (d) => d.date,
    formatVal: (v) => fmtUsd(v)
  });
  renderTokenChartSvg(chartTokensEl, data.dailySeries || []);
  renderModelCompareChart(chartModelSpendEl, data.models || []);

  // Model Usage Table
  usageModelsWrapEl.innerHTML = '';
  const models = data.models || [];
  if (models.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'No model requests recorded in this range yet.';
    usageModelsWrapEl.appendChild(empty);
  } else {
    const tbl = document.createElement('table');
    tbl.className = 'usage-table';
    const thead = document.createElement('thead');
    const hRow = document.createElement('tr');
    ['Model', 'Reqs', 'In Tok', 'Out Tok', 'Cost', 'Share'].forEach((col, i) => {
      const th = document.createElement('th');
      th.textContent = col;
      if (i > 0) th.className = 'num';
      hRow.appendChild(th);
    });
    thead.appendChild(hRow);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    models.forEach((m) => {
      const tr = document.createElement('tr');
      const cells = [
        { text: m.model, num: false },
        { text: fmtInt(m.requests), num: true },
        { text: fmtInt(m.inputTokens), num: true },
        { text: fmtInt(m.outputTokens), num: true },
        { text: m.cost !== null ? fmtUsd(m.cost) : 'Unavailable', num: true },
        { text: `${(m.sharePct || 0).toFixed(1)}%`, num: true }
      ];
      cells.forEach((c) => {
        const td = document.createElement('td');
        td.textContent = c.text;
        if (c.num) td.className = 'num';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    usageModelsWrapEl.appendChild(tbl);
  }

  // Recent Activity Table
  usageActivityWrapEl.innerHTML = '';
  const activity = data.recentActivity || [];
  if (activity.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'No recent requests recorded yet.';
    usageActivityWrapEl.appendChild(empty);
  } else {
    const tbl = document.createElement('table');
    tbl.className = 'usage-table';
    const thead = document.createElement('thead');
    const hRow = document.createElement('tr');
    ['Time', 'Model', 'In', 'Out', 'Cost', 'Status'].forEach((col, i) => {
      const th = document.createElement('th');
      th.textContent = col;
      if (i >= 2 && i <= 4) th.className = 'num';
      hRow.appendChild(th);
    });
    thead.appendChild(hRow);
    tbl.appendChild(thead);

    const tbody = document.createElement('tbody');
    activity.forEach((a) => {
      const tr = document.createElement('tr');
      const statusText = a.status === 'success'
        ? 'OK'
        : (a.httpStatus ? `Err ${a.httpStatus}` : 'Error');
      const cells = [
        { text: new Date(a.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }), num: false },
        { text: a.model, num: false },
        { text: a.promptTokens !== null ? fmtInt(a.promptTokens) : 'N/A', num: true },
        { text: a.completionTokens !== null ? fmtInt(a.completionTokens) : 'N/A', num: true },
        { text: a.cost !== null ? fmtUsd(a.cost) : 'N/A', num: true },
        { text: statusText, num: false }
      ];
      cells.forEach((c) => {
        const td = document.createElement('td');
        td.textContent = c.text;
        if (c.num) td.className = 'num';
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tbl.appendChild(tbody);
    usageActivityWrapEl.appendChild(tbl);
  }

  // Alerts config (initialize inputs once so user edits aren't overwritten)
  if (!alertsInitialized && data.alerts) {
    alertsInitialized = true;
    usageAlertsEnabledEl.checked = data.alerts.enabled !== false;
    usageDailyLimitEl.value = data.alerts.dailyLimitUsd !== null ? String(data.alerts.dailyLimitUsd) : '';
    usageMonthlyLimitEl.value = data.alerts.monthlyLimitUsd !== null ? String(data.alerts.monthlyLimitUsd) : '';
  }
}

async function loadUsageDashboard(range = currentUsageRange) {
  try {
    const data = await window.pet.getUsageDashboard(range);
    renderUsageDashboard(data);
  } catch (err) {
    renderConnectionBadge('error', err && err.message ? err.message : 'Could not load usage data.');
  }
}

async function refreshRemoteUsage() {
  refreshUsageBtn.disabled = true;
  refreshUsageBtn.textContent = 'Refreshing...';
  try {
    await window.pet.refreshOpenRouterUsage();
    await loadUsageDashboard(currentUsageRange);
  } catch (err) {
    renderConnectionBadge('error', err && err.message ? err.message : 'Refresh failed.');
  } finally {
    refreshUsageBtn.disabled = false;
    refreshUsageBtn.textContent = 'Refresh Usage';
  }
}

usageRangeTabsEl.querySelectorAll('button[data-range]').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentUsageRange = btn.getAttribute('data-range') || '30d';
    usageRangeTabsEl.querySelectorAll('button[data-range]').forEach((b) => {
      b.classList.toggle('active', b === btn);
    });
    loadUsageDashboard(currentUsageRange);
  });
});

refreshUsageBtn.addEventListener('click', refreshRemoteUsage);

saveUsageAlertsBtn.addEventListener('click', async () => {
  const dailyRaw = usageDailyLimitEl.value.trim();
  const monthlyRaw = usageMonthlyLimitEl.value.trim();
  const dailyLimitUsd = dailyRaw === '' ? null : Number(dailyRaw);
  const monthlyLimitUsd = monthlyRaw === '' ? null : Number(monthlyRaw);

  if ((dailyLimitUsd !== null && (!Number.isFinite(dailyLimitUsd) || dailyLimitUsd < 0)) ||
      (monthlyLimitUsd !== null && (!Number.isFinite(monthlyLimitUsd) || monthlyLimitUsd < 0))) {
    usageAlertsStatusEl.textContent = 'Enter non-negative numbers.';
    usageAlertsStatusEl.className = 'status error';
    return;
  }

  await window.pet.updateSettings({
    usageAlerts: {
      enabled: usageAlertsEnabledEl.checked,
      dailyLimitUsd,
      monthlyLimitUsd
    }
  });
  usageAlertsStatusEl.textContent = 'Saved.';
  usageAlertsStatusEl.className = 'status ok';
  setTimeout(() => {
    usageAlertsStatusEl.textContent = '';
  }, 2500);
});

window.pet.onUsageUpdated(() => {
  loadUsageDashboard(currentUsageRange);
});

// --- System Logs & Diagnostics ---
const diagWarnBadgeEl = document.getElementById('diagWarnBadge');
const diagErrBadgeEl = document.getElementById('diagErrBadge');
const diagLastCriticalTextEl = document.getElementById('diagLastCriticalText');
const refreshLogsBtn = document.getElementById('refreshLogsBtn');
const openLogsFolderBtn = document.getElementById('openLogsFolderBtn');
const exportLogsBtn = document.getElementById('exportLogsBtn');
const clearLogsBtn = document.getElementById('clearLogsBtn');
const diagStatusEl = document.getElementById('diagStatus');
const diagIssuesWrapEl = document.getElementById('diagIssuesWrap');

function renderDiagnostics(diag) {
  if (!diag) return;
  const c = diag.counts || { warn: 0, error: 0, fatal: 0 };
  const errTotal = (c.error || 0) + (c.fatal || 0);
  diagWarnBadgeEl.textContent = `${c.warn || 0} warning${c.warn === 1 ? '' : 's'}`;
  diagWarnBadgeEl.className = `badge ${c.warn > 0 ? 'warn' : ''}`.trim();
  diagErrBadgeEl.textContent = `${errTotal} error${errTotal === 1 ? '' : 's'}`;
  diagErrBadgeEl.className = `badge ${errTotal > 0 ? 'error' : 'ok'}`.trim();

  if (diag.logFile) {
    logFileEl.textContent = diag.logFile;
  }

  if (diag.lastCriticalError) {
    const lc = diag.lastCriticalError;
    diagLastCriticalTextEl.textContent = `[${new Date(lc.timestamp).toLocaleString()}] [${lc.level}] [${lc.module}] ${lc.message}`;
  } else {
    diagLastCriticalTextEl.textContent = 'None recorded';
  }

  diagIssuesWrapEl.innerHTML = '';
  const issues = diag.recentIssues || [];
  if (issues.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-note';
    empty.textContent = 'No warnings or errors recorded.';
    diagIssuesWrapEl.appendChild(empty);
    return;
  }

  const tbl = document.createElement('table');
  tbl.className = 'usage-table';
  const thead = document.createElement('thead');
  const hRow = document.createElement('tr');
  ['Time', 'Level', 'Module', 'Message', 'Details'].forEach((col) => {
    const th = document.createElement('th');
    th.textContent = col;
    hRow.appendChild(th);
  });
  thead.appendChild(hRow);
  tbl.appendChild(thead);

  const tbody = document.createElement('tbody');
  issues.forEach((item) => {
    const tr = document.createElement('tr');

    const timeTd = document.createElement('td');
    timeTd.textContent = new Date(item.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
    tr.appendChild(timeTd);

    const lvlTd = document.createElement('td');
    const lvlBadge = document.createElement('span');
    const lvlLower = String(item.level || 'WARN').toLowerCase();
    lvlBadge.className = `badge ${lvlLower === 'fatal' ? 'fatal' : (lvlLower === 'error' ? 'error' : 'warn')}`;
    lvlBadge.textContent = item.level || 'WARN';
    lvlTd.appendChild(lvlBadge);
    tr.appendChild(lvlTd);

    const modTd = document.createElement('td');
    modTd.textContent = item.module || 'app';
    tr.appendChild(modTd);

    const msgTd = document.createElement('td');
    msgTd.className = 'diag-msg-cell';
    msgTd.title = item.message || '';
    msgTd.textContent = item.message || '';
    tr.appendChild(msgTd);

    const actTd = document.createElement('td');
    const expandBtn = document.createElement('button');
    expandBtn.type = 'button';
    expandBtn.textContent = 'Expand';
    expandBtn.style.fontSize = '11px';
    expandBtn.style.padding = '2px 6px';
    actTd.appendChild(expandBtn);
    tr.appendChild(actTd);

    const detailRow = document.createElement('tr');
    detailRow.hidden = true;
    const detailTd = document.createElement('td');
    detailTd.colSpan = 5;
    detailTd.style.whiteSpace = 'normal';
    const detailBox = document.createElement('pre');
    detailBox.className = 'diag-detail-box';
    const lines = [
      `Timestamp: ${item.timestamp}`,
      `Level: ${item.level}  Module: ${item.module || 'app'}`,
      `Message: ${item.message || ''}`
    ];
    if (item.details !== null && item.details !== undefined) {
      lines.push(`Details:\n${typeof item.details === 'string' ? item.details : JSON.stringify(item.details, null, 2)}`);
    }
    detailBox.textContent = lines.join('\n');
    detailTd.appendChild(detailBox);
    detailRow.appendChild(detailTd);

    expandBtn.addEventListener('click', () => {
      const opening = detailRow.hidden;
      detailRow.hidden = !opening;
      expandBtn.textContent = opening ? 'Hide' : 'Expand';
    });

    tbody.appendChild(tr);
    tbody.appendChild(detailRow);
  });
  tbl.appendChild(tbody);
  diagIssuesWrapEl.appendChild(tbl);
}

async function loadDiagnostics() {
  try {
    const diag = await window.pet.getDiagnostics();
    renderDiagnostics(diag);
  } catch (err) {
    diagStatusEl.textContent = err && err.message ? err.message : 'Could not load diagnostics.';
    diagStatusEl.className = 'status error';
  }
}

refreshLogsBtn.addEventListener('click', loadDiagnostics);

openLogsFolderBtn.addEventListener('click', async () => {
  await window.pet.openLogsFolder();
});

exportLogsBtn.addEventListener('click', async () => {
  exportLogsBtn.disabled = true;
  diagStatusEl.textContent = 'Exporting diagnostic logs...';
  diagStatusEl.className = 'status';
  try {
    const res = await window.pet.exportDiagnosticLogs();
    if (res && !res.canceled) {
      diagStatusEl.textContent = `Exported to ${res.filePath}`;
      diagStatusEl.className = 'status ok';
    } else {
      diagStatusEl.textContent = '';
    }
  } catch (err) {
    diagStatusEl.textContent = err && err.message ? err.message : 'Export failed.';
    diagStatusEl.className = 'status error';
  } finally {
    exportLogsBtn.disabled = false;
  }
});

clearLogsBtn.addEventListener('click', async () => {
  if (!window.confirm('Clear all Lisbon diagnostic log files?')) return;
  clearLogsBtn.disabled = true;
  try {
    const diag = await window.pet.clearLogs();
    renderDiagnostics(diag);
    diagStatusEl.textContent = 'Diagnostic logs cleared.';
    diagStatusEl.className = 'status ok';
  } catch (err) {
    diagStatusEl.textContent = err && err.message ? err.message : 'Could not clear logs.';
    diagStatusEl.className = 'status error';
  } finally {
    clearLogsBtn.disabled = false;
  }
});

refreshOpenRouterStatus();
loadUsageDashboard(currentUsageRange).then(() => refreshRemoteUsage());
loadDiagnostics();

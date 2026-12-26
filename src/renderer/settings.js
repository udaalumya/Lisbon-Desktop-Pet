const mutedEl = document.getElementById('muted');
const volumeEl = document.getElementById('volume');
const volumeValEl = document.getElementById('volumeVal');
const scaleEl = document.getElementById('scale');
const scaleValEl = document.getElementById('scaleVal');
const workModeEl = document.getElementById('workMode');
const wakeWordEl = document.getElementById('wakeWord');
const alwaysOnTopEl = document.getElementById('alwaysOnTop');
const engineEl = document.getElementById('engine');
const modelEl = document.getElementById('model');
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

  workModeEl.checked = Boolean(settings.workMode);
  wakeWordEl.checked = Boolean(settings.wakeWord);
  alwaysOnTopEl.checked = Boolean(settings.alwaysOnTop);
  engineEl.value = settings.engine || 'auto';

  const model = settings.model || 'llama3.2:3b';
  if (![...modelEl.options].some((o) => o.value === model)) {
    const opt = document.createElement('option');
    opt.value = model;
    opt.textContent = model;
    modelEl.appendChild(opt);
  }
  modelEl.value = model;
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
workModeEl.addEventListener('change', () => window.pet.updateSettings({ workMode: workModeEl.checked }));
wakeWordEl.addEventListener('change', () => window.pet.updateSettings({ wakeWord: wakeWordEl.checked }));
alwaysOnTopEl.addEventListener('change', () => window.pet.updateSettings({ alwaysOnTop: alwaysOnTopEl.checked }));
engineEl.addEventListener('change', () => window.pet.updateSettings({ engine: engineEl.value }));
modelEl.addEventListener('change', () => window.pet.updateSettings({ model: modelEl.value }));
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

const listEl = document.getElementById('list');
const statusEl = document.getElementById('status');
const skipBtn = document.getElementById('skipBtn');
const installBtn = document.getElementById('installBtn');
const presetLiteBtn = document.getElementById('presetLite');
const presetFullBtn = document.getElementById('presetFull');

const LITE_IDS = new Set(['llamacpp', 'gguf3b']);
const FULL_IDS = new Set(['llamacpp', 'gguf3b', 'piper', 'whisper', 'vosk']);
const checks = new Map();

function applyPreset(idSet) {
  for (const [id, cb] of checks.entries()) {
    if (!cb.disabled) {
      cb.checked = idSet.has(id);
    }
  }
}

presetLiteBtn.addEventListener('click', () => applyPreset(LITE_IDS));
presetFullBtn.addEventListener('click', () => applyPreset(FULL_IDS));

window.pet.getSetupInfo().then(({ components, status }) => {
  listEl.innerHTML = '';
  for (const c of components) {
    const installed = Boolean(status[c.id]);
    const row = document.createElement('div');
    row.className = 'item';

    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.id = `comp-${c.id}`;
    cb.checked = !installed && LITE_IDS.has(c.id);
    cb.disabled = installed;
    checks.set(c.id, cb);

    const lbl = document.createElement('label');
    lbl.htmlFor = cb.id;
    lbl.innerHTML = `
      <div class="title">${c.name} — ${c.sizeLabel} ${installed ? '(Installed)' : ''}</div>
      <div class="meta">Version: ${c.version} | Licence: ${c.license}</div>
      <div class="meta">${c.note}</div>
    `;

    row.appendChild(cb);
    row.appendChild(lbl);
    listEl.appendChild(row);
  }
});

window.pet.onSetupProgress((msg) => {
  statusEl.textContent = msg;
});

skipBtn.addEventListener('click', () => {
  window.pet.dismissSetup();
});

installBtn.addEventListener('click', async () => {
  const selected = [];
  for (const [id, cb] of checks.entries()) {
    if (cb.checked && !cb.disabled) selected.push(id);
  }
  if (selected.length === 0) {
    window.pet.dismissSetup();
    return;
  }
  installBtn.disabled = true;
  skipBtn.disabled = true;
  try {
    await window.pet.runSetup(selected);
    statusEl.textContent = 'All selected components installed!';
    skipBtn.textContent = 'Close';
    skipBtn.disabled = false;
  } catch (err) {
    statusEl.textContent = `Error: ${err && err.message ? err.message : String(err)}`;
    installBtn.disabled = false;
    skipBtn.disabled = false;
  }
});

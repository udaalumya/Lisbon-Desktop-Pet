const capSearchEl = document.getElementById('capSearch');
const catPillsEl = document.getElementById('catPills');
const capGridEl = document.getElementById('capGrid');
const capEmptyEl = document.getElementById('capEmpty');

const appsCountEl = document.getElementById('appsCount');
const appSearchEl = document.getElementById('appSearch');
const refreshAppsBtn = document.getElementById('refreshAppsBtn');
const appsGridEl = document.getElementById('appsGrid');
const appsEmptyEl = document.getElementById('appsEmpty');
const toastEl = document.getElementById('toast');

let currentCategory = 'All';
let allApps = [];
let runtimeInfo = null;
let toastTimer = null;

function showToast(msg) {
  toastEl.textContent = msg;
  toastEl.hidden = false;
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.hidden = true;
  }, 2400);
}

async function copyPhrase(phrase) {
  try {
    await navigator.clipboard.writeText(phrase);
    showToast(`Copied: "${phrase}"`);
  } catch {
    showToast('Could not copy to clipboard.');
  }
}

async function tryPhrase(phrase) {
  await window.pet.prefillChat(phrase);
  showToast('Ready in Lisbon chat — press Enter to send.');
}

function buildCapabilities(info, apps) {
  const vs = (info && info.voiceSystem) || {};
  const ai = (info && info.aiEngine) || {};
  const sampleApp = (apps && apps.find((a) => !a.hidden)) ? apps.find((a) => !a.hidden).name : 'Notepad';
  const aiStatus = ai.openRouterConfigured ? 'Available' : 'Needs Setup';
  const wakeStatus = vs.wakeWordEnabled && vs.wakeWordReady ? 'Available' : 'Limited';
  const voiceStatus = vs.whisperReady && vs.piperReady ? 'Available' : 'Needs Setup';

  return [
    {
      category: 'PC Control',
      icon: '🖥️',
      title: 'Open an installed or portable app',
      say: `Open ${sampleApp}`,
      whatHappens: `Lisbon finds ${sampleApp} in your installed or portable app list and launches it for you.`,
      howToUse: 'Type or say "Open <app name>" or "Launch <app name>". You can add nicknames in Settings.',
      status: 'Available',
      tryable: true
    },
    {
      category: 'PC Control',
      icon: '❎',
      title: 'Close a running app safely',
      say: `Close ${sampleApp}`,
      whatHappens: 'Lisbon asks for your confirmation ("yes") and sends a normal close request — never force-killing or touching system processes.',
      howToUse: 'Say "Close <app name>", then reply "yes" when Lisbon asks to confirm.',
      status: 'Available',
      tryable: true
    },
    {
      category: 'PC Control',
      icon: '🔊',
      title: 'Set Windows master volume',
      say: 'Set volume to 40%',
      whatHappens: 'Lisbon adjusts your Windows master audio volume to the exact percentage you asked for.',
      howToUse: 'Say "Set volume to 40%", "Volume up", "Volume down", "Mute volume", or "Unmute volume".',
      status: 'Available',
      tryable: true
    },
    {
      category: 'PC Control',
      icon: '☀️',
      title: 'Adjust monitor brightness',
      say: 'Brightness up',
      whatHappens: 'Lisbon adjusts external monitor brightness via hardware DDC/CI (or tells you if your display does not support it).',
      howToUse: 'Try "Brightness up", "Brightness down", or "Set brightness to 70%".',
      status: 'Limited',
      tryable: true
    },
    {
      category: 'Voice',
      icon: '🎙️',
      title: 'Hands-free wake word ("Hey Lisbon")',
      say: 'Hey Lisbon',
      whatHappens: 'Lisbon wakes up, listens for your voice command, transcribes it offline, and replies.',
      howToUse: 'Enable Wake Word in the tray menu or Settings, then say "Hey Lisbon" clearly.',
      status: wakeStatus,
      tryable: false
    },
    {
      category: 'Voice',
      icon: '⌨️',
      title: 'Push-to-talk voice chat',
      say: 'Press Ctrl + Shift + Space',
      whatHappens: 'Starts or stops microphone recording, transcribes your speech offline, and speaks Lisbon\'s reply aloud.',
      howToUse: 'Press Ctrl+Shift+Space anywhere on Windows to talk; press again to send.',
      status: voiceStatus,
      tryable: false
    },
    {
      category: 'Memory',
      icon: '🧠',
      title: 'Save a long-term memory',
      say: 'Remember that I prefer dark mode',
      whatHappens: 'Lisbon stores this fact permanently in her local memory so she can use it in future conversations.',
      howToUse: 'Start with "Remember ...", "Update my preference to ...", or "Forget ..." to remove a memory.',
      status: 'Available',
      tryable: true
    },
    {
      category: 'Memory',
      icon: '🔍',
      title: 'Ask about what Lisbon remembers',
      say: 'Which camera do I use?',
      whatHappens: 'Lisbon searches your saved memories locally and answers immediately without using cloud AI tokens.',
      howToUse: 'Ask directly about your saved gear, projects, preferences, or workflow rules.',
      status: 'Available',
      tryable: true
    },
    {
      category: 'Reminders',
      icon: '⏰',
      title: 'Set a timed reminder',
      say: 'Remind me in 20 minutes to drink water',
      whatHappens: 'Lisbon schedules a persistent reminder and speaks up when the time arrives.',
      howToUse: 'Use "in N seconds/minutes/hours" (e.g. "Remind me to stretch in 1 hour"). View all reminders in Memory → Reminders.',
      status: 'Available',
      tryable: true
    },
    {
      category: 'Reminders',
      icon: '🕒',
      title: 'Check local time & date',
      say: 'What time is it?',
      whatHappens: 'Lisbon reads your PC\'s local system clock and answers instantly without calling cloud AI.',
      howToUse: 'Ask "What time is it?" or "What\'s today\'s date?".',
      status: 'Available',
      tryable: true
    },
    {
      category: 'AI Chat',
      icon: '💻',
      title: 'Coding, debugging & explanations',
      say: 'Explain how async/await works in JavaScript',
      whatHappens: 'Lisbon routes complex coding, research, and reasoning questions to your configured AI provider.',
      howToUse: 'Requires an OpenRouter API key in Settings → AI Configuration.',
      status: aiStatus,
      tryable: true
    },
    {
      category: 'Photography & Creative',
      icon: '📷',
      title: 'Photography & camera settings advice',
      say: 'What camera settings work well for moon photography?',
      whatHappens: 'AI Assistance: Lisbon gives exposure, lens, and composition tips (she cannot directly control camera hardware).',
      howToUse: 'Ask for camera settings, composition ideas, or editing workflows (uses AI Chat when configured).',
      status: aiStatus,
      tryable: true
    },
    {
      category: 'Companion',
      icon: '✨',
      title: 'Desktop companion behaviors',
      say: 'Click & drag Lisbon anywhere on screen',
      whatHappens: 'Lisbon walks, sits on active windows, sleeps when you are idle, waves on unlock, and stays quiet during fullscreen apps.',
      howToUse: 'Toggle any behavior in Settings → Reactions, or right-click Lisbon for Mute, Memory, and Settings.',
      status: 'Available',
      tryable: false
    }
  ];
}

function statusBadgeClass(status) {
  if (status === 'Available') return 'ok';
  if (status === 'Limited') return 'limited';
  return 'setup';
}

function renderCapabilities() {
  const q = (capSearchEl.value || '').trim().toLowerCase();
  const caps = buildCapabilities(runtimeInfo, allApps).filter((c) => {
    if (currentCategory !== 'All' && c.category !== currentCategory) return false;
    if (!q) return true;
    return (
      c.title.toLowerCase().includes(q) ||
      c.say.toLowerCase().includes(q) ||
      c.whatHappens.toLowerCase().includes(q) ||
      c.category.toLowerCase().includes(q)
    );
  });

  capGridEl.innerHTML = '';
  capEmptyEl.hidden = caps.length > 0;

  caps.forEach((c) => {
    const card = document.createElement('div');
    card.className = 'cap-card';

    const top = document.createElement('div');
    top.className = 'cap-top';
    const cat = document.createElement('span');
    cat.className = 'cap-cat';
    cat.textContent = `${c.icon} ${c.category}`;
    const badge = document.createElement('span');
    badge.className = `badge ${statusBadgeClass(c.status)}`;
    badge.textContent = c.status;
    top.appendChild(cat);
    top.appendChild(badge);

    const title = document.createElement('div');
    title.className = 'cap-title';
    title.textContent = c.title;

    const sayBox = document.createElement('div');
    sayBox.className = 'say-bubble';
    const sayLbl = document.createElement('div');
    sayLbl.className = 'say-label';
    sayLbl.textContent = 'What can I say?';
    const sayTxt = document.createElement('div');
    sayTxt.textContent = `"${c.say}"`;
    sayBox.appendChild(sayLbl);
    sayBox.appendChild(sayTxt);

    const desc = document.createElement('div');
    desc.className = 'cap-desc';
    desc.textContent = `What Lisbon does: ${c.whatHappens}`;

    const how = document.createElement('div');
    how.className = 'cap-how';
    how.hidden = true;
    how.textContent = `How to use it: ${c.howToUse}`;

    const actions = document.createElement('div');
    actions.className = 'cap-actions';

    const howBtn = document.createElement('button');
    howBtn.type = 'button';
    howBtn.className = 'btn';
    howBtn.textContent = 'How to use';
    howBtn.addEventListener('click', () => {
      how.hidden = !how.hidden;
      howBtn.textContent = how.hidden ? 'How to use' : 'Hide guide';
    });
    actions.appendChild(howBtn);

    if (c.tryable) {
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'btn';
      copyBtn.textContent = 'Copy';
      copyBtn.addEventListener('click', () => copyPhrase(c.say));

      const tryBtn = document.createElement('button');
      tryBtn.type = 'button';
      tryBtn.className = 'btn primary';
      tryBtn.textContent = 'Try it';
      tryBtn.addEventListener('click', () => tryPhrase(c.say));

      actions.appendChild(copyBtn);
      actions.appendChild(tryBtn);
    }

    card.appendChild(top);
    card.appendChild(title);
    card.appendChild(sayBox);
    card.appendChild(desc);
    card.appendChild(how);
    card.appendChild(actions);
    capGridEl.appendChild(card);
  });
}

function renderApps() {
  const q = (appSearchEl.value || '').trim().toLowerCase();
  const visibleApps = (allApps || []).filter((a) => !a.hidden);
  const filtered = visibleApps.filter((a) => {
    if (!q) return true;
    return (
      a.name.toLowerCase().includes(q) ||
      (a.nicknames || []).some((n) => n.toLowerCase().includes(q))
    );
  });

  appsCountEl.textContent = String(visibleApps.length);
  appsGridEl.innerHTML = '';
  appsEmptyEl.hidden = filtered.length > 0;

  filtered.slice(0, 60).forEach((app) => {
    const card = document.createElement('div');
    card.className = 'app-card';

    const top = document.createElement('div');
    top.className = 'cap-top';
    const name = document.createElement('strong');
    name.textContent = app.name;
    const badge = document.createElement('span');
    badge.className = 'badge ok';
    badge.textContent = app.isPortable ? 'Portable • Ready' : 'Installed • Ready';
    top.appendChild(name);
    top.appendChild(badge);

    if (app.nicknames && app.nicknames.length > 0) {
      const nick = document.createElement('div');
      nick.className = 'meta';
      nick.textContent = `Nicknames: ${app.nicknames.join(', ')}`;
      card.appendChild(top);
      card.appendChild(nick);
    } else {
      card.appendChild(top);
    }

    const phrase = `Open ${app.name}`;
    const say = document.createElement('div');
    say.className = 'say-bubble';
    say.style.fontSize = '12px';
    say.textContent = `"${phrase}"`;

    const actions = document.createElement('div');
    actions.className = 'cap-actions';
    const copyBtn = document.createElement('button');
    copyBtn.type = 'button';
    copyBtn.className = 'btn';
    copyBtn.textContent = 'Copy';
    copyBtn.addEventListener('click', () => copyPhrase(phrase));

    const tryBtn = document.createElement('button');
    tryBtn.type = 'button';
    tryBtn.className = 'btn primary';
    tryBtn.textContent = 'Try it';
    tryBtn.addEventListener('click', () => tryPhrase(phrase));

    actions.appendChild(copyBtn);
    actions.appendChild(tryBtn);

    card.appendChild(say);
    card.appendChild(actions);
    appsGridEl.appendChild(card);
  });
}

catPillsEl.querySelectorAll('button[data-cat]').forEach((btn) => {
  btn.addEventListener('click', () => {
    currentCategory = btn.getAttribute('data-cat') || 'All';
    catPillsEl.querySelectorAll('button[data-cat]').forEach((b) => b.classList.toggle('active', b === btn));
    renderCapabilities();
  });
});

capSearchEl.addEventListener('input', renderCapabilities);
appSearchEl.addEventListener('input', renderApps);

refreshAppsBtn.addEventListener('click', async () => {
  refreshAppsBtn.disabled = true;
  refreshAppsBtn.textContent = 'Refreshing...';
  try {
    allApps = (await window.pet.refreshApps()) || [];
    renderCapabilities();
    renderApps();
    showToast(`Found ${allApps.filter((a) => !a.hidden).length} launchable apps.`);
  } finally {
    refreshAppsBtn.disabled = false;
    refreshAppsBtn.textContent = 'Refresh Apps';
  }
});

Promise.all([window.pet.getDiscoverInfo(), window.pet.getApps()]).then(([info, apps]) => {
  runtimeInfo = info || {};
  allApps = apps || [];
  renderCapabilities();
  renderApps();
});

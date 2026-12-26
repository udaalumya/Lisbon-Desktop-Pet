const electron = require('electron');
const fs = require('fs');
const path = require('path');

if (typeof electron === 'string' || !electron.app) {
  console.error(
    'Electron API is unavailable (ELECTRON_RUN_AS_NODE may be set). Run via start.bat or unset ELECTRON_RUN_AS_NODE.'
  );
  process.exit(1);
}

const { app, BrowserWindow, ipcMain, Menu, globalShortcut, safeStorage, Notification, shell, dialog } = electron;

// Portable root: alongside exe when packaged, or project folder in dev
const APP_ROOT = app.isPackaged ? path.dirname(process.execPath) : __dirname;
const IS_DEV = !app.isPackaged || process.argv.includes('--dev') || process.env.LISBON_DEV === '1';

// Storage requirement: keep all appData, sessionData, and logs inside data\ before ready
const DATA_DIR = path.join(APP_ROOT, 'data');
app.setPath('userData', path.join(DATA_DIR, 'userData'));
app.setPath('sessionData', path.join(DATA_DIR, 'sessionData'));
app.setPath('logs', path.join(app.getPath('userData'), 'logs'));

const logger = require('./src/main/logger');
logger.initLogger(path.join(app.getPath('userData'), 'logs'));
logger.attachProcessErrorHandlers(app);

// Allow only one running copy
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  logger.info('Second instance detected; exiting');
  app.quit();
  process.exit(0);
}

const { createPetWindow, createSettingsWindow, createMemoryWindow, createSetupWindow, createDiscoverWindow, getWindowDimensions } = require('./src/main/window');
const { createBehaviour, ALL_STATES } = require('./src/main/behaviour');
const { createTray, buildDebugSubmenu } = require('./src/main/tray');
const { createMemory } = require('./src/main/memory');
const { createBrain } = require('./src/main/brain');
const { createVoice } = require('./src/main/voice');
const { createReactions, DEFAULT_REACTIONS } = require('./src/main/reactions');
const { createCommandController } = require('./src/main/commands');
const { createAppRegistry } = require('./src/main/apps');
const { createWakeWord } = require('./src/main/wakeword');
const { createInstaller } = require('./src/main/installer');
const { createUsage } = require('./src/main/usage');
const { createDatabase } = require('./src/main/db');

const SETTINGS_PATH = path.join(DATA_DIR, 'settings.json');
const PERSONA_PATH = fs.existsSync(path.join(DATA_DIR, 'persona.txt'))
  ? path.join(DATA_DIR, 'persona.txt')
  : path.join(__dirname, 'persona.txt');
const ICON_PATH = path.join(__dirname, 'assets', 'tray-icon.png');
const PRELOAD_PATH = path.join(__dirname, 'preload.js');
const PET_HTML_PATH = path.join(__dirname, 'src', 'renderer', 'index.html');
const SETTINGS_HTML_PATH = path.join(__dirname, 'src', 'renderer', 'settings.html');
const MEMORY_HTML_PATH = path.join(__dirname, 'src', 'renderer', 'memory.html');
const SETUP_HTML_PATH = path.join(__dirname, 'src', 'renderer', 'setup.html');
const DISCOVER_HTML_PATH = path.join(__dirname, 'src', 'renderer', 'discover.html');

let petWin = null;
let settingsWin = null;
let memoryWin = null;
let setupWin = null;
let discoverWin = null;
let trayCtrl = null;
let behaviour = null;
let memory = null;
let brain = null;
let voice = null;
let reactions = null;
let appRegistry = null;
let commands = null;
let wakeword = null;
let installer = null;
let usage = null;
let db = null;
let hiddenByDnd = false;
let isQuitting = false;

let settings = {
  muted: false,
  volume: 100,
  scale: 100,
  workMode: false,
  wakeWord: true,
  alwaysOnTop: true,
  openRouterModel: 'openai/gpt-4o-mini',
  aiRouting: {
    enabled: true,
    localSimpleEnabled: true,
    responseLength: 'concise',
    openRouterFallback: true
  },
  usageAlerts: {
    enabled: true,
    dailyLimitUsd: 1,
    monthlyLimitUsd: 5
  },
  reactions: { ...DEFAULT_REACTIONS },
  hiddenApps: [],
  appNicknames: {},
  portableApps: [],
  setupDismissed: false
};

const OPENROUTER_KEY_PATH = path.join(DATA_DIR, 'openrouter-api-key.enc');

function readOpenRouterApiKey() {
  try {
    if (!fs.existsSync(OPENROUTER_KEY_PATH)) return '';
    if (!safeStorage.isEncryptionAvailable()) {
      logger.error('OS-backed secure storage is unavailable; OpenRouter key cannot be decrypted.');
      return '';
    }
    return safeStorage.decryptString(fs.readFileSync(OPENROUTER_KEY_PATH));
  } catch (err) {
    logger.error('Could not read encrypted OpenRouter API key', err);
    return '';
  }
}

function getOpenRouterStatus() {
  const key = readOpenRouterApiKey();
  return {
    configured: Boolean(key),
    maskedKey: key ? `••••••••${key.slice(-4)}` : ''
  };
}

function storeOpenRouterApiKey(rawKey) {
  const key = String(rawKey || '').trim();
  if (!key) throw new Error('Enter an OpenRouter API key first.');
  if (!safeStorage.isEncryptionAvailable()) {
    throw new Error('Secure OS storage is unavailable. Lisbon will not save the API key without encryption.');
  }
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const encrypted = safeStorage.encryptString(key);
  const tempPath = `${OPENROUTER_KEY_PATH}.tmp`;
  fs.writeFileSync(tempPath, encrypted, { mode: 0o600 });
  fs.renameSync(tempPath, OPENROUTER_KEY_PATH);
  logger.info('OpenRouter API key saved using OS-backed encryption');
  return getOpenRouterStatus();
}

function clearOpenRouterApiKey() {
  try {
    if (fs.existsSync(OPENROUTER_KEY_PATH)) fs.unlinkSync(OPENROUTER_KEY_PATH);
  } catch (err) {
    logger.error('Could not remove OpenRouter API key', err);
    throw new Error('Could not remove the saved API key.');
  }
  logger.info('OpenRouter API key removed');
  return getOpenRouterStatus();
}

async function testOpenRouterConnection() {
  const key = readOpenRouterApiKey();
  if (!key) return { ok: false, message: 'Save an OpenRouter API key first.' };
  try {
    const res = await fetch('https://openrouter.ai/api/v1/key', {
      method: 'GET',
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(15000)
    });
    if (!res.ok) {
      const messages = {
        401: 'The API key was rejected. Check that it is correct.',
        403: 'The API key does not have permission to access this endpoint.',
        429: 'OpenRouter rate limit reached. Try again shortly.'
      };
      return { ok: false, message: messages[res.status] || `OpenRouter returned HTTP ${res.status}.` };
    }
    return { ok: true, message: 'Connected to OpenRouter successfully.' };
  } catch (err) {
    logger.warn('OpenRouter connection test failed', { error: err.message });
    return { ok: false, message: 'Could not reach OpenRouter. Check your internet connection and try again.' };
  }
}

function applyParsedSettings(parsed) {
  settings = {
    muted: Boolean(parsed.muted),
    volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(100, Math.round(parsed.volume))) : 100,
    scale: typeof parsed.scale === 'number' ? Math.max(50, Math.min(200, Math.round(parsed.scale))) : 100,
    workMode: Boolean(parsed.workMode),
    wakeWord: parsed.wakeWord !== false,
    alwaysOnTop: parsed.alwaysOnTop !== false,
    openRouterModel: typeof parsed.openRouterModel === 'string' && parsed.openRouterModel.trim() ? parsed.openRouterModel.trim() : 'openai/gpt-4o-mini',
    aiRouting: {
      enabled: parsed.aiRouting ? parsed.aiRouting.enabled !== false : true,
      localSimpleEnabled: parsed.aiRouting ? parsed.aiRouting.localSimpleEnabled !== false : true,
      responseLength: parsed.aiRouting && ['concise', 'balanced', 'detailed'].includes(parsed.aiRouting.responseLength)
        ? parsed.aiRouting.responseLength
        : 'concise',
      openRouterFallback: parsed.aiRouting ? parsed.aiRouting.openRouterFallback !== false : true
    },
    usageAlerts: {
      enabled: parsed.usageAlerts ? parsed.usageAlerts.enabled !== false : true,
      dailyLimitUsd: parsed.usageAlerts && typeof parsed.usageAlerts.dailyLimitUsd === 'number' && Number.isFinite(parsed.usageAlerts.dailyLimitUsd) && parsed.usageAlerts.dailyLimitUsd >= 0
        ? parsed.usageAlerts.dailyLimitUsd
        : (parsed.usageAlerts && parsed.usageAlerts.dailyLimitUsd === null ? null : 1),
      monthlyLimitUsd: parsed.usageAlerts && typeof parsed.usageAlerts.monthlyLimitUsd === 'number' && Number.isFinite(parsed.usageAlerts.monthlyLimitUsd) && parsed.usageAlerts.monthlyLimitUsd >= 0
        ? parsed.usageAlerts.monthlyLimitUsd
        : (parsed.usageAlerts && parsed.usageAlerts.monthlyLimitUsd === null ? null : 5)
    },
    reactions: { ...DEFAULT_REACTIONS, ...(parsed.reactions || {}) },
    hiddenApps: Array.isArray(parsed.hiddenApps) ? parsed.hiddenApps : [],
    appNicknames: parsed.appNicknames && typeof parsed.appNicknames === 'object' ? parsed.appNicknames : {},
    portableApps: Array.isArray(parsed.portableApps) ? parsed.portableApps : [],
    setupDismissed: Boolean(parsed.setupDismissed)
  };
}

function loadSettings() {
  if (db) {
    try {
      const rows = db.prepare('SELECT key, value FROM preferences').all();
      if (rows.length > 0) {
        const parsed = {};
        for (const row of rows) {
          try {
            parsed[row.key] = JSON.parse(row.value);
          } catch {}
        }
        applyParsedSettings(parsed);
        return;
      }
    } catch (err) {
      logger.warn('Failed to load settings from SQLite; falling back to JSON', { error: err.message });
    }
  }
  try {
    const raw = fs.readFileSync(SETTINGS_PATH, 'utf8');
    applyParsedSettings(JSON.parse(raw));
  } catch {
    saveSettings();
  }
}

function saveSettings() {
  if (db) {
    try {
      const now = Date.now();
      const upsert = db.prepare(`
        INSERT INTO preferences (key, value, updated_at)
        VALUES (?, ?, ?)
        ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at
      `);
      db.transaction(() => {
        for (const [k, v] of Object.entries(settings)) {
          upsert.run(k, JSON.stringify(v), now);
        }
      });
      return;
    } catch (err) {
      logger.error('Failed to save settings to SQLite', err);
    }
  }
  try {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmpPath = `${SETTINGS_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(settings, null, 2), 'utf8');
    fs.renameSync(tmpPath, SETTINGS_PATH);
  } catch (err) {
    logger.error('Failed to save settings', err);
  }
}

function notifyMemoryUpdated() {
  if (memoryWin && !memoryWin.isDestroyed() && memory) {
    memoryWin.webContents.send('memory-updated', memory.getSnapshot());
  }
}

function showPet() {
  if (!petWin || petWin.isDestroyed()) {
    petWin = createPetWindow({
      preloadPath: PRELOAD_PATH,
      htmlPath: PET_HTML_PATH,
      alwaysOnTop: settings.alwaysOnTop,
      scale: settings.scale,
      logger
    });
  }
  petWin.show();
  if (trayCtrl) trayCtrl.rebuildMenu();
}

function toggleShowPet() {
  if (!petWin || petWin.isDestroyed()) {
    showPet();
    return;
  }
  if (petWin.isVisible()) {
    petWin.hide();
  } else {
    petWin.show();
  }
  if (trayCtrl) trayCtrl.rebuildMenu();
}

function applySettings(patch) {
  if (typeof patch.muted === 'boolean') {
    settings.muted = patch.muted;
    if (settings.muted && voice) voice.cancelSpeech();
  }
  if (typeof patch.volume === 'number' && Number.isFinite(patch.volume)) {
    settings.volume = Math.max(0, Math.min(100, Math.round(patch.volume)));
    if (petWin && !petWin.isDestroyed()) {
      petWin.webContents.send('volume-changed', settings.volume);
    }
  }
  if (typeof patch.scale === 'number' && Number.isFinite(patch.scale)) {
    const dims = getWindowDimensions(patch.scale);
    settings.scale = dims.scale;
    if (petWin && !petWin.isDestroyed()) {
      petWin.setResizable(true);
      petWin.setSize(dims.width, dims.height);
      petWin.setResizable(false);
      petWin.webContents.send('scale-changed', dims);
    }
    if (behaviour) {
      behaviour.setSize(dims.width, dims.height);
    }
  }
  if (typeof patch.workMode === 'boolean') {
    const prev = settings.workMode;
    settings.workMode = patch.workMode;
    if (petWin && !petWin.isDestroyed()) {
      petWin.webContents.send('work-mode-changed', settings.workMode);
    }
    logger.info('Work mode changed', { workMode: settings.workMode });
  }
  if (typeof patch.wakeWord === 'boolean') {
    settings.wakeWord = patch.wakeWord;
    if (wakeword) {
      if (settings.wakeWord) wakeword.start();
      else wakeword.stop();
    }
    if (petWin && !petWin.isDestroyed()) {
      petWin.webContents.send('wake-word-changed', settings.wakeWord);
    }
    logger.info('Wake word changed', { wakeWord: settings.wakeWord });
  }
  if (Array.isArray(patch.hiddenApps)) {
    settings.hiddenApps = patch.hiddenApps.map(String);
  }
  if (patch.appNicknames && typeof patch.appNicknames === 'object') {
    settings.appNicknames = patch.appNicknames;
  }
  if (Array.isArray(patch.portableApps)) {
    settings.portableApps = patch.portableApps.filter((a) => a && a.name && a.path);
  }
  if (typeof patch.alwaysOnTop === 'boolean') {
    settings.alwaysOnTop = patch.alwaysOnTop;
    if (petWin && !petWin.isDestroyed()) {
      petWin.setAlwaysOnTop(settings.alwaysOnTop, 'screen-saver');
    }
  }
  if (typeof patch.openRouterModel === 'string' && /^[a-z0-9._-]+\/[a-z0-9._:-]+$/i.test(patch.openRouterModel.trim())) {
    settings.openRouterModel = patch.openRouterModel.trim();
  }
  if (patch.aiRouting && typeof patch.aiRouting === 'object') {
    const nextRouting = { ...settings.aiRouting };
    if (typeof patch.aiRouting.enabled === 'boolean') nextRouting.enabled = patch.aiRouting.enabled;
    if (typeof patch.aiRouting.localSimpleEnabled === 'boolean') nextRouting.localSimpleEnabled = patch.aiRouting.localSimpleEnabled;
    if (typeof patch.aiRouting.openRouterFallback === 'boolean') nextRouting.openRouterFallback = patch.aiRouting.openRouterFallback;
    if (['concise', 'balanced', 'detailed'].includes(patch.aiRouting.responseLength)) {
      nextRouting.responseLength = patch.aiRouting.responseLength;
    }
    settings.aiRouting = nextRouting;
  }
  if (patch.usageAlerts && typeof patch.usageAlerts === 'object') {
    const nextAlerts = { ...settings.usageAlerts };
    if (typeof patch.usageAlerts.enabled === 'boolean') {
      nextAlerts.enabled = patch.usageAlerts.enabled;
    }
    if (patch.usageAlerts.dailyLimitUsd === null) {
      nextAlerts.dailyLimitUsd = null;
    } else if (typeof patch.usageAlerts.dailyLimitUsd === 'number' && Number.isFinite(patch.usageAlerts.dailyLimitUsd) && patch.usageAlerts.dailyLimitUsd >= 0) {
      nextAlerts.dailyLimitUsd = patch.usageAlerts.dailyLimitUsd;
    }
    if (patch.usageAlerts.monthlyLimitUsd === null) {
      nextAlerts.monthlyLimitUsd = null;
    } else if (typeof patch.usageAlerts.monthlyLimitUsd === 'number' && Number.isFinite(patch.usageAlerts.monthlyLimitUsd) && patch.usageAlerts.monthlyLimitUsd >= 0) {
      nextAlerts.monthlyLimitUsd = patch.usageAlerts.monthlyLimitUsd;
    }
    settings.usageAlerts = nextAlerts;
  }
  if (patch.reactions && typeof patch.reactions === 'object') {
    settings.reactions = { ...settings.reactions, ...patch.reactions };
  }
  saveSettings();
  if (trayCtrl) trayCtrl.rebuildMenu();
  if (petWin && !petWin.isDestroyed()) {
    petWin.webContents.send('mute-changed', settings.muted);
  }
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.webContents.send('settings-updated', {
      ...settings,
      logFile: logger.getLogFilePath()
    });
  }
}

function openSettings() {
  if (settingsWin && !settingsWin.isDestroyed()) {
    settingsWin.focus();
    return;
  }
  settingsWin = createSettingsWindow({
    preloadPath: PRELOAD_PATH,
    htmlPath: SETTINGS_HTML_PATH,
    iconPath: ICON_PATH,
    logger
  });
  settingsWin.on('closed', () => {
    settingsWin = null;
  });
}

function openMemory() {
  if (memoryWin && !memoryWin.isDestroyed()) {
    memoryWin.focus();
    return;
  }
  memoryWin = createMemoryWindow({
    preloadPath: PRELOAD_PATH,
    htmlPath: MEMORY_HTML_PATH,
    iconPath: ICON_PATH,
    logger
  });
  memoryWin.on('closed', () => {
    memoryWin = null;
  });
}

function openSetup() {
  if (setupWin && !setupWin.isDestroyed()) {
    setupWin.focus();
    return;
  }
  setupWin = createSetupWindow({
    preloadPath: PRELOAD_PATH,
    htmlPath: SETUP_HTML_PATH,
    iconPath: ICON_PATH,
    logger
  });
  setupWin.on('closed', () => {
    setupWin = null;
  });
}

function openDiscover() {
  if (discoverWin && !discoverWin.isDestroyed()) {
    discoverWin.focus();
    return;
  }
  discoverWin = createDiscoverWindow({
    preloadPath: PRELOAD_PATH,
    htmlPath: DISCOVER_HTML_PATH,
    iconPath: ICON_PATH,
    logger
  });
  discoverWin.on('closed', () => {
    discoverWin = null;
  });
}

function quitApp() {
  isQuitting = true;
  logger.info('Quitting application');
  globalShortcut.unregisterAll();
  if (wakeword) wakeword.stop();
  if (reactions) reactions.stop();
  if (behaviour) behaviour.stop();
  if (voice) voice.stopAll();
  if (trayCtrl) trayCtrl.destroy();
  if (db) db.close();
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.destroy();
  }
  app.quit();
}

app.on('second-instance', () => {
  logger.info('Second instance blocked; showing existing pet window');
  showPet();
});

app.whenReady().then(() => {
  logger.info('App ready', { version: app.getVersion(), electron: process.versions.electron });
  const dbLogger = logger.forModule('db', 'db');
  const aiLogger = logger.forModule('ai', 'ai');
  const voiceLogger = logger.forModule('voice', 'voice');
  const dbPath = path.join(app.getPath('userData'), 'lisbon.db');
  db = createDatabase({ dbPath, logger: dbLogger });
  const migrationResults = db.migrateFromJson(DATA_DIR);
  dbLogger.info('SQLite database ready', { dbPath, migrationResults });
  loadSettings();

  memory = createMemory({ dataDir: DATA_DIR, db, logger: logger.forModule('memory', 'db') });
  installer = createInstaller({ appRoot: APP_ROOT, dataDir: DATA_DIR, logger });
  voice = createVoice({ rootDir: APP_ROOT, logger: voiceLogger });
  usage = createUsage({
    dataDir: DATA_DIR,
    db,
    getApiKey: readOpenRouterApiKey,
    getSettings: () => settings,
    onAlert: (message) => {
      aiLogger.info('Spending threshold notification triggered', { message });
      if (petWin && !petWin.isDestroyed()) {
        if (behaviour) behaviour.setTalking(3500);
        petWin.webContents.send('pet-speak', message);
      }
      try {
        if (Notification.isSupported()) {
          new Notification({ title: 'Lisbon AI Usage Alert', body: message, icon: ICON_PATH }).show();
        }
      } catch (err) {
        logger.warn('Desktop notification failed', { error: err.message });
      }
    },
    onUpdated: () => {
      if (settingsWin && !settingsWin.isDestroyed() && usage) {
        settingsWin.webContents.send('usage-updated', usage.getDashboard('30d'));
      }
    },
    logger: aiLogger
  });

  const initialDims = getWindowDimensions(settings.scale);
  petWin = createPetWindow({
    preloadPath: PRELOAD_PATH,
    htmlPath: PET_HTML_PATH,
    alwaysOnTop: settings.alwaysOnTop,
    scale: settings.scale,
    logger
  });

  behaviour = createBehaviour({
    getWindow: () => petWin,
    initialWidth: initialDims.width,
    initialHeight: initialDims.height,
    logger
  });

  reactions = createReactions({
    dataDir: DATA_DIR,
    db,
    getSettings: () => settings,
    behaviour,
    onSpeak: (text) => {
      if (petWin && !petWin.isDestroyed()) {
        behaviour.setTalking(2500);
        petWin.webContents.send('pet-speak', text);
      }
    },
    onDndChange: (active, mode) => {
      logger.info('Do Not Disturb changed', { active, mode });
      if (active) {
        if (voice) voice.cancelSpeech();
        if (mode === 'hide' && petWin && !petWin.isDestroyed() && petWin.isVisible()) {
          hiddenByDnd = true;
          petWin.hide();
          if (trayCtrl) trayCtrl.rebuildMenu();
        }
      } else if (hiddenByDnd && petWin && !petWin.isDestroyed()) {
        hiddenByDnd = false;
        petWin.show();
        if (trayCtrl) trayCtrl.rebuildMenu();
      }
    },
    logger: logger.forModule('reactions', 'db')
  });

  appRegistry = createAppRegistry({
    dataDir: DATA_DIR,
    getSettings: () => settings,
    logger
  });
  appRegistry.refresh();

  commands = createCommandController({
    rootDir: APP_ROOT,
    appRegistry,
    logger
  });

  wakeword = createWakeWord({
    rootDir: APP_ROOT,
    onWake: () => {
      if (petWin && !petWin.isDestroyed()) {
        if (!petWin.isVisible()) showPet();
        petWin.webContents.send('wake-listen');
      }
    },
    logger: logger.forModule('wakeword', 'voice')
  });

  brain = createBrain({
    personaPath: PERSONA_PATH,
    memory,
    getSettings: () => settings,
    getApiKey: readOpenRouterApiKey,
    tryHandleReminder: (text) => reactions.tryHandleReminder(text),
    tryHandleCommand: (text) => commands.tryExecute(text),
    recordUsage: (entry) => usage && usage.recordRequest(entry),
    onReaction: (state, durationMs) => behaviour && behaviour.setReaction(state, durationMs),
    logger: aiLogger
  });

  const shortcutOk = globalShortcut.register('CommandOrControl+Shift+Space', () => {
    if (!petWin || petWin.isDestroyed()) return;
    if (!petWin.isVisible()) showPet();
    petWin.webContents.send('mic-toggle');
  });
  logger.info('Global mic shortcut registered', { shortcut: 'Ctrl+Shift+Space', ok: shortcutOk });

  petWin.webContents.once('did-finish-load', () => {
    petWin.webContents.send('mute-changed', settings.muted);
    petWin.webContents.send('volume-changed', settings.volume);
    petWin.webContents.send('work-mode-changed', settings.workMode);
    petWin.webContents.send('wake-word-changed', settings.wakeWord);
    petWin.webContents.send('scale-changed', getWindowDimensions(settings.scale));
    behaviour.start();
    reactions.start();
    if (settings.wakeWord) wakeword.start();
    if (installer.needsFirstRun() && !settings.setupDismissed) {
      openSetup();
    }
    logger.info('Pet window loaded and behaviour started');
  });

  petWin.on('closed', () => {
    petWin = null;
    if (!isQuitting && behaviour) {
      behaviour.stop();
    }
  });

  function selectDebugState(nextState) {
    if (behaviour) {
      behaviour.setDebugState(nextState);
    }
    logger.info('Debug state changed', { state: nextState || 'auto' });
    if (trayCtrl) trayCtrl.rebuildMenu();
  }

  trayCtrl = createTray({
    iconPath: ICON_PATH,
    getState: () => ({
      visible: Boolean(petWin && !petWin.isDestroyed() && petWin.isVisible()),
      muted: settings.muted,
      workMode: settings.workMode,
      wakeWord: settings.wakeWord,
      states: ALL_STATES,
      debugState: behaviour ? behaviour.getDebugState() : null,
      showDebugMenu: IS_DEV
    }),
    onToggleShow: toggleShowPet,
    onToggleMute: () => applySettings({ muted: !settings.muted }),
    onToggleWorkMode: () => applySettings({ workMode: !settings.workMode }),
    onToggleWakeWord: () => applySettings({ wakeWord: !settings.wakeWord }),
    onSelectDebugState: selectDebugState,
    onRefreshApps: () => appRegistry && appRegistry.refresh(),
    onOpenSetup: openSetup,
    onOpenMemory: openMemory,
    onOpenSettings: openSettings,
    onQuit: quitApp
  });

  ipcMain.on('drag', (_event, on) => {
    if (behaviour) behaviour.setDrag(on);
  });

  ipcMain.on('through', (event, on) => {
    const senderWin = BrowserWindow.fromWebContents(event.sender);
    if (senderWin && !senderWin.isDestroyed()) {
      senderWin.setIgnoreMouseEvents(Boolean(on), on ? { forward: true } : undefined);
    }
  });

  ipcMain.on('chatting', (_event, on) => {
    if (behaviour) behaviour.setChatting(on);
  });

  ipcMain.on('menu', () => {
    if (!petWin || petWin.isDestroyed()) return;
    const template = [];
    if (IS_DEV) {
      template.push(
        {
          label: 'Debug State',
          submenu: buildDebugSubmenu({
            states: ALL_STATES,
            currentDebugState: behaviour ? behaviour.getDebugState() : null,
            onSelectDebugState: selectDebugState
          })
        },
        { type: 'separator' }
      );
    }
    template.push(
      { label: settings.muted ? 'Unmute' : 'Mute', click: () => applySettings({ muted: !settings.muted }) },
      { label: 'Memory', click: openMemory },
      { label: 'Settings', click: openSettings },
      { label: 'Discover Lisbon', click: openDiscover },
      { label: 'Hide', click: toggleShowPet },
      { type: 'separator' },
      { label: 'Quit', click: quitApp }
    );
    Menu.buildFromTemplate(template).popup({ window: petWin });
  });

  ipcMain.on('wake-pcm', (_event, pcmBytes) => {
    if (wakeword) wakeword.pushAudio(pcmBytes);
  });

  ipcMain.on('speaking-state', (_event, on) => {
    if (wakeword) wakeword.setSpeaking(on);
  });

  ipcMain.on('listening-state', (_event, on) => {
    if (behaviour) behaviour.setListening(on);
  });

  ipcMain.on('renderer-error', (_event, payload) => {
    logger.error('Renderer error reported via IPC', payload);
  });

  function handleIpc(channel, fn) {
    ipcMain.handle(channel, async (event, ...args) => {
      try {
        return await fn(event, ...args);
      } catch (err) {
        logger.error('IPC handler failed', { channel, error: err && err.message ? err.message : String(err), stack: err && err.stack ? err.stack : undefined }, { module: 'ipc', category: 'app' });
        throw err;
      }
    });
  }

  handleIpc('say', async (_event, text) => {
    if (behaviour) behaviour.setThinking(true);
    try {
      const reply = await brain.reply(text);
      if (behaviour) {
        behaviour.setThinking(false);
        behaviour.setTalking(2500);
      }
      notifyMemoryUpdated();
      return reply;
    } catch (err) {
      if (behaviour) behaviour.setThinking(false);
      logger.error('Chat reply error', err);
      return 'Something went wrong while thinking.';
    }
  });

  ipcMain.handle('synthesize', async (_event, text) => {
    if (settings.muted || !voice) return null;
    const buf = await voice.synthesize(text);
    return buf ? new Uint8Array(buf) : null;
  });

  ipcMain.handle('voice-chat', async (_event, wavBytes) => {
    const t0 = Date.now();
    if (behaviour) behaviour.setThinking(true);
    try {
      const transcript = await voice.transcribeWav(wavBytes);
      const sttMs = Date.now() - t0;
      if (!transcript) {
        if (behaviour) {
          behaviour.setListening(false);
          behaviour.setThinking(false);
          behaviour.setReaction('confused', 3600);
        }
        return { transcript: '', reply: 'I could not hear any speech.', sttMs, totalMs: Date.now() - t0 };
      }
      const reply = await brain.reply(transcript);
      const totalMs = Date.now() - t0;
      logger.info('Voice chat completed', { sttMs, totalMs, transcript });
      if (behaviour) {
        behaviour.setListening(false);
        behaviour.setThinking(false);
        behaviour.setTalking(2500);
      }
      notifyMemoryUpdated();
      return { transcript, reply, sttMs, totalMs };
    } catch (err) {
      if (behaviour) {
        behaviour.setListening(false);
        behaviour.setThinking(false);
        behaviour.setReaction('confused', 3600);
      }
      logger.error('Voice chat error', err);
      return { transcript: '', reply: 'Voice transcription failed. Check the log file.', sttMs: 0, totalMs: Date.now() - t0 };
    }
  });

  ipcMain.handle('get-settings', async () => ({
    ...settings,
    openRouterConfigured: getOpenRouterStatus().configured,
    logFile: logger.getLogFilePath()
  }));

  ipcMain.handle('update-settings', async (_event, patch) => {
    applySettings(patch || {});
    return { ...settings, logFile: logger.getLogFilePath() };
  });

  ipcMain.handle('get-openrouter-status', async () => getOpenRouterStatus());

  ipcMain.handle('save-openrouter-key', async (_event, key) => storeOpenRouterApiKey(key));

  ipcMain.handle('clear-openrouter-key', async () => clearOpenRouterApiKey());

  ipcMain.handle('test-openrouter-connection', async () => testOpenRouterConnection());

  handleIpc('get-usage-dashboard', async (_event, range) => {
    const cleanRange = typeof range === 'string' && usage.VALID_RANGES.has(range) ? range : '30d';
    return usage.getDashboard(cleanRange);
  });

  handleIpc('refresh-openrouter-usage', async () => usage.refreshAccountUsage());

  handleIpc('get-diagnostics', async () => logger.getDiagnostics());

  handleIpc('clear-logs', async () => logger.clearLogs());

  handleIpc('open-logs-folder', async () => {
    const dir = logger.getLogsDir();
    if (dir) await shell.openPath(dir);
    return Boolean(dir);
  });

  handleIpc('export-diagnostic-logs', async () => {
    const parentWin = settingsWin && !settingsWin.isDestroyed() ? settingsWin : petWin;
    const defaultName = `lisbon-diagnostics-${new Date().toISOString().slice(0, 10)}.log`;
    const res = await dialog.showSaveDialog(parentWin || undefined, {
      title: 'Export Lisbon Diagnostic Logs',
      defaultPath: defaultName,
      filters: [{ name: 'Log Files', extensions: ['log', 'txt'] }]
    });
    if (res.canceled || !res.filePath) return { canceled: true };
    logger.exportLogs(res.filePath, {
      version: app.getVersion(),
      electron: process.versions.electron,
      platform: process.platform
    });
    return { canceled: false, filePath: res.filePath };
  });

  handleIpc('prefill-chat', async (_event, phrase) => {
    const clean = String(phrase || '').trim().slice(0, 300);
    if (!clean) return false;
    showPet();
    if (petWin && !petWin.isDestroyed()) {
      petWin.focus();
      petWin.webContents.send('prefill-chat', clean);
      return true;
    }
    return false;
  });

  handleIpc('get-discover-info', async () => {
    const orStatus = getOpenRouterStatus();
    const dash = usage ? usage.getDashboard('all') : null;
    const ov = (dash && dash.overview) || {};
    const lb = ov.localBreakdown || {};
    const diag = logger.getDiagnostics();
    const setupStatus = installer ? installer.getStatus() : {};

    let dbMeta = { available: false, journalMode: null, tables: [] };
    if (db) {
      try {
        const jm = db.prepare('PRAGMA journal_mode').get();
        const tbls = db.prepare('PRAGMA table_list').all().filter((r) => !r.name.startsWith('sqlite_'));
        const tables = tbls.map((t) => ({
          name: t.name,
          rowCount: db.prepare(`SELECT COUNT(*) AS c FROM "${t.name.replace(/"/g, '""')}"`).get().c
        }));
        dbMeta = {
          available: true,
          schemaVersion: db.schemaVersion,
          journalMode: jm ? jm.journal_mode : null,
          tables
        };
      } catch (err) {
        dbMeta = { available: false, error: err.message, tables: [] };
      }
    }

    const piperExeOk = fs.existsSync(path.join(APP_ROOT, 'tools', 'piper', 'piper.exe'));
    const piperModelOk = fs.existsSync(path.join(APP_ROOT, 'assets', 'voices', 'en_US-ljspeech-medium.onnx'));
    const whisperModelOk = fs.existsSync(path.join(APP_ROOT, 'models', 'whisper', 'ggml-base.en.bin'));
    const voskModelOk = fs.existsSync(path.join(APP_ROOT, 'models', 'vosk', 'vosk-model-small-en-us-0.15'));

    const orConn = dash && dash.connectionStatus === 'connected'
      ? 'CONNECTED'
      : (orStatus.configured ? 'CONFIGURED' : 'AVAILABLE');

    return {
      overview: {
        lisbonVersion: app.getVersion(),
        electronVersion: process.versions.electron,
        nodeVersion: process.versions.node,
        chromeVersion: process.versions.chrome,
        platform: `${process.platform} (${process.arch})`,
        aiProvider: 'OpenRouter',
        activeModel: settings.openRouterModel,
        databaseEngine: 'SQLite (node:sqlite DatabaseSync)',
        voiceEngine: 'Piper TTS + whisper.cpp + Vosk',
        diagnosticsCounts: diag.counts
      },
      aiEngine: {
        openRouterConfigured: orStatus.configured,
        connectionStatus: dash ? dash.connectionStatus : 'idle',
        model: settings.openRouterModel,
        routing: settings.aiRouting,
        stats: {
          totalOpenRouter: ov.openRouterRequests ?? ov.totalRequests ?? 0,
          totalLocal: ov.localRequests ?? 0,
          localSimple: lb.simple ?? 0,
          localMemoryQa: lb.memoryQa ?? 0,
          localCommands: lb.commands ?? 0,
          totalTokens: ov.totalTokens ?? 0
        }
      },
      database: dbMeta,
      voiceSystem: {
        muted: settings.muted,
        volume: settings.volume,
        wakeWordEnabled: settings.wakeWord,
        wakeWordReady: wakeword ? wakeword.isReady() : false,
        wakeWordPid: wakeword ? wakeword.getPid() : null,
        piperReady: piperExeOk && piperModelOk,
        whisperReady: Boolean(setupStatus.whisper) || whisperModelOk,
        voskReady: Boolean(setupStatus.vosk) || voskModelOk
      },
      desktopControl: {
        installedAppsCount: appRegistry ? appRegistry.getAllEntries().length : 0,
        remindersCount: reactions ? reactions.listReminders().length : 0,
        reactions: settings.reactions
      },
      integrations: [
        {
          id: 'openrouter',
          name: 'OpenRouter API',
          provider: 'openrouter.ai',
          purpose: 'Cloud LLM inference & key usage telemetry',
          usedFor: 'Complex reasoning, coding, research, and general fallback queries',
          authMethod: 'Encrypted API key via Electron safeStorage (Bearer token)',
          status: orConn,
          configReq: 'API key in Settings → AI Configuration',
          source: 'src/main/brain.js, src/main/usage.js'
        },
        {
          id: 'sqlite',
          name: 'Local SQLite Database',
          provider: 'Built-in node:sqlite (DatabaseSync)',
          purpose: 'Primary persistent local storage (lisbon.db)',
          usedFor: 'Memories, conversations, messages, AI usage, reminders, preferences',
          authMethod: 'Local OS file permissions (userData/lisbon.db)',
          status: dbMeta.available ? 'CONNECTED' : 'DISCONNECTED',
          configReq: 'Automatic (WAL mode + schema migrations)',
          source: 'src/main/db.js'
        },
        {
          id: 'piper',
          name: 'Piper TTS',
          provider: 'Rhasspy Piper (Local Binary)',
          purpose: 'Offline neural text-to-speech synthesis',
          usedFor: 'Speaking Lisbon chat replies and notifications',
          authMethod: 'None (local executable)',
          status: (piperExeOk && piperModelOk) ? 'CONNECTED' : 'AVAILABLE',
          configReq: 'tools/piper/piper.exe + en_US-ljspeech-medium.onnx',
          source: 'src/main/voice.js'
        },
        {
          id: 'whisper',
          name: 'whisper.cpp STT',
          provider: 'ggerganov/whisper.cpp (Local CPU)',
          purpose: 'Offline speech-to-text transcription',
          usedFor: 'Transcribing Ctrl+Shift+Space and wake-word voice input',
          authMethod: 'None (local executable)',
          status: (setupStatus.whisper || whisperModelOk) ? 'CONNECTED' : 'AVAILABLE',
          configReq: 'tools/whisper/whisper-cli.exe + ggml-base.en.bin',
          source: 'src/main/voice.js'
        },
        {
          id: 'vosk',
          name: 'Vosk Wake Word',
          provider: 'Alpha Cephei Vosk (Python Worker)',
          purpose: 'Offline "Hey Lisbon" wake-word detection',
          usedFor: 'Hands-free voice activation on CPU',
          authMethod: 'None (local Python worker)',
          status: (wakeword && wakeword.isReady()) ? 'CONNECTED' : ((setupStatus.vosk || voskModelOk) ? 'CONFIGURED' : 'AVAILABLE'),
          configReq: 'tools/python + models/vosk/vosk-model-small-en-us-0.15',
          source: 'src/main/wakeword.js, src/main/vosk_worker.py'
        },
        {
          id: 'powershell',
          name: 'Windows PowerShell & COM/Win32',
          provider: 'Windows OS',
          purpose: 'Safe system automation & window inspection',
          usedFor: 'Master volume/mute, DDC/CI brightness, Start Menu apps, active window bounds',
          authMethod: 'Current Windows user session (allowlisted actions only)',
          status: 'CONNECTED',
          configReq: 'Built-in Windows PowerShell 5.1',
          source: 'src/main/sys-control.ps1, src/main/commands.js, src/main/win-bounds.js'
        },
        {
          id: 'ollama',
          name: 'Ollama (Legacy Manager)',
          provider: 'Local HTTP (127.0.0.1:11435)',
          purpose: 'Legacy local LLM process manager',
          usedFor: 'Not wired into active brain.js or main.js runtime',
          authMethod: 'None',
          status: 'NOT IMPLEMENTED',
          configReq: 'Unused legacy module',
          source: 'src/main/ollama.js'
        }
      ],
      security: {
        contextIsolation: true,
        nodeIntegration: false,
        safeStorageAvailable: safeStorage.isEncryptionAvailable(),
        apiKeyEncrypted: orStatus.configured,
        logRedaction: true,
        ipcValidation: true,
        dbWalMode: dbMeta.journalMode === 'wal'
      }
    };
  });

  ipcMain.handle('get-memory', async () => memory.getSnapshot());

  ipcMain.handle('delete-fact', async (_event, index) => {
    memory.deleteFactByIndex(index);
    const snap = memory.getSnapshot();
    notifyMemoryUpdated();
    return snap;
  });

  ipcMain.handle('clear-history', async () => {
    memory.clearHistory();
    const snap = memory.getSnapshot();
    notifyMemoryUpdated();
    return snap;
  });

  handleIpc('open-memory', async () => {
    openMemory();
  });

  handleIpc('list-memories', async (_event, filter) => {
    const f = filter && typeof filter === 'object' ? filter : {};
    return memory.listMemories({
      search: typeof f.search === 'string' ? f.search : '',
      category: typeof f.category === 'string' ? f.category : ''
    });
  });

  handleIpc('create-memory-item', async (_event, payload) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    const id = memory.createMemoryItem({
      content: p.content,
      category: p.category,
      importance: p.importance,
      sourceConversationId: p.sourceConversationId
    });
    notifyMemoryUpdated();
    return { id };
  });

  handleIpc('update-memory-item', async (_event, payload) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    const ok = memory.updateMemoryItem({
      id: p.id,
      content: p.content,
      category: p.category,
      importance: p.importance
    });
    notifyMemoryUpdated();
    return { ok };
  });

  handleIpc('delete-memory-by-id', async (_event, id) => {
    const ok = memory.deleteMemoryById(id);
    notifyMemoryUpdated();
    return { ok };
  });

  handleIpc('list-conversations', async (_event, filter) => {
    const f = filter && typeof filter === 'object' ? filter : {};
    return memory.listConversations({
      search: typeof f.search === 'string' ? f.search : ''
    });
  });

  handleIpc('get-conversation-messages', async (_event, id) => memory.getConversationMessages(id));

  handleIpc('delete-conversation', async (_event, id) => {
    const ok = memory.deleteConversation(id);
    notifyMemoryUpdated();
    return { ok };
  });

  handleIpc('list-reminders', async () => (reactions ? reactions.listReminders() : []));

  handleIpc('create-reminder', async (_event, payload) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    return { id: reactions ? reactions.createReminder(p) : null };
  });

  handleIpc('update-reminder', async (_event, payload) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    return { ok: reactions ? reactions.updateReminder(p) : false };
  });

  handleIpc('delete-reminder', async (_event, id) => {
    return { ok: reactions ? reactions.deleteReminder(id) : false };
  });

  ipcMain.handle('test-reaction', async (_event, name) => {
    return reactions ? reactions.testReaction(name) : false;
  });

  ipcMain.handle('get-apps', async () => (appRegistry ? appRegistry.getAllEntries() : []));
  ipcMain.handle('refresh-apps', async () => (appRegistry ? appRegistry.refresh() : []));

  ipcMain.handle('get-sprite-base', async () => {
    const customJson = path.join(DATA_DIR, 'sprites', 'sprites.json');
    if (fs.existsSync(customJson)) {
      const dirUrl = require('url').pathToFileURL(path.join(DATA_DIR, 'sprites')).href;
      return dirUrl.endsWith('/') ? dirUrl : `${dirUrl}/`;
    }
    return null;
  });

  ipcMain.handle('get-setup-info', async () => ({
    components: installer.COMPONENTS,
    status: installer.getStatus()
  }));

  ipcMain.handle('run-setup', async (_event, ids) => {
    const st = await installer.installSelected(Array.isArray(ids) ? ids : [], (msg) => {
      if (setupWin && !setupWin.isDestroyed()) {
        setupWin.webContents.send('setup-progress', msg);
      }
    });
    if (st.vosk && settings.wakeWord && wakeword) wakeword.start();
    return st;
  });

  ipcMain.handle('dismiss-setup', async () => {
    settings.setupDismissed = true;
    saveSettings();
    if (setupWin && !setupWin.isDestroyed()) setupWin.close();
  });
});

app.on('window-all-closed', (event) => {
  if (!isQuitting) {
    event.preventDefault();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  globalShortcut.unregisterAll();
  if (wakeword) wakeword.stop();
  if (reactions) reactions.stop();
  if (behaviour) behaviour.stop();
  if (voice) voice.stopAll();
  if (trayCtrl) trayCtrl.destroy();
  if (db) db.close();
});

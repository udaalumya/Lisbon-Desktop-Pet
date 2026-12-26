const electron = require('electron');
const fs = require('fs');
const path = require('path');

if (typeof electron === 'string' || !electron.app) {
  console.error(
    'Electron API is unavailable (ELECTRON_RUN_AS_NODE may be set). Run via start.bat or unset ELECTRON_RUN_AS_NODE.'
  );
  process.exit(1);
}

const { app, BrowserWindow, ipcMain, Menu, globalShortcut } = electron;

// Portable root: alongside exe when packaged, or project folder in dev
const APP_ROOT = app.isPackaged ? path.dirname(process.execPath) : __dirname;
const IS_DEV = !app.isPackaged || process.argv.includes('--dev') || process.env.LISBON_DEV === '1';

// Storage requirement: keep all appData, sessionData, and logs inside data\ before ready
const DATA_DIR = path.join(APP_ROOT, 'data');
app.setPath('userData', path.join(DATA_DIR, 'userData'));
app.setPath('sessionData', path.join(DATA_DIR, 'sessionData'));
app.setPath('logs', path.join(DATA_DIR, 'logs'));

const logger = require('./src/main/logger');
logger.initLogger(path.join(DATA_DIR, 'logs'));
logger.attachProcessErrorHandlers(app);

// Allow only one running copy
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  logger.info('Second instance detected; exiting');
  app.quit();
  process.exit(0);
}

const { createPetWindow, createSettingsWindow, createMemoryWindow, createSetupWindow, getWindowDimensions } = require('./src/main/window');
const { createBehaviour, ALL_STATES } = require('./src/main/behaviour');
const { createTray, buildDebugSubmenu } = require('./src/main/tray');
const { createMemory } = require('./src/main/memory');
const { createBrain } = require('./src/main/brain');
const { createOllamaManager } = require('./src/main/ollama');
const { createLlamaCppManager } = require('./src/main/llamacpp');
const { createVoice } = require('./src/main/voice');
const { createReactions, DEFAULT_REACTIONS } = require('./src/main/reactions');
const { createCommandController } = require('./src/main/commands');
const { createAppRegistry } = require('./src/main/apps');
const { createWakeWord } = require('./src/main/wakeword');
const { createInstaller } = require('./src/main/installer');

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

let petWin = null;
let settingsWin = null;
let memoryWin = null;
let setupWin = null;
let trayCtrl = null;
let behaviour = null;
let memory = null;
let brain = null;
let ollama = null;
let llamacpp = null;
let voice = null;
let reactions = null;
let appRegistry = null;
let commands = null;
let wakeword = null;
let installer = null;
let hiddenByDnd = false;
let isQuitting = false;

let settings = {
  muted: false,
  volume: 100,
  scale: 100,
  workMode: false,
  wakeWord: true,
  alwaysOnTop: true,
  engine: 'auto',
  model: 'llama3.2:3b',
  reactions: { ...DEFAULT_REACTIONS },
  hiddenApps: [],
  appNicknames: {},
  portableApps: [],
  setupDismissed: false
};

function loadSettings() {
  try {
    const raw = fs.readFileSync(SETTINGS_PATH, 'utf8');
    const parsed = JSON.parse(raw);
    settings = {
      muted: Boolean(parsed.muted),
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(100, Math.round(parsed.volume))) : 100,
      scale: typeof parsed.scale === 'number' ? Math.max(50, Math.min(200, Math.round(parsed.scale))) : 100,
      workMode: Boolean(parsed.workMode),
      wakeWord: parsed.wakeWord !== false,
      alwaysOnTop: parsed.alwaysOnTop !== false,
      engine: ['auto', 'llamacpp', 'ollama'].includes(parsed.engine) ? parsed.engine : 'auto',
      model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model.trim() : 'llama3.2:3b',
      reactions: { ...DEFAULT_REACTIONS, ...(parsed.reactions || {}) },
      hiddenApps: Array.isArray(parsed.hiddenApps) ? parsed.hiddenApps : [],
      appNicknames: parsed.appNicknames && typeof parsed.appNicknames === 'object' ? parsed.appNicknames : {},
      portableApps: Array.isArray(parsed.portableApps) ? parsed.portableApps : [],
      setupDismissed: Boolean(parsed.setupDismissed)
    };
  } catch {
    saveSettings();
  }
}

function saveSettings() {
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
    if (settings.workMode && !prev && brain) {
      brain.unloadModels();
    }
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
  if (typeof patch.engine === 'string' && ['auto', 'llamacpp', 'ollama'].includes(patch.engine)) {
    settings.engine = patch.engine;
  }
  if (typeof patch.model === 'string' && patch.model.trim()) {
    settings.model = patch.model.trim();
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

function quitApp() {
  isQuitting = true;
  logger.info('Quitting application');
  globalShortcut.unregisterAll();
  if (wakeword) wakeword.stop();
  if (reactions) reactions.stop();
  if (behaviour) behaviour.stop();
  if (voice) voice.stopAll();
  if (llamacpp) llamacpp.stop();
  if (ollama) ollama.stop();
  if (trayCtrl) trayCtrl.destroy();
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
  loadSettings();

  memory = createMemory({ dataDir: DATA_DIR, logger });
  installer = createInstaller({ appRoot: APP_ROOT, dataDir: DATA_DIR, logger });
  llamacpp = createLlamaCppManager({ rootDir: APP_ROOT, logger });
  ollama = createOllamaManager({ rootDir: APP_ROOT, dataDir: DATA_DIR, logger });
  if (settings.engine === 'ollama' || !llamacpp.isAvailable()) {
    ollama.start();
  }
  voice = createVoice({ rootDir: APP_ROOT, logger });
  voice.ensureWhisperServer();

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
    logger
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
    logger
  });

  brain = createBrain({
    personaPath: PERSONA_PATH,
    memory,
    getSettings: () => settings,
    tryHandleReminder: (text) => reactions.tryHandleReminder(text),
    tryHandleCommand: (text) => commands.tryExecute(text),
    llamacpp,
    logger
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
      { label: 'Work Mode (CPU only)', type: 'checkbox', checked: settings.workMode, click: () => applySettings({ workMode: !settings.workMode }) },
      { label: 'Memory', click: openMemory },
      { label: 'Settings', click: openSettings },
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

  ipcMain.on('renderer-error', (_event, payload) => {
    logger.error('Renderer error reported via IPC', payload);
  });

  ipcMain.handle('say', async (_event, text) => {
    if (behaviour) behaviour.setThinking(true);
    try {
      const reply = await brain.reply(text, {
        onToken: (partial) => {
          if (petWin && !petWin.isDestroyed()) petWin.webContents.send('chat-token', partial);
        },
        onSentence: (sentence) => {
          if (behaviour) {
            behaviour.setThinking(false);
            behaviour.setTalking(2500);
          }
          if (petWin && !petWin.isDestroyed()) petWin.webContents.send('speak-sentence', sentence);
        }
      });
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
        if (behaviour) behaviour.setThinking(false);
        const msg = 'I could not hear any speech.';
        if (petWin && !petWin.isDestroyed()) petWin.webContents.send('speak-sentence', msg);
        return { transcript: '', reply: msg, sttMs, totalMs: Date.now() - t0 };
      }
      const reply = await brain.reply(transcript, {
        onToken: (partial) => {
          if (petWin && !petWin.isDestroyed()) petWin.webContents.send('chat-token', partial);
        },
        onSentence: (sentence) => {
          if (behaviour) {
            behaviour.setThinking(false);
            behaviour.setTalking(2500);
          }
          if (petWin && !petWin.isDestroyed()) petWin.webContents.send('speak-sentence', sentence);
        }
      });
      const totalMs = Date.now() - t0;
      logger.info('Voice chat completed', { sttMs, totalMs, transcript });
      if (behaviour) {
        behaviour.setThinking(false);
        behaviour.setTalking(2500);
      }
      notifyMemoryUpdated();
      return { transcript, reply, sttMs, totalMs };
    } catch (err) {
      if (behaviour) behaviour.setThinking(false);
      logger.error('Voice chat error', err);
      const msg = 'Voice transcription failed. Check the log file.';
      if (petWin && !petWin.isDestroyed()) petWin.webContents.send('speak-sentence', msg);
      return { transcript: '', reply: msg, sttMs: 0, totalMs: Date.now() - t0 };
    }
  });

  ipcMain.handle('get-settings', async () => ({
    ...settings,
    logFile: logger.getLogFilePath()
  }));

  ipcMain.handle('update-settings', async (_event, patch) => {
    applySettings(patch || {});
    return { ...settings, logFile: logger.getLogFilePath() };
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

  ipcMain.handle('open-memory', async () => {
    openMemory();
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
    if (st.ollama && ollama) ollama.start();
    if (st.whisper && voice) voice.ensureWhisperServer();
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
  if (llamacpp) llamacpp.stop();
  if (ollama) ollama.stop();
  if (trayCtrl) trayCtrl.destroy();
});

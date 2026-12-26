const { contextBridge, ipcRenderer } = require('electron');

const SEND_CHANNELS = new Set(['drag', 'through', 'chatting', 'menu', 'renderer-error', 'wake-pcm', 'speaking-state']);

contextBridge.exposeInMainWorld('pet', {
  send: (channel, value) => {
    if (SEND_CHANNELS.has(channel)) {
      ipcRenderer.send(channel, value);
    }
  },
  say: (text) => ipcRenderer.invoke('say', text),
  synthesize: (text) => ipcRenderer.invoke('synthesize', text),
  voiceChat: (wavBytes) => ipcRenderer.invoke('voice-chat', wavBytes),
  onChatToken: (fn) => ipcRenderer.on('chat-token', (_event, partial) => fn(partial)),
  onSpeakSentence: (fn) => ipcRenderer.on('speak-sentence', (_event, sentence) => fn(sentence)),
  onState: (fn) => ipcRenderer.on('state', (_event, s) => fn(s)),
  onMuteChanged: (fn) => ipcRenderer.on('mute-changed', (_event, muted) => fn(muted)),
  onWorkModeChanged: (fn) => ipcRenderer.on('work-mode-changed', (_event, on) => fn(on)),
  onWakeWordChanged: (fn) => ipcRenderer.on('wake-word-changed', (_event, on) => fn(on)),
  onWakeListen: (fn) => ipcRenderer.on('wake-listen', () => fn()),
  onVolumeChanged: (fn) => ipcRenderer.on('volume-changed', (_event, volume) => fn(volume)),
  onScaleChanged: (fn) => ipcRenderer.on('scale-changed', (_event, dims) => fn(dims)),
  onMicToggle: (fn) => ipcRenderer.on('mic-toggle', () => fn()),
  onSpeak: (fn) => ipcRenderer.on('pet-speak', (_event, text) => fn(text)),
  getSettings: () => ipcRenderer.invoke('get-settings'),
  updateSettings: (patch) => ipcRenderer.invoke('update-settings', patch),
  testReaction: (name) => ipcRenderer.invoke('test-reaction', name),
  onSettingsUpdated: (fn) => ipcRenderer.on('settings-updated', (_event, s) => fn(s)),
  getMemory: () => ipcRenderer.invoke('get-memory'),
  deleteFact: (index) => ipcRenderer.invoke('delete-fact', index),
  clearHistory: () => ipcRenderer.invoke('clear-history'),
  openMemory: () => ipcRenderer.invoke('open-memory'),
  onMemoryUpdated: (fn) => ipcRenderer.on('memory-updated', (_event, m) => fn(m)),
  getApps: () => ipcRenderer.invoke('get-apps'),
  refreshApps: () => ipcRenderer.invoke('refresh-apps'),
  getSpriteBase: () => ipcRenderer.invoke('get-sprite-base'),
  getSetupInfo: () => ipcRenderer.invoke('get-setup-info'),
  runSetup: (ids) => ipcRenderer.invoke('run-setup', ids),
  dismissSetup: () => ipcRenderer.invoke('dismiss-setup'),
  onSetupProgress: (fn) => ipcRenderer.on('setup-progress', (_event, msg) => fn(msg))
});

const { BrowserWindow } = require('electron');

const PET_WIDTH = 280;
const PET_HEIGHT = 380;

function getWindowDimensions(scale = 100) {
  const clampedScale = Math.max(50, Math.min(200, Math.round(Number(scale) || 100)));
  const spriteSize = Math.round(256 * (clampedScale / 100));
  const width = Math.max(260, spriteSize + 24);
  const height = spriteSize + 124;
  return { width, height, spriteSize, scale: clampedScale };
}

/**
 * Create the transparent, frameless, always-on-top pet window.
 */
function createPetWindow({ preloadPath, htmlPath, alwaysOnTop = true, scale = 100, logger }) {
  const dims = getWindowDimensions(scale);
  const win = new BrowserWindow({
    width: dims.width,
    height: dims.height,
    transparent: true,
    frame: false,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (alwaysOnTop) {
    win.setAlwaysOnTop(true, 'screen-saver');
  }
  win.setIgnoreMouseEvents(true, { forward: true });

  if (logger) {
    logger.attachWebContentsLogger(win.webContents, 'pet');
  }

  win.loadFile(htmlPath);
  return win;
}

/**
 * Create the settings window (plain framed window).
 */
function createSettingsWindow({ preloadPath, htmlPath, iconPath, logger }) {
  const win = new BrowserWindow({
    width: 580,
    height: 680,
    resizable: true,
    minimizable: false,
    maximizable: false,
    title: 'Lisbon Settings',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (logger) {
    logger.attachWebContentsLogger(win.webContents, 'settings');
  }

  win.loadFile(htmlPath);
  return win;
}

/**
 * Create the memory viewer/editor window.
 */
function createMemoryWindow({ preloadPath, htmlPath, iconPath, logger }) {
  const win = new BrowserWindow({
    width: 640,
    height: 640,
    resizable: true,
    minimizable: false,
    title: 'Lisbon Memory',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (logger) {
    logger.attachWebContentsLogger(win.webContents, 'memory');
  }

  win.loadFile(htmlPath);
  return win;
}

/**
 * Create the first-run setup / downloader window.
 */
function createSetupWindow({ preloadPath, htmlPath, iconPath, logger }) {
  const win = new BrowserWindow({
    width: 620,
    height: 620,
    resizable: true,
    minimizable: false,
    title: 'Lisbon First-Run Setup',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (logger) {
    logger.attachWebContentsLogger(win.webContents, 'setup');
  }

  win.loadFile(htmlPath);
  return win;
}

/**
 * Create the Discover Lisbon technical architecture explorer window.
 */
function createDiscoverWindow({ preloadPath, htmlPath, iconPath, logger }) {
  const win = new BrowserWindow({
    width: 960,
    height: 680,
    minWidth: 720,
    minHeight: 520,
    resizable: true,
    title: 'Discover Lisbon — System & Capability Explorer',
    icon: iconPath,
    autoHideMenuBar: true,
    webPreferences: {
      preload: preloadPath,
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  if (logger) {
    logger.attachWebContentsLogger(win.webContents, 'discover');
  }

  win.loadFile(htmlPath);
  return win;
}

module.exports = {
  PET_WIDTH,
  PET_HEIGHT,
  getWindowDimensions,
  createPetWindow,
  createSettingsWindow,
  createMemoryWindow,
  createSetupWindow,
  createDiscoverWindow
};

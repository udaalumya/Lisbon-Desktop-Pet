const fs = require('fs');
const path = require('path');

let logFilePath = null;

/**
 * Initialize file logging inside the project's data/logs directory.
 * @param {string} logsDir
 */
function initLogger(logsDir) {
  fs.mkdirSync(logsDir, { recursive: true });
  logFilePath = path.join(logsDir, 'miko.log');
  info('Logger initialized', { logFilePath });
}

function formatLine(level, message, details) {
  const ts = new Date().toISOString();
  let extra = '';
  if (details !== undefined) {
    try {
      if (details instanceof Error) {
        extra = ` | ${details.stack || details.message}`;
      } else {
        extra = ` | ${JSON.stringify(details)}`;
      }
    } catch {
      extra = ` | ${String(details)}`;
    }
  }
  return `[${ts}] [${level}] ${message}${extra}\n`;
}

function writeLog(level, message, details) {
  const line = formatLine(level, message, details);
  if (level === 'ERROR') {
    process.stderr.write(line);
  }
  if (!logFilePath) return;
  try {
    fs.appendFileSync(logFilePath, line, 'utf8');
  } catch (err) {
    process.stderr.write(`Failed to write log file: ${err.message}\n`);
  }
}

function info(message, details) {
  writeLog('INFO', message, details);
}

function warn(message, details) {
  writeLog('WARN', message, details);
}

function error(message, details) {
  writeLog('ERROR', message, details);
}

/**
 * Attach global process and Electron app crash/error listeners.
 * @param {import('electron').App} app
 */
function attachProcessErrorHandlers(app) {
  process.on('uncaughtException', (err) => {
    error('Uncaught exception in main process', err);
  });

  process.on('unhandledRejection', (reason) => {
    error('Unhandled promise rejection in main process', reason);
  });

  app.on('render-process-gone', (_event, _webContents, details) => {
    error('App render-process-gone', details);
  });

  app.on('child-process-gone', (_event, details) => {
    error('App child-process-gone', details);
  });
}

/**
 * Attach crash, load-failure, and console error listeners to a WebContents.
 * @param {import('electron').WebContents} webContents
 * @param {string} label
 */
function attachWebContentsLogger(webContents, label) {
  webContents.on('render-process-gone', (_event, details) => {
    error(`Renderer gone (${label})`, details);
  });

  webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    error(`Failed to load (${label})`, { errorCode, errorDescription, validatedURL });
  });

  webContents.on('console-message', (details) => {
    if (details.level === 'error' || details.level === 'warning') {
      const fn = details.level === 'error' ? error : warn;
      fn(`Renderer console (${label})`, {
        message: details.message,
        lineNumber: details.lineNumber,
        sourceId: details.sourceId
      });
    }
  });
}

function getLogFilePath() {
  return logFilePath;
}

module.exports = {
  initLogger,
  info,
  warn,
  error,
  attachProcessErrorHandlers,
  attachWebContentsLogger,
  getLogFilePath
};

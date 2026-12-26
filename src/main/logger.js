const fs = require('fs');
const path = require('path');

const LEVELS = {
  DEBUG: 0,
  INFO: 1,
  WARN: 2,
  ERROR: 3,
  FATAL: 4
};

const CATEGORY_FILES = {
  app: 'app.log',
  ai: 'ai.log',
  db: 'db.log',
  voice: 'voice.log',
  error: 'error.log'
};

const MAX_FILE_BYTES = 2 * 1024 * 1024; // 2 MB per log file
const MAX_ROTATIONS = 3;
const RETENTION_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const MAX_RECENT_ISSUES = 100;

const SENSITIVE_KEY_RE = /^(api[-_]?key|authorization|bearer|secret|password|prompt|messages|content|transcript|rawkey|token)$/i;

let logsDirPath = null;
let appLogPath = null;
let counts = { warn: 0, error: 0, fatal: 0 };
let lastCriticalError = null;
let recentIssues = [];

function redactString(str) {
  return String(str)
    .replace(/Bearer\s+[A-Za-z0-9._-]+/gi, 'Bearer [REDACTED]')
    .replace(/sk-or-v1-[A-Za-z0-9_-]+/g, 'sk-or-v1-[REDACTED]')
    .replace(/sk-[A-Za-z0-9]{16,}/g, 'sk-[REDACTED]');
}

function sanitizeDetails(val, depth = 0) {
  if (val === null || val === undefined) return val;
  if (depth > 4) return '[Truncated]';
  if (val instanceof Error) {
    return {
      message: redactString(val.message || 'Error'),
      stack: val.stack ? redactString(val.stack) : undefined
    };
  }
  if (typeof val === 'string') {
    return redactString(val.length > 800 ? `${val.slice(0, 800)}...` : val);
  }
  if (typeof val !== 'object') return val;
  if (Array.isArray(val)) {
    return val.slice(0, 20).map((item) => sanitizeDetails(item, depth + 1));
  }
  const out = {};
  for (const [k, v] of Object.entries(val)) {
    if (SENSITIVE_KEY_RE.test(k)) {
      out[k] = '[REDACTED]';
    } else {
      out[k] = sanitizeDetails(v, depth + 1);
    }
  }
  return out;
}

function rotateIfNeeded(filePath) {
  try {
    if (!fs.existsSync(filePath)) return;
    const st = fs.statSync(filePath);
    if (st.size < MAX_FILE_BYTES) return;

    for (let i = MAX_ROTATIONS; i >= 1; i--) {
      const src = i === 1 ? filePath : `${filePath}.${i - 1}`;
      const dst = `${filePath}.${i}`;
      if (fs.existsSync(src)) {
        if (i === MAX_ROTATIONS && fs.existsSync(dst)) {
          fs.unlinkSync(dst);
        }
        fs.renameSync(src, dst);
      }
    }
  } catch {}
}

function pruneOldLogs(dir) {
  try {
    const cutoff = Date.now() - RETENTION_MS;
    for (const name of fs.readdirSync(dir)) {
      if (!/\.log\.\d+$/.test(name)) continue;
      const full = path.join(dir, name);
      try {
        const st = fs.statSync(full);
        if (st.mtimeMs < cutoff) fs.unlinkSync(full);
      } catch {}
    }
  } catch {}
}

function appendSafe(filePath, line) {
  if (!filePath) return;
  try {
    rotateIfNeeded(filePath);
    fs.appendFileSync(filePath, line, 'utf8');
  } catch (err) {
    try {
      process.stderr.write(`Failed to write log file (${path.basename(filePath)}): ${err.message}\n`);
    } catch {}
  }
}

function formatLine(ts, level, mod, message, details) {
  let extra = '';
  if (details !== undefined) {
    try {
      const clean = sanitizeDetails(details);
      extra = ` | ${typeof clean === 'string' ? clean : JSON.stringify(clean)}`;
    } catch {
      extra = ` | ${redactString(String(details))}`;
    }
  }
  return `[${ts}] [${level}] [${mod}] ${redactString(message)}${extra}\n`;
}

function writeLog(level, message, details, { module = 'app', category = 'app' } = {}) {
  const lvl = LEVELS[level] !== undefined ? level : 'INFO';
  const ts = new Date().toISOString();
  const line = formatLine(ts, lvl, module, message, details);

  if (lvl === 'ERROR' || lvl === 'FATAL') {
    try {
      process.stderr.write(line);
    } catch {}
  }

  if (lvl === 'WARN' || lvl === 'ERROR' || lvl === 'FATAL') {
    if (lvl === 'WARN') counts.warn += 1;
    if (lvl === 'ERROR') counts.error += 1;
    if (lvl === 'FATAL') counts.fatal += 1;

    const cleanDetails = details !== undefined ? sanitizeDetails(details) : null;
    const issue = {
      timestamp: ts,
      level: lvl,
      module,
      message: redactString(message),
      details: cleanDetails
    };
    recentIssues.unshift(issue);
    if (recentIssues.length > MAX_RECENT_ISSUES) {
      recentIssues.length = MAX_RECENT_ISSUES;
    }
    if (lvl === 'ERROR' || lvl === 'FATAL') {
      lastCriticalError = issue;
    }
  }

  if (!logsDirPath) return;

  const catFile = CATEGORY_FILES[category] || CATEGORY_FILES.app;
  appendSafe(path.join(logsDirPath, catFile), line);
  if (catFile !== CATEGORY_FILES.app) {
    appendSafe(appLogPath, line);
  }
  if (lvl === 'WARN' || lvl === 'ERROR' || lvl === 'FATAL') {
    appendSafe(path.join(logsDirPath, CATEGORY_FILES.error), line);
  }
}

function seedFromErrorLog() {
  if (!logsDirPath) return;
  const errPath = path.join(logsDirPath, CATEGORY_FILES.error);
  if (!fs.existsSync(errPath)) return;
  try {
    const raw = fs.readFileSync(errPath, 'utf8');
    const lines = raw.split(/\r?\n/).filter(Boolean).slice(-MAX_RECENT_ISSUES);
    for (const ln of lines) {
      const m = ln.match(/^\[([^\]]+)\]\s+\[(WARN|ERROR|FATAL)\]\s+(?:\[([^\]]+)\]\s+)?(.+)$/);
      if (!m) continue;
      const [, ts, lvl, mod = 'app', rest] = m;
      if (lvl === 'WARN') counts.warn += 1;
      else if (lvl === 'ERROR') counts.error += 1;
      else if (lvl === 'FATAL') counts.fatal += 1;

      const issue = { timestamp: ts, level: lvl, module: mod, message: rest, details: null };
      recentIssues.unshift(issue);
      if (lvl === 'ERROR' || lvl === 'FATAL') lastCriticalError = issue;
    }
    if (recentIssues.length > MAX_RECENT_ISSUES) {
      recentIssues.length = MAX_RECENT_ISSUES;
    }
  } catch {}
}

function initLogger(logsDir) {
  logsDirPath = logsDir;
  fs.mkdirSync(logsDirPath, { recursive: true });
  appLogPath = path.join(logsDirPath, CATEGORY_FILES.app);
  counts = { warn: 0, error: 0, fatal: 0 };
  lastCriticalError = null;
  recentIssues = [];
  pruneOldLogs(logsDirPath);
  seedFromErrorLog();
  info('Logger initialized', { logsDir: logsDirPath, appLogPath });
}

function debug(message, details, opts) {
  writeLog('DEBUG', message, details, opts);
}

function info(message, details, opts) {
  writeLog('INFO', message, details, opts);
}

function warn(message, details, opts) {
  writeLog('WARN', message, details, opts);
}

function error(message, details, opts) {
  writeLog('ERROR', message, details, opts);
}

function fatal(message, details, opts) {
  writeLog('FATAL', message, details, opts);
}

function forModule(moduleName, category = 'app') {
  const opts = { module: moduleName, category };
  return {
    debug: (msg, details) => debug(msg, details, opts),
    info: (msg, details) => info(msg, details, opts),
    warn: (msg, details) => warn(msg, details, opts),
    error: (msg, details) => error(msg, details, opts),
    fatal: (msg, details) => fatal(msg, details, opts)
  };
}

function attachProcessErrorHandlers(app) {
  process.on('uncaughtException', (err) => {
    fatal('Uncaught exception in main process', err, { module: 'process', category: 'app' });
  });

  process.on('unhandledRejection', (reason) => {
    const err = reason instanceof Error ? reason : { reason: String(reason) };
    error('Unhandled promise rejection in main process', err, { module: 'process', category: 'app' });
  });

  app.on('render-process-gone', (_event, _webContents, details) => {
    fatal('App render-process-gone', details, { module: 'electron', category: 'app' });
  });

  app.on('child-process-gone', (_event, details) => {
    error('App child-process-gone', details, { module: 'electron', category: 'app' });
  });
}

function attachWebContentsLogger(webContents, label) {
  const opts = { module: `renderer:${label}`, category: 'app' };
  webContents.on('render-process-gone', (_event, details) => {
    fatal(`Renderer gone (${label})`, details, opts);
  });

  webContents.on('did-fail-load', (_event, errorCode, errorDescription, validatedURL) => {
    error(`Failed to load (${label})`, { errorCode, errorDescription, validatedURL }, opts);
  });

  webContents.on('console-message', (details) => {
    if (details.level === 'error' || details.level === 'warning') {
      const fn = details.level === 'error' ? error : warn;
      fn(`Renderer console (${label})`, {
        message: details.message,
        lineNumber: details.lineNumber,
        sourceId: details.sourceId
      }, opts);
    }
  });
}

function getLogFilePath() {
  return appLogPath;
}

function getLogsDir() {
  return logsDirPath;
}

function getDiagnostics() {
  const files = [];
  if (logsDirPath && fs.existsSync(logsDirPath)) {
    try {
      for (const name of fs.readdirSync(logsDirPath)) {
        if (!/\.log(\.\d+)?$/.test(name)) continue;
        const st = fs.statSync(path.join(logsDirPath, name));
        files.push({ name, size: st.size, updatedAt: st.mtimeMs });
      }
      files.sort((a, b) => a.name.localeCompare(b.name));
    } catch {}
  }
  return {
    logsDir: logsDirPath,
    logFile: appLogPath,
    files,
    counts: { ...counts },
    lastCriticalError,
    recentIssues: recentIssues.slice(0, 50)
  };
}

function clearLogs() {
  if (logsDirPath && fs.existsSync(logsDirPath)) {
    try {
      for (const name of fs.readdirSync(logsDirPath)) {
        if (/\.log(\.\d+)?$/.test(name)) {
          fs.unlinkSync(path.join(logsDirPath, name));
        }
      }
    } catch {}
  }
  counts = { warn: 0, error: 0, fatal: 0 };
  lastCriticalError = null;
  recentIssues = [];
  info('Diagnostic logs cleared by user', undefined, { module: 'logger', category: 'app' });
  return getDiagnostics();
}

function exportLogs(destPath, meta = {}) {
  const chunks = [
    `Lisbon Diagnostic Logs Export`,
    `Exported At: ${new Date().toISOString()}`,
    `Meta: ${JSON.stringify(meta)}`,
    `Counts: ${JSON.stringify(counts)}`,
    ''
  ];

  if (logsDirPath && fs.existsSync(logsDirPath)) {
    const names = fs.readdirSync(logsDirPath).filter((n) => /\.log(\.\d+)?$/.test(n)).sort();
    for (const name of names) {
      chunks.push(`===== ${name} =====`);
      try {
        chunks.push(fs.readFileSync(path.join(logsDirPath, name), 'utf8'));
      } catch (err) {
        chunks.push(`[Could not read ${name}: ${err.message}]`);
      }
      chunks.push('');
    }
  }

  fs.writeFileSync(destPath, chunks.join('\n'), 'utf8');
  info('Exported diagnostic logs', { destPath }, { module: 'logger', category: 'app' });
  return destPath;
}

module.exports = {
  initLogger,
  debug,
  info,
  warn,
  error,
  fatal,
  forModule,
  attachProcessErrorHandlers,
  attachWebContentsLogger,
  getLogFilePath,
  getLogsDir,
  getDiagnostics,
  clearLogs,
  exportLogs
};

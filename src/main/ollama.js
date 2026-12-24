const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

/**
 * Manage the project's standalone Ollama process on 127.0.0.1:11435.
 */
function createOllamaManager({ rootDir, dataDir, logger }) {
  const exePath = path.join(rootDir, 'tools', 'ollama', 'ollama.exe');
  const modelsDir = path.join(rootDir, 'models', 'ollama');
  const ollamaHome = path.join(dataDir, 'ollama-home');
  const tempDir = path.join(rootDir, '.cache', 'temp');

  let child = null;

  async function isRunning() {
    try {
      const res = await fetch('http://127.0.0.1:11435/api/tags', {
        signal: AbortSignal.timeout(1200)
      });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function start() {
    if (!fs.existsSync(exePath)) {
      if (logger) logger.warn('Standalone Ollama executable not found', { exePath });
      return false;
    }
    if (await isRunning()) {
      if (logger) logger.info('Ollama already listening on 127.0.0.1:11435');
      return true;
    }

    fs.mkdirSync(modelsDir, { recursive: true });
    fs.mkdirSync(ollamaHome, { recursive: true });
    fs.mkdirSync(tempDir, { recursive: true });

    const env = {
      ...process.env,
      OLLAMA_HOST: '127.0.0.1:11435',
      OLLAMA_MODELS: modelsDir,
      USERPROFILE: ollamaHome,
      TEMP: tempDir,
      TMP: tempDir
    };

    child = spawn(exePath, ['serve'], {
      cwd: path.join(rootDir, 'tools', 'ollama'),
      env,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe']
    });

    child.stderr.on('data', (chunk) => {
      const msg = chunk.toString().trim();
      if (msg && logger && /error|panic|fatal/i.test(msg)) {
        logger.warn('Ollama stderr', { msg: msg.slice(0, 400) });
      }
    });

    child.on('exit', (code, signal) => {
      if (logger) logger.info('Ollama process exited', { code, signal });
      child = null;
    });

    if (logger) logger.info('Started standalone Ollama on 127.0.0.1:11435');
    return true;
  }

  function stop() {
    if (child && !child.killed) {
      if (logger) logger.info('Stopping standalone Ollama process');
      child.kill();
      child = null;
    }
  }

  return { start, stop, isRunning };
}

module.exports = { createOllamaManager };

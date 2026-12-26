const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const LLAMA_PORT = 18081;
const LLAMA_BASE_URL = `http://127.0.0.1:${LLAMA_PORT}`;

/**
 * Manages project's standalone llama-server.exe (Vulkan GPU or CPU-only Work Mode).
 */
function createLlamaCppManager({ rootDir, logger }) {
  const absRoot = path.resolve(rootDir);
  const exePath = path.join(absRoot, 'tools', 'llama', 'llama-server.exe');
  const ggufDir = path.join(absRoot, 'models', 'gguf');

  let child = null;
  let activeWorkMode = null;
  let lastStopAt = 0;

  function findModelPath(preferredName) {
    if (!fs.existsSync(ggufDir)) return null;
    const files = fs.readdirSync(ggufDir).filter((f) => f.toLowerCase().endsWith('.gguf'));
    if (files.length === 0) return null;
    if (preferredName && files.includes(preferredName)) {
      return path.join(ggufDir, preferredName);
    }
    return path.join(ggufDir, files[0]);
  }

  function isAvailable() {
    return fs.existsSync(exePath) && Boolean(findModelPath());
  }

  async function isHealthy() {
    try {
      const res = await fetch(`${LLAMA_BASE_URL}/health`, { signal: AbortSignal.timeout(800) });
      return res.ok;
    } catch {
      return false;
    }
  }

  async function start({ workMode = false, ggufName = null } = {}) {
    const modelPath = findModelPath(ggufName);
    if (!fs.existsSync(exePath) || !modelPath) {
      return false;
    }

    if (child && !child.killed && activeWorkMode === Boolean(workMode)) {
      if (await isHealthy()) return true;
    }

    if (child && !child.killed) {
      stop();
    }
    const sinceStop = Date.now() - lastStopAt;
    if (sinceStop < 450) {
      await new Promise((r) => setTimeout(r, 450 - sinceStop));
    }
    activeWorkMode = Boolean(workMode);
    const ngl = activeWorkMode ? '0' : '99';

    child = spawn(
      exePath,
      ['-m', modelPath, '--host', '127.0.0.1', '--port', String(LLAMA_PORT), '-ngl', ngl, '-c', '2048', '-t', '6'],
      {
        cwd: path.dirname(exePath),
        windowsHide: true,
        stdio: ['ignore', 'ignore', 'pipe']
      }
    );

    child.stderr.on('data', (d) => {
      const msg = d.toString().trim();
      if (msg && logger && /error|fatal/i.test(msg)) {
        logger.warn('llama-server stderr', { msg: msg.slice(0, 300) });
      }
    });

    child.on('exit', (code) => {
      if (logger) logger.info('llama-server exited', { code });
      child = null;
    });

    for (let i = 0; i < 30; i++) {
      if (!child) return false;
      if (await isHealthy()) {
        if (logger) logger.info('Started llama-server', { port: LLAMA_PORT, workMode: activeWorkMode, model: path.basename(modelPath) });
        return true;
      }
      await new Promise((r) => setTimeout(r, 400));
    }
    return false;
  }

  function stop() {
    if (child && !child.killed) {
      if (logger) logger.info('Stopping llama-server');
      child.kill();
      child = null;
      lastStopAt = Date.now();
    }
    activeWorkMode = null;
  }

  return {
    LLAMA_BASE_URL,
    isAvailable,
    isHealthy,
    start,
    stop
  };
}

module.exports = { createLlamaCppManager, LLAMA_BASE_URL };

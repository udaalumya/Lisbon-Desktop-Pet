const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const readline = require('readline');

/**
 * Offline wake-word listener ("Hey Lisbon") using Vosk with a limited grammar on CPU.
 */
function createWakeWord({ rootDir, onWake, onStatus, logger }) {
  const absRoot = path.resolve(rootDir);
  const embedPy = path.join(absRoot, 'tools', 'python', 'python.exe');
  const venvPy = path.join(absRoot, 'tools', 'venv', 'Scripts', 'python.exe');
  const workerScript = path.join(__dirname, 'vosk_worker.py').replace('app.asar', 'app.asar.unpacked');
  const modelDir = path.join(absRoot, 'models', 'vosk', 'vosk-model-small-en-us-0.15');

  function getPythonExe() {
    return fs.existsSync(embedPy) ? embedPy : venvPy;
  }

  let proc = null;
  let ready = false;
  let enabled = false;
  let speaking = false;

  function start() {
    if (proc && !proc.killed) return true;
    const pythonExe = getPythonExe();
    if (!fs.existsSync(pythonExe) || !fs.existsSync(modelDir)) {
      if (logger) logger.warn('Vosk venv or model missing', { pythonExe, modelDir });
      return false;
    }

    ready = false;
    enabled = true;
    proc = spawn(pythonExe, [workerScript, modelDir], {
      cwd: absRoot,
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe']
    });

    const rl = readline.createInterface({ input: proc.stdout });
    rl.on('line', (line) => {
      const msg = line.trim();
      if (msg === 'READY') {
        ready = true;
        if (logger) logger.info('Vosk wake-word worker ready');
        if (onStatus) onStatus(true);
      } else if (msg.startsWith('LOG:')) {
        if (logger) {
          try {
            logger.info('Vosk heard', JSON.parse(msg.slice(4)));
          } catch {}
        }
      } else if (msg === 'WAKE') {
        if (!speaking && enabled && onWake) {
          if (logger) logger.info('Wake word detected: Hey Lisbon');
          onWake();
        }
      }
    });

    proc.stderr.on('data', (d) => {
      const err = d.toString().trim();
      if (err && logger) logger.warn('Vosk stderr', { err: err.slice(0, 300) });
    });

    proc.on('exit', (code) => {
      if (logger) logger.info('Vosk wake-word worker exited', { code });
      proc = null;
      ready = false;
      if (onStatus) onStatus(false);
    });

    return true;
  }

  function stop() {
    enabled = false;
    ready = false;
    if (proc && !proc.killed) {
      proc.kill();
      proc = null;
    }
    if (onStatus) onStatus(false);
  }

  function pushAudio(pcmBuffer) {
    if (!enabled || !ready || speaking || !proc || proc.killed || !proc.stdin.writable) return;
    proc.stdin.write(Buffer.from(pcmBuffer));
  }

  function setSpeaking(isSpeaking) {
    speaking = Boolean(isSpeaking);
  }

  return {
    start,
    stop,
    pushAudio,
    setSpeaking,
    isEnabled: () => enabled,
    isReady: () => ready,
    getPid: () => (proc && !proc.killed ? proc.pid : null)
  };
}

module.exports = { createWakeWord };

const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

function findExe(dir, filename) {
  const direct = path.join(dir, filename);
  if (fs.existsSync(direct)) return direct;
  if (!fs.existsSync(dir)) return null;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      const nested = findExe(path.join(dir, entry.name), filename);
      if (nested) return nested;
    }
  }
  return null;
}

const WHISPER_PORT = 18080;

/**
 * Local offline voice: Piper TTS + whisper.cpp STT (warm whisper-server.exe with CLI fallback).
 */
function createVoice({ rootDir, logger }) {
  const absRoot = path.resolve(rootDir);
  const tempDir = path.join(absRoot, '.cache', 'temp');
  const piperExe = path.join(absRoot, 'tools', 'piper', 'piper.exe');
  const piperModel = path.join(absRoot, 'assets', 'voices', 'en_US-ljspeech-medium.onnx');
  const whisperDir = path.join(absRoot, 'tools', 'whisper');
  const whisperModel = path.join(absRoot, 'models', 'whisper', 'ggml-base.en.bin');

  let activePiper = null;
  let activeWhisper = null;
  let whisperServer = null;
  let whisperServerReady = false;

  async function ensureWhisperServer() {
    if (whisperServer && !whisperServer.killed && whisperServerReady) return true;
    const srvExe = findExe(whisperDir, 'whisper-server.exe');
    if (!srvExe || !fs.existsSync(whisperModel)) return false;

    if (!whisperServer || whisperServer.killed) {
      whisperServerReady = false;
      whisperServer = spawn(
        srvExe,
        ['-m', whisperModel, '-t', '6', '--host', '127.0.0.1', '--port', String(WHISPER_PORT)],
        { cwd: path.dirname(srvExe), windowsHide: true, stdio: 'ignore' }
      );
      whisperServer.on('exit', () => {
        whisperServer = null;
        whisperServerReady = false;
      });
    }

    for (let i = 0; i < 15; i++) {
      try {
        const r = await fetch(`http://127.0.0.1:${WHISPER_PORT}/`, { signal: AbortSignal.timeout(400) });
        if (r.ok || r.status === 404) {
          whisperServerReady = true;
          if (logger) logger.info('Started warm whisper-server', { port: WHISPER_PORT, threads: 6 });
          return true;
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 250));
    }
    return false;
  }

  function cancelSpeech() {
    if (activePiper && !activePiper.killed) {
      activePiper.kill();
      activePiper = null;
    }
  }

  async function synthesize(rawText) {
    const text = String(rawText || '')
      .replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim();

    if (!text) return null;
    if (!fs.existsSync(piperExe) || !fs.existsSync(piperModel)) {
      if (logger) logger.warn('Piper binary or voice model missing', { piperExe, piperModel });
      return null;
    }

    fs.mkdirSync(tempDir, { recursive: true });
    const wavPath = path.join(tempDir, `tts-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`);

    try {
      await new Promise((resolve, reject) => {
        const proc = spawn(
          piperExe,
          ['--model', piperModel, '--output_file', wavPath],
          {
            cwd: path.dirname(piperExe),
            windowsHide: true,
            stdio: ['pipe', 'ignore', 'pipe']
          }
        );
        activePiper = proc;
        let stderr = '';
        proc.stderr.on('data', (d) => { stderr += d.toString(); });
        proc.on('error', reject);
        proc.on('close', (code) => {
          if (activePiper === proc) activePiper = null;
          if (code === 0) resolve();
          else reject(new Error(`Piper exited with code ${code}: ${stderr.trim()}`));
        });
        proc.stdin.write(text + '\n');
        proc.stdin.end();
      });

      if (!fs.existsSync(wavPath)) return null;
      return fs.readFileSync(wavPath);
    } catch (err) {
      if (logger) logger.warn('Piper synthesize failed', { error: err.message });
      return null;
    } finally {
      try {
        if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
      } catch {}
    }
  }

  async function transcribeWav(wavBytes) {
    // Prefer warm whisper-server.exe (~818 ms vs ~1,122 ms cold CLI)
    try {
      if (await ensureWhisperServer()) {
        const form = new FormData();
        form.append('file', new Blob([Buffer.from(wavBytes)], { type: 'audio/wav' }), 'mic.wav');
        form.append('response_format', 'json');
        const res = await fetch(`http://127.0.0.1:${WHISPER_PORT}/inference`, {
          method: 'POST',
          body: form,
          signal: AbortSignal.timeout(15000)
        });
        if (res.ok) {
          const data = await res.json();
          const text = (data && data.text ? data.text : '').trim();
          return text;
        }
      }
    } catch (err) {
      if (logger) logger.warn('whisper-server inference failed, falling back to CLI', { error: err.message });
    }

    const whisperExe = findExe(whisperDir, 'whisper-cli.exe') || findExe(whisperDir, 'main.exe');
    if (!whisperExe || !fs.existsSync(whisperModel)) {
      throw new Error('whisper.cpp binary or ggml-base.en.bin model not found.');
    }

    fs.mkdirSync(tempDir, { recursive: true });
    const wavPath = path.join(tempDir, `mic-${Date.now()}-${Math.random().toString(36).slice(2, 7)}.wav`);
    fs.writeFileSync(wavPath, Buffer.from(wavBytes));

    try {
      const stdout = await new Promise((resolve, reject) => {
        const proc = spawn(
          whisperExe,
          ['-m', whisperModel, '-f', wavPath, '-t', '6', '--no-timestamps', '-np', '-l', 'en'],
          {
            cwd: path.dirname(whisperExe),
            windowsHide: true,
            stdio: ['ignore', 'pipe', 'pipe']
          }
        );
        activeWhisper = proc;
        let out = '';
        let err = '';
        proc.stdout.on('data', (d) => { out += d.toString(); });
        proc.stderr.on('data', (d) => { err += d.toString(); });
        proc.on('error', reject);
        proc.on('close', (code) => {
          if (activeWhisper === proc) activeWhisper = null;
          if (code === 0) resolve(out);
          else reject(new Error(`whisper-cli exited with code ${code}: ${err.trim()}`));
        });
      });

      return stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && !/^\[.*\]$/.test(l))
        .join(' ')
        .trim();
    } finally {
      try {
        if (fs.existsSync(wavPath)) fs.unlinkSync(wavPath);
      } catch {}
    }
  }

  function stopAll() {
    cancelSpeech();
    if (activeWhisper && !activeWhisper.killed) {
      activeWhisper.kill();
      activeWhisper = null;
    }
    if (whisperServer && !whisperServer.killed) {
      whisperServer.kill();
      whisperServer = null;
      whisperServerReady = false;
    }
  }

  return {
    ensureWhisperServer,
    synthesize,
    transcribeWav,
    cancelSpeech,
    stopAll
  };
}

module.exports = { createVoice };

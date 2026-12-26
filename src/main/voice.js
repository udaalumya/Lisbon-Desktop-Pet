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

/**
 * Local offline voice: Piper TTS + whisper.cpp STT (CPU).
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

  function cancelSpeech() {
    if (activePiper && !activePiper.killed) {
      activePiper._cancelled = true;
      activePiper.kill();
      activePiper = null;
    }
  }

  async function synthesize(rawText) {
    cancelSpeech();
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

    let cancelled = false;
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
          else if (proc._cancelled) {
            cancelled = true;
            resolve();
          } else {
            reject(new Error(`Piper exited with code ${code}: ${stderr.trim()}`));
          }
        });
        proc.stdin.write(text + '\n');
        proc.stdin.end();
      });

      if (cancelled || !fs.existsSync(wavPath)) return null;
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
          ['-m', whisperModel, '-f', wavPath, '--no-timestamps', '-np', '-l', 'en'],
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
      // Delete recorded audio immediately after transcription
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
  }

  return {
    synthesize,
    transcribeWav,
    cancelSpeech,
    stopAll
  };
}

module.exports = { createVoice };

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { execFile, spawn } = require('child_process');

const COMPONENTS = [
  {
    id: 'llamacpp',
    name: 'llama.cpp (Vulkan GPU + CPU engine, Lite)',
    version: 'b13718',
    sizeLabel: '29.7 MB',
    license: 'MIT',
    note: 'Fast local LLM server in tools\\llama (58x smaller than Ollama).',
    url: 'https://github.com/ggml-org/llama.cpp/releases/download/b13718/llama-b13718-bin-win-vulkan-x64.zip',
    sha256: '5D23E70DFC05201518B05EC7D5B3F475C8A068FEBF9FAF86E79D6D717597F5AF',
    archiveName: 'llama-b13718-bin-win-vulkan-x64.zip'
  },
  {
    id: 'gguf3b',
    name: 'Llama 3.2 3B Instruct GGUF (Q4_K_M, for llama.cpp)',
    version: 'Llama-3.2-3B-Instruct-Q4_K_M',
    sizeLabel: '1,925.8 MB',
    license: 'Llama 3.2 Community License (Built with Llama)',
    note: 'From bartowski/Llama-3.2-3B-Instruct-GGUF. Saved to models\\gguf.',
    url: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf?download=true',
    sha256: '6C1A2B41161032677BE168D354123594C0E6E67D2B9227C84F296AD037C728FF',
    destRel: path.join('models', 'gguf', 'Llama-3.2-3B-Instruct-Q4_K_M.gguf')
  },
  {
    id: 'ollama',
    name: 'Ollama (optional alternative LLM engine)',
    version: 'v0.40.25',
    sizeLabel: '1,725 MB',
    license: 'MIT',
    note: 'Standalone binary extracted to tools\\ollama.',
    url: 'https://github.com/ollama/ollama/releases/download/v0.40.25/ollama-windows-amd64.zip',
    sha256: '200AF8FB0C11526E1F35FFF6302EDD18908E571DA77D30A228EEED49A73B0EC1',
    archiveName: 'ollama-windows-amd64.zip'
  },
  {
    id: 'llama32',
    name: 'Llama 3.2 3B chat model',
    version: 'llama3.2:3b',
    sizeLabel: '~2,000 MB',
    license: 'Llama 3.2 Community License (Built with Llama)',
    note: 'Requires Ollama. Subject to Meta Llama 3.2 Acceptable Use Policy.',
    requires: 'ollama'
  },
  {
    id: 'qwen35',
    name: 'Qwen 3.5 2B chat model',
    version: 'qwen3.5:2b',
    sizeLabel: '~2,700 MB',
    license: 'Apache-2.0',
    note: 'Requires Ollama.',
    requires: 'ollama'
  },
  {
    id: 'piper',
    name: 'Piper TTS + en_US-ljspeech-medium voice',
    version: '2023.11.14-2',
    sizeLabel: '82 MB',
    license: 'MIT (bundles espeak-ng.dll under GPL-3.0; voice: Public Domain)',
    note: 'Offline English female speech synthesis in tools\\piper and assets\\voices.',
    files: [
      {
        url: 'https://github.com/rhasspy/piper/releases/download/2023.11.14-2/piper_windows_amd64.zip',
        sha256: 'F3C58906402B24F3A96D92145F58ACBA6D86C9B5DB896D207F78DC80811EFCEA',
        archiveName: 'piper_windows_amd64.zip'
      },
      {
        url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx?download=true',
        sha256: '6F52A751E2349ABE7A76735EB09DC1875298C77EA2342FFD2FEF79FF81B87F22',
        destRel: path.join('assets', 'voices', 'en_US-ljspeech-medium.onnx')
      },
      {
        url: 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json?download=true',
        sha256: '141D612CC0A95ED7EFC1CA936B845C2364967F2E9217C5DBFCF69FC4D6C65860',
        destRel: path.join('assets', 'voices', 'en_US-ljspeech-medium.onnx.json')
      }
    ]
  },
  {
    id: 'whisper',
    name: 'whisper.cpp (CPU) + base.en model',
    version: 'b5907 / base.en',
    sizeLabel: '150 MB',
    license: 'MIT',
    note: 'Offline speech-to-text for Ctrl+Shift+Space and wake-word commands.',
    files: [
      {
        url: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip',
        sha256: 'ECCA07B277D943E9B9F4712856A144B857271A6B333104E511E1988E80DB582B',
        archiveName: 'whisper-bin-x64.zip'
      },
      {
        url: 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin?download=true',
        sha256: 'A03779C86DF3323075F5E796CB2CE5029F00EC8869EEE3FDFB897AFE36C6D002',
        destRel: path.join('models', 'whisper', 'ggml-base.en.bin')
      }
    ]
  },
  {
    id: 'vosk',
    name: 'Python 3.12.10 Embeddable + Vosk wake word ("Hey Lisbon")',
    version: '3.12.10 / vosk 0.3.45 / small-en-us 0.15',
    sizeLabel: '~65 MB',
    license: 'PSF License (Python) + Apache-2.0 (Vosk & model)',
    note: 'Self-contained in tools\\python and models\\vosk; no system Python needed.',
    files: [
      {
        url: 'https://www.python.org/ftp/python/3.12.10/python-3.12.10-embed-amd64.zip',
        sha256: '4ACBED6DD1C744B0376E3B1CF57CE906F9DC9E95E68824584C8099A63025A3C3',
        archiveName: 'python-3.12.10-embed-amd64.zip'
      },
      {
        url: 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip',
        sha256: '30F26242C4EB449F948E42CB302DD7A686CB29A3423A8367F99FF41780942498',
        archiveName: 'vosk-model-small-en-us-0.15.zip'
      }
    ]
  }
];

const GET_PIP_URL = 'https://bootstrap.pypa.io/get-pip.py';
const GET_PIP_SHA256 = '5E94C07A6EDD97B0253953E677990ADD4F01A9AE5A56EE3FF00FBFA17156985F';

function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toUpperCase()));
    stream.on('error', reject);
  });
}

async function downloadAndVerify(url, destPath, expectedSha256, onProgress) {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath)) {
    const existing = await sha256File(destPath);
    if (existing === expectedSha256.toUpperCase()) {
      return;
    }
    fs.unlinkSync(destPath);
  }

  const res = await fetch(url, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status} downloading ${url}`);
  const total = Number(res.headers.get('content-length') || 0);
  let received = 0;

  const tmpPath = `${destPath}.part`;
  const out = fs.createWriteStream(tmpPath);
  const reader = res.body.getReader();

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      out.write(Buffer.from(value));
      received += value.length;
      if (onProgress && total > 0) {
        onProgress(Math.round((received / total) * 100));
      }
    }
    await new Promise((resolve) => out.end(resolve));
    const actual = await sha256File(tmpPath);
    if (actual !== expectedSha256.toUpperCase()) {
      throw new Error(`SHA-256 mismatch for ${path.basename(destPath)}: expected ${expectedSha256}, got ${actual}`);
    }
    fs.renameSync(tmpPath, destPath);
  } catch (err) {
    try { out.close(); } catch {}
    try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch {}
    throw err;
  }
}

function expandZip(zipPath, destDir, tempDir) {
  fs.mkdirSync(destDir, { recursive: true });
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-Command', `Expand-Archive -Path '${zipPath.replace(/'/g, "''")}' -DestinationPath '${destDir.replace(/'/g, "''")}' -Force`],
      { windowsHide: true, env: { ...process.env, TEMP: tempDir, TMP: tempDir } },
      (err, _out, stderr) => {
        if (err) reject(new Error(stderr || err.message));
        else resolve();
      }
    );
  });
}

function createInstaller({ appRoot, dataDir, logger }) {
  const cacheDir = path.join(appRoot, '.cache');
  const tempDir = path.join(cacheDir, 'temp');

  function getStatus() {
    const hasGguf =
      fs.existsSync(path.join(appRoot, 'models', 'gguf')) &&
      fs.readdirSync(path.join(appRoot, 'models', 'gguf')).some((f) => f.toLowerCase().endsWith('.gguf'));
    return {
      llamacpp: fs.existsSync(path.join(appRoot, 'tools', 'llama', 'llama-server.exe')),
      gguf3b: hasGguf,
      ollama: fs.existsSync(path.join(appRoot, 'tools', 'ollama', 'ollama.exe')),
      piper:
        fs.existsSync(path.join(appRoot, 'tools', 'piper', 'piper.exe')) &&
        fs.existsSync(path.join(appRoot, 'assets', 'voices', 'en_US-ljspeech-medium.onnx')),
      whisper:
        (fs.existsSync(path.join(appRoot, 'tools', 'whisper', 'Release', 'whisper-cli.exe')) ||
          fs.existsSync(path.join(appRoot, 'tools', 'whisper', 'whisper-cli.exe'))) &&
        fs.existsSync(path.join(appRoot, 'models', 'whisper', 'ggml-base.en.bin')),
      vosk:
        (fs.existsSync(path.join(appRoot, 'tools', 'python', 'python.exe')) ||
          fs.existsSync(path.join(appRoot, 'tools', 'venv', 'Scripts', 'python.exe'))) &&
        fs.existsSync(path.join(appRoot, 'models', 'vosk', 'vosk-model-small-en-us-0.15'))
    };
  }

  function needsFirstRun() {
    const st = getStatus();
    return !(st.llamacpp && st.gguf3b) && !st.ollama;
  }

  async function pullOllamaModel(modelTag, emit) {
    const ollamaExe = path.join(appRoot, 'tools', 'ollama', 'ollama.exe');
    if (!fs.existsSync(ollamaExe)) throw new Error('Install Ollama first.');
    const env = {
      ...process.env,
      OLLAMA_HOST: '127.0.0.1:11435',
      OLLAMA_MODELS: path.join(appRoot, 'models', 'ollama'),
      USERPROFILE: path.join(dataDir, 'ollama-home'),
      TEMP: tempDir,
      TMP: tempDir
    };
    fs.mkdirSync(env.OLLAMA_MODELS, { recursive: true });
    fs.mkdirSync(env.USERPROFILE, { recursive: true });

    let srv = null;
    let already = false;
    try {
      const r = await fetch('http://127.0.0.1:11435/api/tags', { signal: AbortSignal.timeout(1000) });
      already = r.ok;
    } catch {}

    if (!already) {
      srv = spawn(ollamaExe, ['serve'], { cwd: path.dirname(ollamaExe), env, windowsHide: true, stdio: 'ignore' });
      await new Promise((r) => setTimeout(r, 2500));
    }

    try {
      emit(`Pulling ${modelTag}...`);
      await new Promise((resolve, reject) => {
        const p = spawn(ollamaExe, ['pull', modelTag], { cwd: path.dirname(ollamaExe), env, windowsHide: true });
        p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`ollama pull ${modelTag} exited ${code}`))));
        p.on('error', reject);
      });
    } finally {
      if (srv && !srv.killed) srv.kill();
    }
  }

  async function installEmbeddableVosk(emit) {
    const pyComp = COMPONENTS.find((c) => c.id === 'vosk');
    const pyZip = path.join(cacheDir, pyComp.files[0].archiveName);
    const voskZip = path.join(cacheDir, pyComp.files[1].archiveName);

    emit('Downloading Python 3.12.10 Embeddable (10.6 MB)...');
    await downloadAndVerify(pyComp.files[0].url, pyZip, pyComp.files[0].sha256);
    emit('Verifying SHA-256 & extracting Python...');
    const pyDir = path.join(appRoot, 'tools', 'python');
    await expandZip(pyZip, pyDir, tempDir);

    // Enable site-packages in python312._pth
    const pthFile = path.join(pyDir, 'python312._pth');
    if (fs.existsSync(pthFile)) {
      const pth = fs.readFileSync(pthFile, 'utf8').replace('#import site', 'import site');
      fs.writeFileSync(pthFile, pth, 'utf8');
    }

    // Bootstrap pip (SHA-256 verified) & install hash-pinned vosk==0.3.45
    const getPipPath = path.join(cacheDir, 'get-pip.py');
    await downloadAndVerify(GET_PIP_URL, getPipPath, GET_PIP_SHA256);
    const pyExe = path.join(pyDir, 'python.exe');
    const pipEnv = { ...process.env, PIP_CACHE_DIR: path.join(cacheDir, 'pip'), TEMP: tempDir, TMP: tempDir };
    fs.mkdirSync(pipEnv.PIP_CACHE_DIR, { recursive: true });
    const reqPath = path.join(__dirname, 'vosk-requirements.txt').replace('app.asar', 'app.asar.unpacked');
    const buildReqPath = path.join(__dirname, 'pip-build-requirements.txt').replace('app.asar', 'app.asar.unpacked');

    emit('Installing pip & hash-verified vosk==0.3.45 into tools\\python...');
    await new Promise((resolve, reject) => {
      execFile(pyExe, [getPipPath, '--no-warn-script-location'], { env: pipEnv, windowsHide: true }, (e) => (e ? reject(e) : resolve()));
    });
    await new Promise((resolve, reject) => {
      execFile(pyExe, ['-m', 'pip', 'install', '--no-warn-script-location', '--require-hashes', '-r', buildReqPath], { env: pipEnv, windowsHide: true }, (e) => (e ? reject(e) : resolve()));
    });
    await new Promise((resolve, reject) => {
      execFile(pyExe, ['-m', 'pip', 'install', '--no-warn-script-location', '--no-build-isolation', '--require-hashes', '-r', reqPath], { env: pipEnv, windowsHide: true }, (e) => (e ? reject(e) : resolve()));
    });

    emit('Downloading Vosk small-en-us model (39.3 MB)...');
    await downloadAndVerify(pyComp.files[1].url, voskZip, pyComp.files[1].sha256);
    emit('Verifying SHA-256 & extracting Vosk model...');
    await expandZip(voskZip, path.join(appRoot, 'models', 'vosk'), tempDir);
  }

  async function installSelected(selectedIds, onProgress) {
    const emit = (msg) => {
      if (logger) logger.info('Setup', { msg });
      if (onProgress) onProgress(msg);
    };

    fs.mkdirSync(cacheDir, { recursive: true });
    fs.mkdirSync(tempDir, { recursive: true });

    for (const id of selectedIds) {
      if (id === 'llamacpp') {
        const c = COMPONENTS.find((x) => x.id === 'llamacpp');
        const zip = path.join(cacheDir, c.archiveName);
        emit('Downloading llama.cpp Vulkan b13718 (29.7 MB)...');
        await downloadAndVerify(c.url, zip, c.sha256, (pct) => emit(`Downloading llama.cpp... ${pct}%`));
        emit('Verifying SHA-256 & extracting llama.cpp...');
        await expandZip(zip, path.join(appRoot, 'tools', 'llama'), tempDir);
      } else if (id === 'gguf3b') {
        const c = COMPONENTS.find((x) => x.id === 'gguf3b');
        emit('Downloading Llama 3.2 3B GGUF (1,925.8 MB)...');
        await downloadAndVerify(c.url, path.join(appRoot, c.destRel), c.sha256, (pct) => emit(`Downloading Llama 3.2 3B GGUF... ${pct}%`));
      } else if (id === 'ollama') {
        const c = COMPONENTS.find((x) => x.id === 'ollama');
        const zip = path.join(cacheDir, c.archiveName);
        emit('Downloading Ollama v0.40.25 (1,725 MB)...');
        await downloadAndVerify(c.url, zip, c.sha256, (pct) => emit(`Downloading Ollama... ${pct}%`));
        emit('Verifying SHA-256 & extracting Ollama...');
        await expandZip(zip, path.join(appRoot, 'tools', 'ollama'), tempDir);
      } else if (id === 'llama32') {
        await pullOllamaModel('llama3.2:3b', emit);
      } else if (id === 'qwen35') {
        await pullOllamaModel('qwen3.5:2b', emit);
      } else if (id === 'piper') {
        const c = COMPONENTS.find((x) => x.id === 'piper');
        const zip = path.join(cacheDir, c.files[0].archiveName);
        emit('Downloading Piper TTS (21.4 MB)...');
        await downloadAndVerify(c.files[0].url, zip, c.files[0].sha256);
        await expandZip(zip, path.join(appRoot, 'tools'), tempDir);
        emit('Downloading English female voice (60.6 MB)...');
        for (const f of c.files.slice(1)) {
          await downloadAndVerify(f.url, path.join(appRoot, f.destRel), f.sha256);
        }
      } else if (id === 'whisper') {
        const c = COMPONENTS.find((x) => x.id === 'whisper');
        const zip = path.join(cacheDir, c.files[0].archiveName);
        emit('Downloading whisper.cpp b5907 (8.7 MB)...');
        await downloadAndVerify(c.files[0].url, zip, c.files[0].sha256);
        await expandZip(zip, path.join(appRoot, 'tools', 'whisper'), tempDir);
        emit('Downloading Whisper base.en model (141.1 MB)...');
        await downloadAndVerify(c.files[1].url, path.join(appRoot, c.files[1].destRel), c.files[1].sha256, (pct) => emit(`Downloading base.en... ${pct}%`));
      } else if (id === 'vosk') {
        await installEmbeddableVosk(emit);
      }
    }
    emit('Setup complete!');
    return getStatus();
  }

  return {
    COMPONENTS,
    getStatus,
    needsFirstRun,
    installSelected
  };
}

module.exports = { createInstaller, COMPONENTS };

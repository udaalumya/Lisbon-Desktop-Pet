# Lisbon Desktop Pet

An offline 2D desktop companion for Windows built with Electron, plain
HTML/CSS/JavaScript, local Ollama, Piper TTS, whisper.cpp, and Vosk.

## Features
- **Always-on-top transparent character**: click-through, multi-monitor & DPI support, 50–200% resize.
- **Offline AI chat & memory**: local Ollama (`llama3.2:3b` or `qwen3.5:2b`), `remember ...` / `forget ...`, and Memory viewer. Built with Llama (when using Llama 3.2).
- **Offline voice**: Piper female English TTS (0–100% volume, interruptible) and `whisper.cpp` (`base.en`, CPU) via `Ctrl+Shift+Space`.
- **Offline wake word**: `"Hey Lisbon"` via Vosk limited grammar on CPU (tray toggle, mic indicator, ignored while speaking).
- **Reactions & system control**: time-of-day greetings, idle sleep, unlock wave, code-parsed reminders, sitting on the active window, fullscreen Do Not Disturb, system volume, DDC/CI monitor brightness, and Start menu / Store / portable app open & safe close.
- **Work Mode**: tray toggle that unloads the model immediately and runs Ollama on CPU only (`num_gpu: 0`).

## System Requirements
- **Tested on**: Windows 11 (64-bit), Intel Core i5-10400F, 32 GB RAM, NVIDIA GTX 1650 (4 GB VRAM).
- **Estimates for other PCs**:
  - OS: Windows 10/11 (64-bit)
  - RAM: 8 GB minimum for CPU/small models (16 GB+ recommended)
  - Disk space: ~250 MB for the app itself, plus ~4–6 GB if you download all optional AI/voice tools and models
  - GPU: Optional NVIDIA GPU with 4 GB+ VRAM (CPU-only works in Work Mode)

## For Users

1. **Download**:
   - **Installer**: `Lisbon-Setup.exe` (per-user install, no admin required, choose any writable folder). Updating or uninstalling preserves your `data\` and `models\` folders.
   - **Portable Zip**: `Lisbon-0.2.0-win.zip` (extract to any folder and run `Lisbon.exe`).
2. **Windows SmartScreen Warning**:
   Because this is an unsigned open-source release, Windows SmartScreen may show *"Windows protected your PC"*. Click **More info → Run anyway** to launch.
3. **First-Run Setup (Optional Downloads)**:
   On first launch, Lisbon offers to download the optional offline engines into the app folder (all verified by SHA-256):
   - Ollama `v0.40.25`: `~1,725 MB` (MIT)
   - Chat model `llama3.2:3b`: `~2,000 MB` (Llama 3.2 Community License — Built with Llama) or `qwen3.5:2b`: `~2,700 MB` (Apache-2.0)
   - Piper TTS + `en_US-ljspeech-medium` voice: `~82 MB` (MIT; bundles `espeak-ng.dll` under GPL-3.0; voice Public Domain)
   - `whisper.cpp` + `ggml-base.en.bin`: `~150 MB` (MIT)
   - Python 3.12.10 Embeddable + Vosk `0.3.45` + `vosk-model-small-en-us-0.15`: `~65 MB` (PSF / Apache-2.0)

## For Developers

1. Install Node.js (v22+) on Windows.
2. Run `setup.bat` to install npm dependencies into `node_modules\` (caches kept in `.cache\`).
3. Run `start.bat` to launch Lisbon in dev mode (or pass `--dev` / `LISBON_DEV=1` to show the **Debug State** menu).
4. Build the Windows zip and NSIS installer (`dist\Lisbon-0.2.0-win.zip` and `dist\Lisbon-Setup.exe`):
   ```cmd
   set ELECTRON_BUILDER_CACHE=.cache\electron-builder
   npm run dist
   ```

## Licence
- **Source code**: **MIT** (see [LICENSE](LICENSE)).
- **Character art** (`assets/sprites/miko.png`, `assets/tray-icon.png`): **All Rights Reserved** — forks and redistributed copies of Lisbon may include the character art unchanged as part of Lisbon, but no other use is permitted (see [LICENSE](LICENSE)).
- **Third-party software & models**: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).

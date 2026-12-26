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
   - **Portable Zip**: `Lisbon-0.1.0-win.zip` (extract to any folder and run `Lisbon.exe`).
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
4. Build the Windows zip and NSIS installer (`dist\Lisbon-0.1.0-win.zip` and `dist\Lisbon-Setup.exe`):
   ```cmd
   set ELECTRON_BUILDER_CACHE=.cache\electron-builder
   npm run dist
   ```

## Licence
- **Source code**: **MIT** (see [LICENSE](LICENSE)).
- **Character art** (`assets/sprites/miko.png`, `assets/tray-icon.png`): **All Rights Reserved** — forks and redistributed copies of Lisbon may include the character art unchanged as part of Lisbon, but no other use is permitted (see [LICENSE](LICENSE)).
- **Third-party software & models**: see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md).


# Lisbon 🐾
### Your intelligent desktop companion

Lisbon is an AI-powered Windows desktop companion built with Electron. Designed to feel more like a personal companion than a traditional chatbot, Lisbon lives on your desktop, communicates through voice and text, remembers useful information, reacts to interactions, and helps you with everyday tasks.

## ✨ Features

### 🐾 Desktop Companion
- Transparent, frameless, always-on-top character window.
- Interactive character with sitting, standing, walking, idle, sleeping, and talking states.
- Drag interactions and desktop positioning.
- Procedural animations including breathing, blinking, transitions, and expressive reactions.
- System tray integration and companion controls.

### 🧠 AI Conversation
- Hybrid AI architecture combining local processing and cloud AI.
- OpenRouter integration for advanced AI conversations.
- Local JavaScript intent classification for simple interactions.
- Short, context-aware responses.
- Conversation history and contextual memory retrieval.

### 💾 Long-Term Memory
- SQLite-powered persistent memory.
- Stores useful personal information, preferences, projects, and conversation context.
- Memory retrieval for relevant questions.
- Memory management interface for viewing, editing, and deleting saved information.
- Legacy JSON migration support.

### 🎙️ Voice Interaction
- Voice input and speech interaction.
- Wake-word and microphone functionality.
- Voice activity and listening-state animations.
- Piper text-to-speech integration.
- Vosk-based speech recognition support.

### ⚡ Productivity and PC Assistance
- Application discovery and launching.
- Reminders and personal assistance.
- System information and monitoring.
- Context-aware assistance for everyday tasks.
- Discover Lisbon guide with supported commands and capabilities.

### 📊 AI Usage and Diagnostics
- OpenRouter usage tracking.
- Token and estimated cost monitoring.
- Local versus cloud request statistics.
- Configurable AI routing preferences.
- Centralized application logs and diagnostics.
- Log viewing, export, and management interface.

## 🛠️ Technology Stack

| Component | Technology |
|---|---|
| Desktop framework | Electron |
| Application logic | JavaScript / Node.js |
| User interface | HTML, CSS, JavaScript |
| Database | SQLite (`node:sqlite`) |
| Cloud AI | OpenRouter |
| Local routing | JavaScript intent classifier |
| Speech recognition | Vosk |
| Text-to-speech | Piper |
| Character rendering | HTML Canvas |
| Platform | Windows |

## 🏗️ Architecture

Lisbon uses an Electron main-process and renderer-process architecture.

- **Main process:** Application lifecycle, system integration, AI routing, database access, voice services, and application controls.
- **Preload:** Secure communication between the renderer and main process.
- **Renderer:** Character rendering, animations, chat interface, settings, and memory management.
- **Database:** Persistent conversations, memories, preferences, reminders, and AI usage records.

### Hybrid AI Architecture

Lisbon separates simple interactions from tasks requiring advanced AI.

1. Local JavaScript handles deterministic commands, simple interactions, and supported memory retrieval.
2. A local conversational AI layer is planned for normal conversation.
3. OpenRouter provides advanced AI capabilities for complex reasoning, coding, debugging, and research.

The local conversational AI integration is an ongoing development area. Ollama should not be considered active until its integration and testing are completed.

## 📁 Project Structure

```text
Lisbon/
├── assets/
│   ├── sprites/
│   └── tray-icon.png
├── data/
│   └── sprites/
├── src/
│   ├── main/
│   │   ├── brain.js
│   │   ├── behaviour.js
│   │   ├── db.js
│   │   ├── memory.js
│   │   ├── memory-qa.js
│   │   ├── router.js
│   │   ├── usage.js
│   │   ├── voice.js
│   │   └── logger.js
│   └── renderer/
│       ├── sprite.js
│       ├── renderer.js
│       ├── discover.html
│       ├── memory.html
│       └── settings.html
├── main.js
├── preload.js
└── package.json
```

*This is a simplified overview; additional project files and modules are omitted.*

## 🚀 Getting Started

### Requirements
- Windows 10 or Windows 11.
- Node.js and npm.
- Git.

### Clone the repository

```bash
git clone https://github.com/udaalumya/Lisbon.git
cd Lisbon
```

### Install dependencies

```bash
npm install
```

### Run in development

Use the development start command defined in `package.json`.

## 🔐 Security

Lisbon is designed with security and privacy in mind.

- OpenRouter API credentials are stored using Electron `safeStorage`.
- Renderer processes do not directly access API secrets.
- Preload provides a controlled bridge between application processes.
- SQLite stores application data locally.
- System actions should use controlled, allowlisted operations rather than unrestricted AI-generated shell commands.

## 🗺️ Development Roadmap

- [x] Electron desktop companion foundation.
- [x] Character states and procedural animation improvements.
- [x] OpenRouter integration.
- [x] SQLite persistence and legacy data migration.
- [x] Hybrid JavaScript intent routing.
- [x] Long-term personal memory retrieval.
- [x] Personal Data Management interface.
- [x] Discover Lisbon capability guide.
- [x] Centralized logging and diagnostics.
- [ ] Ollama-powered local conversational AI.
- [ ] Improved expressive character artwork and animations.
- [ ] Further improvements to contextual memory and conversation intelligence.
- [ ] Expanded productivity and personal assistant capabilities.

## 🤝 Contributing

Lisbon is an evolving project. Contributions, suggestions, bug reports, and feature ideas are welcome.

## 📄 License

Refer to the repository's LICENSE file for licensing information.
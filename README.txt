Lisbon desktop pet (Windows)

Setup:
  Run setup.bat once to install dependencies locally inside this folder.

Run:
  Double-click start.bat (or run start.bat from a terminal).

Controls:
  - Left-click Lisbon: open/close chat input
  - Drag Lisbon: pick up and move across screens
  - Right-click Lisbon or Tray icon: Mute, Settings, Show/Hide, Quit


LISBON OPENROUTER UPDATE

This bundle contains updated files based on the source files you uploaded.

Replace these files in your repository:
- main.js
- preload.js
- src/main/brain.js
- src/main/installer.js
- src/renderer/settings.html
- src/renderer/settings.js

What changed:
- General AI chat now uses OpenRouter Chat Completions.
- API keys are encrypted with Electron safeStorage and stored under data/openrouter-api-key.enc.
- The renderer never receives the saved API key; it receives only a configured flag and masked suffix.
- Settings includes save, test, remove, show/hide key, and model ID controls.
- Ollama is removed from startup and the first-run installer component list. Piper, Whisper, and Vosk remain.
- Existing local commands, reminders, memory, voice transcription, and TTS paths are retained.

IMPORTANT:
1. Back up your repository before replacing files.
2. Keep your existing package.json and other source files unchanged.
3. The OpenRouter key is not included in this bundle. Add it in Lisbon Settings after launch.
4. Run `node --check main.js`, `node --check preload.js`, and checks on the changed JS files.
5. Test chat, memory, reminders, voice, app launching, and setup on a copy before release.
6. `src/main/ollama.js` may remain in the repository as an unused file; it is no longer imported or started by main.js.

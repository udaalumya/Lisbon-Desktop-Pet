# Miko desktop pet: build spec

## Goal
An original 2D character that lives above other windows on Windows, moves on its
own, chats, listens, speaks, remembers and reacts.

PC: i5-10400F, 32 GB RAM, GTX 1650 (4 GB VRAM).

## Starting point
The folder holds v0.1: main.js (window, movement, chat, memory), preload.js,
renderer.js, index.html (SVG placeholder). It has only had a syntax check.
`npm start` downloaded Electron and then returned to the prompt; the cause is unknown.
v0.1 calls a paid cloud API and has Hinglish lines. Remove both.

## Storage (hard requirement)
Use relative paths inside the project root (quote paths if the folder name has a space).
Nothing this project installs or downloads may go to C:. Use relative paths.

| What | Where / how |
|---|---|
| npm cache | .npmrc: cache=.cache/npm |
| Electron download cache | set electron_config_cache=.cache\electron before npm install |
| App data, session, logs | app.setPath for userData, sessionData, logs into data\ before ready |
| Temp files | TEMP and TMP = .cache\temp |
| Ollama | standalone ollama-windows-amd64.zip into tools\ollama (not OllamaSetup.exe) |
| Ollama models | OLLAMA_MODELS = models\ollama |
| Ollama config and keys | USERPROFILE = data\ollama-home, for the Ollama process only |
| Ollama port | OLLAMA_HOST = 127.0.0.1:11435, to avoid any other install |
| Piper, voices, whisper.cpp, models | tools\ and models\ |
| Any Python package | virtual environment in tools\, pip cache in .cache\pip |

- Provide setup.bat (downloads and installs) and start.bat (runs). Both set these
  variables for their own process only, never system-wide.
- After each phase, check the user profile folders on C: for new project files and
  report them. If something cannot be kept on E:, stop and ask.
- Add .cache, data, models, tools and node_modules to .gitignore.

## Character
Name: Miko. Cheeky but kind, curious, a little lazy. Teases lightly, never insults
or swears. Replies in 1-2 short sentences. Keep this prompt in an editable
file, persona.txt.

## Structure
- src/main/: window, behaviour, brain, memory, voice, reactions (one module each)
- src/renderer/: sprite, bubble, chat input, settings
- assets/sprites/, assets/voices/, models/

## Phase 1: stable base
- Find why the app exits. Log errors, renderer crashes and child process crashes
  to a log file.
- Tray icon: show/hide, mute, settings, quit. Allow only one running copy.
- Transparent areas pass clicks through. Works with display scaling and two monitors.
Done when: it runs for 1 hour, drag and drop works, Quit leaves no process behind.

## Phase 2: look and actions
- States: idle, walk, sit, sleep, held, fall, land, talk, think.
- Sprite sheets: transparent PNG, 256x256 frames, one row per state, settings in
  sprites.json (frames, fps, loop). Mirror walk for the other direction.
- Use a clearly labelled placeholder until final art is supplied. No copied characters.
Done when: each state can be triggered from a debug menu and replacing the PNG
needs no code change.

## Phase 3: brain and memory
- Ollama at http://127.0.0.1:11435/api/chat (project's own Ollama), model name in settings, thinking off.
- Compare qwen3.5:2b and llama3.2:3b with 20 test messages: speed, staying in
  character, GPU memory. The user picks.
- Memory in data\ inside the project: facts and the last 12 messages. "remember ..." and
  "forget ..." commands, plus a screen to view and delete facts.
- Write safely (temporary file, then rename). Clear message if Ollama is not running.
Done when: a fact survives a restart and chat works with the internet off.

## Phase 4: voice
- Speaking: Piper with an English voice. Interruptible, with mute.
- Listening: whisper.cpp, base.en, on the CPU. Ctrl+Shift+Space starts and stops
  recording. The mic is off otherwise, with a visible indicator when on.
  Delete audio after transcription.
Done when: a spoken question gets a spoken answer offline. Report the delay.

## Phase 5: reactions
- Time of day greetings, user idle (Miko sleeps), screen unlock (Miko waves).
- Reminders: "remind me in 20 minutes to drink water", parsed in code, not by the model.
- Sit on top of the active window, and fall if it moves or closes. Read only window
  position and size, never its contents.
- Do not disturb: hide or stay quiet when an app is full screen.
Done when: each reaction can be tested and switched off in settings.

## Phase 6: wake word and system control
- Wake word: "Hey Lisbon", offline on CPU using Vosk with a limited grammar.
  Tray toggle to switch off, visible indicator while mic is on, keep no audio,
  and ignore mic while Lisbon is speaking.
- System commands (parsed in code, never by the AI model):
  - System volume: up, down, set to N%, mute, unmute.
  - Monitor brightness: up, down, set to N% via DDC/CI (report if unsupported).
  - Open and close apps from a user-editable allow-list in settings.
- Safety: close apps normally (never force-kill), ask for confirmation before
  closing anything, never close system processes, no shutdown or file deletion.
Done when: each command works, idle CPU and false wake-ups are measured.

## Not included
Screen reading, cloud sync, mobile.

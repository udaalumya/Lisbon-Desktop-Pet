# Miko: rules for agents

Read SPEC.md before doing anything. It is the source of truth.

- Build one phase at a time. Show a plan and wait for approval before coding.
- After each phase, run the app, check every "Done when" item, report what passed
  and what you could not test, then stop.
- Target: Windows, Electron, plain HTML/CSS/JavaScript. No UI framework.
- Keep contextIsolation on and nodeIntegration off. Renderer talks through preload.js.
- No paid or cloud AI APIs. Everything runs on this PC.
- English only.
- Pin dependency versions. Ask before adding a dependency or downloading a model.
- Check current official docs for Electron, Ollama, Piper and whisper.cpp
  instead of relying on memory. Check licences before bundling anything.
- Never delete or overwrite the user's memory file during development.
- Keep every install, model, cache and data file inside the project folder on E:.
  Follow Storage in SPEC.md before running any install or download command.

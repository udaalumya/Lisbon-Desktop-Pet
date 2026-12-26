# Third-Party Notices

Lisbon's own source code is licensed under the MIT License (see `LICENSE`).
The following third-party software, tools, voices, and models are either used
during build/runtime or optionally downloaded by the user on first run.

## Bundled / Build Dependencies

| Component | Version | Licence | Source |
|---|---|---|---|
| Electron | 45.8.2 | MIT | https://github.com/electron/electron |
| electron-builder (dev/build only) | 26.18.0 | MIT | https://github.com/electron-userland/electron-builder |

## Optional Runtime Tools & Models (Downloaded on First Run)

These are **not** bundled in the repository or release archive. When you choose
to download them in First-Run Setup or `setup.bat`, they are placed into your
local app folder and governed by their own licences:

| Component | Version / Tag | Approx. Size | Licence | Notes |
|---|---|---|---|---|
| llama.cpp (`llama-b13718-bin-win-vulkan-x64.zip`) | b13718 | ~29.7 MB | MIT | https://github.com/ggml-org/llama.cpp |
| Llama 3.2 3B GGUF (`Llama-3.2-3B-Instruct-Q4_K_M.gguf`) | Q4_K_M | 1,925.8 MB | Llama 3.2 Community License | From `bartowski/Llama-3.2-3B-Instruct-GGUF`, Built with Llama |
| Ollama (`ollama-windows-amd64.zip`) | v0.40.25 | ~1,725 MB | MIT | https://github.com/ollama/ollama |
| Llama 3.2 3B (`llama3.2:3b`) | 3B | ~2,000 MB | Llama 3.2 Community License | Built with Llama (see notice below) |
| Qwen 3.5 2B (`qwen3.5:2b`) | 2B | ~2,700 MB | Apache-2.0 | https://ollama.com/library/qwen3.5 |
| Piper TTS (`piper_windows_amd64.zip`) | 2023.11.14-2 | ~21.4 MB | MIT | https://github.com/rhasspy/piper |
| — `espeak-ng.dll` (bundled inside Piper) | — | (included) | **GPL-3.0** | https://github.com/espeak-ng/espeak-ng |
| — `onnxruntime.dll` (bundled inside Piper) | — | (included) | MIT | https://github.com/microsoft/onnxruntime |
| Piper Voice (`en_US-ljspeech-medium`) | medium | ~60.6 MB | Public Domain (CC0 / LJSpeech) | https://huggingface.co/rhasspy/piper-voices |
| whisper.cpp (`whisper-bin-x64.zip`) | b5907 | ~8.7 MB | MIT | https://github.com/ggml-org/whisper.cpp |
| Whisper `base.en` (`ggml-base.en.bin`) | base.en | ~141.1 MB | MIT | https://huggingface.co/ggerganov/whisper.cpp |
| Python Embeddable (`python-3.12.10-embed-amd64.zip`) | 3.12.10 | ~10.6 MB | PSF License (v2) | https://www.python.org |
| Vosk (`vosk`) & `vosk-model-small-en-us-0.15` | 0.3.45 / 0.15 | ~55 MB total | Apache-2.0 | https://alphacephei.com/vosk/ |
| Vosk Python deps (`cffi`, `requests`, `srt`, `tqdm`, `urllib3`, `websockets`, `certifi`, `pycparser`, `idna`, `charset-normalizer`, `colorama`) | pinned with SHA-256 in `src/main/vosk-requirements.txt` | (included) | MIT / Apache-2.0 / BSD-3-Clause / MPL-2.0 | Installed into `tools\python` or `tools\venv` |

## Llama 3.2 Community License Notice

Built with Llama. If you choose to download and use `llama3.2:3b`, your use is
subject to the **Llama 3.2 Community License Agreement**
(https://www.llama.com/llama3_2/license/), including:
- Attribution: *"Built with Llama"* must be retained in related documentation
  or user interfaces where Llama 3.2 is used.
- Acceptable Use Policy applies (https://www.llama.com/llama3_2/use-policy/).
- Commercial threshold: entities with >700 million monthly active users must
  request a separate license from Meta.

## GPL-3.0 Notice for `espeak-ng.dll`

The standalone `piper_windows_amd64.zip` binary archive includes `espeak-ng.dll`,
which is licensed under the **GNU General Public License v3.0 (GPL-3.0)**.
Lisbon communicates with `piper.exe` strictly as a separate external process
over standard I/O when the user chooses to download Piper. Source code for
`espeak-ng` is available at https://github.com/espeak-ng/espeak-ng.

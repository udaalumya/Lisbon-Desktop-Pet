@echo off
setlocal
set "ROOT=%~dp0"
if "%ROOT:~-1%"=="\" set "ROOT=%ROOT:~0,-1%"

if not exist "%ROOT%\.cache\npm" mkdir "%ROOT%\.cache\npm"
if not exist "%ROOT%\.cache\electron" mkdir "%ROOT%\.cache\electron"
if not exist "%ROOT%\.cache\temp" mkdir "%ROOT%\.cache\temp"
if not exist "%ROOT%\data\logs" mkdir "%ROOT%\data\logs"
if not exist "%ROOT%\data\ollama-home" mkdir "%ROOT%\data\ollama-home"
if not exist "%ROOT%\models\ollama" mkdir "%ROOT%\models\ollama"
if not exist "%ROOT%\models\whisper" mkdir "%ROOT%\models\whisper"
if not exist "%ROOT%\tools\ollama" mkdir "%ROOT%\tools\ollama"
if not exist "%ROOT%\tools\piper" mkdir "%ROOT%\tools\piper"
if not exist "%ROOT%\tools\whisper" mkdir "%ROOT%\tools\whisper"
if not exist "%ROOT%\assets\voices" mkdir "%ROOT%\assets\voices"

set "TEMP=%ROOT%\.cache\temp"
set "TMP=%ROOT%\.cache\temp"
set "electron_config_cache=%ROOT%\.cache\electron"
set "npm_config_cache=%ROOT%\.cache\npm"

cd /d "%ROOT%"
call npm install
if errorlevel 1 (
  echo npm install failed with exit code %errorlevel%.
  exit /b %errorlevel%
)

if not exist "%ROOT%\tools\ollama\ollama.exe" (
  echo Downloading standalone Ollama into tools\ollama...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; $rel=Invoke-RestMethod -Uri 'https://api.github.com/repos/ollama/ollama/releases/latest' -Headers @{'User-Agent'='lisbon-pet'}; $a=$rel.assets | Where-Object {$_.name -eq 'ollama-windows-amd64.zip'} | Select-Object -First 1; Invoke-WebRequest -Uri $a.browser_download_url -OutFile '%ROOT%\.cache\ollama-windows-amd64.zip' -UseBasicParsing; Expand-Archive -Path '%ROOT%\.cache\ollama-windows-amd64.zip' -DestinationPath '%ROOT%\tools\ollama' -Force"
)

if not exist "%ROOT%\tools\piper\piper.exe" (
  echo Downloading Piper TTS into tools\piper...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; $rel=Invoke-RestMethod -Uri 'https://api.github.com/repos/rhasspy/piper/releases/latest' -Headers @{'User-Agent'='lisbon-pet'}; $a=$rel.assets | Where-Object {$_.name -eq 'piper_windows_amd64.zip'} | Select-Object -First 1; Invoke-WebRequest -Uri $a.browser_download_url -OutFile '%ROOT%\.cache\piper_windows_amd64.zip' -UseBasicParsing; Expand-Archive -Path '%ROOT%\.cache\piper_windows_amd64.zip' -DestinationPath '%ROOT%\tools' -Force"
)

if not exist "%ROOT%\assets\voices\en_US-ljspeech-medium.onnx" (
  echo Downloading Piper English female voice...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx?download=true' -OutFile '%ROOT%\assets\voices\en_US-ljspeech-medium.onnx' -UseBasicParsing; Invoke-WebRequest -Uri 'https://huggingface.co/rhasspy/piper-voices/resolve/main/en/en_US/ljspeech/medium/en_US-ljspeech-medium.onnx.json?download=true' -OutFile '%ROOT%\assets\voices\en_US-ljspeech-medium.onnx.json' -UseBasicParsing"
)

if not exist "%ROOT%\tools\whisper\Release\whisper-cli.exe" (
  echo Downloading whisper.cpp into tools\whisper...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip' -OutFile '%ROOT%\.cache\whisper-bin-x64.zip' -UseBasicParsing; Expand-Archive -Path '%ROOT%\.cache\whisper-bin-x64.zip' -DestinationPath '%ROOT%\tools\whisper' -Force"
)

if not exist "%ROOT%\models\whisper\ggml-base.en.bin" (
  echo Downloading whisper.cpp base.en model...
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-base.en.bin?download=true' -OutFile '%ROOT%\models\whisper\ggml-base.en.bin' -UseBasicParsing"
)

if not exist "%ROOT%\tools\venv\Scripts\python.exe" (
  echo Creating Python venv in tools\venv and installing vosk...
  set "PIP_CACHE_DIR=%ROOT%\.cache\pip"
  if not exist "%ROOT%\.cache\pip" mkdir "%ROOT%\.cache\pip"
  python -m venv "%ROOT%\tools\venv"
  call "%ROOT%\tools\venv\Scripts\pip.exe" install --no-warn-script-location vosk==0.3.45
)

if not exist "%ROOT%\models\vosk\vosk-model-small-en-us-0.15" (
  echo Downloading Vosk small-en-us model...
  if not exist "%ROOT%\models\vosk" mkdir "%ROOT%\models\vosk"
  powershell -NoProfile -ExecutionPolicy Bypass -Command "$ProgressPreference='SilentlyContinue'; Invoke-WebRequest -Uri 'https://alphacephei.com/vosk/models/vosk-model-small-en-us-0.15.zip' -OutFile '%ROOT%\.cache\vosk-model-small-en-us-0.15.zip' -UseBasicParsing; Expand-Archive -Path '%ROOT%\.cache\vosk-model-small-en-us-0.15.zip' -DestinationPath '%ROOT%\models\vosk' -Force"
)

echo Setup complete.

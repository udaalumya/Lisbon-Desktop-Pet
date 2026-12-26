window.MikoMic = (() => {
  function downsampleTo16k(samples, inputRate) {
    if (inputRate === 16000) return samples;
    const ratio = inputRate / 16000;
    const outLen = Math.floor(samples.length / ratio);
    const out = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const start = Math.floor(i * ratio);
      const end = Math.min(samples.length, Math.floor((i + 1) * ratio));
      let sum = 0;
      for (let j = start; j < end; j++) sum += samples[j];
      out[i] = sum / Math.max(1, end - start);
    }
    return out;
  }

  function floatToInt16Bytes(floatSamples) {
    const out = new Int16Array(floatSamples.length);
    for (let i = 0; i < floatSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, floatSamples[i]));
      out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
    }
    return new Uint8Array(out.buffer);
  }

  function encodeWav16k(floatSamples) {
    const pcmLen = floatSamples.length * 2;
    const buf = new ArrayBuffer(44 + pcmLen);
    const view = new DataView(buf);
    const writeStr = (off, s) => {
      for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
    };
    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + pcmLen, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true);
    view.setUint16(22, 1, true);
    view.setUint32(24, 16000, true);
    view.setUint32(28, 32000, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, pcmLen, true);

    let offset = 44;
    for (let i = 0; i < floatSamples.length; i++) {
      const s = Math.max(-1, Math.min(1, floatSamples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }
    return new Uint8Array(buf);
  }

  function createMicController(indicatorEl, { onResult, onError, onStateChange }) {
    let recording = false;
    let stream = null;
    let audioCtx = null;
    let source = null;
    let processor = null;
    let chunks = [];
    let autoTimer = null;

    function setRecordingFlag(val) {
      recording = val;
      indicatorEl.hidden = !val;
      if (onStateChange) onStateChange(val);
    }

    async function start(autoStopMs = 0) {
      if (recording) return;
      setRecordingFlag(true);
      chunks = [];

      let heardSpeech = false;
      let lastSoundAt = Date.now();

      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true
          }
        });
        audioCtx = new AudioContext();
        await audioCtx.audioWorklet.addModule('pcm-worklet.js');
        if (!recording) {
          await cleanup();
          return;
        }
        source = audioCtx.createMediaStreamSource(stream);
        processor = new AudioWorkletNode(audioCtx, 'pcm-capture');
        processor.port.onmessage = (e) => {
          if (!recording) return;
          const data = e.data instanceof Float32Array ? e.data : new Float32Array(e.data);
          chunks.push(data);
          if (autoStopMs > 0) {
            let peak = 0;
            for (let i = 0; i < data.length; i += 8) {
              const a = Math.abs(data[i]);
              if (a > peak) peak = a;
            }
            if (peak > 0.02) {
              heardSpeech = true;
              lastSoundAt = Date.now();
            } else if (heardSpeech && Date.now() - lastSoundAt > 1200) {
              stopAndProcess();
            }
          }
        };
        source.connect(processor);

        if (autoStopMs > 0) {
          autoTimer = setTimeout(() => {
            if (recording) stopAndProcess();
          }, autoStopMs);
        }
      } catch (err) {
        await cleanup();
        setRecordingFlag(false);
        if (onError) onError(err);
      }
    }

    async function cleanup() {
      if (autoTimer) {
        clearTimeout(autoTimer);
        autoTimer = null;
      }
      if (processor) {
        processor.disconnect();
        if (processor.port) processor.port.onmessage = null;
        processor.onaudioprocess = null;
        processor = null;
      }
      if (source) {
        source.disconnect();
        source = null;
      }
      if (stream) {
        for (const track of stream.getTracks()) track.stop();
        stream = null;
      }
      const rate = audioCtx ? audioCtx.sampleRate : 16000;
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }
      return rate;
    }

    async function stopAndProcess() {
      if (!recording) return;
      setRecordingFlag(false);

      const sampleRate = await cleanup();
      const totalLen = chunks.reduce((acc, c) => acc + c.length, 0);
      const merged = new Float32Array(totalLen);
      let pos = 0;
      for (const c of chunks) {
        merged.set(c, pos);
        pos += c.length;
      }
      chunks = [];

      if (totalLen < sampleRate * 0.25) {
        if (onResult) onResult({ empty: true });
        return;
      }

      const wav = encodeWav16k(downsampleTo16k(merged, sampleRate));
      if (onResult) await onResult({ wav });
    }

    async function toggle() {
      if (recording) {
        await stopAndProcess();
      } else {
        await start(0);
      }
    }

    async function recordOnce(maxMs = 5000) {
      if (recording) return;
      await start(maxMs);
    }

    return { toggle, recordOnce, isRecording: () => recording };
  }

  function createWakeListener(indicatorEl, { onPcm, onError }) {
    let active = false;
    let paused = false;
    let stream = null;
    let audioCtx = null;
    let source = null;
    let processor = null;

    async function start() {
      if (active) return;
      active = true;
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: {
            channelCount: 1,
            echoCancellation: true,
            noiseSuppression: true
          }
        });
        if (!active) {
          for (const t of stream.getTracks()) t.stop();
          stream = null;
          return;
        }
        indicatorEl.hidden = false;
        audioCtx = new AudioContext();
        await audioCtx.audioWorklet.addModule('pcm-worklet.js');
        if (!active) {
          await stop();
          return;
        }
        source = audioCtx.createMediaStreamSource(stream);
        processor = new AudioWorkletNode(audioCtx, 'pcm-capture');
        processor.port.onmessage = (e) => {
          if (!active || paused) return;
          const data = e.data instanceof Float32Array ? e.data : new Float32Array(e.data);
          const down = downsampleTo16k(data, audioCtx.sampleRate);
          if (down.length > 0 && onPcm) {
            onPcm(floatToInt16Bytes(down));
          }
        };
        source.connect(processor);
      } catch (err) {
        await stop();
        if (onError) onError(err);
      }
    }

    async function stop() {
      active = false;
      indicatorEl.hidden = true;
      if (processor) {
        processor.disconnect();
        if (processor.port) processor.port.onmessage = null;
        processor.onaudioprocess = null;
        processor = null;
      }
      if (source) {
        source.disconnect();
        source = null;
      }
      if (stream) {
        for (const t of stream.getTracks()) t.stop();
        stream = null;
      }
      if (audioCtx) {
        await audioCtx.close().catch(() => {});
        audioCtx = null;
      }
    }

    function setPaused(p) {
      paused = Boolean(p);
    }

    return { start, stop, setPaused };
  }

  return { createMicController, createWakeListener };
})();

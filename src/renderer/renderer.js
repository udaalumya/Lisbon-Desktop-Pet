const el = (id) => document.getElementById(id);
const petEl = el('pet');
const spriteCanvas = el('sprite');
const bubbleEl = el('bubble');
const inputEl = el('input');
const micIndicatorEl = el('mic-indicator');
const wakeIndicatorEl = el('wake-indicator');
const workBadgeEl = el('work-badge');

let dragStart = null;
let lastThrough = null;
let isSpeaking = false;
let isCommandRecording = false;

function setThrough(on) {
  if (lastThrough === on) return;
  lastThrough = on;
  window.pet.send('through', on);
}

window.addEventListener('error', (e) => {
  window.pet.send('renderer-error', {
    type: 'error',
    message: e.message,
    filename: e.filename,
    lineno: e.lineno,
    colno: e.colno
  });
});

window.addEventListener('unhandledrejection', (e) => {
  window.pet.send('renderer-error', {
    type: 'unhandledrejection',
    reason: String(e.reason)
  });
});

const sprite = window.MikoSprite.createSpriteController(spriteCanvas);

const wakeListener = window.MikoMic.createWakeListener(wakeIndicatorEl, {
  onPcm: (pcmBytes) => {
    if (!isSpeaking && !isCommandRecording) {
      window.pet.send('wake-pcm', pcmBytes);
    }
  },
  onError: (err) => {
    window.pet.send('renderer-error', {
      type: 'wake-mic-error',
      message: err && err.message ? err.message : String(err)
    });
  }
});

function syncWakePause() {
  wakeListener.setPaused(isSpeaking || isCommandRecording);
}

const bubble = window.MikoBubble.createBubbleController(bubbleEl, {
  onSpeakingChange: (on) => {
    isSpeaking = on;
    syncWakePause();
  }
});

const chatInput = window.MikoChatInput.createChatInputController(inputEl, {
  onOpenChange: (open) => {
    window.pet.send('chatting', open);
    if (open) setThrough(false);
  },
  onSubmit: async (text) => {
    bubble.stopAudio();
    bubble.showThinking();
    const reply = await window.pet.say(text);
    bubble.setStreamingText(reply);
  }
});

const mic = window.MikoMic.createMicController(micIndicatorEl, {
  onStateChange: (on) => {
    isCommandRecording = on;
    syncWakePause();
  },
  onResult: async ({ empty, wav }) => {
    if (empty || !wav) {
      bubble.speak('I did not catch that.');
      return;
    }
    bubble.stopAudio();
    bubble.showThinking('Thinking...');
    const res = await window.pet.voiceChat(wav);
    if (res && res.reply) {
      bubble.setStreamingText(res.reply);
    }
  },
  onError: (err) => {
    window.pet.send('renderer-error', {
      type: 'mic-error',
      message: err && err.message ? err.message : String(err)
    });
    bubble.speak('Microphone access failed.');
  }
});

window.pet.onMicToggle(() => {
  bubble.stopAudio();
  mic.toggle();
});

window.pet.onWakeListen(() => {
  bubble.stopAudio();
  mic.recordOnce(5000);
});

sprite.load().catch((err) => {
  window.pet.send('renderer-error', {
    type: 'sprite-load-error',
    message: err && err.message ? err.message : String(err)
  });
});

window.pet.onMuteChanged((isMuted) => bubble.setMuted(isMuted));

window.pet.onWorkModeChanged((on) => {
  workBadgeEl.hidden = !on;
});

window.pet.onWakeWordChanged((on) => {
  if (on) wakeListener.start();
  else wakeListener.stop();
});

window.pet.onVolumeChanged((vol) => {
  bubble.setVolume(vol);
});

window.pet.onScaleChanged((dims) => {
  if (!dims || !dims.spriteSize) return;
  const px = `${dims.spriteSize}px`;
  petEl.style.width = px;
  petEl.style.height = px;
  spriteCanvas.style.width = px;
  spriteCanvas.style.height = px;
});

window.pet.getSettings().then((s) => {
  if (!s) return;
  bubble.setMuted(s.muted);
  bubble.setVolume(s.volume ?? 100);
  workBadgeEl.hidden = !s.workMode;
  if (s.wakeWord) wakeListener.start();
  const spriteSize = Math.round(256 * ((s.scale || 100) / 100));
  petEl.style.width = `${spriteSize}px`;
  petEl.style.height = `${spriteSize}px`;
  spriteCanvas.style.width = `${spriteSize}px`;
  spriteCanvas.style.height = `${spriteSize}px`;
});

window.pet.onSpeak((text) => {
  if (text) bubble.speak(text);
});

window.pet.onChatToken((partial) => {
  if (partial) bubble.setStreamingText(partial);
});

window.pet.onSpeakSentence((sentence) => {
  if (sentence) bubble.enqueueSentence(sentence);
});

window.pet.onState(({ state, dir }) => {
  sprite.setState(state, dir);
  petEl.classList.toggle('dragging', Boolean(dragStart));
});

document.addEventListener('mousemove', (e) => {
  if (dragStart) {
    setThrough(false);
    return;
  }
  const overSolid = Boolean(e.target && e.target.closest && e.target.closest('.solid'));
  setThrough(!overSolid);
});

document.addEventListener('mouseleave', () => {
  if (!dragStart) setThrough(true);
});

petEl.addEventListener('mousedown', (e) => {
  if (e.button !== 0) return;
  dragStart = { x: e.screenX, y: e.screenY };
  petEl.classList.add('dragging');
  setThrough(false);
  window.pet.send('drag', true);
});

window.addEventListener('mouseup', (e) => {
  if (!dragStart) return;
  window.pet.send('drag', false);
  petEl.classList.remove('dragging');
  const dist = Math.hypot(e.screenX - dragStart.x, e.screenY - dragStart.y);
  dragStart = null;
  if (dist < 5) {
    chatInput.setOpen(!chatInput.isOpen());
  }
});

window.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  window.pet.send('menu');
});

bubble.speak('Hi! I am Lisbon. Click me to chat.');

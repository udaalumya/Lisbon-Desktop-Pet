window.MikoBubble = (() => {
  function createBubbleController(bubbleEl, { onSpeakingChange } = {}) {
    let bubbleTimer = null;
    let muted = false;
    let volume = 1.0;
    let currentAudio = null;
    let currentUrl = null;
    let speakToken = 0;
    let queue = [];
    let playingQueue = false;

    function notifySpeaking(on) {
      if (onSpeakingChange) onSpeakingChange(on);
      window.pet.send('speaking-state', on);
    }

    function resetHideTimer() {
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => {
        bubbleEl.hidden = true;
      }, 7000);
    }

    function stopAudio() {
      speakToken += 1;
      queue = [];
      playingQueue = false;
      if (currentAudio) {
        currentAudio.pause();
        currentAudio.src = '';
        currentAudio = null;
      }
      if (currentUrl) {
        URL.revokeObjectURL(currentUrl);
        currentUrl = null;
      }
      if (typeof speechSynthesis !== 'undefined') {
        speechSynthesis.cancel();
      }
      notifySpeaking(false);
    }

    function setMuted(isMuted) {
      muted = Boolean(isMuted);
      if (muted) {
        stopAudio();
      }
    }

    function setVolume(pct) {
      const clamped = Math.max(0, Math.min(100, Number(pct) || 0));
      volume = clamped / 100;
    }

    function showThinking(label = '...') {
      bubbleEl.textContent = label;
      bubbleEl.hidden = false;
      clearTimeout(bubbleTimer);
    }

    function setStreamingText(text) {
      bubbleEl.textContent = text;
      bubbleEl.hidden = false;
      resetHideTimer();
    }

    async function processQueue(myToken) {
      if (playingQueue) return;
      playingQueue = true;
      notifySpeaking(true);

      try {
        while (queue.length > 0 && myToken === speakToken && !muted) {
          const sentence = queue.shift();
          const wavBytes = await window.pet.synthesize(sentence);
          if (myToken !== speakToken || muted) break;
          if (!wavBytes || wavBytes.length === 0) continue;

          await new Promise((resolve) => {
            if (myToken !== speakToken || muted) return resolve();
            const blob = new Blob([wavBytes], { type: 'audio/wav' });
            currentUrl = URL.createObjectURL(blob);
            currentAudio = new Audio(currentUrl);
            currentAudio.volume = volume;
            const done = () => {
              if (currentUrl) {
                URL.revokeObjectURL(currentUrl);
                currentUrl = null;
              }
              currentAudio = null;
              resolve();
            };
            currentAudio.onended = done;
            currentAudio.onerror = done;
            currentAudio.play().catch(done);
          });
        }
      } finally {
        if (myToken === speakToken) {
          playingQueue = false;
          notifySpeaking(false);
        }
      }
    }

    function enqueueSentence(sentence) {
      if (muted || !sentence || !sentence.trim()) return;
      queue.push(sentence.trim());
      processQueue(speakToken);
    }

    async function speak(text) {
      stopAudio();
      bubbleEl.textContent = text;
      bubbleEl.hidden = false;
      resetHideTimer();
      if (!muted) {
        enqueueSentence(text);
      }
    }

    return { setMuted, setVolume, stopAudio, showThinking, setStreamingText, enqueueSentence, speak };
  }

  return { createBubbleController };
})();

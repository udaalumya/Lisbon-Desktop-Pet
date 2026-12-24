window.MikoBubble = (() => {
  function createBubbleController(bubbleEl, { onSpeakingChange } = {}) {
    let bubbleTimer = null;
    let muted = false;
    let volume = 1.0;
    let currentAudio = null;
    let currentUrl = null;
    let speakToken = 0;

    function notifySpeaking(on) {
      if (onSpeakingChange) onSpeakingChange(on);
      window.pet.send('speaking-state', on);
    }

    function stopAudio() {
      speakToken += 1;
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

    async function speak(text) {
      stopAudio();
      const myToken = speakToken;

      bubbleEl.textContent = text;
      bubbleEl.hidden = false;
      clearTimeout(bubbleTimer);
      bubbleTimer = setTimeout(() => {
        bubbleEl.hidden = true;
      }, 7000);

      if (muted) return;

      try {
        notifySpeaking(true);
        const wavBytes = await window.pet.synthesize(text);
        if (myToken !== speakToken || muted) {
          notifySpeaking(false);
          return;
        }

        if (wavBytes && wavBytes.length > 0) {
          const blob = new Blob([wavBytes], { type: 'audio/wav' });
          currentUrl = URL.createObjectURL(blob);
          currentAudio = new Audio(currentUrl);
          currentAudio.volume = volume;
          currentAudio.onended = () => {
            if (myToken === speakToken) stopAudio();
          };
          currentAudio.onerror = () => {
            if (myToken === speakToken) stopAudio();
          };
          await currentAudio.play();
        } else {
          notifySpeaking(false);
        }
      } catch {
        notifySpeaking(false);
      }
    }

    return { setMuted, setVolume, stopAudio, showThinking, speak };
  }

  return { createBubbleController };
})();

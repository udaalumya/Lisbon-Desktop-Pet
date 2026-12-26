window.MikoSprite = (() => {
  const TRANSITION_MS = 150;
  const BREATH_STATES = new Set(['idle', 'sit', 'sleep', 'sleepy']);
  const BLINK_STATES = new Set(['idle', 'sit']);
  const NO_TRANSITION_STATES = new Set(['held', 'fall']);
  const STATE_FALLBACKS = {
    listen: { base: 'idle', frame: 0 },
    happy: { base: 'talk', frame: 2 },
    excited: { base: 'held', frame: 1 },
    confused: { base: 'think', frame: 0 },
    sleepy: { base: 'idle', frame: 1 },
    'wake-up': { base: 'land', frame: 1 }
  };

  function easeOutCubic(t) {
    const inv = 1 - t;
    return 1 - inv * inv * inv;
  }

  function createSpriteController(canvas, basePath = '../../assets/sprites/') {
    const ctx = canvas.getContext('2d');
    let config = null;
    let image = null;
    let currentState = 'idle';
    let currentDir = 1;
    let frameIndex = 0;
    let lastFrameTime = 0;
    let ready = false;

    let rafId = null;
    let animStartTime = 0;
    let transitionStart = 0;
    let nextBlinkAt = 0;
    let blinkEndAt = 0;

    let lastDrawnKey = '';
    let drawCount = 0;

    function scheduleNextBlink(now) {
      nextBlinkAt = now + 2400 + Math.random() * 3400;
      blinkEndAt = 0;
    }

    function getStateConfig(stateName) {
      if (config && config.states && config.states[stateName]) {
        return { cfg: config.states[stateName], fixedFrame: null };
      }
      const fb = STATE_FALLBACKS[stateName];
      if (fb && config && config.states && config.states[fb.base]) {
        return { cfg: config.states[fb.base], fixedFrame: fb.frame };
      }
      return {
        cfg: (config && config.states && config.states.idle) || { row: 0, frames: 1, fps: 1, loop: true },
        fixedFrame: null
      };
    }

    function getProceduralTransform(now) {
      const elapsedSec = (now - animStartTime) / 1000;
      let scaleX = 1;
      let scaleY = 1;
      let offsetY = 0;
      let rotateRad = 0;

      if (currentState === 'idle' || currentState === 'sit') {
        const wave = Math.sin(elapsedSec * 2.2);
        scaleY += wave * 0.014;
        scaleX -= wave * 0.007;
      } else if (currentState === 'sleep') {
        const wave = Math.sin(elapsedSec * 1.1);
        scaleY += wave * 0.016;
        scaleX -= wave * 0.008;
      } else if (currentState === 'sleepy') {
        const wave = Math.sin(elapsedSec * 1.3);
        scaleY = 0.985 + wave * 0.012;
        scaleX = 1.008 - wave * 0.006;
      } else if (currentState === 'wake-up') {
        scaleY = 1.03 - Math.sin(elapsedSec * 5) * 0.015;
        scaleX = 0.985 + Math.sin(elapsedSec * 5) * 0.008;
      } else if (currentState === 'listen') {
        rotateRad = Math.sin(elapsedSec * 2.4) * 0.028;
        scaleY += Math.sin(elapsedSec * 4) * 0.01;
      } else if (currentState === 'happy') {
        offsetY = -Math.abs(Math.sin(elapsedSec * 6.5)) * 2.6;
        scaleY += Math.sin(elapsedSec * 6.5) * 0.014;
      } else if (currentState === 'excited') {
        offsetY = -Math.abs(Math.sin(elapsedSec * 10)) * 4.5;
        scaleY += Math.sin(elapsedSec * 10) * 0.022;
        scaleX -= Math.sin(elapsedSec * 10) * 0.011;
      } else if (currentState === 'confused') {
        rotateRad = -0.045 + Math.sin(elapsedSec * 2.5) * 0.015;
      } else if (currentState === 'talk') {
        const bounce = Math.abs(Math.sin(elapsedSec * 9.5));
        offsetY = -bounce * 2.2;
        scaleY += Math.sin(elapsedSec * 9.5) * 0.01;
      }

      if (transitionStart > 0 && !NO_TRANSITION_STATES.has(currentState)) {
        const dt = now - transitionStart;
        if (dt < TRANSITION_MS) {
          const p = easeOutCubic(Math.max(0, dt / TRANSITION_MS));
          const dip = currentState === 'land' ? 0.04 : 0.025;
          scaleY *= 1 - dip * (1 - p);
          scaleX *= 1 + (dip * 0.5) * (1 - p);
        } else {
          transitionStart = 0;
        }
      }

      return { scaleX, scaleY, offsetY, rotateRad };
    }

    function hasActiveProceduralMotion() {
      return (
        BREATH_STATES.has(currentState) ||
        currentState === 'talk' ||
        currentState === 'listen' ||
        currentState === 'happy' ||
        currentState === 'excited' ||
        currentState === 'confused' ||
        currentState === 'wake-up' ||
        transitionStart > 0
      );
    }

    function draw(now) {
      if (!ready || !config || !image) return;
      const fw = config.frameWidth || 256;
      const fh = config.frameHeight || 256;
      const { cfg: stateCfg, fixedFrame } = getStateConfig(currentState);
      const drawFrame = fixedFrame !== null ? Math.min(fixedFrame, Math.max(0, (stateCfg.frames || 1) - 1)) : frameIndex;
      const sx = drawFrame * fw;
      const sy = (stateCfg.row || 0) * fh;
      const { scaleX, scaleY, offsetY, rotateRad } = getProceduralTransform(now);

      const drawKey = hasActiveProceduralMotion()
        ? ''
        : `${currentState}:${currentDir}:${drawFrame}:${fw}:${fh}`;
      if (drawKey && drawKey === lastDrawnKey) return;
      lastDrawnKey = drawKey;
      drawCount += 1;

      const cw = canvas.width;
      const ch = canvas.height;
      ctx.clearRect(0, 0, cw, ch);
      ctx.save();

      // Bottom-center anchor so feet stay visually grounded during breathing/transitions
      ctx.translate(cw / 2, ch + offsetY);
      if (rotateRad !== 0) ctx.rotate(rotateRad);
      ctx.scale(scaleX, scaleY);
      ctx.translate(-cw / 2, -ch);

      if (currentState === 'walk' && currentDir < 0) {
        ctx.translate(cw, 0);
        ctx.scale(-1, 1);
      }

      ctx.drawImage(image, sx, sy, fw, fh, 0, 0, cw, ch);
      ctx.restore();
    }

    function updateFrame(now) {
      const { cfg: stateCfg, fixedFrame } = getStateConfig(currentState);
      if (fixedFrame !== null) {
        frameIndex = fixedFrame;
        return;
      }
      const totalFrames = Math.max(1, stateCfg.frames || 1);

      // Irregular natural blinking for 2-frame stationary states (idle / sit)
      if (BLINK_STATES.has(currentState) && totalFrames === 2) {
        if (nextBlinkAt === 0) scheduleNextBlink(now);
        if (blinkEndAt > 0) {
          if (now >= blinkEndAt) {
            frameIndex = 0;
            scheduleNextBlink(now);
          } else {
            frameIndex = 1;
          }
        } else if (now >= nextBlinkAt) {
          frameIndex = 1;
          blinkEndAt = now + 130 + Math.random() * 50;
        } else {
          frameIndex = 0;
        }
        return;
      }

      const fps = Math.max(1, stateCfg.fps || 1);
      const frameDuration = 1000 / fps;
      if (now - lastFrameTime >= frameDuration) {
        lastFrameTime = now;
        if (frameIndex + 1 < totalFrames) {
          frameIndex += 1;
        } else if (stateCfg.loop !== false) {
          frameIndex = 0;
        }
      }
    }

    function loop(now) {
      rafId = null;
      if (!ready || !config || document.hidden) return;
      updateFrame(now);
      draw(now);
      rafId = requestAnimationFrame(loop);
    }

    function startLoop() {
      if (rafId !== null || !ready || document.hidden) return;
      lastFrameTime = performance.now();
      rafId = requestAnimationFrame(loop);
    }

    function stopLoop() {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
        rafId = null;
      }
    }

    function onVisibilityChange() {
      if (document.hidden) {
        stopLoop();
      } else if (ready) {
        lastDrawnKey = '';
        if (BLINK_STATES.has(currentState)) scheduleNextBlink(performance.now());
        startLoop();
      }
    }

    function setState(state, dir) {
      const now = performance.now();
      if (state && state !== currentState) {
        currentState = state;
        frameIndex = 0;
        lastFrameTime = now;
        lastDrawnKey = '';
        transitionStart = NO_TRANSITION_STATES.has(state) ? 0 : now;
        if (BLINK_STATES.has(state)) {
          scheduleNextBlink(now);
        } else {
          nextBlinkAt = 0;
          blinkEndAt = 0;
        }
      }
      if (typeof dir === 'number' && dir !== currentDir) {
        currentDir = dir;
        lastDrawnKey = '';
      }
    }

    function destroy() {
      stopLoop();
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('beforeunload', destroy);
    }

    async function load() {
      if (window.pet && window.pet.getSpriteBase) {
        const customBase = await window.pet.getSpriteBase();
        if (customBase) basePath = customBase;
      }
      const res = await fetch(`${basePath}sprites.json`);
      if (!res.ok) throw new Error(`Failed to load sprites.json: ${res.status}`);
      config = await res.json();

      canvas.width = config.frameWidth || 256;
      canvas.height = config.frameHeight || 256;

      image = new Image();
      await new Promise((resolve, reject) => {
        image.onload = resolve;
        image.onerror = () => reject(new Error(`Failed to load sprite image: ${config.image}`));
        image.src = `${basePath}${config.image}`;
      });

      ready = true;
      const now = performance.now();
      animStartTime = now;
      lastFrameTime = now;
      scheduleNextBlink(now);
      document.addEventListener('visibilitychange', onVisibilityChange);
      window.addEventListener('beforeunload', destroy);
      startLoop();
    }

    return {
      load,
      setState,
      destroy,
      getStats: () => ({ drawCount, currentState, currentDir, frameIndex, isLoopActive: rafId !== null })
    };
  }

  return { createSpriteController };
})();

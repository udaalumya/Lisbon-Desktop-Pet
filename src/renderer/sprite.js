window.MikoSprite = (() => {
  function createSpriteController(canvas, basePath = '../../assets/sprites/') {
    const ctx = canvas.getContext('2d');
    let config = null;
    let image = null;
    let currentState = 'idle';
    let currentDir = 1;
    let frameIndex = 0;
    let lastFrameTime = 0;
    let ready = false;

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
      lastFrameTime = performance.now();
      requestAnimationFrame(loop);
    }

    function setState(state, dir) {
      if (state && state !== currentState) {
        currentState = state;
        frameIndex = 0;
        lastFrameTime = performance.now();
      }
      if (typeof dir === 'number') {
        currentDir = dir;
      }
    }

    function draw() {
      if (!ready || !config || !image) return;
      const fw = config.frameWidth || 256;
      const fh = config.frameHeight || 256;
      const stateCfg = (config.states && config.states[currentState]) ||
        (config.states && config.states.idle) ||
        { row: 0, frames: 1, fps: 1, loop: true };

      const sx = frameIndex * fw;
      const sy = (stateCfg.row || 0) * fh;

      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      if (currentState === 'walk' && currentDir < 0) {
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
      }
      ctx.drawImage(image, sx, sy, fw, fh, 0, 0, canvas.width, canvas.height);
      ctx.restore();
    }

    function loop(now) {
      if (ready && config) {
        const stateCfg = (config.states && config.states[currentState]) ||
          (config.states && config.states.idle) ||
          { row: 0, frames: 1, fps: 1, loop: true };
        const totalFrames = Math.max(1, stateCfg.frames || 1);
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
        draw();
      }
      requestAnimationFrame(loop);
    }

    return { load, setState };
  }

  return { createSpriteController };
})();

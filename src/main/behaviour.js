const { screen } = require('electron');
const { PET_WIDTH, PET_HEIGHT } = require('./window');

const ALL_STATES = [
  'idle', 'walk', 'sit', 'sleep', 'held', 'fall', 'land', 'talk', 'think',
  'listen', 'happy', 'excited', 'confused', 'sleepy', 'wake-up'
];
const REACTION_STATES = new Set(['happy', 'excited', 'confused']);

/**
 * Controls Lisbon's movement, gravity, state transitions, and multi-monitor / DPI-safe positioning.
 */
function createBehaviour({ getWindow, initialWidth = PET_WIDTH, initialHeight = PET_HEIGHT, logger }) {
  let width = initialWidth;
  let height = initialHeight;

  const primary = screen.getPrimaryDisplay().workArea;
  let x = primary.x + 200;
  let y = primary.y + primary.height - height;
  let vy = 0;
  let dir = 1;
  let state = 'idle';
  let until = 0;
  let drag = null;
  let chatting = false;
  let thinking = false;
  let listening = false;
  let talkingUntil = 0;
  let waveUntil = 0;
  let idleSleeping = false;
  let sleepyUntil = 0;
  let wakeUpUntil = 0;
  let reaction = null; // { state, until }
  let perch = null;
  let debugState = null;
  let timer = null;

  function getActiveWorkArea() {
    const center = {
      x: Math.round(x + width / 2),
      y: Math.round(y + height / 2)
    };
    return screen.getDisplayNearestPoint(center).workArea;
  }

  function clampToScreen() {
    const area = getActiveWorkArea();
    const minX = perch ? perch.x : area.x;
    const maxX = perch
      ? Math.max(perch.x, perch.x + perch.width - width)
      : Math.max(area.x, area.x + area.width - width);
    const floor = perch
      ? Math.max(area.y, perch.y - height + 8)
      : Math.max(area.y, area.y + area.height - height);

    if (x < minX) x = minX;
    if (x > maxX) x = maxX;
    if (x < area.x) x = area.x;
    if (x > area.x + area.width - width) x = Math.max(area.x, area.x + area.width - width);
    if (y > floor) y = floor;
    if (y < area.y) y = area.y;
  }

  function tick() {
    const win = getWindow();
    if (!win || win.isDestroyed() || !win.isVisible()) return;

    if (drag) {
      const cursor = screen.getCursorScreenPoint();
      x = cursor.x - drag.dx;
      y = cursor.y - drag.dy;
      vy = 0;
      perch = null;
      state = debugState || 'held';
    } else if (debugState) {
      const area = getActiveWorkArea();
      const floor = area.y + area.height - height;
      if (x < area.x) x = area.x;
      if (x > area.x + area.width - width) x = Math.max(area.x, area.x + area.width - width);
      if (debugState === 'held' || debugState === 'fall') {
        y = Math.min(y, floor);
      } else {
        y = floor;
        vy = 0;
      }
      state = debugState;
      if (state === 'walk') {
        x += dir * 2;
        if (x <= area.x) {
          x = area.x;
          dir = 1;
        } else if (x >= area.x + area.width - width) {
          x = Math.max(area.x, area.x + area.width - width);
          dir = -1;
        }
      }
    } else {
      const area = getActiveWorkArea();
      const floor = perch ? perch.y - height + 8 : area.y + area.height - height;
      const minX = perch ? perch.x : area.x;
      const maxX = perch
        ? Math.max(perch.x, perch.x + perch.width - width)
        : Math.max(area.x, area.x + area.width - width);

      if (x < minX) x = minX;
      if (x > maxX) x = maxX;
      if (x < area.x) x = area.x;
      if (x > area.x + area.width - width) x = Math.max(area.x, area.x + area.width - width);

      if (y < floor) {
        vy += 1.5;
        y = Math.min(floor, y + vy);
        state = 'fall';
      } else {
        const wasFalling = state === 'fall';
        y = floor;
        vy = 0;

        if (wasFalling) {
          state = 'land';
          until = Date.now() + 300;
        } else if (thinking) {
          state = 'think';
        } else if (listening) {
          state = 'listen';
        } else if (Date.now() < talkingUntil || Date.now() < waveUntil) {
          state = 'talk';
        } else if (idleSleeping) {
          state = Date.now() < sleepyUntil ? 'sleepy' : 'sleep';
        } else if (Date.now() < wakeUpUntil) {
          state = 'wake-up';
        } else if (reaction && Date.now() < reaction.until) {
          state = reaction.state;
        } else if (chatting) {
          state = 'idle';
        } else if (perch) {
          state = 'sit';
        } else if (Date.now() > until || state === 'held' || state === 'land' || state === 'talk' || state === 'think' || state === 'listen' || state === 'wake-up' || REACTION_STATES.has(state)) {
          reaction = null;
          const options = ['idle', 'walk', 'walk', 'sit', 'sleep'];
          state = options[Math.floor(Math.random() * options.length)];
          dir = Math.random() < 0.5 ? -1 : 1;
          until = Date.now() + 3000 + Math.random() * 5000;
        }

        if (state === 'walk') {
          x += dir * 2;
          if (x <= minX) {
            x = minX;
            dir = 1;
          } else if (x >= maxX) {
            x = maxX;
            dir = -1;
          }
        }
      }
    }

    win.setPosition(Math.round(x), Math.round(y));
    win.webContents.send('state', { state, dir });
  }

  function start() {
    if (timer) return;
    const area = getActiveWorkArea();
    y = area.y + area.height - height;
    clampToScreen();
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.setPosition(Math.round(x), Math.round(y));
    }
    timer = setInterval(() => {
      try {
        tick();
      } catch (err) {
        if (logger) logger.error('Behaviour tick error', err);
      }
    }, 33);
  }

  function stop() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
  }

  function setSize(newWidth, newHeight) {
    const oldBottom = y + height;
    width = newWidth;
    height = newHeight;
    y = oldBottom - height;
    clampToScreen();
    const win = getWindow();
    if (win && !win.isDestroyed()) {
      win.setPosition(Math.round(x), Math.round(y));
    }
  }

  function setDrag(on) {
    if (on) {
      const cursor = screen.getCursorScreenPoint();
      drag = { dx: cursor.x - x, dy: cursor.y - y };
    } else {
      drag = null;
    }
  }

  function setChatting(on) {
    chatting = Boolean(on);
  }

  function setThinking(on) {
    thinking = Boolean(on);
  }

  function setListening(on) {
    listening = Boolean(on);
  }

  function setReaction(name, durationMs = 3600) {
    if (!REACTION_STATES.has(name)) return;
    reaction = { state: name, until: Date.now() + Math.max(400, Number(durationMs) || 3600) };
  }

  function setTalking(durationMs = 2500) {
    talkingUntil = Date.now() + durationMs;
  }

  function setWave(durationMs = 2500) {
    waveUntil = Date.now() + durationMs;
  }

  function setIdleSleep(on) {
    const next = Boolean(on);
    if (next && !idleSleeping) {
      sleepyUntil = Date.now() + 1400;
      wakeUpUntil = 0;
    } else if (!next && idleSleeping) {
      sleepyUntil = 0;
      wakeUpUntil = Date.now() + 700;
    }
    idleSleeping = next;
  }

  function setPerch(rect, snap = false) {
    perch = rect ? { ...rect } : null;
    if (perch && snap) {
      x = Math.max(perch.x, Math.min(perch.x + perch.width - width, perch.x + Math.round((perch.width - width) / 2)));
      y = perch.y - height + 8;
      vy = 0;
      state = 'sit';
      clampToScreen();
    }
  }

  function setDebugState(nextState) {
    debugState = nextState && ALL_STATES.includes(nextState) ? nextState : null;
  }

  return {
    ALL_STATES,
    start,
    stop,
    setSize,
    setDrag,
    setChatting,
    setThinking,
    setListening,
    setReaction,
    setTalking,
    setWave,
    setIdleSleep,
    setPerch,
    getPerch: () => (perch ? { ...perch } : null),
    getPosition: () => ({ x, y }),
    setDebugState,
    getDebugState: () => debugState
  };
}

module.exports = { createBehaviour, ALL_STATES };

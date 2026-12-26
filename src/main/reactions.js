const fs = require('fs');
const path = require('path');
const { powerMonitor, screen } = require('electron');
const { createWinBoundsHelper } = require('./win-bounds');

const DEFAULT_REACTIONS = {
  greetings: true,
  idleSleep: true,
  unlockWave: true,
  reminders: true,
  sitOnWindow: true,
  doNotDisturb: true,
  dndMode: 'quiet' // 'quiet' | 'hide'
};

function parseReminder(text) {
  const clean = String(text || '').trim();
  // Pattern 1: "remind me in 20 minutes to drink water"
  let m = clean.match(/^remind\s+me\s+in\s+(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)\s+(?:to\s+)?(.+)/i);
  // Pattern 2: "remind me to drink water in 20 minutes"
  if (!m) {
    const m2 = clean.match(/^remind\s+me\s+(?:to\s+)?(.+?)\s+in\s+(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h)$/i);
    if (m2) {
      m = [m2[0], m2[2], m2[3], m2[1]];
    }
  }
  if (!m) return null;

  const amount = parseInt(m[1], 10);
  if (!Number.isFinite(amount) || amount <= 0) return null;
  const unit = m[2].toLowerCase();
  const task = m[3].trim();
  if (!task) return null;

  let ms = amount * 60000;
  if (unit.startsWith('s')) ms = amount * 1000;
  else if (unit.startsWith('h')) ms = amount * 3600000;

  return {
    amount,
    unitLabel: unit.startsWith('s') ? 'second' : unit.startsWith('h') ? 'hour' : 'minute',
    task,
    dueAt: Date.now() + ms
  };
}

function getGreetingForHour(hour) {
  if (hour >= 5 && hour < 12) return 'Good morning! Ready to pretend to work?';
  if (hour >= 12 && hour < 17) return 'Good afternoon! Have you had any water yet?';
  if (hour >= 17 && hour < 22) return 'Good evening! Winding down for the day?';
  return 'Late night owl, huh? Do not forget to sleep.';
}

function getPeriod(hour) {
  if (hour >= 5 && hour < 12) return 'morning';
  if (hour >= 12 && hour < 17) return 'afternoon';
  if (hour >= 17 && hour < 22) return 'evening';
  return 'night';
}

/**
 * Manages Phase 5 reactions: greetings, idle sleep, unlock wave, reminders,
 * sitting on the active window, and fullscreen Do Not Disturb.
 */
function createReactions({ dataDir, db, getSettings, behaviour, onSpeak, onDndChange, logger }) {
  const remindersPath = path.join(dataDir, 'reminders.json');
  const winBounds = createWinBoundsHelper({ logger });

  const stmtLoadReminders = db ? db.prepare("SELECT id, title AS task, remind_at AS dueAt FROM reminders WHERE status = 'pending' ORDER BY remind_at ASC") : null;
  const stmtListAllReminders = db ? db.prepare('SELECT id, title, description, remind_at AS remindAt, status, created_at AS createdAt FROM reminders ORDER BY remind_at ASC') : null;
  const stmtInsertReminder = db ? db.prepare("INSERT INTO reminders (id, title, description, remind_at, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)") : null;
  const stmtUpdateReminder = db ? db.prepare('UPDATE reminders SET title = ?, description = ?, remind_at = ?, status = ? WHERE id = ?') : null;
  const stmtDeleteReminder = db ? db.prepare('DELETE FROM reminders WHERE id = ?') : null;
  const stmtMarkFired = db ? db.prepare("UPDATE reminders SET status = 'fired' WHERE id = ?") : null;

  let reminders = [];
  let pollTimer = null;
  let lastPeriod = null;
  let lastForeignWin = null;
  let perchedHwnd = null;
  let isDndActive = false;
  let dndTestUntil = 0;
  let idleTestUntil = 0;
  let isIdleSleeping = false;
  let unlockListener = null;

  function cfg() {
    const s = getSettings() || {};
    return { ...DEFAULT_REACTIONS, ...(s.reactions || {}) };
  }

  function loadReminders() {
    if (db) {
      try {
        reminders = stmtLoadReminders.all();
      } catch (err) {
        if (logger) logger.warn('Failed to load reminders from SQLite', { error: err.message });
        reminders = [];
      }
      return;
    }
    try {
      const raw = fs.readFileSync(remindersPath, 'utf8');
      const parsed = JSON.parse(raw);
      reminders = Array.isArray(parsed) ? parsed : [];
    } catch {
      reminders = [];
    }
  }

  function saveReminders() {
    if (db) return;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = `${remindersPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(reminders, null, 2), 'utf8');
      fs.renameSync(tmp, remindersPath);
    } catch (err) {
      if (logger) logger.warn('Failed to save reminders', { error: err.message });
    }
  }

  function speakIfAllowed(text) {
    if (isDndActive) return;
    if (onSpeak) onSpeak(text);
  }

  function tryHandleReminder(text) {
    const parsed = parseReminder(text);
    if (!parsed) return null;
    if (!cfg().reminders) {
      return 'Reminders are switched off in Settings.';
    }
    const rem = { id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, task: parsed.task, dueAt: parsed.dueAt };
    reminders.push(rem);
    if (db) {
      stmtInsertReminder.run(rem.id, rem.task, '', rem.dueAt, Date.now());
    } else {
      saveReminders();
    }
    if (logger) logger.info('Scheduled reminder', { id: rem.id, dueAt: rem.dueAt });
    const plural = parsed.amount === 1 ? '' : 's';
    return `Got it! I will remind you in ${parsed.amount} ${parsed.unitLabel}${plural} to ${parsed.task}.`;
  }

  function triggerGreeting() {
    if (!cfg().greetings) return false;
    const h = new Date().getHours();
    lastPeriod = getPeriod(h);
    speakIfAllowed(getGreetingForHour(h));
    return true;
  }

  function triggerUnlockWave() {
    if (!cfg().unlockWave) return false;
    behaviour.setWave(2500);
    speakIfAllowed('Welcome back!');
    return true;
  }

  function isFullscreenRect(rect) {
    if (!rect || rect.width < 200 || rect.height < 200) return false;
    const center = { x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) };
    const disp = screen.getDisplayNearestPoint(center);
    const b = disp.bounds;
    return (
      rect.x <= b.x + 2 &&
      rect.y <= b.y + 2 &&
      rect.x + rect.width >= b.x + b.width - 2 &&
      rect.y + rect.height >= b.y + b.height - 2
    );
  }

  async function poll() {
    const r = cfg();
    const now = Date.now();

    // 1. Time-of-day period boundary greeting
    if (r.greetings) {
      const period = getPeriod(new Date().getHours());
      if (lastPeriod && period !== lastPeriod) {
        lastPeriod = period;
        speakIfAllowed(getGreetingForHour(new Date().getHours()));
      }
      lastPeriod = period;
    }

    // 2. Due reminders
    if (r.reminders && reminders.length > 0) {
      const due = reminders.filter((item) => item.dueAt <= now);
      if (due.length > 0) {
        reminders = reminders.filter((item) => item.dueAt > now);
        if (db) {
          db.transaction(() => {
            for (const item of due) stmtMarkFired.run(item.id);
          });
        } else {
          saveReminders();
        }
        if (logger) logger.info('Fired due reminders', { count: due.length });
        for (const item of due) {
          speakIfAllowed(`Reminder: ${item.task}`);
        }
      }
    }

    // 3. User idle -> sleep
    if (r.idleSleep) {
      const idleSec = powerMonitor.getSystemIdleTime();
      const shouldSleep = idleSec >= 120 || now < idleTestUntil;
      if (shouldSleep !== isIdleSleeping) {
        isIdleSleeping = shouldSleep;
        behaviour.setIdleSleep(shouldSleep);
      }
    } else if (isIdleSleeping) {
      isIdleSleeping = false;
      behaviour.setIdleSleep(false);
    }

    // 4. Active window position/size (for DND & sitting on top)
    const fg = await winBounds.query(0);
    const isOwn = fg && fg.pid === process.pid;
    if (fg && !isOwn) {
      lastForeignWin = fg;
    }

    // Fullscreen Do Not Disturb
    const dndNow = r.doNotDisturb && (now < dndTestUntil || Boolean(fg && !isOwn && isFullscreenRect(fg)));
    if (dndNow !== isDndActive) {
      isDndActive = dndNow;
      if (onDndChange) onDndChange(isDndActive, r.dndMode);
    }

    // Sit on top of active window / fall if it moves or closes
    if (!r.sitOnWindow || dndNow) {
      if (perchedHwnd !== null) {
        perchedHwnd = null;
        behaviour.setPerch(null);
      }
      return;
    }

    if (perchedHwnd !== null) {
      const current = await winBounds.query(perchedHwnd);
      const prev = behaviour.getPerch();
      if (
        !current ||
        !prev ||
        Math.abs(current.x - prev.x) > 4 ||
        Math.abs(current.y - prev.y) > 4 ||
        Math.abs(current.width - prev.width) > 4
      ) {
        perchedHwnd = null;
        behaviour.setPerch(null);
      }
    } else if (fg && !isOwn && !isFullscreenRect(fg)) {
      const disp = screen.getDisplayNearestPoint({ x: Math.round(fg.x + fg.width / 2), y: Math.round(fg.y + fg.height / 2) });
      if (fg.y > disp.workArea.y + 80 && fg.width >= 260) {
        // Occasionally hop onto the active window if Lisbon is near it horizontally
        const pos = behaviour.getPosition();
        if (pos && pos.x + 140 >= fg.x && pos.x + 140 <= fg.x + fg.width && Math.random() < 0.04) {
          perchedHwnd = fg.hwnd;
          behaviour.setPerch(fg);
        }
      }
    }
  }

  function start() {
    loadReminders();
    lastPeriod = getPeriod(new Date().getHours());
    if (cfg().greetings) {
      setTimeout(() => triggerGreeting(), 1500);
    }

    unlockListener = () => {
      triggerUnlockWave();
    };
    powerMonitor.on('unlock-screen', unlockListener);

    pollTimer = setInterval(() => {
      poll().catch((err) => {
        if (logger) logger.warn('Reactions poll error', { error: err.message });
      });
    }, 500);
  }

  function stop() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (unlockListener) {
      powerMonitor.removeListener('unlock-screen', unlockListener);
      unlockListener = null;
    }
    winBounds.stop();
  }

  async function testReaction(name) {
    if (name === 'greetings') {
      const h = new Date().getHours();
      onSpeak(getGreetingForHour(h));
      return true;
    }
    if (name === 'idleSleep') {
      idleTestUntil = Date.now() + 6000;
      isIdleSleeping = true;
      behaviour.setIdleSleep(true);
      return true;
    }
    if (name === 'unlockWave') {
      behaviour.setWave(2500);
      onSpeak('Welcome back!');
      return true;
    }
    if (name === 'reminders') {
      reminders.push({ id: `test-${Date.now()}`, task: 'drink water (test)', dueAt: Date.now() + 4000 });
      saveReminders();
      onSpeak('Test reminder set for 4 seconds!');
      return true;
    }
    if (name === 'sitOnWindow') {
      const target = lastForeignWin || (await winBounds.query(0));
      if (target && target.pid !== process.pid && target.width >= 200) {
        perchedHwnd = target.hwnd;
        behaviour.setPerch(target, true);
        return true;
      }
      return false;
    }
    if (name === 'doNotDisturb') {
      dndTestUntil = Date.now() + 5000;
      isDndActive = true;
      if (onDndChange) onDndChange(true, cfg().dndMode);
      return true;
    }
    return false;
  }

  function listReminders() {
    if (db) return stmtListAllReminders.all();
    return reminders.map((r) => ({ id: r.id, title: r.task, description: '', remindAt: r.dueAt, status: 'pending', createdAt: r.dueAt }));
  }

  function createReminder({ title, description = '', remindAt }) {
    const cleanTitle = String(title || '').trim();
    const ts = Number(remindAt);
    if (!cleanTitle || !Number.isFinite(ts)) throw new Error('Reminder title and valid date/time are required.');
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    if (db) {
      stmtInsertReminder.run(id, cleanTitle, String(description || '').trim(), ts, Date.now());
      loadReminders();
    } else {
      reminders.push({ id, task: cleanTitle, dueAt: ts });
      saveReminders();
    }
    if (logger) logger.info('Created reminder', { id, remindAt: ts });
    return id;
  }

  function updateReminder({ id, title, description = '', remindAt, status = 'pending' }) {
    const cleanId = String(id || '').trim();
    const cleanTitle = String(title || '').trim();
    const ts = Number(remindAt);
    const cleanStatus = ['pending', 'fired', 'cancelled'].includes(status) ? status : 'pending';
    if (!cleanId || !cleanTitle || !Number.isFinite(ts)) throw new Error('Invalid reminder data.');
    if (db) {
      stmtUpdateReminder.run(cleanTitle, String(description || '').trim(), ts, cleanStatus, cleanId);
      loadReminders();
    } else {
      const idx = reminders.findIndex((r) => r.id === cleanId);
      if (idx >= 0) {
        if (cleanStatus === 'pending') {
          reminders[idx] = { id: cleanId, task: cleanTitle, dueAt: ts };
        } else {
          reminders.splice(idx, 1);
        }
        saveReminders();
      }
    }
    if (logger) logger.info('Updated reminder', { id: cleanId, status: cleanStatus });
    return true;
  }

  function deleteReminder(id) {
    const cleanId = String(id || '').trim();
    if (!cleanId) return false;
    if (db) {
      stmtDeleteReminder.run(cleanId);
      loadReminders();
    } else {
      reminders = reminders.filter((r) => r.id !== cleanId);
      saveReminders();
    }
    if (logger) logger.info('Deleted reminder', { id: cleanId });
    return true;
  }

  return {
    DEFAULT_REACTIONS,
    start,
    stop,
    tryHandleReminder,
    listReminders,
    createReminder,
    updateReminder,
    deleteReminder,
    testReaction,
    isDndActive: () => isDndActive
  };
}

module.exports = { createReactions, DEFAULT_REACTIONS, parseReminder };

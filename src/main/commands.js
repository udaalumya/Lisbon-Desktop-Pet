const { execFile } = require('child_process');
const path = require('path');
const { scoreCandidate } = require('./apps');

const BLOCKED_PROCESSES = new Set([
  'explorer', 'svchost', 'csrss', 'wininit', 'lsass', 'dwm',
  'services', 'smss', 'system', 'winlogon', 'taskmgr',
  'powershell', 'cmd', 'electron', 'ollama', 'piper', 'whisper-cli',
  'shellexperiencehost', 'searchhost', 'startmenuexperiencehost'
]);

/**
 * Deterministic, code-only system command parser & executor.
 * The AI model never executes commands or generates shell text.
 */
function createCommandController({ rootDir, appRegistry, logger }) {
  const psScript = path.join(__dirname, 'sys-control.ps1').replace('app.asar', 'app.asar.unpacked');
  let pendingClose = null; // { name, processName, expiresAt }
  let pendingChoice = null; // { mode: 'open' | 'close', items: [...], expiresAt }

  function runHelper(action, arg = '') {
    return new Promise((resolve, reject) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', psScript, '-Action', action, '-Arg', String(arg)],
        { windowsHide: true, timeout: 10000 },
        (err, stdout, stderr) => {
          if (err) return reject(new Error(stderr || err.message));
          resolve(stdout.trim());
        }
      );
    });
  }

  async function listWindowedApps() {
    const raw = await runHelper('list_windowed');
    try {
      const parsed = JSON.parse(raw || '[]');
      const arr = Array.isArray(parsed) ? parsed : [parsed];
      const out = [];
      for (const p of arr) {
        if (!p || !p.ProcessName || !p.Id) continue;
        if (BLOCKED_PROCESSES.has(p.ProcessName.toLowerCase())) continue;
        out.push({
          id: p.Id,
          processName: p.ProcessName,
          title: p.MainWindowTitle || p.ProcessName
        });
      }
      return out;
    } catch {
      return [];
    }
  }

  function formatChoices(items, labelFn) {
    return items.map((item, idx) => `${idx + 1}. ${labelFn(item)}`).join(' ');
  }

  function pickChoiceFromReply(text, items, labelFn) {
    const numMatch = text.match(/^(?:number\s+|option\s+)?(\d+)[.! ]*$/i);
    if (numMatch) {
      const idx = parseInt(numMatch[1], 10) - 1;
      if (idx >= 0 && idx < items.length) return items[idx];
    }
    const clean = text.toLowerCase().trim();
    return items.find((it) => labelFn(it).toLowerCase().includes(clean));
  }

  async function tryExecute(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return null;

    // 1. Pending close confirmation
    if (pendingClose && Date.now() < pendingClose.expiresAt) {
      if (/^(yes|y|yeah|yep|confirm|ok|okay|do it|sure)[.! ]*$/i.test(text)) {
        const target = pendingClose;
        pendingClose = null;
        if (BLOCKED_PROCESSES.has(target.processName.toLowerCase())) {
          return 'I am not allowed to close system processes.';
        }
        try {
          const res = await runHelper('close_app', String(target.id || target.processName));
          if (logger) logger.info('Close app requested', { app: target.name, processName: target.processName, res });
          if (res.startsWith('CLOSED:')) return `Sent close request to ${target.name}.`;
          if (res === 'NOT_RUNNING') return `${target.name} is not running.`;
          return `Could not find a main window for ${target.name} to close safely.`;
        } catch (err) {
          if (logger) logger.warn('Close app failed', { error: err.message });
          return `Failed to close ${target.name}.`;
        }
      }
      if (/^(no|n|nope|cancel|stop|never mind|nevermind)[.! ]*$/i.test(text)) {
        const target = pendingClose;
        pendingClose = null;
        return `Okay, leaving ${target.name} open.`;
      }
    } else {
      pendingClose = null;
    }

    // 2. Pending disambiguation choice (open or close)
    if (pendingChoice && Date.now() < pendingChoice.expiresAt) {
      if (/^(no|n|nope|cancel|stop|never mind|nevermind)[.! ]*$/i.test(text)) {
        pendingChoice = null;
        return 'Okay, cancelled.';
      }
      const labelFn = (it) => (pendingChoice.mode === 'open' ? it.name : it.title || it.processName);
      const picked = pickChoiceFromReply(text, pendingChoice.items, labelFn);
      if (picked) {
        const mode = pendingChoice.mode;
        pendingChoice = null;
        if (mode === 'open') {
          appRegistry.launchApp(picked);
          return `Opening ${picked.name}.`;
        }
        pendingClose = {
          id: picked.id,
          name: picked.title || picked.processName,
          processName: picked.processName,
          expiresAt: Date.now() + 30000
        };
        return `Close ${pendingClose.name}? Say or type yes to confirm.`;
      }
    } else {
      pendingChoice = null;
    }

    // 3. Safety block on shutdown / restart / delete commands
    if (/\b(shut\s*down|restart|reboot|log\s*off|delete\s+file|format\s+drive)\b/i.test(text)) {
      return 'Sorry, I cannot run shutdown, restart, or file deletion commands.';
    }

    // 4. System Volume commands
    let m;
    if (/^(?:system\s+)?mute(?:\s+(?:system|audio|sound|volume))?[.! ]*$/i.test(text)) {
      await runHelper('vol_mute');
      return 'System audio muted.';
    }
    if (/^(?:system\s+)?unmute(?:\s+(?:system|audio|sound|volume))?[.! ]*$/i.test(text)) {
      await runHelper('vol_unmute');
      return 'System audio unmuted.';
    }
    if (/^(?:turn\s+)?(?:system\s+)?volume\s+up[.! ]*$/i.test(text) || /^increase\s+(?:system\s+)?volume[.! ]*$/i.test(text)) {
      const v = await runHelper('vol_delta', '10');
      return `System volume set to ${v}%.`;
    }
    if (/^(?:turn\s+)?(?:system\s+)?volume\s+down[.! ]*$/i.test(text) || /^decrease\s+(?:system\s+)?volume[.! ]*$/i.test(text)) {
      const v = await runHelper('vol_delta', '-10');
      return `System volume set to ${v}%.`;
    }
    m = text.match(/^(?:set\s+)?(?:system\s+)?volume\s+(?:to\s+)?(\d{1,3})\s*%?[.! ]*$/i);
    if (m) {
      const pct = Math.max(0, Math.min(100, parseInt(m[1], 10)));
      const v = await runHelper('vol_set', String(pct));
      return `System volume set to ${v}%.`;
    }

    // 5. Monitor Brightness (DDC/CI) commands
    if (/^(?:turn\s+)?brightness\s+up[.! ]*$/i.test(text) || /^increase\s+brightness[.! ]*$/i.test(text)) {
      const b = await runHelper('bright_delta', '10');
      return b === 'UNSUPPORTED'
        ? 'Your monitor does not support DDC/CI brightness control (or DDC/CI is disabled in its OSD).'
        : `Monitor brightness set to ${b}%.`;
    }
    if (/^(?:turn\s+)?brightness\s+down[.! ]*$/i.test(text) || /^decrease\s+brightness[.! ]*$/i.test(text)) {
      const b = await runHelper('bright_delta', '-10');
      return b === 'UNSUPPORTED'
        ? 'Your monitor does not support DDC/CI brightness control (or DDC/CI is disabled in its OSD).'
        : `Monitor brightness set to ${b}%.`;
    }
    m = text.match(/^(?:set\s+)?brightness\s+(?:to\s+)?(\d{1,3})\s*%?[.! ]*$/i);
    if (m) {
      const pct = Math.max(0, Math.min(100, parseInt(m[1], 10)));
      const b = await runHelper('bright_set', String(pct));
      return b === 'UNSUPPORTED'
        ? 'Your monitor does not support DDC/CI brightness control (or DDC/CI is disabled in its OSD).'
        : `Monitor brightness set to ${b}%.`;
    }

    // 6. Open installed app from Start menu / Store / Portable registry
    m = text.match(/^(?:open|launch|start)\s+(.+?)[.! ]*$/i);
    if (m && appRegistry) {
      const query = m[1].trim();
      const match = appRegistry.matchApps(query);
      if (match.best) {
        try {
          appRegistry.launchApp(match.best);
          return `Opening ${match.best.name}.`;
        } catch (err) {
          if (logger) logger.warn('Failed to launch app', { name: match.best.name, error: err.message });
          return `Could not open ${match.best.name}.`;
        }
      }
      if (match.candidates.length > 0) {
        pendingChoice = {
          mode: 'open',
          items: match.candidates,
          expiresAt: Date.now() + 30000
        };
        const listText = formatChoices(match.candidates, (a) => a.name);
        return `Which app did you mean? ${listText} (Say or type the number.)`;
      }
      return `I could not find "${query}" in your installed apps.`;
    }

    // 7. Close running windowed app (after confirmation, never force-kills, never system processes)
    m = text.match(/^(?:close|exit|quit)\s+(.+?)[.! ]*$/i);
    if (m) {
      const query = m[1].trim();
      if (BLOCKED_PROCESSES.has(query.toLowerCase())) {
        return 'I am not allowed to close system processes.';
      }
      const running = await listWindowedApps();
      const scored = [];
      for (const proc of running) {
        const s1 = scoreCandidate(query, proc.processName);
        const s2 = scoreCandidate(query, proc.title);
        const best = Math.max(s1, s2);
        if (best > 0) scored.push({ proc, score: best });
      }
      scored.sort((a, b) => b.score - a.score);

      if (scored.length === 0) {
        return `I could not find a running windowed app matching "${query}".`;
      }
      const strong = scored.filter((x) => x.score >= 75);
      if (strong.length === 1) {
        const picked = strong[0].proc;
        pendingClose = {
          id: picked.id,
          name: picked.title || picked.processName,
          processName: picked.processName,
          expiresAt: Date.now() + 30000
        };
        return `Close ${pendingClose.name}? Say or type yes to confirm.`;
      }

      const items = (strong.length > 1 ? strong : scored).slice(0, 4).map((x) => x.proc);
      pendingChoice = {
        mode: 'close',
        items,
        expiresAt: Date.now() + 30000
      };
      return `Which running app do you want to close? ${formatChoices(items, (p) => p.title || p.processName)}`;
    }

    return null;
  }

  return { tryExecute };
}

module.exports = { createCommandController, BLOCKED_PROCESSES };

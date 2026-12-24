const { execFile, spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const EXCLUDED_NAME_RE = /\b(uninstall|uninstaller|remove|command prompt|powershell|windows terminal|terminal|bash|wsl|control panel|task manager|registry editor|component services|computer management|device manager|disk management|event viewer|defragment|system configuration|system information|resource monitor|performance monitor|group policy|local security|odbc|iscsi|recovery drive)\b/i;
const EXCLUDED_ID_RE = /(^https?:\/\/|\\cmd\.exe$|\\powershell\.exe$|\\regedit\.exe$|\\taskmgr\.exe$|\.msc$)/i;

function levenshtein(a, b) {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function scoreCandidate(query, target) {
  const q = query.toLowerCase().trim();
  const t = target.toLowerCase().trim();
  if (!q || !t) return 0;
  if (t === q) return 100;

  const words = t.split(/[\s\-_.:]+/).filter(Boolean);
  if (words.some((w) => w === q)) return 92;
  if (t.startsWith(q) || words.some((w) => w.startsWith(q) && q.length >= 3)) return 85;
  if (t.includes(q) && q.length >= 3) return 76;

  // Weak / fuzzy match
  if (q.length >= 4) {
    for (const w of words) {
      if (Math.abs(w.length - q.length) <= 2 && levenshtein(q, w) <= 2) {
        return 55;
      }
    }
    if (Math.abs(t.length - q.length) <= 2 && levenshtein(q, t) <= 2) {
      return 55;
    }
  }
  return 0;
}

/**
 * Discovers installed Start menu & Store apps via Get-StartApps,
 * merges portable apps, nicknames, and hidden flags.
 */
function createAppRegistry({ dataDir, getSettings, logger }) {
  const cachePath = path.join(dataDir, 'apps.json');
  let startApps = [];

  function loadCache() {
    try {
      const raw = fs.readFileSync(cachePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) startApps = parsed;
    } catch {
      startApps = [];
    }
  }

  function saveCache() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmp = `${cachePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(startApps, null, 2), 'utf8');
      fs.renameSync(tmp, cachePath);
    } catch (err) {
      if (logger) logger.warn('Failed to save apps cache', { error: err.message });
    }
  }

  function refresh() {
    return new Promise((resolve) => {
      execFile(
        'powershell.exe',
        ['-NoProfile', '-Command', '[Console]::OutputEncoding=[System.Text.Encoding]::UTF8; Get-StartApps | Select-Object Name, AppID | ConvertTo-Json -Compress'],
        { windowsHide: true, timeout: 15000, maxBuffer: 4 * 1024 * 1024 },
        (err, stdout) => {
          if (err) {
            if (logger) logger.warn('Get-StartApps failed', { error: err.message });
            resolve(getAllEntries());
            return;
          }
          try {
            const parsed = JSON.parse(stdout.trim() || '[]');
            const arr = Array.isArray(parsed) ? parsed : [parsed];
            const seen = new Set();
            startApps = arr
              .filter((a) => a && a.Name && a.AppID)
              .filter((a) => !EXCLUDED_NAME_RE.test(a.Name) && !EXCLUDED_ID_RE.test(a.AppID))
              .filter((a) => {
                const key = `${a.Name.toLowerCase()}::${a.AppID}`;
                if (seen.has(key)) return false;
                seen.add(key);
                return true;
              })
              .map((a) => ({
                id: a.AppID,
                name: a.Name.trim(),
                appId: a.AppID.trim(),
                isPortable: false
              }))
              .sort((a, b) => a.name.localeCompare(b.name));
            saveCache();
            if (logger) logger.info('Refreshed Start menu apps', { count: startApps.length });
          } catch (parseErr) {
            if (logger) logger.warn('Failed to parse Get-StartApps output', { error: parseErr.message });
          }
          resolve(getAllEntries());
        }
      );
    });
  }

  function getAllEntries() {
    const s = getSettings ? getSettings() : {};
    const hiddenSet = new Set(Array.isArray(s && s.hiddenApps) ? s.hiddenApps : []);
    const nicknamesMap = (s && s.appNicknames) || {};
    const portables = Array.isArray(s && s.portableApps) ? s.portableApps : [];

    const combined = [
      ...startApps.map((a) => ({
        ...a,
        hidden: hiddenSet.has(a.id),
        nicknames: Array.isArray(nicknamesMap[a.id]) ? nicknamesMap[a.id] : []
      })),
      ...portables
        .filter((p) => p && p.name && p.path)
        .map((p) => {
          const id = p.id || `portable:${p.name.toLowerCase()}`;
          return {
            id,
            name: p.name.trim(),
            path: p.path.trim(),
            isPortable: true,
            hidden: hiddenSet.has(id),
            nicknames: Array.isArray(nicknamesMap[id])
              ? nicknamesMap[id]
              : (Array.isArray(p.nicknames) ? p.nicknames : [])
          };
        })
    ];
    return combined;
  }

  function matchApps(query) {
    const visible = getAllEntries().filter((a) => !a.hidden);
    const scored = [];

    for (const app of visible) {
      let best = scoreCandidate(query, app.name);
      for (const nick of app.nicknames) {
        best = Math.max(best, scoreCandidate(query, nick));
      }
      if (best > 0) {
        scored.push({ app, score: best });
      }
    }

    scored.sort((a, b) => b.score - a.score || a.app.name.length - b.app.name.length);
    if (scored.length === 0) {
      return { best: null, candidates: [], ambiguous: false, weak: false };
    }

    const top = scored[0];
    const strong = scored.filter((x) => x.score >= 75);

    if (strong.length === 1 && top.score >= 75) {
      return { best: top.app, candidates: [top.app], ambiguous: false, weak: false };
    }
    if (strong.length > 1) {
      // Exact match wins if unique exact match
      const exacts = strong.filter((x) => x.score === 100);
      if (exacts.length === 1) {
        return { best: exacts[0].app, candidates: [exacts[0].app], ambiguous: false, weak: false };
      }
      return {
        best: null,
        candidates: strong.slice(0, 4).map((x) => x.app),
        ambiguous: true,
        weak: false
      };
    }

    // Only weak matches
    return {
      best: null,
      candidates: scored.slice(0, 4).map((x) => x.app),
      ambiguous: false,
      weak: true
    };
  }

  function launchApp(app) {
    if (!app) return false;
    if (app.isPortable && app.path) {
      const child = spawn(app.path, [], { detached: true, stdio: 'ignore', windowsHide: false });
      child.unref();
      if (logger) logger.info('Launched portable app', { name: app.name, path: app.path });
      return true;
    }
    if (app.appId) {
      const child = spawn('explorer.exe', [`shell:AppsFolder\\${app.appId}`], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false
      });
      child.unref();
      if (logger) logger.info('Launched Start menu app by AppID', { name: app.name, appId: app.appId });
      return true;
    }
    return false;
  }

  loadCache();

  return {
    refresh,
    getAllEntries,
    matchApps,
    launchApp
  };
}

module.exports = { createAppRegistry, scoreCandidate };

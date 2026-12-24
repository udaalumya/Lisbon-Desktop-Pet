const fs = require('fs');
const path = require('path');

/**
 * Persistent memory stored in data/memory.json (facts + last 12 chat messages).
 */
function createMemory({ dataDir, logger }) {
  const filePath = path.join(dataDir, 'memory.json');
  let mem = { facts: [], history: [] };

  function load() {
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      mem = {
        facts: Array.isArray(parsed.facts) ? parsed.facts.map(String) : [],
        history: Array.isArray(parsed.history) ? parsed.history.slice(-12) : []
      };
    } catch (err) {
      if (err && err.code !== 'ENOENT' && logger) {
        logger.warn('Failed to parse memory.json; starting with empty in-memory state', { error: err.message });
      }
      mem = { facts: [], history: [] };
    }
  }

  function save() {
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      const tmpPath = `${filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(mem, null, 2), 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch (err) {
      if (logger) logger.error('Failed to save memory.json', err);
    }
  }

  function addFact(text) {
    const clean = String(text || '').trim();
    if (!clean) return false;
    if (!mem.facts.some((f) => f.toLowerCase() === clean.toLowerCase())) {
      mem.facts.push(clean);
      save();
    }
    return true;
  }

  function forgetFact(query) {
    const clean = String(query || '').trim();
    if (!clean) return 0;

    if (/^\d+$/.test(clean)) {
      const idx = parseInt(clean, 10) - 1;
      if (idx >= 0 && idx < mem.facts.length) {
        mem.facts.splice(idx, 1);
        save();
        return 1;
      }
      return 0;
    }

    const needle = clean.toLowerCase();
    const before = mem.facts.length;
    mem.facts = mem.facts.filter((f) => !f.toLowerCase().includes(needle));
    const removed = before - mem.facts.length;
    if (removed > 0) save();
    return removed;
  }

  function deleteFactByIndex(index) {
    if (typeof index !== 'number' || index < 0 || index >= mem.facts.length) return false;
    mem.facts.splice(index, 1);
    save();
    return true;
  }

  function appendExchange(userText, assistantText) {
    mem.history = [
      ...mem.history,
      { role: 'user', content: String(userText) },
      { role: 'assistant', content: String(assistantText) }
    ].slice(-12);
    save();
  }

  function clearHistory() {
    mem.history = [];
    save();
  }

  function getSnapshot() {
    return {
      facts: [...mem.facts],
      history: [...mem.history],
      filePath
    };
  }

  load();

  return {
    addFact,
    forgetFact,
    deleteFactByIndex,
    appendExchange,
    clearHistory,
    getSnapshot,
    getFacts: () => [...mem.facts],
    getHistory: () => [...mem.history]
  };
}

module.exports = { createMemory };

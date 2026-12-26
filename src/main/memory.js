const fs = require('fs');
const path = require('path');

const MEMORY_CATEGORIES = [
  'Personal information',
  'Preferences',
  'Projects',
  'Skills and interests',
  'Goals',
  'Important events',
  'Other'
];

function normalizeCategory(cat) {
  const clean = String(cat || '').trim().toLowerCase();
  const match = MEMORY_CATEGORIES.find((c) => c.toLowerCase() === clean);
  return match || (clean === 'general' ? 'Other' : 'Other');
}

/**
 * Persistent memory backed by SQLite (memories, conversations, messages)
 * with legacy JSON fallback when db is not provided.
 */
function createMemory({ dataDir, db, logger }) {
  const filePath = path.join(dataDir, 'memory.json');
  let mem = { facts: [], history: [] };

  // --- SQLite-backed implementation ---
  if (db) {
    function getDefaultConversationId() {
      const row = db.prepare('SELECT id FROM conversations ORDER BY id ASC LIMIT 1').get();
      if (row) return row.id;
      const now = Date.now();
      const res = db.prepare('INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)').run('Default Conversation', now, now);
      return Number(res.lastInsertRowid);
    }

    const stmtActiveFacts = db.prepare('SELECT id, content FROM memories WHERE is_active = 1 ORDER BY id ASC');
    const stmtInsertFact = db.prepare(
      'INSERT INTO memories (content, category, created_at, updated_at, importance, is_active) VALUES (?, ?, ?, ?, ?, 1)'
    );
    const stmtDeactivateById = db.prepare('UPDATE memories SET is_active = 0, updated_at = ? WHERE id = ?');
    const stmtRecentMsgs = db.prepare(
      'SELECT role, content FROM (SELECT id, role, content FROM messages WHERE conversation_id = ? ORDER BY id DESC LIMIT 12) sub ORDER BY id ASC'
    );
    const stmtAllMsgs = db.prepare(`
      SELECT m.id, m.conversation_id AS conversationId, c.title AS conversationTitle,
             m.role, m.content, m.timestamp, m.model_used AS modelUsed
      FROM messages m
      LEFT JOIN conversations c ON c.id = m.conversation_id
      ORDER BY m.timestamp DESC, m.id DESC
      LIMIT 100
    `);
    const stmtTotalMsgCount = db.prepare('SELECT COUNT(*) AS c FROM messages');
    const stmtConvCount = db.prepare('SELECT COUNT(*) AS c FROM conversations');
    const stmtInsertMsg = db.prepare(
      'INSERT INTO messages (conversation_id, role, content, timestamp, model_used) VALUES (?, ?, ?, ?, ?)'
    );
    const stmtUpdateConv = db.prepare('UPDATE conversations SET updated_at = ? WHERE id = ?');
    const stmtClearMsgs = db.prepare('DELETE FROM messages');
    const stmtListMemAll = db.prepare(`
      SELECT id, content, category, created_at AS createdAt, updated_at AS updatedAt,
             importance, is_active AS isActive, source_conversation_id AS sourceConversationId
      FROM memories
      WHERE is_active = 1
      ORDER BY importance DESC, id DESC
    `);
    const stmtUpdateMemById = db.prepare(
      'UPDATE memories SET content = ?, category = ?, importance = ?, updated_at = ? WHERE id = ? AND is_active = 1'
    );
    const stmtListConvs = db.prepare(`
      SELECT c.id, c.title, c.created_at AS createdAt, c.updated_at AS updatedAt,
             COUNT(m.id) AS messageCount,
             (SELECT content FROM messages WHERE conversation_id = c.id ORDER BY timestamp DESC, id DESC LIMIT 1) AS lastMessage,
             (SELECT timestamp FROM messages WHERE conversation_id = c.id ORDER BY timestamp DESC, id DESC LIMIT 1) AS lastMessageAt
      FROM conversations c
      LEFT JOIN messages m ON m.conversation_id = c.id
      GROUP BY c.id
      ORDER BY c.updated_at DESC, c.id DESC
    `);
    const stmtGetConvById = db.prepare('SELECT id, title, created_at AS createdAt, updated_at AS updatedAt FROM conversations WHERE id = ?');
    const stmtGetConvMsgs = db.prepare(
      'SELECT id, conversation_id AS conversationId, role, content, timestamp, model_used AS modelUsed FROM messages WHERE conversation_id = ? ORDER BY timestamp ASC, id ASC'
    );
    const stmtDeleteConvById = db.prepare('DELETE FROM conversations WHERE id = ?');
    const stmtConvHasMatch = db.prepare('SELECT 1 FROM messages WHERE conversation_id = ? AND LOWER(content) LIKE ? LIMIT 1');

    function getFacts() {
      return stmtActiveFacts.all().map((r) => r.content);
    }

    function getHistory() {
      const convId = getDefaultConversationId();
      return stmtRecentMsgs.all(convId).map((r) => ({ role: r.role, content: r.content }));
    }

    function addFact(text, category = 'general', importance = 1) {
      const clean = String(text || '').trim();
      if (!clean) return false;
      const existing = stmtActiveFacts.all();
      if (!existing.some((f) => f.content.toLowerCase() === clean.toLowerCase())) {
        const now = Date.now();
        stmtInsertFact.run(clean, String(category || 'general'), now, now, Number(importance) || 1);
        if (logger) logger.info('Added memory fact', { category: String(category || 'general') });
      }
      return true;
    }

    function forgetFact(query) {
      const clean = String(query || '').trim();
      if (!clean) return 0;
      const rows = stmtActiveFacts.all();
      const now = Date.now();

      if (/^\d+$/.test(clean)) {
        const idx = parseInt(clean, 10) - 1;
        if (idx >= 0 && idx < rows.length) {
          stmtDeactivateById.run(now, rows[idx].id);
          if (logger) logger.info('Deactivated memory fact by index', { id: rows[idx].id });
          return 1;
        }
        return 0;
      }

      const needle = clean.toLowerCase();
      let removed = 0;
      db.transaction(() => {
        for (const r of rows) {
          if (r.content.toLowerCase().includes(needle)) {
            stmtDeactivateById.run(now, r.id);
            removed += 1;
          }
        }
      });
      if (removed > 0 && logger) logger.info('Deactivated memory facts by query', { removed });
      return removed;
    }

    function deleteFactByIndex(index) {
      const rows = stmtActiveFacts.all();
      if (typeof index !== 'number' || index < 0 || index >= rows.length) return false;
      stmtDeactivateById.run(Date.now(), rows[index].id);
      return true;
    }

    function appendExchange(userText, assistantText, modelUsed = null) {
      const convId = getDefaultConversationId();
      const now = Date.now();
      db.transaction(() => {
        stmtInsertMsg.run(convId, 'user', String(userText), now, null);
        stmtInsertMsg.run(convId, 'assistant', String(assistantText), now + 1, modelUsed ? String(modelUsed) : null);
        stmtUpdateConv.run(now + 1, convId);
      });
    }

    function clearHistory() {
      stmtClearMsgs.run();
      if (logger) logger.info('Cleared all conversation history');
    }

    function getSnapshot() {
      const facts = getFacts();
      const history = getHistory();
      const allHistory = stmtAllMsgs.all().reverse();
      const totalMessages = stmtTotalMsgCount.get().c;
      const conversationCount = stmtConvCount.get().c;
      return {
        facts,
        factCount: facts.length,
        history,
        allHistory,
        totalMessages,
        conversationCount,
        contextLimit: 12,
        filePath: db.dbPath
      };
    }

    function listMemories({ search = '', category = '' } = {}) {
      const q = String(search || '').trim().toLowerCase();
      const cat = String(category || '').trim();
      const all = stmtListMemAll.all().map((r) => ({
        ...r,
        category: MEMORY_CATEGORIES.includes(r.category) ? r.category : normalizeCategory(r.category)
      }));
      const filtered = all.filter((m) => {
        if (cat && cat !== 'All' && m.category !== cat) return false;
        if (q && !m.content.toLowerCase().includes(q) && !m.category.toLowerCase().includes(q)) return false;
        return true;
      });
      return { items: filtered, totalCount: all.length };
    }

    function createMemoryItem({ content, category = 'Other', importance = 1, sourceConversationId = null }) {
      const clean = String(content || '').trim();
      if (!clean) throw new Error('Memory content cannot be empty.');
      const existing = stmtActiveFacts.all();
      if (existing.some((f) => f.content.toLowerCase() === clean.toLowerCase())) {
        throw new Error('A matching memory already exists.');
      }
      const now = Date.now();
      const cat = normalizeCategory(category);
      const imp = Math.max(1, Math.min(3, Math.round(Number(importance) || 1)));
      const srcId = typeof sourceConversationId === 'number' && Number.isFinite(sourceConversationId) ? sourceConversationId : null;
      const res = db.prepare(
        'INSERT INTO memories (content, category, created_at, updated_at, importance, is_active, source_conversation_id) VALUES (?, ?, ?, ?, ?, 1, ?)'
      ).run(clean, cat, now, now, imp, srcId);
      if (logger) logger.info('Created memory item', { id: Number(res.lastInsertRowid), category: cat });
      return Number(res.lastInsertRowid);
    }

    function updateMemoryItem({ id, content, category, importance }) {
      const numId = Number(id);
      const clean = String(content || '').trim();
      if (!Number.isFinite(numId) || !clean) throw new Error('Invalid memory ID or empty content.');
      const cat = normalizeCategory(category);
      const imp = Math.max(1, Math.min(3, Math.round(Number(importance) || 1)));
      const res = stmtUpdateMemById.run(clean, cat, imp, Date.now(), numId);
      if (logger) logger.info('Updated memory item', { id: numId, changes: res.changes });
      return res.changes > 0;
    }

    function deleteMemoryById(id) {
      const numId = Number(id);
      if (!Number.isFinite(numId)) return false;
      const res = stmtDeactivateById.run(Date.now(), numId);
      if (logger) logger.info('Deleted memory item', { id: numId, changes: res.changes });
      return res.changes > 0;
    }

    function listConversations({ search = '' } = {}) {
      const q = String(search || '').trim().toLowerCase();
      const all = stmtListConvs.all();
      const filtered = q
        ? all.filter((c) => {
            if ((c.title || '').toLowerCase().includes(q)) return true;
            if ((c.lastMessage || '').toLowerCase().includes(q)) return true;
            return Boolean(stmtConvHasMatch.get(c.id, `%${q}%`));
          })
        : all;
      const totalMessages = stmtTotalMsgCount.get().c;
      return { items: filtered, totalCount: all.length, totalMessages };
    }

    function getConversationMessages(conversationId) {
      const numId = Number(conversationId);
      if (!Number.isFinite(numId)) return null;
      const conversation = stmtGetConvById.get(numId);
      if (!conversation) return null;
      const messages = stmtGetConvMsgs.all(numId);
      return { conversation, messages };
    }

    function deleteConversation(conversationId) {
      const numId = Number(conversationId);
      if (!Number.isFinite(numId)) return false;
      const res = stmtDeleteConvById.run(numId);
      if (logger) logger.info('Deleted conversation', { id: numId, changes: res.changes });
      return res.changes > 0;
    }

    return {
      addFact,
      forgetFact,
      deleteFactByIndex,
      appendExchange,
      clearHistory,
      getSnapshot,
      getFacts,
      getHistory,
      listMemories,
      createMemoryItem,
      updateMemoryItem,
      deleteMemoryById,
      listConversations,
      getConversationMessages,
      deleteConversation
    };
  }

  // --- Legacy JSON fallback ---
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
      factCount: mem.facts.length,
      history: [...mem.history],
      allHistory: [...mem.history],
      totalMessages: mem.history.length,
      conversationCount: mem.history.length > 0 ? 1 : 0,
      contextLimit: 12,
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

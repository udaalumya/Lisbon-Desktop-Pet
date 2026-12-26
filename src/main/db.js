const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA_VERSION = 3;

const MIGRATIONS = [
  {
    version: 1,
    up(db) {
      db.exec(`
        CREATE TABLE IF NOT EXISTS memories (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          content TEXT NOT NULL,
          category TEXT NOT NULL DEFAULT 'general',
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL,
          importance INTEGER NOT NULL DEFAULT 1,
          is_active INTEGER NOT NULL DEFAULT 1
        );
        CREATE INDEX IF NOT EXISTS idx_memories_active ON memories(is_active);

        CREATE TABLE IF NOT EXISTS conversations (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          title TEXT NOT NULL,
          created_at INTEGER NOT NULL,
          updated_at INTEGER NOT NULL
        );

        CREATE TABLE IF NOT EXISTS messages (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          conversation_id INTEGER NOT NULL,
          role TEXT NOT NULL CHECK(role IN ('user', 'assistant', 'system')),
          content TEXT NOT NULL,
          timestamp INTEGER NOT NULL,
          model_used TEXT,
          FOREIGN KEY (conversation_id) REFERENCES conversations(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_messages_conv_ts ON messages(conversation_id, timestamp);

        CREATE TABLE IF NOT EXISTS ai_usage (
          id INTEGER PRIMARY KEY AUTOINCREMENT,
          request_id TEXT UNIQUE,
          model TEXT NOT NULL,
          input_tokens INTEGER,
          output_tokens INTEGER,
          total_tokens INTEGER,
          cost REAL,
          request_status TEXT NOT NULL,
          http_status INTEGER,
          timestamp INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_ai_usage_ts ON ai_usage(timestamp);
        CREATE INDEX IF NOT EXISTS idx_ai_usage_model ON ai_usage(model);

        CREATE TABLE IF NOT EXISTS usage_alerts_sent (
          alert_key TEXT PRIMARY KEY,
          triggered_at INTEGER NOT NULL,
          spend REAL NOT NULL,
          limit_usd REAL NOT NULL
        );

        CREATE TABLE IF NOT EXISTS reminders (
          id TEXT PRIMARY KEY,
          title TEXT NOT NULL,
          description TEXT NOT NULL DEFAULT '',
          remind_at INTEGER NOT NULL,
          status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'fired', 'cancelled')),
          created_at INTEGER NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_reminders_status_due ON reminders(status, remind_at);

        CREATE TABLE IF NOT EXISTS preferences (
          key TEXT PRIMARY KEY,
          value TEXT NOT NULL,
          updated_at INTEGER NOT NULL
        );
      `);
    }
  },
  {
    version: 2,
    up(db) {
      const cols = db.prepare('PRAGMA table_info(ai_usage)').all().map((c) => c.name);
      if (!cols.includes('source')) {
        db.exec("ALTER TABLE ai_usage ADD COLUMN source TEXT NOT NULL DEFAULT 'openrouter'");
      }
      if (!cols.includes('intent')) {
        db.exec('ALTER TABLE ai_usage ADD COLUMN intent TEXT');
      }
      db.exec('CREATE INDEX IF NOT EXISTS idx_ai_usage_source ON ai_usage(source)');
    }
  },
  {
    version: 3,
    up(db) {
      const cols = db.prepare('PRAGMA table_info(memories)').all().map((c) => c.name);
      if (!cols.includes('source_conversation_id')) {
        db.exec('ALTER TABLE memories ADD COLUMN source_conversation_id INTEGER REFERENCES conversations(id) ON DELETE SET NULL');
      }
    }
  }
];

function createDatabase({ dbPath, logger }) {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });

  let db = null;
  let txDepth = 0;

  function moveCorruptAside(reason) {
    const suffix = `.corrupt.${Date.now()}`;
    for (const p of [dbPath, `${dbPath}-wal`, `${dbPath}-shm`]) {
      try {
        if (fs.existsSync(p)) {
          fs.renameSync(p, `${p}${suffix}`);
        }
      } catch (err) {
        if (logger) logger.warn('Failed to move corrupt DB file aside', { path: p, error: err.message });
      }
    }
    if (logger) logger.error('Recovered from corrupt SQLite database; created fresh database', { dbPath, reason });
  }

  function openAndCheck() {
    try {
      db = new DatabaseSync(dbPath);
      const qc = db.prepare('PRAGMA quick_check').get();
      if (!qc || qc.quick_check !== 'ok') {
        throw new Error(`quick_check failed: ${JSON.stringify(qc)}`);
      }
    } catch (err) {
      try {
        if (db) db.close();
      } catch {}
      db = null;
      moveCorruptAside(err.message);
      db = new DatabaseSync(dbPath);
    }

    db.exec(`
      PRAGMA journal_mode = WAL;
      PRAGMA synchronous = NORMAL;
      PRAGMA foreign_keys = ON;
      PRAGMA busy_timeout = 5000;
    `);
  }

  function transaction(fn) {
    const depth = txDepth;
    const spName = `sp_${depth}`;
    txDepth += 1;
    try {
      if (depth === 0) {
        db.exec('BEGIN IMMEDIATE');
      } else {
        db.exec(`SAVEPOINT ${spName}`);
      }
      const res = fn();
      if (depth === 0) {
        db.exec('COMMIT');
      } else {
        db.exec(`RELEASE SAVEPOINT ${spName}`);
      }
      return res;
    } catch (err) {
      try {
        if (depth === 0) {
          db.exec('ROLLBACK');
        } else {
          db.exec(`ROLLBACK TO SAVEPOINT ${spName}`);
          db.exec(`RELEASE SAVEPOINT ${spName}`);
        }
      } catch {}
      throw err;
    } finally {
      txDepth -= 1;
    }
  }

  function backup(destPath) {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    const escaped = destPath.replace(/'/g, "''");
    db.exec(`VACUUM INTO '${escaped}'`);
    return destPath;
  }

  function runMigrations() {
    db.exec(`
      CREATE TABLE IF NOT EXISTS schema_migrations (
        version INTEGER PRIMARY KEY,
        applied_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS migration_log (
        source TEXT PRIMARY KEY,
        status TEXT NOT NULL,
        migrated_count INTEGER NOT NULL DEFAULT 0,
        migrated_at INTEGER NOT NULL,
        error TEXT
      );
    `);

    const appliedRows = db.prepare('SELECT version FROM schema_migrations').all();
    const applied = new Set(appliedRows.map((r) => r.version));
    const pending = MIGRATIONS.filter((m) => !applied.has(m.version));

    if (pending.length > 0 && applied.size > 0) {
      try {
        backup(`${dbPath}.pre-migrate.${Date.now()}.bak`);
      } catch (err) {
        if (logger) logger.warn('Pre-migration backup failed', { error: err.message });
      }
    }

    const insertMig = db.prepare('INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)');
    for (const mig of pending) {
      transaction(() => {
        mig.up(db);
        insertMig.run(mig.version, Date.now());
      });
      if (logger) logger.info('Applied SQLite schema migration', { version: mig.version });
    }
  }

  function migrateFromJson(dataDir) {
    const checkDone = db.prepare('SELECT status FROM migration_log WHERE source = ?');
    const logMig = db.prepare(`
      INSERT INTO migration_log (source, status, migrated_count, migrated_at, error)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT(source) DO UPDATE SET
        status = excluded.status,
        migrated_count = excluded.migrated_count,
        migrated_at = excluded.migrated_at,
        error = excluded.error
    `);

    const results = {};

    function runSourceMigration(sourceName, fn) {
      const existing = checkDone.get(sourceName);
      if (existing && existing.status === 'done') {
        results[sourceName] = { status: 'skipped', reason: 'already_migrated' };
        return;
      }
      const filePath = path.join(dataDir, sourceName);
      if (!fs.existsSync(filePath)) {
        logMig.run(sourceName, 'done', 0, Date.now(), null);
        results[sourceName] = { status: 'done', count: 0, note: 'file_not_present' };
        return;
      }
      try {
        const raw = fs.readFileSync(filePath, 'utf8');
        const parsed = JSON.parse(raw);
        const count = transaction(() => fn(parsed));
        logMig.run(sourceName, 'done', count, Date.now(), null);
        results[sourceName] = { status: 'done', count };
        if (logger) logger.info('Migrated JSON data to SQLite', { source: sourceName, count });
      } catch (err) {
        logMig.run(sourceName, 'error', 0, Date.now(), err.message);
        results[sourceName] = { status: 'error', error: err.message };
        if (logger) logger.warn('JSON migration failed', { source: sourceName, error: err.message });
      }
    }

    runSourceMigration('memory.json', (parsed) => {
      if (!parsed || typeof parsed !== 'object') return 0;
      let count = 0;
      const now = Date.now();
      const existingFacts = db.prepare('SELECT LOWER(content) AS lc FROM memories WHERE is_active = 1').all();
      const seen = new Set(existingFacts.map((r) => r.lc));
      const insMem = db.prepare(
        'INSERT INTO memories (content, category, created_at, updated_at, importance, is_active) VALUES (?, ?, ?, ?, ?, 1)'
      );
      if (Array.isArray(parsed.facts)) {
        for (const f of parsed.facts) {
          const clean = String(f || '').trim();
          if (!clean || seen.has(clean.toLowerCase())) continue;
          seen.add(clean.toLowerCase());
          insMem.run(clean, 'general', now, now, 1);
          count += 1;
        }
      }

      if (Array.isArray(parsed.history) && parsed.history.length > 0) {
        let conv = db.prepare('SELECT id FROM conversations ORDER BY id ASC LIMIT 1').get();
        if (!conv) {
          const r = db.prepare('INSERT INTO conversations (title, created_at, updated_at) VALUES (?, ?, ?)').run('Default Conversation', now, now);
          conv = { id: Number(r.lastInsertRowid) };
        }
        const msgCount = db.prepare('SELECT COUNT(*) AS c FROM messages WHERE conversation_id = ?').get(conv.id).c;
        if (msgCount === 0) {
          const insMsg = db.prepare(
            'INSERT INTO messages (conversation_id, role, content, timestamp, model_used) VALUES (?, ?, ?, ?, ?)'
          );
          parsed.history.forEach((m, idx) => {
            if (!m || typeof m.content !== 'string') return;
            const role = m.role === 'assistant' || m.role === 'system' ? m.role : 'user';
            insMsg.run(conv.id, role, m.content, now + idx, null);
            count += 1;
          });
        }
      }
      return count;
    });

    runSourceMigration('usage.json', (parsed) => {
      if (!parsed || typeof parsed !== 'object') return 0;
      let count = 0;
      const insUsage = db.prepare(`
        INSERT OR IGNORE INTO ai_usage
          (request_id, model, input_tokens, output_tokens, total_tokens, cost, request_status, http_status, timestamp)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      if (Array.isArray(parsed.records)) {
        for (const r of parsed.records) {
          if (!r || typeof r.timestamp !== 'number') continue;
          const reqId = typeof r.id === 'string' && r.id ? r.id : `legacy-${r.timestamp}-${Math.random().toString(36).slice(2, 7)}`;
          const res = insUsage.run(
            reqId,
            typeof r.model === 'string' && r.model ? r.model : 'unknown',
            typeof r.promptTokens === 'number' ? r.promptTokens : null,
            typeof r.completionTokens === 'number' ? r.completionTokens : null,
            typeof r.totalTokens === 'number' ? r.totalTokens : null,
            typeof r.cost === 'number' ? r.cost : null,
            r.status === 'success' || r.status === 'empty' ? r.status : 'error',
            typeof r.httpStatus === 'number' ? r.httpStatus : null,
            r.timestamp
          );
          count += res.changes;
        }
      }
      const insAlert = db.prepare(`
        INSERT OR IGNORE INTO usage_alerts_sent (alert_key, triggered_at, spend, limit_usd)
        VALUES (?, ?, ?, ?)
      `);
      if (parsed.alertsSent && typeof parsed.alertsSent === 'object') {
        for (const [k, v] of Object.entries(parsed.alertsSent)) {
          if (!v || typeof v !== 'object') continue;
          const res = insAlert.run(
            k,
            typeof v.triggeredAt === 'number' ? v.triggeredAt : Date.now(),
            typeof v.spend === 'number' ? v.spend : 0,
            typeof v.limit === 'number' ? v.limit : 0
          );
          count += res.changes;
        }
      }
      return count;
    });

    runSourceMigration('reminders.json', (parsed) => {
      if (!Array.isArray(parsed)) return 0;
      let count = 0;
      const now = Date.now();
      const insRem = db.prepare(`
        INSERT OR IGNORE INTO reminders (id, title, description, remind_at, status, created_at)
        VALUES (?, ?, ?, ?, 'pending', ?)
      `);
      for (const r of parsed) {
        if (!r || !r.id || !r.task || typeof r.dueAt !== 'number') continue;
        const res = insRem.run(String(r.id), String(r.task), '', r.dueAt, now);
        count += res.changes;
      }
      return count;
    });

    runSourceMigration('settings.json', (parsed) => {
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return 0;
      let count = 0;
      const now = Date.now();
      const insPref = db.prepare(`
        INSERT OR IGNORE INTO preferences (key, value, updated_at)
        VALUES (?, ?, ?)
      `);
      for (const [k, v] of Object.entries(parsed)) {
        const res = insPref.run(String(k), JSON.stringify(v), now);
        count += res.changes;
      }
      return count;
    });

    return results;
  }

  function close() {
    if (db) {
      try {
        db.close();
      } catch {}
      db = null;
    }
  }

  openAndCheck();
  runMigrations();

  return {
    db,
    dbPath,
    schemaVersion: SCHEMA_VERSION,
    prepare: (sql) => db.prepare(sql),
    exec: (sql) => db.exec(sql),
    transaction,
    backup,
    migrateFromJson,
    close
  };
}

module.exports = { createDatabase, SCHEMA_VERSION };

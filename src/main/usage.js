const fs = require('fs');
const path = require('path');

const OPENROUTER_KEY_URL = 'https://openrouter.ai/api/v1/key';
const OPENROUTER_ACTIVITY_URL = 'https://openrouter.ai/api/v1/activity';
const VALID_RANGES = new Set(['today', '7d', '30d', 'all']);
const MAX_RECORDS = 10000;

function startOfLocalDay(ts) {
  const d = new Date(ts);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function startOfLocalMonth(ts) {
  const d = new Date(ts);
  d.setDate(1);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function toLocalDateKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function toLocalMonthKey(ts) {
  const d = new Date(ts);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

function numOrNull(v) {
  return typeof v === 'number' && Number.isFinite(v) ? v : null;
}

function createUsage({ dataDir, db, getApiKey, getSettings, onAlert, onUpdated, logger }) {
  const filePath = path.join(dataDir, 'usage.json');
  let store = {
    records: [],
    alertsSent: {}
  };

  let remoteAccount = null;
  let remoteActivity = null;
  let lastRefreshedAt = null;
  let connectionStatus = 'idle'; // 'idle' | 'unconfigured' | 'connected' | 'auth_error' | 'rate_limited' | 'offline' | 'error'
  let lastErrorMessage = '';

  const stmtDbCount = db ? db.prepare('SELECT COUNT(*) AS c FROM ai_usage') : null;
  const stmtDbInsertUsage = db ? db.prepare(`
    INSERT OR IGNORE INTO ai_usage
      (request_id, model, input_tokens, output_tokens, total_tokens, cost, request_status, http_status, timestamp, source, intent)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `) : null;
  const stmtDbRange = db ? db.prepare(`
    SELECT request_id AS id, model, input_tokens AS promptTokens, output_tokens AS completionTokens,
           total_tokens AS totalTokens, cost, request_status AS status, http_status AS httpStatus, timestamp,
           source, intent
    FROM ai_usage
    WHERE timestamp >= ?
    ORDER BY timestamp ASC, id ASC
  `) : null;
  const stmtDbRecent = db ? db.prepare(`
    SELECT request_id AS id, model, input_tokens AS promptTokens, output_tokens AS completionTokens,
           total_tokens AS totalTokens, cost, request_status AS status, http_status AS httpStatus, timestamp,
           source, intent
    FROM ai_usage
    ORDER BY timestamp DESC, id DESC
    LIMIT 25
  `) : null;
  const stmtDbPeriodSpend = db ? db.prepare(`
    SELECT
      COUNT(*) AS totalCount,
      SUM(CASE WHEN cost IS NOT NULL THEN 1 ELSE 0 END) AS totalKnown,
      SUM(COALESCE(cost, 0)) AS totalSpend,
      SUM(CASE WHEN timestamp >= ? THEN 1 ELSE 0 END) AS monthTotal,
      SUM(CASE WHEN timestamp >= ? AND cost IS NOT NULL THEN 1 ELSE 0 END) AS monthKnown,
      SUM(CASE WHEN timestamp >= ? THEN COALESCE(cost, 0) ELSE 0 END) AS monthSpend,
      SUM(CASE WHEN timestamp >= ? THEN 1 ELSE 0 END) AS todayTotal,
      SUM(CASE WHEN timestamp >= ? AND cost IS NOT NULL THEN 1 ELSE 0 END) AS todayKnown,
      SUM(CASE WHEN timestamp >= ? THEN COALESCE(cost, 0) ELSE 0 END) AS todaySpend
    FROM ai_usage
  `) : null;
  const stmtDbHasAlert = db ? db.prepare('SELECT 1 FROM usage_alerts_sent WHERE alert_key = ?') : null;
  const stmtDbInsertAlert = db ? db.prepare(`
    INSERT OR IGNORE INTO usage_alerts_sent (alert_key, triggered_at, spend, limit_usd)
    VALUES (?, ?, ?, ?)
  `) : null;

  function load() {
    if (db) return;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Invalid usage.json root structure');
      }
      const rawRecords = Array.isArray(parsed.records) ? parsed.records : [];
      store = {
        records: rawRecords
          .filter((r) => r && typeof r === 'object' && typeof r.timestamp === 'number' && Number.isFinite(r.timestamp))
          .map((r) => ({
            id: typeof r.id === 'string' ? r.id : `${r.timestamp}-loaded`,
            timestamp: r.timestamp,
            model: typeof r.model === 'string' && r.model.trim() ? r.model.trim() : 'unknown',
            promptTokens: numOrNull(r.promptTokens),
            completionTokens: numOrNull(r.completionTokens),
            totalTokens: numOrNull(r.totalTokens),
            cost: numOrNull(r.cost),
            status: r.status === 'success' || r.status === 'empty' ? r.status : 'error',
            httpStatus: numOrNull(r.httpStatus)
          })),
        alertsSent: parsed.alertsSent && typeof parsed.alertsSent === 'object' && !Array.isArray(parsed.alertsSent)
          ? parsed.alertsSent
          : {}
      };
    } catch (err) {
      if (err && err.code !== 'ENOENT' && logger) {
        logger.warn('Failed to parse usage.json; starting with empty usage store', { error: err.message });
      }
      store = { records: [], alertsSent: {} };
    }
  }

  function save() {
    if (db) return;
    const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    try {
      fs.mkdirSync(dataDir, { recursive: true });
      fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
      fs.renameSync(tmpPath, filePath);
    } catch (err) {
      try {
        if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
      } catch {}
      if (logger) logger.error('Failed to save usage.json', err);
    }
  }

  function computePeriodSpend(now = Date.now()) {
    const dayStart = startOfLocalDay(now);
    const monthStart = startOfLocalMonth(now);

    if (db) {
      const row = stmtDbPeriodSpend.get(monthStart, monthStart, monthStart, dayStart, dayStart, dayStart);
      return {
        todaySpend: row.todayTotal > 0 && row.todayKnown === 0 ? null : (row.todaySpend || 0),
        monthSpend: row.monthTotal > 0 && row.monthKnown === 0 ? null : (row.monthSpend || 0),
        totalSpend: row.totalCount > 0 && row.totalKnown === 0 ? null : (row.totalSpend || 0)
      };
    }

    let todaySpend = 0;
    let monthSpend = 0;
    let totalSpend = 0;
    let todayKnown = 0;
    let todayTotal = 0;
    let monthKnown = 0;
    let monthTotal = 0;
    let totalKnown = 0;
    let totalCount = 0;

    for (const r of store.records) {
      const hasCost = typeof r.cost === 'number' && Number.isFinite(r.cost);
      totalCount += 1;
      if (hasCost) {
        totalSpend += r.cost;
        totalKnown += 1;
      }
      if (r.timestamp >= monthStart) {
        monthTotal += 1;
        if (hasCost) {
          monthSpend += r.cost;
          monthKnown += 1;
        }
      }
      if (r.timestamp >= dayStart) {
        todayTotal += 1;
        if (hasCost) {
          todaySpend += r.cost;
          todayKnown += 1;
        }
      }
    }

    return {
      todaySpend: todayTotal > 0 && todayKnown === 0 ? null : todaySpend,
      monthSpend: monthTotal > 0 && monthKnown === 0 ? null : monthSpend,
      totalSpend: totalCount > 0 && totalKnown === 0 ? null : totalSpend
    };
  }

  function checkSpendingAlerts(now = Date.now()) {
    const settings = (getSettings && getSettings()) || {};
    const cfg = settings.usageAlerts || {};
    if (cfg.enabled === false) return;

    const { todaySpend, monthSpend } = computePeriodSpend(now);
    const dayKey = `daily:${toLocalDateKey(now)}`;
    const monthKey = `monthly:${toLocalMonthKey(now)}`;

    const dailyLimit = numOrNull(cfg.dailyLimitUsd);
    const dailySent = db ? Boolean(stmtDbHasAlert.get(dayKey)) : Boolean(store.alertsSent[dayKey]);
    if (dailyLimit !== null && dailyLimit > 0 && todaySpend !== null && todaySpend >= dailyLimit && !dailySent) {
      if (db) {
        stmtDbInsertAlert.run(dayKey, now, todaySpend, dailyLimit);
      } else {
        store.alertsSent[dayKey] = { triggeredAt: now, spend: todaySpend, limit: dailyLimit };
        save();
      }
      if (onAlert) {
        onAlert(`Heads up! Daily OpenRouter spending reached $${todaySpend.toFixed(4)} (limit: $${dailyLimit.toFixed(2)}).`);
      }
    }

    const monthlyLimit = numOrNull(cfg.monthlyLimitUsd);
    const monthlySent = db ? Boolean(stmtDbHasAlert.get(monthKey)) : Boolean(store.alertsSent[monthKey]);
    if (monthlyLimit !== null && monthlyLimit > 0 && monthSpend !== null && monthSpend >= monthlyLimit && !monthlySent) {
      if (db) {
        stmtDbInsertAlert.run(monthKey, now, monthSpend, monthlyLimit);
      } else {
        store.alertsSent[monthKey] = { triggeredAt: now, spend: monthSpend, limit: monthlyLimit };
        save();
      }
      if (onAlert) {
        onAlert(`Heads up! Monthly OpenRouter spending reached $${monthSpend.toFixed(4)} (limit: $${monthlyLimit.toFixed(2)}).`);
      }
    }
  }

  function recordRequest(entry) {
    try {
      const now = typeof entry.timestamp === 'number' ? entry.timestamp : Date.now();
      const promptTokens = numOrNull(entry.promptTokens);
      const completionTokens = numOrNull(entry.completionTokens);
      let totalTokens = numOrNull(entry.totalTokens);
      if (totalTokens === null && promptTokens !== null && completionTokens !== null) {
        totalTokens = promptTokens + completionTokens;
      }

      const incomingId = entry && entry.id ? String(entry.id) : null;
      if (!db && incomingId && store.records.some((r) => r.id === incomingId)) {
        return null;
      }

      const record = {
        id: incomingId || `${now}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: now,
        model: String(entry.model || 'unknown'),
        promptTokens,
        completionTokens,
        totalTokens,
        cost: numOrNull(entry.cost),
        status: entry.status === 'success' || entry.status === 'empty' || entry.status === 'local' ? entry.status : 'error',
        httpStatus: numOrNull(entry.httpStatus),
        source: entry.source === 'local' ? 'local' : 'openrouter',
        intent: entry.intent ? String(entry.intent) : null
      };

      if (db) {
        const res = stmtDbInsertUsage.run(
          record.id,
          record.model,
          record.promptTokens,
          record.completionTokens,
          record.totalTokens,
          record.cost,
          record.status,
          record.httpStatus,
          record.timestamp,
          record.source,
          record.intent
        );
        if (res.changes === 0) return null;
      } else {
        store.records.push(record);
        if (store.records.length > MAX_RECORDS) {
          store.records = store.records.slice(-MAX_RECORDS);
        }
        save();
      }
      checkSpendingAlerts(now);
      if (onUpdated) onUpdated();
      return record;
    } catch (err) {
      if (logger) logger.warn('Failed to record usage entry', { error: err.message });
      return null;
    }
  }

  function parseKeyPayload(json) {
    const d = json && json.data && typeof json.data === 'object' ? json.data : json;
    if (!d || typeof d !== 'object') return null;

    const freeReqRaw = d.free_model_daily_requests && typeof d.free_model_daily_requests === 'object'
      ? d.free_model_daily_requests
      : null;

    return {
      label: typeof d.label === 'string' && d.label.trim() ? d.label.trim() : null,
      limit: numOrNull(d.limit),
      limitRemaining: numOrNull(d.limit_remaining),
      limitReset: typeof d.limit_reset === 'string' ? d.limit_reset : null,
      usageTotal: numOrNull(d.usage),
      usageDaily: numOrNull(d.usage_daily),
      usageWeekly: numOrNull(d.usage_weekly),
      usageMonthly: numOrNull(d.usage_monthly),
      isFreeTier: typeof d.is_free_tier === 'boolean' ? d.is_free_tier : null,
      rateLimit: d.rate_limit && typeof d.rate_limit === 'object' ? d.rate_limit : null,
      freeModelDailyRequests: freeReqRaw
        ? {
            used: numOrNull(freeReqRaw.used),
            limit: numOrNull(freeReqRaw.limit),
            remaining: numOrNull(freeReqRaw.remaining)
          }
        : null
    };
  }

  async function refreshAccountUsage() {
    const key = getApiKey ? getApiKey() : '';
    if (!key) {
      remoteAccount = null;
      remoteActivity = null;
      connectionStatus = 'unconfigured';
      lastErrorMessage = 'No OpenRouter API key saved.';
      lastRefreshedAt = Date.now();
      return getDashboard('30d');
    }

    try {
      const res = await fetch(OPENROUTER_KEY_URL, {
        method: 'GET',
        headers: { Authorization: `Bearer ${key}` },
        signal: AbortSignal.timeout(15000)
      });

      if (!res.ok) {
        if (res.status === 401 || res.status === 403) {
          connectionStatus = 'auth_error';
          lastErrorMessage = res.status === 401
            ? 'OpenRouter rejected the API key (HTTP 401).'
            : 'API key lacks permission to read key metadata (HTTP 403).';
        } else if (res.status === 429) {
          connectionStatus = 'rate_limited';
          lastErrorMessage = 'OpenRouter rate limit reached (HTTP 429). Try again shortly.';
        } else {
          connectionStatus = 'error';
          lastErrorMessage = `OpenRouter returned HTTP ${res.status}.`;
        }
        lastRefreshedAt = Date.now();
        if (logger) logger.warn('OpenRouter key usage fetch returned HTTP error', { status: res.status });
        return getDashboard('30d');
      }

      const json = await res.json();
      remoteAccount = parseKeyPayload(json);
      connectionStatus = 'connected';
      lastErrorMessage = '';
      lastRefreshedAt = Date.now();

      // Best-effort probe of /api/v1/activity (may require Activity Read Only permission)
      try {
        const actRes = await fetch(OPENROUTER_ACTIVITY_URL, {
          method: 'GET',
          headers: { Authorization: `Bearer ${key}` },
          signal: AbortSignal.timeout(10000)
        });
        if (actRes.ok) {
          const actJson = await actRes.json();
          const rows = Array.isArray(actJson && actJson.data) ? actJson.data : [];
          remoteActivity = { available: true, rowCount: rows.length };
        } else {
          remoteActivity = { available: false, status: actRes.status };
        }
      } catch {
        remoteActivity = { available: false };
      }

      if (onUpdated) onUpdated();
      return getDashboard('30d');
    } catch (err) {
      connectionStatus = 'offline';
      lastErrorMessage = 'Could not reach OpenRouter. Check your internet connection.';
      lastRefreshedAt = Date.now();
      if (logger) logger.warn('OpenRouter key usage fetch failed', { error: err.message });
      return getDashboard('30d');
    }
  }

  function getRangeCutoff(range, now = Date.now()) {
    if (range === 'today') return startOfLocalDay(now);
    if (range === '7d') return startOfLocalDay(now - 6 * 86400000);
    if (range === '30d') return startOfLocalDay(now - 29 * 86400000);
    return 0;
  }

  function getDashboard(requestedRange = '30d') {
    const range = VALID_RANGES.has(requestedRange) ? requestedRange : '30d';
    const now = Date.now();
    const cutoff = getRangeCutoff(range, now);
    const { todaySpend, monthSpend, totalSpend } = computePeriodSpend(now);

    const filtered = db ? stmtDbRange.all(cutoff) : store.records.filter((r) => r.timestamp >= cutoff);

    let inputTokens = 0;
    let outputTokens = 0;
    let totalTokens = 0;
    let rangeCost = 0;
    let costKnownCount = 0;
    let successRequests = 0;
    let failedRequests = 0;
    let localRequests = 0;
    let localSimple = 0;
    let localMemoryQa = 0;
    let localCommands = 0;
    let openRouterRequests = 0;

    const modelMap = new Map();
    const dailyMap = new Map();

    for (const r of filtered) {
      const isLocal = r.source === 'local' || r.model === 'local/router' || r.model === 'local/memory' || r.status === 'local';
      if (isLocal) {
        localRequests += 1;
        if (r.intent === 'memory_qa') localMemoryQa += 1;
        else if (r.intent === 'app_command' || r.intent === 'reminder') localCommands += 1;
        else localSimple += 1;
        continue;
      }

      openRouterRequests += 1;
      const pTok = typeof r.promptTokens === 'number' ? r.promptTokens : 0;
      const cTok = typeof r.completionTokens === 'number' ? r.completionTokens : 0;
      const tTok = typeof r.totalTokens === 'number' ? r.totalTokens : (pTok + cTok);
      const rCost = typeof r.cost === 'number' ? r.cost : null;

      inputTokens += pTok;
      outputTokens += cTok;
      totalTokens += tTok;
      if (rCost !== null) {
        rangeCost += rCost;
        costKnownCount += 1;
      }
      if (r.status === 'success') successRequests += 1;
      else failedRequests += 1;

      const mKey = r.model || 'unknown';
      let mAgg = modelMap.get(mKey);
      if (!mAgg) {
        mAgg = {
          model: mKey,
          requests: 0,
          successRequests: 0,
          failedRequests: 0,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          cost: 0,
          costKnownCount: 0
        };
        modelMap.set(mKey, mAgg);
      }
      mAgg.requests += 1;
      if (r.status === 'success') mAgg.successRequests += 1;
      else mAgg.failedRequests += 1;
      mAgg.inputTokens += pTok;
      mAgg.outputTokens += cTok;
      mAgg.totalTokens += tTok;
      if (rCost !== null) {
        mAgg.cost += rCost;
        mAgg.costKnownCount += 1;
      }

      const dKey = toLocalDateKey(r.timestamp);
      let dAgg = dailyMap.get(dKey);
      if (!dAgg) {
        dAgg = {
          date: dKey,
          cost: 0,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
          requests: 0
        };
        dailyMap.set(dKey, dAgg);
      }
      dAgg.requests += 1;
      dAgg.inputTokens += pTok;
      dAgg.outputTokens += cTok;
      dAgg.totalTokens += tTok;
      if (rCost !== null) dAgg.cost += rCost;
    }

    const totalRequests = openRouterRequests;
    const avgCostPerOrReq = costKnownCount > 0 ? (rangeCost / costKnownCount) : null;
    const estimatedCostSavedUsd = avgCostPerOrReq !== null && localRequests > 0
      ? localRequests * avgCostPerOrReq
      : (localRequests === 0 ? 0 : null);
    const models = Array.from(modelMap.values())
      .map((m) => ({
        ...m,
        cost: m.costKnownCount > 0 ? m.cost : null,
        sharePct: totalTokens > 0
          ? (m.totalTokens / totalTokens) * 100
          : (totalRequests > 0 ? (m.requests / totalRequests) * 100 : 0)
      }))
      .sort((a, b) => (b.cost || 0) - (a.cost || 0) || b.totalTokens - a.totalTokens || b.requests - a.requests);

    const dailySeries = Array.from(dailyMap.values()).sort((a, b) => a.date.localeCompare(b.date));
    const recentActivity = db ? stmtDbRecent.all() : store.records.slice(-25).reverse();
    const allTimeRequests = db ? stmtDbCount.get().c : store.records.length;

    const settings = (getSettings && getSettings()) || {};
    const alertsCfg = settings.usageAlerts || {};

    return {
      range,
      overview: {
        todaySpend,
        monthSpend,
        totalSpend,
        rangeCost: costKnownCount > 0 ? rangeCost : null,
        costKnownCount,
        totalRequests,
        openRouterRequests,
        localRequests,
        localBreakdown: {
          simple: localSimple,
          memoryQa: localMemoryQa,
          commands: localCommands
        },
        estimatedCostSavedUsd,
        allTimeRequests,
        successRequests,
        failedRequests,
        inputTokens,
        outputTokens,
        totalTokens
      },
      models,
      dailySeries,
      recentActivity,
      account: remoteAccount,
      remoteActivity,
      connectionStatus,
      lastErrorMessage,
      lastRefreshedAt,
      alerts: {
        enabled: alertsCfg.enabled !== false,
        dailyLimitUsd: numOrNull(alertsCfg.dailyLimitUsd),
        monthlyLimitUsd: numOrNull(alertsCfg.monthlyLimitUsd)
      }
    };
  }

  load();

  return {
    recordRequest,
    refreshAccountUsage,
    getDashboard,
    checkSpendingAlerts,
    VALID_RANGES
  };
}

module.exports = { createUsage, OPENROUTER_KEY_URL, OPENROUTER_ACTIVITY_URL, VALID_RANGES };

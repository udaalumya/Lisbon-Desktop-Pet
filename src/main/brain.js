const fs = require('fs');
const { classifyIntent, generateLocalResponse } = require('./router');
const { answerMemoryQuestion } = require('./memory-qa');

const OPENROUTER_CHAT_URL = 'https://openrouter.ai/api/v1/chat/completions';

function selectRelevantFacts(facts, queryText, intent) {
  if (!Array.isArray(facts) || facts.length === 0) return [];
  const words = String(queryText || '')
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length >= 3);

  if (words.length === 0) {
    return intent === 'general_question' ? [] : facts.slice(0, 3);
  }

  const scored = facts
    .map((fact) => {
      const lower = fact.toLowerCase();
      let score = 0;
      for (const w of words) {
        if (lower.includes(w)) score += 1;
      }
      return { fact, score };
    })
    .filter((item) => item.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    return scored.slice(0, 5).map((item) => item.fact);
  }
  return intent === 'general_question' ? [] : facts.slice(0, 3);
}

function getTokenBudget(intent, responseLength) {
  const isDeep = intent === 'coding_debugging' || intent === 'research_explanation' || intent === 'complex_reasoning' || intent === 'project_discussion';
  if (responseLength === 'detailed') return isDeep ? 1200 : 500;
  if (responseLength === 'balanced') return isDeep ? 700 : 300;
  return isDeep ? 450 : 180; // concise default
}

function getBrevityInstruction(intent, responseLength) {
  const isDeep = intent === 'coding_debugging' || intent === 'research_explanation' || intent === 'complex_reasoning' || intent === 'project_discussion';
  if (isDeep) {
    return responseLength === 'concise'
      ? 'Be clear, accurate, and concise. Give the exact technical answer without filler.'
      : 'Provide a clear, well-structured, accurate answer with the detail needed.';
  }
  if (responseLength === 'detailed') {
    return 'Answer clearly and helpfully while staying friendly and in character.';
  }
  if (responseLength === 'balanced') {
    return 'Keep responses natural and brief (1-3 sentences), with no unsolicited follow-up questions.';
  }
  return 'Keep responses short and natural (1-2 sentences). No filler, no repeated greetings, and no unsolicited follow-up questions.';
}

function createBrain({ personaPath, memory, getSettings, getApiKey, tryHandleReminder, tryHandleCommand, recordUsage, onReaction, logger }) {
  function readPersona() {
    try {
      return fs.readFileSync(personaPath, 'utf8').trim();
    } catch {
      return 'You are Lisbon, a tiny desktop companion. Friendly, intelligent, emotionally expressive, curious and gently playful. Reply in English unless asked otherwise.';
    }
  }

  function safeRecordUsage(entry) {
    if (!recordUsage) return;
    try {
      recordUsage(entry);
    } catch (err) {
      if (logger) logger.warn('Usage recording failed without blocking chat', { error: err.message });
    }
  }

  function triggerReaction(state, durationMs) {
    if (!onReaction) return;
    try {
      onReaction(state, durationMs);
    } catch {}
  }

  async function reply(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return 'Say something!';

    const cmdReply = tryHandleCommand ? await tryHandleCommand(text) : null;
    if (cmdReply) {
      safeRecordUsage({ timestamp: Date.now(), model: 'local/router', promptTokens: 0, completionTokens: 0, totalTokens: 0, cost: null, status: 'local', source: 'local', intent: 'app_command' });
      if (/^(?:Which |Close |Could not |I could not |Sorry, I cannot |I am not allowed )|does not support/i.test(cmdReply)) {
        triggerReaction('confused', 3800);
      } else {
        triggerReaction('happy', 3800);
      }
      return cmdReply;
    }

    const reminderReply = tryHandleReminder ? tryHandleReminder(text) : null;
    if (reminderReply) {
      safeRecordUsage({ timestamp: Date.now(), model: 'local/router', promptTokens: 0, completionTokens: 0, totalTokens: 0, cost: null, status: 'local', source: 'local', intent: 'reminder' });
      if (reminderReply.startsWith('Got it!')) triggerReaction('happy', 3800);
      return reminderReply;
    }

    const rememberMatch = text.match(/^(?:remember(?:\s+that)?|update\s+my\s+preference(?:\s+to)?)\s+(.+)/i);
    if (rememberMatch) {
      const cat = /^update\s+my\s+preference/i.test(text) ? 'Preferences' : 'Other';
      memory.addFact(rememberMatch[1], cat);
      triggerReaction('happy', 3600);
      return 'Got it, I will remember that.';
    }

    const forgetMatch = text.match(/^forget\s+(.+)/i);
    if (forgetMatch) {
      const removed = memory.forgetFact(forgetMatch[1]);
      return removed > 0 ? 'Okay, I forgot that.' : 'I could not find any saved fact matching that.';
    }

    const settings = getSettings() || {};
    const routingCfg = settings.aiRouting || {};
    const hybridEnabled = routingCfg.enabled !== false;
    const localSimpleEnabled = routingCfg.localSimpleEnabled !== false;
    const responseLength = ['concise', 'balanced', 'detailed'].includes(routingCfg.responseLength)
      ? routingCfg.responseLength
      : 'concise';
    const openRouterFallback = routingCfg.openRouterFallback !== false;

    const classification = classifyIntent(text);

    // Priority 2: Simple local conversation responses (greetings, goodbyes, thanks, small talk)
    if (hybridEnabled && localSimpleEnabled && classification.route === 'local' && classification.intent !== 'time_date') {
      const localOut = generateLocalResponse(classification.intent, text, { responseLength });
      if (localOut) {
        if (logger) logger.info('Handled locally without OpenRouter', { intent: classification.intent });
        if (/\b(?:yay|celebrate|we did it|awesome|great job)\b/i.test(text)) {
          triggerReaction('excited', 4000);
        } else if (classification.intent === 'thanks') {
          triggerReaction('happy', 3400);
        }
        safeRecordUsage({
          timestamp: Date.now(),
          model: 'local/router',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          cost: null,
          status: 'local',
          source: 'local',
          intent: classification.intent
        });
        return localOut;
      }
    }

    // Priority 3: Local memory question answering (zero OpenRouter tokens)
    if (hybridEnabled) {
      const memItems = typeof memory.listMemories === 'function'
        ? memory.listMemories().items
        : memory.getFacts().map((content) => ({ content, category: 'Other', importance: 1 }));
      const memQa = answerMemoryQuestion(text, memItems);
      if (memQa.handled && memQa.answer) {
        if (logger) logger.info('Answered personal memory locally without OpenRouter', { confidence: memQa.confidence, matchCount: memQa.matches.length });
        safeRecordUsage({
          timestamp: Date.now(),
          model: 'local/memory',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          cost: null,
          status: 'local',
          source: 'local',
          intent: 'memory_qa'
        });
        return memQa.answer;
      }
    }

    // Priority 4: Local dynamic information queries (time & date)
    if (hybridEnabled && localSimpleEnabled && classification.route === 'local' && classification.intent === 'time_date') {
      const localOut = generateLocalResponse('time_date', text, { responseLength });
      if (localOut) {
        if (logger) logger.info('Handled dynamic query locally without OpenRouter', { intent: 'time_date' });
        safeRecordUsage({
          timestamp: Date.now(),
          model: 'local/router',
          promptTokens: 0,
          completionTokens: 0,
          totalTokens: 0,
          cost: null,
          status: 'local',
          source: 'local',
          intent: 'time_date'
        });
        return localOut;
      }
    }

    if (classification.intent === 'uncertain' && !openRouterFallback) {
      return 'I am not sure how to handle that locally. Enable OpenRouter fallback in Settings for complex questions.';
    }

    const apiKey = getApiKey ? getApiKey() : '';
    if (!apiKey) return 'I need an OpenRouter API key. Open Lisbon Settings and add it under AI Configuration.';

    const model = settings.openRouterModel || 'openai/gpt-4o-mini';
    const relevantFacts = selectRelevantFacts(memory.getFacts(), text, classification.intent);
    const systemParts = [
      readPersona(),
      getBrevityInstruction(classification.intent, responseLength)
    ];
    if (relevantFacts.length > 0) {
      systemParts.push(`Relevant user facts:\n- ${relevantFacts.join('\n- ')}`);
    }

    const historyLimit = (classification.intent === 'coding_debugging' || classification.intent === 'research_explanation' || classification.intent === 'complex_reasoning' || classification.intent === 'project_discussion') ? 8 : 4;
    const recentHistory = memory.getHistory().slice(-historyLimit);
    const maxTokens = getTokenBudget(classification.intent, responseLength);

    const messages = [
      { role: 'system', content: systemParts.join('\n\n') },
      ...recentHistory,
      { role: 'user', content: text }
    ];

    try {
      const res = await fetch(OPENROUTER_CHAT_URL, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
          'X-Title': 'Lisbon Desktop Pet'
        },
        body: JSON.stringify({ model, messages, max_tokens: maxTokens, stream: false }),
        signal: AbortSignal.timeout(60000)
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        if (logger) logger.warn('OpenRouter HTTP error', { status: res.status, model, errBody: errBody.slice(0, 1200) });
        safeRecordUsage({
          timestamp: Date.now(),
          model,
          promptTokens: null,
          completionTokens: null,
          totalTokens: null,
          cost: null,
          status: 'error',
          httpStatus: res.status,
          source: 'openrouter',
          intent: classification.intent
        });
        if (res.status === 401) return 'OpenRouter rejected the API key. Check it in Lisbon Settings.';
        if (res.status === 402) return 'Your OpenRouter account needs credits or an available billing balance.';
        if (res.status === 429) return 'OpenRouter is rate-limiting requests. Please try again shortly.';
        if (res.status === 404) return `The model "${model}" was not found. Check the model ID in Lisbon Settings.`;
        return `OpenRouter returned error ${res.status}. Check the Lisbon log for details.`;
      }

      const data = await res.json();
      const out = data && data.choices && data.choices[0] && data.choices[0].message && typeof data.choices[0].message.content === 'string'
        ? data.choices[0].message.content.trim()
        : '';

      const usageMeta = data && data.usage && typeof data.usage === 'object' ? data.usage : null;
      const actualModel = data && typeof data.model === 'string' && data.model.trim() ? data.model.trim() : model;
      if (logger) {
        logger.info('OpenRouter chat completed', {
          model: actualModel,
          intent: classification.intent,
          status: res.status,
          promptTokens: usageMeta && typeof usageMeta.prompt_tokens === 'number' ? usageMeta.prompt_tokens : null,
          completionTokens: usageMeta && typeof usageMeta.completion_tokens === 'number' ? usageMeta.completion_tokens : null
        });
      }
      safeRecordUsage({
        id: data && data.id ? data.id : undefined,
        timestamp: Date.now(),
        model: actualModel,
        promptTokens: usageMeta && typeof usageMeta.prompt_tokens === 'number' ? usageMeta.prompt_tokens : null,
        completionTokens: usageMeta && typeof usageMeta.completion_tokens === 'number' ? usageMeta.completion_tokens : null,
        totalTokens: usageMeta && typeof usageMeta.total_tokens === 'number' ? usageMeta.total_tokens : null,
        cost: usageMeta && typeof usageMeta.cost === 'number' ? usageMeta.cost : null,
        status: out ? 'success' : 'empty',
        httpStatus: res.status,
        source: 'openrouter',
        intent: classification.intent
      });

      if (!out) {
        triggerReaction('confused', 3600);
        return 'Hmm, I drew a blank. Ask me again?';
      }

      memory.appendExchange(text, out, actualModel);
      return out;
    } catch (err) {
      if (logger) logger.warn('OpenRouter request failed', { error: err.message, model });
      safeRecordUsage({
        timestamp: Date.now(),
        model,
        promptTokens: null,
        completionTokens: null,
        totalTokens: null,
        cost: null,
        status: 'error',
        httpStatus: null,
        source: 'openrouter',
        intent: classification.intent
      });
      return 'I could not reach OpenRouter. Check your internet connection and try again.';
    }
  }

  return { reply };
}

module.exports = { createBrain, OPENROUTER_CHAT_URL, selectRelevantFacts, getTokenBudget };

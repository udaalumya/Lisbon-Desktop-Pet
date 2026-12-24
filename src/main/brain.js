const fs = require('fs');

const OLLAMA_BASE_URL = 'http://127.0.0.1:11435';
const OLLAMA_CHAT_URL = `${OLLAMA_BASE_URL}/api/chat`;
const OLLAMA_PS_URL = `${OLLAMA_BASE_URL}/api/ps`;

/**
 * Local LLM brain using project's standalone Ollama on 127.0.0.1:11435.
 */
function createBrain({ personaPath, memory, getSettings, tryHandleReminder, tryHandleCommand, logger }) {
  function readPersona() {
    try {
      return fs.readFileSync(personaPath, 'utf8').trim();
    } catch {
      return 'You are Lisbon, a tiny desktop companion. Cheeky, kind, curious, a little lazy. Reply in English in 1-2 short sentences.';
    }
  }

  async function unloadModel(modelName) {
    try {
      await fetch(OLLAMA_CHAT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          model: modelName,
          messages: [],
          keep_alive: 0
        }),
        signal: AbortSignal.timeout(5000)
      });
    } catch (err) {
      if (logger) logger.warn('Failed to unload model', { modelName, error: err.message });
    }
  }

  async function unloadModels() {
    const names = new Set();
    const settings = getSettings();
    if (settings && settings.model) names.add(settings.model);

    try {
      const res = await fetch(OLLAMA_PS_URL, { signal: AbortSignal.timeout(2500) });
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data.models)) {
          for (const m of data.models) {
            if (m && m.name) names.add(m.name);
          }
        }
      }
    } catch {
      // Ollama may not be running yet
    }

    for (const name of names) {
      await unloadModel(name);
    }
    if (logger) logger.info('Unloaded Ollama models for Work Mode', { models: [...names] });
  }

  async function reply(rawText) {
    const text = String(rawText || '').trim();
    if (!text) return 'Say something!';

    const cmdReply = tryHandleCommand ? await tryHandleCommand(text) : null;
    if (cmdReply) {
      return cmdReply;
    }

    const reminderReply = tryHandleReminder ? tryHandleReminder(text) : null;
    if (reminderReply) {
      return reminderReply;
    }

    const rememberMatch = text.match(/^remember\s+(.+)/i);
    if (rememberMatch) {
      memory.addFact(rememberMatch[1]);
      return 'Got it, I will remember that.';
    }

    const forgetMatch = text.match(/^forget\s+(.+)/i);
    if (forgetMatch) {
      const removed = memory.forgetFact(forgetMatch[1]);
      return removed > 0
        ? 'Okay, I forgot that.'
        : 'I could not find any saved fact matching that.';
    }

    const settings = getSettings();
    const model = (settings && settings.model) || 'llama3.2:3b';
    const workMode = Boolean(settings && settings.workMode);
    const facts = memory.getFacts();
    const systemParts = [readPersona()];
    if (facts.length > 0) {
      systemParts.push(`Things you remember about the user:\n- ${facts.join('\n- ')}`);
    }

    const messages = [
      { role: 'system', content: systemParts.join('\n\n') },
      ...memory.getHistory(),
      { role: 'user', content: text }
    ];

    const payload = {
      model,
      stream: false,
      think: false,
      messages
    };
    if (workMode) {
      payload.options = { num_gpu: 0 };
    }

    try {
      const res = await fetch(OLLAMA_CHAT_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(45000)
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        if (logger) logger.warn('Ollama HTTP error', { status: res.status, model, errBody });
        if (res.status === 404) {
          return `Model "${model}" is not installed in Ollama yet. Check Settings or pull it first.`;
        }
        return `Ollama returned error ${res.status}. Check the log file for details.`;
      }

      const data = await res.json();
      const out = data && data.message && typeof data.message.content === 'string'
        ? data.message.content.trim()
        : '';

      if (!out) {
        return 'Hmm, I drew a blank. Ask me again?';
      }

      memory.appendExchange(text, out);
      return out;
    } catch (err) {
      if (logger) logger.warn('Ollama request failed', { error: err.message });
      return 'Ollama is not running on 127.0.0.1:11435. Start it with start.bat.';
    }
  }

  return { reply, unloadModels };
}

module.exports = { createBrain, OLLAMA_CHAT_URL };

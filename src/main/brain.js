const fs = require('fs');

const OLLAMA_BASE_URL = 'http://127.0.0.1:11435';
const OLLAMA_CHAT_URL = `${OLLAMA_BASE_URL}/api/chat`;
const OLLAMA_PS_URL = `${OLLAMA_BASE_URL}/api/ps`;

/**
 * Local LLM brain supporting streaming replies via llama.cpp (Vulkan/CPU) and Ollama.
 */
function createBrain({ personaPath, memory, getSettings, tryHandleReminder, tryHandleCommand, llamacpp, logger }) {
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
        body: JSON.stringify({ model: modelName, messages: [], keep_alive: 0 }),
        signal: AbortSignal.timeout(5000)
      });
    } catch {}
  }

  async function unloadModels() {
    if (llamacpp) llamacpp.stop();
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
    } catch {}

    for (const name of names) {
      await unloadModel(name);
    }
    if (logger) logger.info('Unloaded LLM models for Work Mode', { models: [...names] });
  }

  async function streamChat({ url, body, isOpenAICompat, onToken, onSentence }) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(45000)
    });

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      const err = new Error(`HTTP ${res.status}: ${errBody}`);
      err.status = res.status;
      throw err;
    }

    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let lineBuf = '';
    let full = '';
    let sentBuf = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      lineBuf += decoder.decode(value, { stream: true });
      const lines = lineBuf.split('\n');
      lineBuf = lines.pop();

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line) continue;

        let tok = '';
        if (isOpenAICompat) {
          if (!line.startsWith('data: ')) continue;
          const payload = line.slice(6).trim();
          if (payload === '[DONE]') continue;
          const j = JSON.parse(payload);
          tok = (j.choices && j.choices[0] && j.choices[0].delta && j.choices[0].delta.content) || '';
        } else {
          const j = JSON.parse(line);
          tok = (j.message && j.message.content) || '';
        }

        if (tok) {
          full += tok;
          sentBuf += tok;
          if (onToken) onToken(full);

          // Flush completed sentences as soon as punctuation + space arrives
          let m;
          while ((m = sentBuf.match(/^([\s\S]*?[.!?])(\s+)([\s\S]*)$/))) {
            const sentence = m[1].trim();
            sentBuf = m[3];
            if (sentence && onSentence) onSentence(sentence);
          }
        }
      }
    }

    const rem = sentBuf.trim();
    if (rem && onSentence) onSentence(rem);
    return full.trim();
  }

  async function reply(rawText, { onToken, onSentence } = {}) {
    const text = String(rawText || '').trim();
    if (!text) return 'Say something!';

    const cmdReply = tryHandleCommand ? await tryHandleCommand(text) : null;
    if (cmdReply) {
      if (onSentence) onSentence(cmdReply);
      return cmdReply;
    }

    const reminderReply = tryHandleReminder ? tryHandleReminder(text) : null;
    if (reminderReply) {
      if (onSentence) onSentence(reminderReply);
      return reminderReply;
    }

    const rememberMatch = text.match(/^remember\s+(.+)/i);
    if (rememberMatch) {
      memory.addFact(rememberMatch[1]);
      const msg = 'Got it, I will remember that.';
      if (onSentence) onSentence(msg);
      return msg;
    }

    const forgetMatch = text.match(/^forget\s+(.+)/i);
    if (forgetMatch) {
      const removed = memory.forgetFact(forgetMatch[1]);
      const msg = removed > 0 ? 'Okay, I forgot that.' : 'I could not find any saved fact matching that.';
      if (onSentence) onSentence(msg);
      return msg;
    }

    const settings = getSettings();
    const model = (settings && settings.model) || 'llama3.2:3b';
    const workMode = Boolean(settings && settings.workMode);
    const preferLlamaCpp = settings && settings.engine !== 'ollama' && llamacpp && llamacpp.isAvailable();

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

    if (preferLlamaCpp) {
      try {
        const started = await llamacpp.start({ workMode });
        if (started) {
          const out = await streamChat({
            url: `${llamacpp.LLAMA_BASE_URL}/v1/chat/completions`,
            body: { model, stream: true, max_tokens: 160, messages },
            isOpenAICompat: true,
            onToken,
            onSentence
          });
          if (out) {
            memory.appendExchange(text, out);
            return out;
          }
        }
      } catch (err) {
        if (logger) logger.warn('llama.cpp request failed, falling back to Ollama', { error: err.message });
      }
    }

    // Ollama path (kept working alongside llama.cpp)
    const payload = { model, stream: true, think: false, messages };
    if (workMode) payload.options = { num_gpu: 0 };

    try {
      const out = await streamChat({
        url: OLLAMA_CHAT_URL,
        body: payload,
        isOpenAICompat: false,
        onToken,
        onSentence
      });
      if (!out) {
        const fallback = 'Hmm, I drew a blank. Ask me again?';
        if (onSentence) onSentence(fallback);
        return fallback;
      }
      memory.appendExchange(text, out);
      return out;
    } catch (err) {
      if (logger) logger.warn('LLM request failed', { error: err.message });
      const msg = err.status === 404
        ? `Model "${model}" is not installed in Ollama yet. Check Settings or First-Run Setup.`
        : 'Local AI engine is not running. Check First-Run Setup or start.bat.';
      if (onSentence) onSentence(msg);
      return msg;
    }
  }

  return { reply, unloadModels };
}

module.exports = { createBrain, OLLAMA_CHAT_URL };

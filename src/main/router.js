const GREETING_RE = /^(?:hi|hello|hey|hiya|howdy|yo|sup|good\s+morning|good\s+afternoon|good\s+evening|morning|evening)(?:\s+(?:lisbon|miko|there))?[!., ]*$/i;
const GOODBYE_RE = /^(?:bye|goodbye|see\s+(?:ya|you(?:\s+(?:later|soon))?)|good\s*night|nighty?\s*night|talk\s+(?:to\s+you\s+)?later|gotta\s+go|cya)(?:\s+(?:lisbon|miko))?[!., ]*$/i;
const THANKS_RE = /^(?:thanks?(?:\s+(?:a\s+lot|so\s+much|very\s+much))?|thank\s+you(?:\s+(?:so\s+much|very\s+much))?|thx|ty|much\s+appreciated|appreciate\s+it)(?:\s+(?:lisbon|miko))?[!., ]*$/i;

const TIME_DATE_RE = /^(?:what(?:'s|\s+is)\s+the\s+(?:current\s+)?(?:time|date|day)|what\s+time\s+is\s+it(?:\s+(?:right\s+)?now)?|tell\s+me\s+the\s+(?:time|date)|what\s+day\s+(?:is\s+it|of\s+the\s+week\s+is\s+it)(?:\s+today)?|what(?:'s|\s+is)\s+today(?:'s)?\s+date)[?!. ]*$/i;

const SMALL_TALK_RE = /^(?:how\s+are\s+you(?:\s+doing)?|how(?:'s|\s+is)\s+(?:it\s+going|your\s+day)|what(?:'s|\s+is)\s+up|who\s+are\s+you|what\s+are\s+you\s+doing|are\s+you\s+(?:there|awake|ready)|nice|cool|awesome|great|okay|ok|lol|haha)[?!. ]*$/i;

const CODING_RE = /(?:```|\b(?:code|coding|debug|debugging|bug|stack\s*trace|exception|syntax\s*error|typeerror|referenceerror|function|async|await|promise|refactor|compile|compiler|javascript|typescript|python|java|kotlin|swift|rust|golang|c\+\+|html|css|sql|sqlite|react|node\.?js|electron|ipc|regex|algorithm|git\s+(?:rebase|merge|cherry-pick|diff)|npm|pip|docker|api\s+endpoint)\b)/i;

const RESEARCH_RE = /\b(?:explain|research|compare|difference\s+between|pros\s+and\s+cons|summarize|summary|analy[sz]e|architecture|tutorial|documentation|in\s+detail|how\s+does\s+.+\s+work|why\s+does)\b/i;

const COMPLEX_RE = /\b(?:step\s+by\s+step|strategy|trade-?offs?|design\s+a|plan\s+for|should\s+i|calculate|derive|prove|evaluate|troubleshoot|diagnose|optimize)\b/i;

const PROJECT_RE = /\b(?:lisbon|miko|openrouter|usage\s+monitor|diagnostics|roadmap|spec\.md|preload\.js|main\.js|brain\.js)\b/i;

let lastPicked = new Map();

function pickVariation(key, options) {
  if (!options || options.length === 0) return '';
  if (options.length === 1) return options[0];
  const prev = lastPicked.get(key);
  const candidates = options.filter((o) => o !== prev);
  const choice = candidates[Math.floor(Math.random() * candidates.length)] || options[0];
  lastPicked.set(key, choice);
  return choice;
}

/**
 * Lightweight deterministic local intent classifier.
 * Never calls external APIs. Uncertain or complex inputs route to OpenRouter.
 */
function classifyIntent(rawText) {
  const text = String(rawText || '').trim();
  if (!text) {
    return { intent: 'empty', confidence: 1, route: 'local' };
  }

  // Complex / technical / project signals always take priority over small talk
  if (CODING_RE.test(text)) {
    return { intent: 'coding_debugging', confidence: 0.95, route: 'openrouter' };
  }
  if (RESEARCH_RE.test(text)) {
    return { intent: 'research_explanation', confidence: 0.9, route: 'openrouter' };
  }
  if (COMPLEX_RE.test(text) || text.length > 140) {
    return { intent: 'complex_reasoning', confidence: 0.9, route: 'openrouter' };
  }
  if (PROJECT_RE.test(text) && text.split(/\s+/).length > 3) {
    return { intent: 'project_discussion', confidence: 0.85, route: 'openrouter' };
  }

  // Dynamic system clock queries
  if (TIME_DATE_RE.test(text)) {
    return { intent: 'time_date', confidence: 0.98, route: 'local' };
  }

  // Simple conversational intents (strictly short, unambiguous phrases)
  if (GREETING_RE.test(text)) {
    return { intent: 'greetings', confidence: 0.98, route: 'local' };
  }
  if (GOODBYE_RE.test(text)) {
    return { intent: 'goodbyes', confidence: 0.98, route: 'local' };
  }
  if (THANKS_RE.test(text)) {
    return { intent: 'thanks', confidence: 0.98, route: 'local' };
  }
  if (SMALL_TALK_RE.test(text)) {
    return { intent: 'casual_small_talk', confidence: 0.92, route: 'local' };
  }

  // Questions or anything uncertain route to OpenRouter
  if (text.includes('?') || /^(?:what|who|where|when|why|how|can|could|would|should|is|are|do|does|tell|write|create|help)\b/i.test(text)) {
    return { intent: 'general_question', confidence: 0.75, route: 'openrouter' };
  }

  return { intent: 'uncertain', confidence: 0.4, route: 'openrouter' };
}

function generateLocalResponse(intent, rawText, { responseLength = 'concise', now = new Date() } = {}) {
  const text = String(rawText || '').trim().toLowerCase();

  if (intent === 'time_date') {
    const timeStr = now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    const dateStr = now.toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
    if (/\b(?:date|day)\b/.test(text) && !/\btime\b/.test(text)) {
      return `Today is ${dateStr}.`;
    }
    if (/\btime\b/.test(text) && /\b(?:date|day)\b/.test(text)) {
      return `It is ${timeStr} on ${dateStr}.`;
    }
    return `It's ${timeStr}.`;
  }

  if (intent === 'greetings') {
    if (/\bgood\s+morning\b|\bmorning\b/.test(text)) {
      return pickVariation('greet_morning', [
        'Good morning! Hope your day gets off to a smooth start.',
        'Morning! Ready when you are.',
        'Good morning! Grab some water or coffee and let us get rolling.'
      ]);
    }
    if (/\bgood\s+afternoon\b/.test(text)) {
      return pickVariation('greet_afternoon', [
        'Good afternoon! How is the day treating you?',
        'Afternoon! Need a hand with anything?'
      ]);
    }
    if (/\bgood\s+evening\b|\bevening\b/.test(text)) {
      return pickVariation('greet_evening', [
        'Good evening! Winding down or still in focus mode?',
        'Evening! Good to see you.'
      ]);
    }
    return pickVariation('greet_any', [
      "Hey! How's your day going?",
      'Hi there! What are we working on?',
      'Hey! Good to see you.'
    ]);
  }

  if (intent === 'goodbyes') {
    if (/\bnight\b/.test(text)) {
      return pickVariation('bye_night', [
        'Good night! Get some rest.',
        'Night! Catch you tomorrow.'
      ]);
    }
    return pickVariation('bye_any', [
      'See you later!',
      'Catch you soon!',
      'Bye! Ping me whenever you need me.'
    ]);
  }

  if (intent === 'thanks') {
    return pickVariation('thanks', [
      "You're welcome!",
      'Anytime!',
      'Glad to help!'
    ]);
  }

  if (intent === 'casual_small_talk') {
    if (/\bwho\s+are\s+you\b/.test(text)) {
      return 'I am Lisbon, your tiny desktop companion.';
    }
    if (/\bhow\s+are\s+you\b|\bhow(?:'s|\s+is)\s+(?:it\s+going|your\s+day)\b/.test(text)) {
      return pickVariation('smalltalk_how', [
        'Doing great, just hanging out on your screen.',
        'Pretty good! Keeping an eye on things here.'
      ]);
    }
    if (/\bwhat\s+are\s+you\s+doing\b|\bwhat(?:'s|\s+is)\s+up\b/.test(text)) {
      return pickVariation('smalltalk_what', [
        'Just chilling on your desktop until you need something.',
        'Not much, just watching your cursor zoom around.'
      ]);
    }
    if (responseLength === 'concise') {
      return pickVariation('smalltalk_ack', ['Hehe, nice.', 'Gotcha!', 'Right here!']);
    }
    return pickVariation('smalltalk_ack_bal', ['Gotcha! Let me know if you need anything.', 'Nice! Always right here on your screen.']);
  }

  return null;
}

module.exports = {
  classifyIntent,
  generateLocalResponse
};

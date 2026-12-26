const CONFIDENCE_THRESHOLD = 0.75;

const STOP_WORDS = new Set([
  'what', 'which', 'who', 'where', 'when', 'why', 'how', 'do', 'does', 'did',
  'am', 'is', 'are', 'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had',
  'i', 'me', 'my', 'mine', 'you', 'your', 'we', 'our', 'the', 'a', 'an', 'and',
  'or', 'of', 'in', 'on', 'at', 'to', 'for', 'with', 'about', 'from', 'by',
  'use', 'using', 'used', 'work', 'working', 'usually', 'currently', 'should',
  'would', 'could', 'can', 'tell', 'know', 'remind', 'check', 'before', 'after',
  'push', 'pushing', 'changes', 'there', 'this', 'that', 'these', 'those', 'it'
]);

const SYNONYM_MAP = {
  camera: ['sony', 'alpha', '6100', 'lens', '55-210mm', 'photography'],
  lens: ['sony', '55-210mm', 'camera', 'alpha'],
  laptop: ['lenovo', 'slim', 'intel', 'i5', 'display'],
  computer: ['laptop', 'lenovo', 'slim', 'intel'],
  printer: ['bambu', 'p1s', 'ams', 'pla', 'nozzle', '3d'],
  language: ['languages', 'java', 'python', 'javascript', 'typescript', 'dart', 'kotlin'],
  languages: ['java', 'python', 'javascript', 'typescript', 'dart', 'kotlin'],
  technology: ['frameworks', 'tools', 'flutter', 'react', 'next.js', 'node.js', 'electron.js', 'sqlite', 'postgresql'],
  technologies: ['frameworks', 'tools', 'flutter', 'react', 'next.js', 'node.js', 'electron.js', 'sqlite', 'postgresql'],
  tech: ['frameworks', 'tools', 'flutter', 'react', 'electron.js', 'sqlite'],
  stack: ['frameworks', 'tools', 'flutter', 'react', 'node.js', 'sqlite'],
  project: ['projects', 'waqin', 'lisbon', 'extrude', 'universe', 'roadster'],
  projects: ['waqin', 'lisbon', 'extrude', 'universe', 'roadster'],
  prefer: ['prefers', 'workflow', 'practical', 'concise', 'explain', 'incremental'],
  preferences: ['prefers', 'workflow', 'practical', 'concise', 'incremental'],
  explain: ['practical', 'theory', 'root', 'causes', 'concise', 'detailed'],
  problems: ['root', 'causes', 'fixes', 'practical', 'workflow'],
  flutter: ['flutter', 'git', 'release', 'version', 'versioncode', 'pubspec.yaml', 'gradle', 'play'],
  push: ['git', 'release', 'version', 'versioncode', 'pubspec.yaml', 'play'],
  release: ['git', 'flutter', 'version', 'versioncode', 'pubspec.yaml', 'play'],
  cybersecurity: ['ec-council', 'certified', 'c|ct', 'network', 'ethical', 'hacking', 'penetration'],
  certification: ['certified', 'ec-council', 'c|ct', 'cybersecurity'],
  name: ['preferred', 'abhiya', 'abhi'],
  education: ['bca', 'mca', 'presidency', 'university'],
  degree: ['bca', 'mca', 'presidency', 'university'],
  university: ['presidency', 'bca', 'mca'],
  hobby: ['hobbies', 'photography', 'moon', 'travel', '3d', 'printing'],
  hobbies: ['photography', 'moon', 'travel', '3d', 'printing']
};

const CATEGORY_HINTS = [
  { re: /\b(?:project|projects|working\s+on|built|building)\b/i, category: 'Projects' },
  { re: /\b(?:prefer|preferences|workflow|explain|style|concise|remind)\b/i, category: 'Preferences' },
  { re: /\b(?:camera|laptop|printer|name|bca|mca|university|gear|device)\b/i, category: 'Personal information' },
  { re: /\b(?:language|languages|technologies|frameworks|tools|certification|cybersecurity|hobbies|skills)\b/i, category: 'Skills and interests' },
  { re: /\b(?:goal|goals|aim)\b/i, category: 'Goals' }
];

const PERSONAL_QUERY_RE = /\b(?:my|mine|i|me|do\s+i|am\s+i|have\s+i|should\s+i|should\s+you\s+remind\s+me|who\s+am\s+i)\b/i;
const CODING_TASK_RE = /(?:```|\b(?:debug|fix\s+(?:this|my)\s+(?:code|bug|error|hook|query)|write\s+(?:a|me)|refactor|compile|stack\s*trace|syntax\s*error)\b)/i;

function tokenizeQuery(text) {
  const rawWords = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9|._-]+/g, ' ')
    .split(/\s+/)
    .filter(Boolean);

  const core = [];
  const expanded = new Set();

  for (const w of rawWords) {
    if (w.length < 2) continue;
    if (!STOP_WORDS.has(w)) {
      core.push(w);
      expanded.add(w);
    }
    if (SYNONYM_MAP[w]) {
      for (const syn of SYNONYM_MAP[w]) expanded.add(syn);
    }
  }
  return { core, expanded: Array.from(expanded), rawWords };
}

function isPersonalMemoryQuery(rawText) {
  const text = String(rawText || '').trim();
  if (!text || text.length > 160) return false;
  if (CODING_TASK_RE.test(text)) return false;
  return PERSONAL_QUERY_RE.test(text);
}

function retrieveRelevantMemories(queryText, memories) {
  if (!Array.isArray(memories) || memories.length === 0) {
    return { matches: [], confidence: 0 };
  }

  const { core, expanded } = tokenizeQuery(queryText);
  if (expanded.length === 0) {
    return { matches: [], confidence: 0 };
  }

  const hintedCategories = new Set();
  for (const hint of CATEGORY_HINTS) {
    if (hint.re.test(queryText)) hintedCategories.add(hint.category);
  }

  const seenContent = new Set();
  const scored = [];

  for (const m of memories) {
    if (!m || !m.content) continue;
    const norm = m.content.trim().toLowerCase();
    if (seenContent.has(norm)) continue;
    seenContent.add(norm);

    const memTokens = new Set(norm.replace(/[^a-z0-9|._-]+/g, ' ').split(/\s+/).filter(Boolean));
    let score = 0;
    let coreHits = 0;
    let synHits = 0;

    for (const w of core) {
      if (memTokens.has(w)) {
        score += 2.5;
        coreHits += 1;
      }
    }
    for (const s of expanded) {
      if (!core.includes(s) && memTokens.has(s)) {
        score += 1.25;
        synHits += 1;
      }
    }

    if (coreHits === 0 && synHits === 0) continue;

    if (hintedCategories.has(m.category)) {
      score += 1.5;
    }
    if (typeof m.importance === 'number' && m.importance >= 2) {
      score += 0.5;
    }

    if (score >= 2.5) {
      scored.push({ memory: m, score, coreHits, synHits });
    }
  }

  scored.sort((a, b) => b.score - a.score || (b.memory.importance || 1) - (a.memory.importance || 1));
  const top = scored.slice(0, 3);

  if (top.length === 0) {
    return { matches: [], confidence: 0 };
  }

  const best = top[0];
  let confidence = 0.5;
  if (best.coreHits >= 2 || best.score >= 4.5) {
    confidence = 0.92;
  } else if (best.coreHits >= 1 && (best.synHits >= 1 || hintedCategories.has(best.memory.category))) {
    confidence = 0.85;
  } else if (best.score >= 3.0) {
    confidence = 0.78;
  }

  return {
    matches: top.map((t) => t.memory),
    confidence
  };
}

function formatLocalMemoryAnswer(queryText, matches) {
  if (!Array.isArray(matches) || matches.length === 0) return null;
  const q = String(queryText || '').toLowerCase();

  // Specific clean formatting for camera question when 3D printer is in same memory record
  if (/\b(?:camera|lens)\b/.test(q) && matches[0].content.includes('Sony Alpha 6100')) {
    const camPart = matches[0].content.split('3D printer:')[0].replace(/^Photography gear:\s*/i, '').trim().replace(/\.$/, '');
    return `You use a ${camPart}.`;
  }

  if (/\b(?:3d\s*printer|printer|bambu)\b/.test(q) && matches[0].content.includes('Bambu Lab P1S')) {
    const printerMatch = matches[0].content.match(/3D printer:\s*([^.]+\.?)/i);
    if (printerMatch) return `Your 3D printer is a ${printerMatch[1].trim()}`;
  }

  if (matches.length === 1) {
    return matches[0].content;
  }

  // Combine up to 3 concise facts without duplicating
  return matches.map((m) => m.content.replace(/\.$/, '')).join('. ') + '.';
}

function answerMemoryQuestion(queryText, memories) {
  if (!isPersonalMemoryQuery(queryText)) {
    return { handled: false, confidence: 0, matches: [], answer: null };
  }

  const { matches, confidence } = retrieveRelevantMemories(queryText, memories);
  if (confidence < CONFIDENCE_THRESHOLD || matches.length === 0) {
    return { handled: false, confidence, matches, answer: null };
  }

  const answer = formatLocalMemoryAnswer(queryText, matches);
  return {
    handled: Boolean(answer),
    confidence,
    matches,
    answer
  };
}

module.exports = {
  CONFIDENCE_THRESHOLD,
  isPersonalMemoryQuery,
  retrieveRelevantMemories,
  formatLocalMemoryAnswer,
  answerMemoryQuestion
};

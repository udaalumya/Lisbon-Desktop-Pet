const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..');
const PERSONA = fs.readFileSync(path.join(ROOT, 'persona.txt'), 'utf8').trim();
const OLLAMA_URL = 'http://127.0.0.1:11435/api/chat';
const MODELS = ['qwen3.5:2b', 'llama3.2:3b'];

const TEST_MESSAGES = [
  'Hey, who are you?',
  'What are you doing right now?',
  'I am feeling a bit tired.',
  'Should I drink some water?',
  'Tell me a tiny joke.',
  'Do you like napping?',
  'What do you think of Mondays?',
  'Remind me why I am sitting at my desk.',
  'Are you going to help me work or just loaf around?',
  'What is your favorite snack?',
  'I just finished a big task!',
  'I am procrastinating again.',
  'Say something cheeky.',
  'How is the weather inside my monitor?',
  'Do you ever get bored?',
  'Give me a 1-line pep talk.',
  'What happens if I poke you?',
  'Are you smarter than a toaster?',
  'It is getting late.',
  'Say goodnight!'
];

function getGpuMem() {
  try {
    return execSync('nvidia-smi --query-gpu=memory.used,memory.total --format=csv,noheader,nounits', {
      encoding: 'utf8',
      timeout: 3000
    }).trim();
  } catch {
    return 'unavailable';
  }
}

function getOllamaPs() {
  try {
    return execSync(`"${path.join(ROOT, 'tools', 'ollama', 'ollama.exe')}" ps`, {
      encoding: 'utf8',
      timeout: 4000,
      env: { ...process.env, OLLAMA_HOST: '127.0.0.1:11435' }
    }).trim();
  } catch {
    return '';
  }
}

async function runModel(model) {
  console.log(`\n=== Testing ${model} ===`);
  const times = [];
  const replies = [];
  let shortCount = 0;

  // Warmup
  await fetch(OLLAMA_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      model,
      stream: false,
      think: false,
      messages: [{ role: 'user', content: 'hi' }]
    })
  });

  for (let i = 0; i < TEST_MESSAGES.length; i++) {
    const msg = TEST_MESSAGES[i];
    const t0 = performance.now();
    const res = await fetch(OLLAMA_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        model,
        stream: false,
        think: false,
        messages: [
          { role: 'system', content: PERSONA },
          { role: 'user', content: msg }
        ]
      })
    });
    const data = await res.json();
    const dt = performance.now() - t0;
    const text = (data.message && data.message.content ? data.message.content : '').trim();
    times.push(dt);
    const sentences = text.split(/[.!?]+/).filter((s) => s.trim().length > 0).length;
    if (sentences <= 2 && text.length <= 220) shortCount++;
    replies.push({ q: msg, a: text, ms: Math.round(dt) });
    process.stdout.write(`.`);
  }
  console.log('');

  const ps = getOllamaPs();
  const gpu = getGpuMem();
  const avg = Math.round(times.reduce((a, b) => a + b, 0) / times.length);
  const min = Math.round(Math.min(...times));
  const max = Math.round(Math.max(...times));

  console.log(`Avg: ${avg} ms | Min: ${min} ms | Max: ${max} ms | Short (<=2 sentences): ${shortCount}/20`);
  console.log(`nvidia-smi (used, total MiB): ${gpu}`);
  console.log(`ollama ps:\n${ps}`);
  console.log('Sample replies:');
  for (const idx of [0, 4, 11, 19]) {
    console.log(`  Q: ${replies[idx].q}\n  A (${replies[idx].ms}ms): ${replies[idx].a}`);
  }
}

(async () => {
  for (const m of MODELS) {
    await runModel(m);
  }
})();

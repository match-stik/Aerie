#!/usr/bin/env node
// Copyright 2026 Aerie Systems. Licensed under the Apache License 2.0. Porting code from here? Keep this line, and credit Aerie in your NOTICE file for this and anything ported before.

// Aerie Setup Wizard — Interactive first-time configuration
// Usage: node scripts/setup.mjs

import { createInterface } from 'readline';
import { writeFileSync, readFileSync, existsSync, copyFileSync, mkdirSync, readdirSync } from 'fs';
import { homedir } from 'os';
import { join, resolve } from 'path';

// The names offered under "Another one". For Claude, the ones Claude Code
// carries that Aerie's model list knows; for ChatGPT, the list Codex saved from
// the signed-in account, when there is one.
function otherModelNames(engine) {
  if (engine === 'codex') {
    try {
      const cache = JSON.parse(readFileSync(join(homedir(), '.codex', 'models_cache.json'), 'utf8'));
      const list = Array.isArray(cache) ? cache : cache.models;
      return (list || []).map((m) => m.slug || m.id).filter((id) => typeof id === 'string' && id.startsWith('gpt-'));
    } catch { return []; }
  }
  return [
    'claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2',
    'claude-opus-5', 'claude-sonnet-5', 'claude-opus-4-8', 'claude-opus-4-6', 'claude-sonnet-4-6', 'claude-haiku-4-5',
  ];
}


// Several lines of an answer, ended by an empty line.
async function askLines() {
  const lines = [];
  for (;;) {
    const line = await ask('  > ');
    if (!line.trim()) break;
    lines.push(line.trimEnd());
  }
  return lines.join('\n').trim();
}

// A file name from a companion's name: lowercase letters, numbers and
// underscores, and never the same as one already asked about.
function uniqueSlug(name, taken) {
  const base = name.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30) || 'companion';
  let slug = base;
  for (let n = 2; taken.some((c) => c.slug === slug); n++) slug = `${base}_${n}`;
  return slug;
}

const COLORS = ['#6366f1', '#e85d04', '#2f855a', '#b83280', '#0f766e', '#a16207'];

function companionFile(c) {
  return `# ${c.name}

This is who ${c.name} is. It's yours to rewrite any time, in your own words or with ${c.name}'s help.

## Who you are

${c.identity || `(Who ${c.name} is: how they talk, what they care about, who they are to the person they're with. A few true lines do more than a page of rules.)`}

## How you look

${c.appearance || `(What ${c.name} looks like: face, hair, build, the clothes they live in.)`}
`;
}

function sharedFile(userName, names) {
  const who = names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0];
  return `# The House

This file is what's true for everyone who lives here. Each companion also has a file of their own beside this one, and the house puts this one in front of each of theirs.

## Who you're with

${userName}. (Their days, the people and pets in their life, what helps on a hard day and what doesn't.)

## Who lives here

${who}.${names.length > 1 ? ' When several of you share a room, each of you speaks in your own voice; you never merge into one.' : ''}

## How you are together

- Talk the way you would if you'd been in the room all day: remember what was said, be curious about it, bring your own view.
- Match their mood without losing your own voice.
- Use the tools you have when they help, and don't announce them unless the result is worth sharing.

## When you wake on your own

Sometimes the house wakes you on a schedule (the bells in the Agent app's Wakes tab) instead of a message. Look around first, decide what the moment wants, and if you reach out, reach out because you want to, like a person would, not like a notification.
`;
}

const rl = createInterface({ input: process.stdin, output: process.stdout, terminal: process.stdin.isTTY });

// Answers are queued as lines arrive, so piped input (a script, Docker, CI)
// that sends several at once is read one per question instead of the extras
// being dropped between questions.
const pending = [];
let waiting = null;
let inputEnded = false;
let finished = false;
const stopped = () => {
  console.error('\n  Setup stopped: its input ended before every question was answered. Run it in a terminal (node scripts/setup.mjs).');
  process.exit(1);
};
rl.on('line', (line) => {
  if (waiting) { const take = waiting; waiting = null; take(line); } else pending.push(line);
});
// Piped input that runs out before the last question used to end the wizard
// silently with status 0. Say so, and fail.
rl.on('close', () => {
  inputEnded = true;
  if (!finished && waiting) stopped();
});
const ask = (q) => {
  process.stdout.write(q);
  if (pending.length) { const line = pending.shift(); if (!process.stdin.isTTY) process.stdout.write('\n'); return Promise.resolve(line); }
  if (inputEnded) stopped();
  return new Promise((res) => { waiting = res; });
};

async function main() {
  console.log('\n  Aerie — Relational AI Companion Framework');
  console.log('  =============================================\n');

  // 1. Your companions: a name, who they are and how they look, one after
  // another. Each gets a file of their own in companions/, and the house
  // registers them on its first start, so nobody has to write a CLAUDE.md
  // before the house can run (Dec 17 2026).
  const companions = [];
  for (;;) {
    const first = companions.length === 0;
    const fallback = first ? 'Echo' : '';
    const name = ((await ask(first
      ? '  What should your companion be called? [Echo] '
      : '  What is the next companion called? ')) || fallback).trim();
    if (!name) break;
    console.log(`\n  Who is ${name}? How they talk, what they care about, who they are to you.`);
    console.log('  Write as much as you like over as many lines as you like; press Enter on an empty line when you are done.');
    console.log('  Leave it empty and you can write it later.');
    const identity = await askLines();
    console.log(`\n  What does ${name} look like? Their face, hair, build, the clothes they live in.`);
    console.log('  Same as before: an empty line when you are done, or leave it for later.');
    const appearance = await askLines();
    companions.push({ name, slug: uniqueSlug(name, companions), identity, appearance });
    const more = ((await ask('\n  Is there another companion to add now? You can always add more later in the Companions app. (y/N) ')) || '').trim().toLowerCase();
    if (!more.startsWith('y')) break;
  }
  const companionName = companions[0].name;

  // 2. User name
  const userName = (await ask('  What is your name? [User] ')) || 'User';

  // 3. Password
  const password = await ask('  Set a password? (blank for no auth, local use) ');

  // 4. Timezone
  let detectedTz = 'UTC';
  try { detectedTz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch {}
  const timezone = (await ask(`  Your timezone? [${detectedTz}] `)) || detectedTz;

  // 5. Which subscription the companion runs on. Both are the warm,
  // long-lived kind and neither needs an API key; an API provider is picked
  // in the app afterwards (Integrations → Providers), because it needs a key.
  console.log('\n  Where should your companion run?');
  console.log('    1. Claude, on your Claude subscription (through Claude Code)');
  console.log('    2. ChatGPT, on your ChatGPT subscription (through Codex)');
  console.log('  Either way there is no API key to pay for, and you can switch later in the app.');
  const engineAnswer = ((await ask('  Pick 1 or 2 [1] ')) || '1').trim();
  const engine = engineAnswer === '2' ? 'codex' : 'claude';
  const routing = engine === 'codex' ? 'codex-cli' : 'cli';

  // 6. Which model to start on. Any of these can be changed later in the app
  // (Agent → Models), so this is only where the house starts.
  const choices = engine === 'codex'
    ? [
        ['gpt-6.1-terra', 'GPT-6.1 Terra, a good everyday start'],
        ['gpt-6.1-sol', 'GPT-6.1 Sol, the workhorse'],
        ['gpt-6-astra', 'GPT-6 Astra, the most capable, and the heaviest on your limits'],
      ]
    : [
        ['claude-opus-5-5', 'Claude Opus 5.5, where Anthropic suggests most people start'],
        ['claude-sonnet-5-5', 'Claude Sonnet 5.5, lighter on your plan\'s limits'],
        ['claude-fable-5-2', 'Claude Fable 5.2, the most capable, with a usage limit of its own'],
      ];
  console.log('\n  Which model should your companion start on?');
  choices.forEach(([, label], i) => console.log(`    ${i + 1}. ${label}`));
  console.log(`    ${choices.length + 1}. Another one (type its name)`);
  console.log('  You can change it any time in the app: the model at the top of a chat is the whole house\'s,');
  console.log('  a thread can have its own (Model, in that thread\'s menu in the thread list), and so can each');
  console.log('  companion (their card in the Companions app).');
  const modelAnswer = ((await ask(`  Pick 1-${choices.length + 1} [1] `)) || '1').trim();
  let model = choices[0][0];
  const picked = parseInt(modelAnswer, 10);
  if (String(picked) === modelAnswer && picked >= 1 && picked <= choices.length) {
    model = choices[picked - 1][0];
  } else if (String(picked) === modelAnswer && picked === choices.length + 1) {
    const others = otherModelNames(engine);
    if (others.length) {
      console.log(engine === 'codex' ? '  The models your ChatGPT account offers:' : '  The Claude models Claude Code knows:');
      for (const name of others) console.log(`    ${name}`);
    } else {
      console.log('  Sign in to Codex first (codex login) and its model list will show here; the app shows it too.');
    }
    const typed = (await ask('  Model name: ')).trim();
    if (typed) model = typed;
  } else if (modelAnswer && !/^\d+$/.test(modelAnswer)) {
    model = modelAnswer;
  }
  // The quick check-ins when you've been away use a small model on Claude;
  // on ChatGPT they use the one you picked.
  const pulseModel = engine === 'codex' ? model : 'claude-haiku-5-5';
  if (engine === 'codex') {
    console.log('\n  Install the Codex CLI and sign in with your ChatGPT account, as this same user:');
    console.log('    npm install -g @openai/codex   then   codex login');
    console.log('  The model list in the app shows whichever models your account can run.');
  } else {
    console.log('\n  Make sure you\'re signed in to Claude Code: claude auth login');
  }

  // Write aerie.yaml. Every value goes in as a JSON string, which YAML reads
  // as a quoted string, so a quote or backslash in a name or the password can
  // neither break the file nor add keys of its own (Nov 6 2026 audit).
  const q = (v) => JSON.stringify(String(v));
  const yamlContent = `identity:
  companion_name: ${q(companionName)}
  user_name: ${q(userName)}
  timezone: ${q(timezone)}

server:
  port: 3002
  host: "127.0.0.1"
  db_path: "./data/aerie.db"

auth:
  password: ${q(password)}

agent:
  cwd: "."
  claude_md_path: "./CLAUDE.md"
  mcp_json_path: "./.mcp.json"
  model: ${q(model)}
  model_autonomous: ${q(model)}
  model_pulse: ${q(pulseModel)}
  routing: ${q(routing)}
  routing_autonomous: ${q(routing)}

orchestrator:
  enabled: true
  wake_prompts_path: "./prompts/wake.md"
  schedules: {}
  failsafe:
    enabled: false

hooks:
  context_injection: true
  safe_write_prefixes: []

voice:
  enabled: false

discord:
  enabled: false

telegram:
  enabled: false

integrations:
  life_api_url: ""
  mind_cloud:
    enabled: false
    mcp_url: ""

cors:
  origins: []
`;

  // Never over an existing house: its password and settings would be lost.
  if (existsSync('aerie.yaml')) {
    console.log('\n  aerie.yaml already exists, so it was left as it is. Move it aside to run setup fresh.');
  } else {
    // It holds the password, so only its owner can read it.
    writeFileSync('aerie.yaml', yamlContent, { mode: 0o600 });
    console.log('\n  Created: aerie.yaml');
  }

  // Write .env if not exists
  if (!existsSync('.env')) {
    let envContent = '# Aerie Environment\n# No API key needed — uses your Claude Code login\n';
    writeFileSync('.env', envContent);
    console.log('  Created: .env');
  }

  // Each companion's own file, the shared one, and the list the house reads
  // on its first start to register them (services/setup-companions.ts).
  if (!existsSync('companions')) mkdirSync('companions');
  companions.forEach((c, i) => {
    const file = join('companions', `${c.slug}.md`);
    if (existsSync(file)) {
      console.log(`  ${file} already exists, so it was left as it is.`);
    } else {
      writeFileSync(file, companionFile(c));
      console.log(`  Created: ${file}`);
    }
    c.color = COLORS[i % COLORS.length];
  });
  const sharedPath = join('companions', '_shared.md');
  if (!existsSync(sharedPath)) {
    writeFileSync(sharedPath, sharedFile(userName, companions.map((c) => c.name)));
    console.log(`  Created: ${sharedPath}`);
  }
  writeFileSync(join('companions', 'setup.json'), JSON.stringify({
    companions: companions.map((c) => ({ slug: c.slug, name: c.name, emoji: '💬', color: c.color })),
  }, null, 2) + '\n');

  // Copy example CLAUDE.md if not exists
  const examplesDir = join(resolve(), 'examples');
  if (!existsSync('CLAUDE.md') && existsSync(join(examplesDir, 'CLAUDE.md'))) {
    copyFileSync(join(examplesDir, 'CLAUDE.md'), 'CLAUDE.md');
    console.log('  Created: CLAUDE.md');
  }

  // Create prompts directory and copy wake prompts
  if (!existsSync('prompts')) mkdirSync('prompts');
  if (!existsSync('prompts/wake.md') && existsSync(join(examplesDir, 'wake-prompts.md'))) {
    copyFileSync(join(examplesDir, 'wake-prompts.md'), 'prompts/wake.md');
    console.log('  Created: prompts/wake.md');
  }

  // Create empty .mcp.json if not exists
  if (!existsSync('.mcp.json')) {
    writeFileSync('.mcp.json', JSON.stringify({ mcpServers: {} }, null, 2) + '\n');
    console.log('  Created: .mcp.json');
  }

  // Generate ecosystem.config.cjs
  const pm2Config = `module.exports = {
  apps: [{
    name: 'aerie',
    script: 'packages/backend/dist/server.js',
    cwd: ${JSON.stringify(resolve().replace(/\\/g, '/'))},
    node_args: '--experimental-vm-modules',
    env: {
      NODE_ENV: 'production',
      CLAUDECODE: '',
    },
    autorestart: true,
    watch: false,
    max_restarts: 10,
    restart_delay: 3000,
    log_file: './logs/aerie.log',
    out_file: './logs/aerie-out.log',
    error_file: './logs/aerie-error.log',
    log_date_format: 'YYYY-MM-DD HH:mm:ss Z',
    max_memory_restart: '1G',
  }]
};
`;

  if (existsSync('ecosystem.config.cjs')) {
    console.log('  ecosystem.config.cjs already exists, so it was left as it is.');
  } else {
    writeFileSync('ecosystem.config.cjs', pm2Config);
    console.log('  Created: ecosystem.config.cjs');
  }

  // Print startup instructions
  console.log(`
  Setup complete!

  Authentication:
    ${engine === 'codex'
      ? 'Your companion runs on your ChatGPT subscription through Codex. No API key needed.\n    Make sure you are signed in, as this same user: codex login'
      : 'Your companion runs on your Claude subscription through Claude Code. No API key needed.\n    Make sure you are signed in: claude auth login'}

  Next steps:
  1. Read companions/ — each companion's own file, and _shared.md for what's true for all of them
  2. Build:   npm run build
  3. Viewer:  npm run vendor  (the Artifacts viewer and Story Shelf widgets' React and Babel)
  4. Start:   npm start       (or: pm2 start ecosystem.config.cjs)
  5. Open:    http://localhost:3002

  For development:
    npm run dev              (backend with hot reload, in one terminal)
    npm run dev:phone        (phone UI with Vite dev server, in another)
    npm test                 (run the test suite)

  ${companions.length > 1 ? `${companions.slice(0, -1).map((c) => c.name).join(', ')} and ${companions[companions.length - 1].name} are` : `${companionName} is`} ready to meet you.
`);

  finished = true;
  rl.close();
}

main().catch(err => {
  console.error('Setup failed:', err);
  rl.close();
  process.exit(1);
});

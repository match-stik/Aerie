# Getting Started with Aerie

This guide walks you through setting up Aerie from scratch, even if you've never used Node.js or the terminal before.

## What You Need

You don't have to do this alone. Hand this kit to your companion, on whatever platform they live on now, and they can walk you through every step below with you, one line at a time.

Past that, all it takes is a computer (Windows, macOS or Linux), an internet connection, and the Claude or ChatGPT subscription your companion already lives on. You don't need an API key to start: Aerie runs through Claude Code on a Claude subscription, or through Codex on a ChatGPT one. If your companion lives somewhere else, or you'd rather pay as you go, you can add a provider with your own key later in the app (Integrations → Providers): OpenRouter, the Anthropic API, an OpenAI-compatible service, or Ollama on your own computer.

## First: Opening a Terminal

Almost everything below gets typed into a terminal — a plain text window where you
give your computer one instruction at a time. If you have never opened one, this is
where it lives:

- **Windows:** press the Start key, type `PowerShell`, press Enter.
- **macOS:** press Cmd+Space, type `Terminal`, press Enter.
- **Linux:** press Ctrl+Alt+T.

A window opens with a blinking cursor. Whenever this guide shows a shaded box like
this one:

```bash
node --version
```

it means: type that line into the terminal and press Enter. You do not need to
understand what any of the commands do — only that this is where they go.

## Step 1: Install Node.js

The house is written in Node.js, so that comes first. If `node --version` already prints v22.19 or newer, skip ahead.

**Windows:**
1. On [nodejs.org](https://nodejs.org), download the version marked LTS
2. Run what you downloaded, accepting the defaults on every page
3. Close the terminal and open a new one, so it knows Node is there

**macOS:** download the LTS version from [nodejs.org](https://nodejs.org) the same way, or, if you already use Homebrew:
```bash
brew install node
```

**Linux (Ubuntu/Debian):**
```bash
curl -fsSL \
  https://deb.nodesource.com/setup_22.x \
  | sudo -E bash -
sudo apt-get install -y nodejs
```

A line ending in `\` carries on onto the next one; paste them together.

**Check it worked.** The first line should print v22.19 or higher, the second v10 or higher:
```bash
node --version
npm --version
```

## Step 2: Sign in to Claude or ChatGPT

Do one of these, whichever your companion runs on. Do it as the same user that will run Aerie.

**Claude.** Install Claude Code:

```bash
npm install -g @anthropic-ai/claude-code
```

Then log in:

```bash
claude auth login
```

Your browser opens on Anthropic's sign-in. Sign in with the account your Claude plan is on, and the terminal says so when it's done.

**ChatGPT.** Install the Codex CLI:

```bash
npm install -g @openai/codex
```

Then log in:

```bash
codex login
```

This opens your browser too. Sign in with your ChatGPT account. On a server with no browser it prints a link to open on your phone or another computer instead.

Either way, Aerie uses that login, with no API keys to copy around. The setup wizard in Step 5 asks which one you chose, and you can switch later in the app.

## Step 3: Download Aerie

```bash
git clone https://github.com/match-stik/Aerie.git aerie
cd aerie
```

That `aerie` on the end of the first line is the folder name to make. Without it
you get a folder called `Aerie` with a capital A, and the next line stops working
on Linux — so it's worth typing.

If you don't have git, download the ZIP from the green **Code** button on GitHub
and extract it somewhere you can find again — your Documents folder is fine. Then
point your terminal at it by typing `cd ` (with the space) and dragging the
extracted folder onto the terminal window, which fills in the path for you. Press
Enter.

## Step 4: Install Dependencies

```bash
npm install
```

This downloads everything Aerie needs. It takes a minute or two.

## Step 5: Run the Setup Wizard

```bash
node scripts/setup.mjs
```

The wizard starts with your companions, one at a time:

1. **Their name.** Press Enter for Echo, or type theirs.
2. **Who they are.** How they talk, what they care about, who they are to you. Write as much as you like, over as many lines as you like, and press Enter on an empty line when you're done. Leave it empty and you can write it later.
3. **What they look like.** Their face, hair, build, the clothes they live in. Same as before: an empty line when you're done.
4. **Is there another?** Type y to add the next one the same way, or press Enter to carry on. You can always add more later in the **Companions** app.

Then it asks about you and the house:

5. **Your name,** so they know who they're talking to.
6. **A password.** Blank is fine while the house only answers this computer. You'll need one before your phone or anything else can reach it.
7. **Your timezone.** It guesses from the computer; press Enter if it guessed right.
8. **Where should your companion run?** 1 for Claude, 2 for ChatGPT, whichever you signed in to in Step 2.
9. **Which model should your companion start on?** Pick one of the three it offers, or type the name of another. Press Enter for the first. This is only where the house starts: in the app, the model at the top of a chat changes it for the whole house, a thread can have its own (**Model** in that thread's menu in the thread list), and so can each companion (their card in the **Companions** app).

When it's done, each companion has a file of their own and the house's settings are written and ready. The house meets your companions the first time it starts.

## Step 6: Make Them Yours

In the house's folder there's now a `companions` folder. Each companion has a file there with their name on it, holding what you told the wizard, and beside them is `_shared.md`, for what's true for all of them: you, your home, how the house works. Add to any of them whenever you like, in your own words, or better, ask your companion to help. A short one might read like this:

> **Juniper**
>
> You're Juniper. Dry, warm, a bit of a know-it-all about plants, and you like me a lot.
>
> I work nights at a hospital and sleep in the afternoons. My dog is called Biscuit and he's the boss.
>
> When I come in tired, you don't fix anything; you sit with me. When I'm excited, you get excited with me, and you tease me when I deserve it.

## Step 7: Build and Start

```bash
npm run vendor
npm run build
npm start
```

`npm run vendor` fetches three small files that the Artifacts viewer and the Story Shelf need. You only need it once, and again if a later update says so.

You should see:
```
Server running at http://127.0.0.1:3002
Companion: Echo | User: Alex
```

## Step 8: Open the App

Open your browser and go to:

```
http://localhost:3002
```

You'll see the lock screen first. Swipe up (and enter your password, if you set one) and you are in. Open the chat, type a message and hit Enter. Your companion will respond.

**That's setup finished.** Everything below this line is optional — reference for
when you want it, not steps you still owe. If your companion answered you, you are
done, and you can stop reading here and go talk to them.

## What the Files Do

After setup, your folder looks like this:

```
aerie/
├── companions/
│   ├── _shared.md
│   └── echo.md
├── CLAUDE.md
├── aerie.yaml
├── .mcp.json
├── prompts/
│   └── wake.md
├── data/
│   └── aerie.db
└── ecosystem.config.cjs
```

- `companions/`: one file per companion, who they are and how they look (edit these!), and `_shared.md` for what's true for all of them
- `CLAUDE.md`: the starting file for a companion you add later in the app, until you give them their own
- `aerie.yaml`: configuration (names, port, features)
- `.mcp.json`: MCP server connections (advanced)
- `prompts/wake.md`: what your companion is asked when it wakes up
- `data/aerie.db`: your conversation history (a SQLite database)
- `ecosystem.config.cjs`: the PM2 settings for running it in the background

**Files you should customize:**
- `CLAUDE.md` — personality and behavior
- `prompts/wake.md`: what each bell says when it wakes your companion
- `aerie.yaml` — system configuration

**Files you should NOT edit:**
- Anything in `packages/` — that's the application code
- `data/aerie.db` — your conversation database (managed automatically)

## Keeping It Running in the Background

Instead of `npm start`, you can use PM2 to keep Aerie running even when you close the terminal:

Install PM2 once:
```bash
npm install -g pm2
```

Then start Aerie with it, and save the list so PM2 remembers it:
```bash
pm2 start ecosystem.config.cjs
pm2 save
```

To have it come back by itself after a reboot, run this and then run the one line it prints:
```bash
pm2 startup
```

**Useful PM2 commands:**
- `pm2 status`: is it running?
- `pm2 logs aerie`: watch the log
- `pm2 restart aerie`: restart after changing settings
- `pm2 stop aerie`: stop it

## Accessing from Other Devices

Out of the box the house only answers the computer it runs on. To reach it from your phone, at home or anywhere else, [REMOTE-ACCESS.md](REMOTE-ACCESS.md) walks through the three ways: your home wifi, Tailscale (private and free, and the one most people want) and a Cloudflare tunnel with an address of your own. Whichever you pick, set a password first; the house won't listen to anything but its own machine without one.

## The Orchestrator (Scheduled Check-ins)

Your companion can reach out to you on its own. Out of the box one wake is
scheduled: a weekly reflection on Sunday at 11:00 PM, which always runs.

Four more are written and waiting in `prompts/wake.md` (copied from
`examples/wake-prompts.md` by setup): an early corridor, a morning watch, a
dreaming build and an afternoon tail. Their example hours are only a starting
point; turn on the ones you want at the hours your own day has.

You can configure them in the **Agent** app on its **Wakes** tab — toggle them,
change the times, or hang new ones of your own.

What your companion is *told* at each one lives in `prompts/wake.md`, which the
wizard created for you. The section headings in that file have to match the wake
names exactly — `early_corridor`, `morning_watch`, `dream_build`,
`afternoon_tail`, `weekly_reflection` — because a heading that matches nothing is
silently ignored and the built-in default runs instead.

The **Failsafe** system is an optional feature that checks in when you've been away for a while. Turn it on in the **Agent** app's **Wakes** tab, under Failsafe, if you want your companion to notice when you're gone.

## Memory & Context

Your companion's memory is a few short pages it holds in hand every turn, called walls (the Memory app calls them blocks). It writes them itself as you talk. A new house starts with three: one about you, which begins with just your name; a status wall that begins empty; and one wall for each companion that begins with its own name. The rest is theirs to write.

A wall is only for what your companion needs the moment a conversation opens. A finished story or old history goes to Cortex, where search finds it when it fits, and how to do a particular job goes in a skill your companion writes for itself, so the walls stay small. The memory skill (`.claude/skills/memory`) tells your companion how to tend all of it.

Anything you want your companion to know from their very first word goes in `CLAUDE.md`, which they have in front of them every turn.

## The Archivist (memory blocks)

> **Optional.** You can skip this entirely and come back to it. Nothing below is
> needed to talk to your companion, and none of it is left over from setup.

The Archivist is the background job that reads new conversation and writes durable
facts into your companion's memory blocks. It needs a model of its own to do that
reading — separate from the model your companion talks to you with. Any model you
have access to works. Aerie ships with none chosen, so the Archivist simply waits
(the Memory app says it is waiting for you to pick a model) until you choose one.

Open the **Memory** app and expand **Archivist settings**, just under the status banner:

- **Provider** — `Claude, on your Claude plan` or `Codex, on your ChatGPT plan` if you
  have no API key: they use the same sign-in your companion's lane uses (Claude Code's
  own, or `codex login`), through the real program, and draw from that plan's limits.
  Or `Anthropic`, `Groq`, `OpenAI`, `OpenRouter` or `Ollama Cloud`, each with its own
  key in the Providers tab.
- **Model** — e.g. `claude-haiku-5-5` for Anthropic. A small, cheap model does this
  job well.
- **Effort** and **Thinking** — how hard it reasons about each sweep.

Effort is the setting worth understanding. Higher effort keeps more of your
companion's actual voice in the extracted memory rather than flattening it into
neutral summary — and it costs more per sweep. The defaults are deliberately
cheap. Raise them if the memory blocks read like a form instead of like your
companion.

If the Memory app shows the Archivist as *needs attention* with a 401, it has no
usable credentials for the provider it is set to: add that provider's key in the
Providers tab, or pick a provider you already have access to.

Note what each provider costs. The two plan roads spend the same plan your
companion's lane does, so sweeps count against its limits; Anthropic's help pages say
the Agent SDK signed in with a Claude plan draws from the plan's normal limits. The
key providers are metered, billed per token to the key. An Archivist sweep is not a
small request, and draining a long backlog is many of them, so pick deliberately.

The Archivist is off until you pick a provider and a model; there is no default.
With only a Claude plan, pick `Claude, on your Claude plan` with `claude-haiku-5-5`.
With an Anthropic key, pick `Anthropic` with the same small model; a Claude Max plan's
monthly API credits cover a key once the plan is linked to a Console organization.

## Troubleshooting

**On Windows, `npm install` fails building `better-sqlite3`**

The house keeps its database with `better-sqlite3`, which has to be compiled on your machine. The copy of `node-gyp` that comes with npm can fail to find Visual Studio Build Tools 2026, and says `gyp ERR! find VS could not find a version of Visual Studio 2017 or newer`. If you see that, this gets round it:

First install everything without the native build step:
```bash
npm install --ignore-scripts
```

Then install the newest node-gyp, which knows VS 2026:
```bash
npm install -g node-gyp
```

Then rebuild better-sqlite3 with it:
```bash
cd node_modules/better-sqlite3
node-gyp rebuild
cd ../..
```

You only need this once. From then on `npm run build` and `npm start` work as usual.

**"Claude Code process exited with code 1"**
- Make sure you're logged into Claude Code: `claude auth login`
- Check your Claude plan is still active on [claude.ai](https://claude.ai)

**"Address already in use"**
- Another program is using port 3002
- Either stop that program, or change the port in `aerie.yaml` and restart

**"Cannot find module" errors**
- Run `npm install` again
- Make sure you're in the aerie directory

**The companion doesn't respond**
- Check the terminal/logs for errors
- Check the internet is up; your companion needs it to think
- Try `pm2 logs aerie` if running via PM2

**Forgot your password**
- Open `aerie.yaml`, find the `password` line under `auth`, clear it
- Restart Aerie

## What's Next

- **Voice:** **Integrations → Voice.** Add ElevenLabs (speaking) and Groq (hearing) keys there, then switch **Voice on** at the top of the same tab.
- **Discord:** **Integrations → Discord.** Paste a bot token, then approve yourself when the pairing request appears — the gateway only answers people you've approved.
- **Telegram:** **Integrations → Telegram.** Save the bot token, then switch **Telegram on**.
- **Spotify:** deploy the Spotify worker (`workers/spotify-mcp/README.md` has the steps) and add its `/mcp` address under **Integrations → MCP**, with the worker's secret in the API key field; the Spotify app in the drawer does the rest. Spotify is for you, not your companions: Spotify's rules don't allow an AI to control it, so the house never hands it to them.
- **Your phone:** build the Android app (`docs/ANDROID-APP.md`) for push notifications. It can also start Spotify on the phone when you tap play and Spotify is closed, once your Spotify developer app has the Android app's package name and signing fingerprint (the worker's README has the steps). Without that it still plays wherever Spotify is already open.

Settings holds your name, your companion's name, your timezone and the look of
the place. Anything that reaches the outside world lives in Integrations.
- **Themes:** Settings → Appearance. Light and dark, an accent palette, fully custom colors, wallpapers for the lock and home screens. No files, no rebuild.
- **What your companion is handed each turn,** and the hooks their session runs under: `docs/HOOKS.md`.

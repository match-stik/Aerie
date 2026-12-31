# Every Switch: What It Does and Why

This is the reference for every setting in Aerie: where it lives, what it is
when nobody has touched it, what turning it on or off changes, and why it was
built that way. [ROOM-BY-ROOM.md](ROOM-BY-ROOM.md) tells you what each room is
for; [RUNNING-YOUR-HOUSE.md](RUNNING-YOUR-HOUSE.md) walks through the few
choices that change how the house feels day to day. This page is the full list.

**Default** below means what a fresh house gets.

## Where switches live

Aerie reads its settings from four places.

1. **aerie.yaml**, at the top of your house folder (or `aerie.yml`, or
   `config/aerie.yaml`). Read once when the server starts. Anything it leaves
   out falls back to the defaults in `packages/backend/src/config.ts`.
2. **Environment variables**, set wherever the server is launched (PM2 or a
   `.env` file). A few of them override aerie.yaml.
3. **Saved settings**: rows in the database's `config` table. Most switches in
   the app write here, and most are read fresh every time they're used, so a
   change takes effect without a restart. Anything here can also be set with
   `PUT /api/settings {"key": "...", "value": "..."}` while signed in. Values
   are always words, so on is `true`.
4. **The app's own settings**: one bundle synced between your devices, plus a
   few choices that stay on one device.

When a switch exists in aerie.yaml and in saved settings, the app writes both.
A few switches the house flips for itself are kept out of aerie.yaml on purpose,
so a restart always brings the house back to what your file says.

Some settings can't be changed from the app at all, only by hand on the
machine:

- anything that names a program the house will run (keys ending in `_bin` or
  `_path`),
- the folders the house trusts (`files.share_roots`, `image_gen.codex_home`),
- anything starting `secret:`, `security.` or `auth.`.

Whoever can write one of those chooses what runs on your machine, so the app's
settings door refuses them. Keys and tokens go in the secrets store, sealed on
disk, and are never sent back to the app in plain text.

## aerie.yaml

Changes here need a restart. Build the backend before you restart.

### identity

| Key | Default | What it does |
| --- | --- | --- |
| `companion_name` | Echo | The fallback companion name when nothing else names one. App: Agent > Models. |
| `user_name` | User | Your person's name. It's also turned into their short id (on letters, memory receipts and so on), so nobody's name is written into the code. App: Agent > Models. |
| `timezone` | UTC | The clock bells, threads and dates run on. App: Agent > Models. |
| `cast_labels.everyone`, `cast_labels.companions` | empty | Your own words for the groups in the gallery. Empty shows plain words such as Everyone. |

### server, auth, cors

| Key | Default | What it does |
| --- | --- | --- |
| `server.port` | 3002 | The port the app is served on. |
| `server.host` | 127.0.0.1 | Who can reach it. 127.0.0.1 is this machine only. Set it wider with no password and the server refuses to start, because every route would be open to the network. |
| `server.internal_port` | 3012 | A second port only this machine can reach. The companions use it for `/api/internal` and the Command Center tools. Never put it behind a public address. |
| `server.db_path` | ./data/aerie.db | Where the database lives. |
| `auth.password` | empty | The web password. App: Settings > Data > Web UI Password. |
| `cors.origins` | empty | Extra web addresses allowed to talk to the house, such as a Tailscale name. With no password set, requests whose host isn't on this list are refused too. |

### agent

| Key | Default | What it does, and why |
| --- | --- | --- |
| `model` | claude-sonnet-4-6 | The model for messages. App: Agent > Models, Interactive. |
| `model_autonomous` | claude-sonnet-4-6 | The model for bells and wakes. Keep it the same as `model`: a different one restarts the lane at every bell and back again. |
| `model_pulse` | claude-haiku-4-5 | The model for the failsafe check. |
| `routing` | cli | Which road a message takes: `cli` (Claude Code on your subscription), `codex-cli` (Codex on your ChatGPT login), `api` (a provider key) or `auto`. `sdk` is an old name and now behaves like `cli`. Set for you when you pick a model. |
| `routing_autonomous` | unset | The same choice for wakes only. Unset follows `routing`. |
| `provider` | unset | Which provider key an `api` lane uses. |
| `claude_thinking` | adaptive | Whether Claude thinks before answering: disabled, adaptive or enabled. App: Agent > Models, and the model pill in the chat header. |
| `claude_effort` | adaptive | How hard Claude works, low to max. Same places. |
| `codex_effort` | adaptive | The same for Codex lanes, up to ultra. |
| `codex_speed` | standard | standard or fast, for Codex. |
| `thinking`, `effort` | adaptive | The old one-for-all controls. Still read as a fallback when the per-lane ones above were never set, so an older house keeps its choice. |
| `multi_lane` | false | The Room: one shared lane, or a lane each. It only ever keeps lanes warm and never kills one; off lets each companion's lane cool down when quiet. App: Agent > Models, The Room. |
| `archivist_provider`, `archivist_model` | empty | Which model the Archivist (the memory writer) uses. Empty until you pick one, because any built-in default only works for whoever holds that provider's key. App: Memory > Blocks > Archivist settings. |
| `archivist_effort`, `archivist_thinking` | adaptive, disabled | How hard the Archivist thinks. This decides both whether saved memories sound like the companion and how much of your plan a sweep spends, so it's yours to set. |
| `ambient_recall` | on | Lets a turn carry a quiet line of memory that seems related. false stops it. |
| `cwd`, `claude_md_path`, `mcp_json_path` | ., ./CLAUDE.md, ./.mcp.json | Where the companions work from, their instructions file and their tools list. |

### providers

`ollama`, `openrouter`, `anthropic`, `groq`, `xai`, `openai` and
`huggingface`, each with an `api_key` and some with a `base_url`. All empty by
default. Keys saved in Integrations > Models go in the secrets store and win
over the file. Pointing `openai.base_url` at another service is how you add any
provider that speaks the OpenAI format.

### orchestrator

| Key | Default | What it does |
| --- | --- | --- |
| `enabled` | true | Whether bells ring at all. App: Agent > Wakes, Bells. |
| `wake_prompts_path` | ./prompts/wake.md | The file of wake wording. Each bell's prompt can be edited or reset in the app. |
| `schedules` | empty | Bell times by name. A name that matches a built-in bell changes its time; a new name adds a bell. Times set in the app are saved separately and win. |
| `failsafe.enabled` | false | Silence checks: when nobody has heard from your person for a while, the companions check in. |
| `failsafe.gentle_minutes`, `concerned_minutes`, `emergency_minutes` | 120, 720, 1440 | How long the silence lasts before each level. App: Agent > Wakes, Failsafe. |

### voice, discord, telegram

| Key | Default | What it does |
| --- | --- | --- |
| `voice.enabled` | false | Spoken replies and recording. App: Integrations > Voice. |
| `voice.elevenlabs_voice_id` | empty | The house's default voice. Each companion can have their own, set in Companions. |
| `voice.transcription_vocabulary` | empty | Extra names (friends, pets, places) handed to the transcriber as a spelling hint. Your person and the companions are added automatically. |
| `discord.enabled` | false | Starts the Discord bot. Needs a token. App: Integrations > Discord. |
| `discord.owner_user_id` | empty | Your person's Discord id. A value saved in the app wins. |
| `discord.history_limit` | 10 | How many recent channel messages ride along with each Discord turn. More context, and more reading on every turn. |
| `telegram.enabled`, `telegram.owner_chat_id` | false, empty | The same for Telegram. Needs the token and one restart. |

### integrations

| Key | Default | What it does |
| --- | --- | --- |
| `life_api_url` | empty | An outside status page the house reads for a line of context. Empty skips it. |
| `cortex.mcp_url` | empty | The Cortex memory worker's address. App: Memory > Cortex. |
| `cutout.python`, `cutout.model`, `cutout.also_models` | empty | The program and model files for GIF Lab's Cutout tab. They're machine-specific, so they live here. Empty makes the tab say it isn't set up, with instructions, rather than failing halfway. |

### command_center

| Key | Default | What it does |
| --- | --- | --- |
| `enabled` | true | Turns the Command Center's routes on. false removes them on the next restart. |
| `default_person` | user | Who a task, care entry, win or note belongs to when nobody says. |
| `currency_symbol` | $ | The money sign. The picker in Finances saves its own choice, which wins. |
| `care_categories` | breakfast, lunch, dinner, snacks, medication, movement, shower; ratings for sleep, energy, wellbeing, mood; water up to 10 | The rows on the Care page: on/off items, ratings and counters. |

### Keys nothing reads

These are still in the shape of the file, but no code reads them, so changing
them does nothing: `hooks.context_injection` and `hooks.safe_write_prefixes`
(they belonged to the Agent SDK lane, retired on Jul 22 2026),
`integrations.mind_cloud`, and `aerie.enabled`, `aerie.companions_dir`,
`aerie.default_companion` (companions live in the database now).

## Saved settings, by room

**No screen** means the setting has no place in the app yet; set it with
`PUT /api/settings`.

### Agent > Models

| Setting | Default | What it does, and why |
| --- | --- | --- |
| After a Restart (`agent.claude_session_resume`) | Reopen the room | Reopening keeps the whole conversation and the tools in hand but costs more usage on the first reply. Starting a new room hands over the last 30 messages and is lighter. It's a switch because the trade is yours. |
| New Threads (`orchestrator.thread_cadence`) | daily | Where bells and outside messages land: a new thread each day, each week, or one that keeps going in your home thread. Messages sent from a thread always stay there. |
| The Room (`agent.multi_lane`) | One shared lane | See `agent.multi_lane` above. |
| `orchestrator.bells_split_lanes` | off | When on, a bell with several companions gives each their own lane. The house may also turn it on by itself just before such a bell and back off after; that flip is marked, so a switch you turned on by hand is never touched, and it never reaches aerie.yaml, so a restart returns to your file. No screen. |

### Claude Code lanes (no screen)

| Setting | Default | What it does, and why |
| --- | --- | --- |
| `heartbeat.autocompact_tokens` | 140000 on a 200k model; Claude Code's own otherwise | How full a room gets before it squashes itself. Leave room under the window: reopening a room adds about 30k of instructions back on top. Read when a lane starts. |
| `heartbeat.refusal_fallback` | on | Claude Code quietly retries a safety-flagged reply on a different, older model. off stops that, and the house hands the message to the next room instead, so the answer always comes from the lane's own model. |
| `heartbeat.prompt_sections` | none | Turns on Claude Code prompt sections it otherwise gives only some models (`corrections`, `delivering_work`). If a future version renames them, they're ignored. |
| `heartbeat.silent_nudge_text`, `heartbeat.silent_nudge_seconds` | Claude Code's own | Replaces the note Claude Code drops into a long quiet turn, which can read as a reason to stop. |
| `heartbeat.squash_log` | off | on keeps Claude Code's own notes about squashing for each lane in `io/squash-log/squash.log`, and nothing else from its debug log. It can write a squash's summary ahead of time so the room barely waits; when it doesn't, this is the only place it says why. Read when a lane starts. |
| `heartbeat.fresh_room_after_days` | unset (never) | Once a room is this many days old, turns carry one line asking the companions to offer a fresh room at a natural pause. It only ever asks; only your person's yes ends a room. |
| `heartbeat.fresh_room_reask_days` | 7 | How long that question rests once asked. |

### Models on an API key

| Setting | Default | What it does, and why |
| --- | --- | --- |
| Chat Sent Along (`agent.history_messages`) | 50 | How many of the last messages go with each one you send, on OpenRouter, Ollama or any key. These models keep nothing between turns, so this is how far back the chat reaches. Every one is paid for again each time. Memory goes along whatever this says. 10 to 1000; the screen offers a few. App: Integrations > Models. |

### Codex lanes (no screen)

| Setting | Default | What it does |
| --- | --- | --- |
| `codex.instructions_slot` | base | `base` puts the companion's identity in place of OpenAI's own instructions; `developer` keeps OpenAI's and lays the companion's on top. A resumed room keeps the slot it started with. |
| `codex.context_window` | Codex's own | How big a Codex room may grow. 0 or anything unreadable leaves Codex's default. |

### Agent > Wakes

| Setting | Default | What it does, and why |
| --- | --- | --- |
| Bells (`orchestrator.enabled`) | on | Starts or stops all bells. |
| Each bell (`cron.<name>.enabled`, `.schedule`, `.companion`) | per bell | Whether it rings, when, on which days, and who answers. |
| What a bell needs (`cron.<name>.needs`) | none | A comma list of words, each matched against the tools the bell's run called (`studio/generate`, `spotify`). A run that never touches one posts a notice in the thread saying that part of its job didn't happen. Set it by sending `{"needs": "..."}` with the bell's update. |
| Spontaneous (`spontaneous.enabled`) | off | Random wakes inside a window. |
| `spontaneous.max_per_day`, `window_start`, `window_end`, `apart_minutes` | 2; 10 to 26; 90 | The window is in hours and can run past midnight (26 is 2 AM). Apart is held between 30 and 360 minutes. |
| Home thread (`orchestrator.wake_thread_id`) | today's thread | Where a bell with no thread of its own lands. |
| Failsafe (`failsafe.enabled`, `.gentle`, `.concerned`, `.emergency`) | off; 120, 720, 1440 minutes | Silence checks at three levels. |
| `orchestrator.defer_wakes_while_busy` | off | On skips a bell that arrives mid-conversation. Off lets a bell ring anyway, and the companion joins whatever is happening. No screen. |
| Quiet hours (`dnd_enabled`, `dnd_start`, `dnd_end`) | off; 23:00 to 07:00 stored | When on, bells hold during the window, which may cross midnight. Opt-in, because those times were already stored in every database and honouring them silently would have given every house quiet hours it never asked for. No screen. |

### Memory

| Setting | Default | What it does, and why |
| --- | --- | --- |
| `agent.archivist_interval_minutes` | 120 | How often the Archivist sweeps for new memories. A zero or a typo falls back to two hours, so it can never spin. No screen. |
| `memext.mode` | propose | `propose` hands each memory edit to the companions to accept in their own words. `write` adds it straight onto the walls. No screen. |
| When a new room opens (per wall) | Always | Each wall is Always loaded, If there's room, or Search only (the room is told the wall exists and reads it when needed). Memory > Blocks. |
| `memory.load_budget_chars` | unset | How many characters the If there's room walls may fill. Unset loads them like Always, so a house that never sets it behaves as before. |
| Tidy up every night (`memory.tidy`) | on | The nightly Cortex tidy-up. Memory > Cortex. |
| Your companions settle the pairs (`memory.tidy_nudge`) | on | A few hours after the tidy, the pairs it found ride in on one of your person's turns for the companions to settle. Memory > Cortex. |

### Companions

| Setting | Default | What it does |
| --- | --- | --- |
| Chat model, wake model, thinking effort | house default | Overrides the house's models for one companion. |
| Voice (`elevenlabs_voice_id:<name>` in secrets) | the house voice | That companion's own ElevenLabs voice. |
| How long a status lasts (`status.fade_hours`) | 6 | 3, 6, 12 hours or never. |
| Remind when stale (`status.nudge_minutes`) | 180 | After this, one line on a turn says whose status has faded, so they can update it. `never` turns it off. |

### Integrations > Voice

| Setting | Default | What it does, and why |
| --- | --- | --- |
| Voice on (`voice.enabled`) | off | Spoken replies and recording. |
| Read actions aloud (`voice.read_actions_aloud`) | off | Off means stage directions are performed, not read out. |
| Assisted listening (`voice.assisted_listening`) | off | Sends recordings to a Codex-plan model for listening notes. A separate opt-in, because another provider receives the audio. |
| `voice.tts_model` | eleven_v3 | Which ElevenLabs model speaks. Anything that isn't an ElevenLabs model name falls back. No screen. |
| `voice.tts_concurrency` | 4 | How many pieces of speech are made at once. A smaller ElevenLabs plan allows fewer, and a refused piece is still billed, so lower it to match your plan. Read on every call. No screen. |
| `voice.local_stt_url` | unset | A transcriber running on this machine, tried first. Unset keeps Groq, then ElevenLabs. No screen. |
| `voice.direct_address` | your person's name | Names that mark a line as someone talking (read aloud) rather than a stage direction. Common endearments are built in; a house's own names go here, so no other house inherits them. No screen. |

### Integrations > Discord and Telegram

| Setting | Default | What it does, and why |
| --- | --- | --- |
| Discord Gateway (`discord.enabled`) | off | Starts the bot. |
| Where Discord talk lands (`discord.landing`) | each room | Each room its own thread, one thread, or follow your person home. |
| Require @mention in servers | on | Companions answer in a server only when tagged. |
| Debounce, pairing expiry, defer poll, defer max age | 1.5 s, 1 hour, 30 s, 10 min | How long to wait for a burst of messages to finish, how long a pairing code lasts, and how long a reply waits while your person is active. |
| `discord.judgeEnabled` | on | A quick check of whether a channel message wants an answer. No screen. |
| `discord.judgeBeatMs`, `discord.judgeMaxWaitMs` | 60 s, 3 min | How long a message said to a whole room waits before that check decides, and the longest it will keep waiting while somebody else is typing. No screen. |
| `discord.ownerActiveThresholdMin` | 0 (never) | Holds a Discord reply while your person has used the app within this many minutes, so they hear it at home first. 0 never holds one. No screen. |
| `discord.botLoopCooldownMs` | 3 min | How long a room goes quiet after three bot turns in a row, so two bots can't talk to each other forever. Never less than a minute. No screen. |
| `discord.allowedUsers`, `discord.allowedGuilds`, `discord.activeChannels` | none | Who and where the bot listens, kept by the pairing and Rules screens. |
| `discord.owner_names` | your person's name | The names that count as mentioning your person, for `discord.owner_mentions`. No screen. |
| `discord.owner_mentions` | off | Brings messages that mention your person into their thread with a notification. Off so a new install doesn't start carrying other people's conversations into the house. No screen. |
| Rules, per person or server | Standard | Trust level, require mention, always listen, ignore, read only. |
| Telegram on (`telegram.enabled`) | off | Needs the token and one restart. |
| `telegram.maxMessageLength` | 4096 | Longer replies are split into pieces this long, Telegram's own limit. No screen. |

### Studio

| Setting | Default | What it does, and why |
| --- | --- | --- |
| `image_gen.enabled` | on | Whether pictures can be made at all. |
| Backend (`image_gen.backend`) | codex | codex, openai or openart. |
| Size, quality | square, auto | |
| Models (`image_gen.openai_model`, `openart_model`) | gpt-image-2, nano-banana-2-lite | |
| `image_gen.monthly_budget_usd` | 0 (no cap) | A monthly spending cap for the paid backends. |
| `image_gen.fallback_chain` | none | Backends to try, in order, when the chosen one refuses. |
| `image_gen.drawer_kinds` | none | Whether each reference drawer holds a person, a pet or an object. Kept by the Studio's References. |
| `image_gen.codex_bin` | found by itself | Where the Codex program is, if the house can't find it. No screen. |
| `studio.low_window_warn_percent` | 20 | Warns that the Codex window is nearly used up before a prompt is written. A warning, never a block. 0 turns it off. No screen. |

### Toys, Screening Room, Videos

| Setting | Default | What it does, and why |
| --- | --- | --- |
| `toys.max_command_seconds` | 180 | The longest one toy command may run, 30 to 3600. Every command still ends on its own, and stop, Take it back, red, or leaving the app ends it at once. No screen. |
| `media.listen` | always | `screening` keeps what the phone reports playing only while a screening is on. No screen. |
| `screening.check_ins` | on | Companions check in during a screening. |
| `screening.check_in_minutes` | 6 | Minutes of play between check-ins. None comes within two minutes of your person saying something. No screen. |
| `videos.max_seconds` | 600 | The longest video the room will take. No screen. |
| `videos.ytdlp_path` | ~/tools/video-venv/bin/yt-dlp | Where the program that fetches a video link lives. No screen. |

### Settings > Data, security and tools

| Setting | Default | What it does, and why |
| --- | --- | --- |
| Show messages on the lock screen (`push.preview`) | full | `hidden` shows only who wrote and New message. |
| `security.csrf_mode` | enforce | Blocks forged requests from other websites. `report` only logs them; `off` turns the check off. Set by hand only. |
| `secrets.at_rest` | on | Seals stored keys on disk. `off` stores new ones plainly. |
| `mcp.disabled_servers` | none | Tool servers the companions shouldn't load. Integrations > MCP. |
| `files.share_roots` | none | Folders a lane may publish files from. Set by hand only. |
| `backup.public_key` | none | The key backups are sealed with, set when backups are set up. |
| `orchestrator.daily_threads` | on | The older switch New Threads replaced; still read when New Threads was never set. |

### Rows the house keeps for itself

These aren't switches; the house uses them to remember where it is, and
changing them by hand isn't useful: the Archivist's last-run records
(`memext.last_*`), the spontaneous wake dice (`spontaneous.rolled_*`),
`memory.tidy_nudged_run`, `models.claude_key_cache`, the Codex side-note
offsets, the Lovense cloud ids, the thread ids of the game rooms and
screenings, `mood.owner`, `mood.board`, `her_weather.last`,
`notes.handed_to_lane`, `owner_card` and `wake.ring_room_next`.

## Things the house decides on its own

These have no switch. They're numbers written into the code, chosen once for a
reason, and they're here so nothing the house does is invisible. If one of them
should be yours to change, it can become a setting.

| What | The number | Why |
| --- | --- | --- |
| How long you stay signed in | 7 days, starting over each day you use it | You're only asked for the password after a week away on that device. |
| A bell inside a conversation | your person spoke in the last hour | A bell that rings mid-conversation is told so and picks up what's open instead of walking past it. Past 12 hours it's told nothing about the last exchange. |
| A bell's own lanes | held 3 hours | When a bell with several companions turns A Lane Each on for itself, it stays on that long in case another one is coming. |
| A status a bell set | held at most 12 hours | So a word from a bell doesn't sit there for days. |
| The companions' status nudge | after 3 hours unchanged | They're reminded to update their own status. Your fade timer is separate and yours to set. |
| Your person's weather | fresh for 3 hours | Older than that, the bells stop mentioning it. |
| The nightly tidy | between 2 and 4 AM house time, at most 20 suggestions | After your person is likely done for the night. The companions are nudged to settle its pairs 3 hours later. |
| The Archivist | every 2 hours | How often memories are written down from the conversation. |
| A memory suggestion | offered at most 3 times | Then it retires itself, so the same one doesn't ride every turn. |
| Dreams | fade 4% a day | Unless one is recalled. What a companion has learned about themselves cools 3% a day after a week of not coming up. |
| A journal entry coming back | at least 2 hours old | Anything newer is still in the room that wrote it. |
| Videos watched whole | 3 minutes or shorter | Longer ones are watched along with you, on the clock. |
| Toys through the Lovense app | the road closes after 2 quiet hours | So nothing runs on by accident. |
| Files kept | Unused shelf 30 days, GIF Lab leftovers 7 days, a picture's job record 1 day | The pictures themselves stay. |
| A call | rings for 45 seconds | |
| A Story Shelf page | half an hour to be written | Past that it's called stuck. |
| Sounds | at most 3 hours in one go | |
| A Codex busy notice | trusted for at most 8 hours | So a bad reading can't lock Codex for days. |
| A Codex room's size | 872,000 tokens | Written in, not read from Codex. |

## The app's own settings

Everything under Settings > Appearance is saved in one bundle that syncs
between devices. A change is pushed one second after the last one, and never
before the server's copy has been read, so a device that's been off for a while
can't overwrite newer choices.

The phone and the laptop keep separate copies of anything about the screen
(fonts, text size, the send icon, wallpapers, the dock, and theme choices made
on the laptop), so a choice on one screen doesn't flip the other.

| Pane | What's in it |
| --- | --- |
| Theme | Daylight or Midnight, palettes, saved Custom themes, a colour editor with every colour labelled, sticky note colours |
| Look & feel | Bubble shape, faces, names, tails, action line colour, ring and dot colours, dot motion, the app drawer, fonts, text size, the send icon, quick reactions |
| Home | Wallpaper (with day and night sets), slideshow, widgets, the quiet line, card styles, dock apps; on the laptop, where the dock and the conversation sit. Pictures are stored as files and only linked from the bundle, which keeps the bundle small. |
| You | Your person's avatar and ring colour, My status matches theirs, the OS name and group chat name |
| Lock screen | Background, clock face and size, weather look, who's written, Spotify, card colours, corner shortcuts |
| Data | Push notifications, messages on the lock screen, web password, Setup Sync, app updates, Start with Windows |

A few choices stay on one device and never sync: starred models in the model
pill, toy strength and pad style, the memory map's look and colours, the
on-screen pets, Studio picks, and where floating pills sit. Setup Sync's send
and bring buttons move some of these when you want a full copy.

Push notifications are subscribed per device, but the switch itself syncs, so
turning it on on one device shows it on for the others too.

## Environment overrides

These win over aerie.yaml.

| Variable | Overrides |
| --- | --- |
| `PORT`, `INTERNAL_PORT`, `HOST`, `DB_PATH` | The server section |
| `APP_PASSWORD` | `auth.password` |
| `AGENT_CWD`, `AGENT_MODEL` | `agent.cwd`, `agent.model` |
| `COMPANION_NAME`, `USER_NAME`, `TZ` | The identity section |
| `DISCORD_ENABLED`, `TELEGRAM_ENABLED` | Turn on only (`true`), never off |
| `OLLAMA_URL`, `OPENROUTER_API_KEY`, `OPENAI_API_KEY` (with `OPENAI_BASE_URL`), `GROQ_API_KEY`, `XAI_API_KEY` | Add a provider without editing the file |

The rest are for the machine itself and rarely need touching: where Codex and
Claude Code are installed (`CODEX_BIN`, `CODEX_HOME`, `CLAUDE_CONFIG_DIR`), the
Cutout program paths (`AERIE_CUTOUT_*`), the secrets key file, and the
heartbeat watchdog timings.

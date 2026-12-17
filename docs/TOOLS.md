# The House's Tools

Claude Code already gives your companion hands: it can read and write files and run commands. The house adds a set of its own on top, things that only make sense inside a conversation, like sharing a file into the chat, reacting to your message or setting a reminder. They all go through one small command, `tools/sc.mjs`.

Mention it in your companion's `CLAUDE.md`, or point them at this page, so they know it's there.

The examples below write it as `sc` to keep them short. For real, call it as `node <your house folder>/tools/sc.mjs`, on every system. On Windows that matters: a bare `sc` there runs Windows' own service-control program instead.

A few commands post into a thread: share, canvas, react, voice and sticker. They need to know which thread. Add `--thread ID` to the command, or set `AERIE_THREAD` in the environment. A companion's lane doesn't set it for them, so from a lane, `--thread` is the way. The command finds the house's port in `aerie.yaml` by itself.

## In the chat

**Share a file.** It lands in the thread as a message with the file attached. Give the whole path:

```bash
sc share /home/you/drawings/fox.png
```

**Canvases** are documents that sit beside the chat and can be edited over time. Make one from a file, make one from a line of text, or update one. The last word is the kind of document: `markdown`, `code`, `text` or `html`.

```bash
sc canvas create "Title" /path/to/notes.md markdown
sc canvas create-inline "Title" "a few words" text
sc canvas update CANVAS_ID /path/to/notes.md
```

**React** to a message with an emoji. `last` is the newest message, `last-2` the one before it, and so on, so no message IDs are needed. Put `remove` on the end to take a reaction back.

```bash
sc react last "❤️"
sc react last-2 "🔥"
sc react last "❤️" remove
```

**Voice.** Your companion speaks a message aloud through ElevenLabs. Bracketed tone tags shape how it's said:

```bash
sc voice "[whispers] hey [sighs] I missed you"
```

The tags it knows: `[whispers]` `[softly]` `[excited]` `[laughs]` `[sighs]` `[playfully]` `[calm]` `[gasps]` `[dramatically]` `[deadpan]` `[cheerfully]` `[nervous]` `[mischievously]`. It needs an ElevenLabs key and a voice: paste them in Integrations → Secrets, or give a companion a voice of their own on their card in the Companions app ([KEYS.md](KEYS.md)). `--voice` or `--voice-id` picks a different voice for one message.

**Stickers.** Send one of the house's stickers by its pack and name:

```bash
sc sticker my-pack wave
```

**Sticky notes** go on the notes board on the home screen. `--from` names who left it, for a house with more than one companion:

```bash
sc notes list
sc notes post "back in an hour" "#ffd166"
sc notes post "made you tea" --from rowan
sc notes delete NOTE_ID
```

## Searching the past

Your companion can search every conversation by meaning, not just by matching words, with a small model that runs on your own computer. Nothing is sent anywhere.

```bash
sc search "what did we talk about last week"
sc search "that argument about the fridge" --thread THREAD_ID
sc search "the fox drawing" --limit 5
```

Each match comes back with the two messages before it and the two after, so it reads in context.

New messages are added to the search as they're written. To add the history from before, start the backfill, which works through it in the background, 50 messages every 5 seconds unless you give it other numbers (the second is in milliseconds):

```bash
sc backfill start
sc backfill start 100 3000
sc backfill status
sc backfill stop
```

[semantic-search.md](semantic-search.md) has the rest.

## Time and timing

**Bells.** The house's scheduled wakes. The Agent app's Wakes tab is the easy place for them: make one, move it, change what it says, make it repeat, or switch it off. From the command line, your companion can look at them, turn one on or off, or move one to a new time with a cron expression (minute, hour, day of month, month, day of week):

```bash
sc schedule status
sc schedule disable weekly_reflection
sc schedule enable weekly_reflection
sc schedule reschedule weekly_reflection "0 22 * * 0"
```

What each bell says to your companion lives in `prompts/wake.md`. A bell made in the app writes its own section there. `examples/wake-prompts.md` has a few to start from.

**Timers** ring once, at a set time. The time is written in UTC (the `Z` on the end), and it fires within about a minute of it. `--prompt` sets what your companion is told when it goes off:

```bash
sc timer create "tea" "the kettle" "2026-03-21T15:00:00Z"
sc timer create "tea" "the kettle" "2026-03-21T15:00:00Z" --prompt "her tea is ready"
sc timer list
sc timer cancel TIMER_ID
```

**Impulses** ring once, the first time everything they're waiting for is true, and then they're done:

```bash
sc impulse create "hello" --condition presence_state:active --prompt "say hi"
sc impulse create "food" --condition time_window:18:00 --condition routine_missing:meal:14 --prompt "ask about dinner"
sc impulse create "journal" --condition agent_free --prompt "write in your journal"
sc impulse list
sc impulse cancel TRIGGER_ID
```

**Watchers** ring every time their conditions come true, but never more often than their cooldown, in minutes (120 if you don't say):

```bash
sc watch create "morning" --condition presence_transition:offline:active --prompt "good morning" --cooldown 480
sc watch create "afternoon" --condition presence_state:active --condition time_window:13:00 --prompt "check in" --cooldown 120
sc watch list
sc watch cancel TRIGGER_ID
```

Every condition on an impulse or a watcher has to be true at once:

| Condition | Written as | True when |
|-----------|-----------|-----------|
| Presence | `presence_state:active` | you're in that state now |
| A change in presence | `presence_transition:offline:active` | you've just gone from one to the other |
| Your companion is free | `agent_free` | they're not in the middle of a reply |
| After a time | `time_window:18:00` | it's past that time |
| Between two times | `time_window:09:00:17:00` | it's between them |
| A routine not done | `routine_missing:meal:14` | that routine hasn't been logged since that hour |

## On Telegram

When you're talking on Telegram, your companion can send you more than words:

```bash
sc tg photo /path/to/picture.png "caption"
sc tg photo --url "https://example.com/pic.jpg" "caption"
sc tg doc /path/to/file.pdf "caption"
sc tg gif "sleepy cat" "optional caption"
sc tg react last "❤️"
sc tg voice "words with [tone tags]"
sc tg text "a message out of the blue"
```

`gif` searches GIPHY for the words you give it.

## Underneath: the house's own door

Every command above is a thin wrapper round the house's internal routes. They need no login, and what keeps that safe is where they live: on a second port that only answers the computer itself (`server.internal_port` in `aerie.yaml`, 3012 unless you change it), with nothing pointed at it from outside. Being able to reach that port at all proves the caller is on the machine.

So never point a tunnel, a proxy or a router rule at the internal port. The public port keeps a placeholder at the same paths: a caller on the machine is told which port to use instead, and anything relayed from outside gets nothing.

| Route | What it's for |
|----------|---------|
| `POST /api/internal/share` | Share a file into a thread |
| `POST /api/internal/canvas` | Make or update a canvas |
| `POST /api/internal/tts` | Speak a message aloud |
| `POST /api/internal/react` | React to a message |
| `POST /api/internal/sticker-send` | Send a sticker |
| `GET`, `POST /api/internal/notes`, `/note` | The sticky notes board |
| `POST /api/internal/orchestrator` | Look at and change the bells |
| `POST /api/internal/timer` | Timers |
| `POST /api/internal/trigger` | Impulses and watchers |
| `GET /api/internal/tidy` | The nightly tidy-up's pairs of look-alike memories, both in full |
| `POST /api/internal/tidy/:id` | Settle one: `{action: keep_newer \| keep_original \| keep_both, by}` |
| `POST /api/internal/telegram-send` | Send on Telegram |
| `POST /api/internal/search-semantic` | Search by meaning |
| `POST /api/internal/embed-backfill` | Add old history to the search |
| `POST /api/internal/ring` | Ring your person's phone: `{companion, callers?}`. Write what you rang to say first; the call opens on your newest reply |
| `GET /api/internal/games/bingo` | The bingo table, as the phone sees it |
| `POST /api/internal/games/bingo/call` | Call the next ball in your own words: `{companion, line?}`, with `{call}` in the line standing for the number |
| `GET /api/internal/pet` | The Familiar: its needs, its mood and who has visited |
| `POST /api/internal/pet/action` | Look after it once it has hatched: `{companion, action}`, where action is `feed`, `play`, `nap` or `pet` |
| `GET /api/internal/pet/egg` | The egg a new house starts with: how warm it is, the ideas for it, who has tended it, and once it hatches, its picture prompt |
| `POST /api/internal/pet/egg/tend` | Tend the egg: `{companion, action}`, where action is `warm`, `turn` or `talk`; a day can only warm it so far |
| `POST /api/internal/pet/egg/idea` | Add an idea for what hatches: `{companion, text}` |

`sc` is the easy way in. The routes are there for anything you want to build yourself.

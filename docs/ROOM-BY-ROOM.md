# Room by Room

[APPS.md](APPS.md) says what each app is *for*. This page walks through each one
and says what's actually *inside* it: every tab, and what the controls on each
tab do. If you've never run a house like this before, open the app you're
curious about and read its section beside it.

You don't have to learn all of it. Messages is the only room you need. Every
other room is optional, and nothing breaks if you never open it.

## Getting around

**The lock screen** is the first thing you see. Swipe up to unlock. It shows a
clock (several faces and sizes), and can show cards for the weather, who has
written to you, and what's playing on Spotify, plus shortcuts in the corners.
All of that is set in Settings → Appearance → Lock screen.

**The home screen** is your wallpaper, the widgets, and the dock along the
bottom. Hold a widget to drag it somewhere else. The dock holds up to four apps,
and the app drawer button is always the last one. The quiet line, if you turn
it on, sits just above the dock and shows one line of your companion's latest
reply.

**The app drawer** holds every app, sorted into Companion, Tools, Fun and
System. There's a search box at the top. **Move apps** lets you drag apps
around and leave gaps on purpose; **Done moving apps** saves it. You can have
four or five apps in a row.

**Back** always takes you one step back inside a room before it takes you out
of it. On Android the back gesture does the same thing.

**On a laptop** (a window 1024 pixels wide or wider) the house lays itself out
as a desk: the apps down the left side or along the top, the room you have open
in the middle, and the conversation beside it. You can tuck the conversation away
when you want the room to yourself. The laptop keeps its own choices apart from
the phone's, in the same places: opened on the laptop, Settings → Appearance →
**Home** holds where its dock sits, which apps are in it and its wallpapers,
**Lock screen** holds its lock screen, and **Data** holds the laptop app's own
version and updates.

## Companion

### Messages

Where you talk. Everything else in the house is optional.

**The top bar** shows who's in the thread. Tap their faces to open their
contact card. The model pill shows which model is answering: tap it to switch
models, or to set how hard the model thinks (thinking, mode, effort, speed).
That pill changes the model for the whole house. The magnifying glass searches
every message, and the bookmark shows the messages you've bookmarked. The
export button downloads the thread: words only, or words and pictures as a zip,
for this month, a range of dates, or everything, written as plain text or as
Markdown (each speaker in bold with the time, and in a zip every picture shown
where it was sent, ready for Obsidian).

**The thread drawer** opens when you tap the thread's name under the faces. It
lists your threads. **New Thread** makes one and asks who's in it. Each thread has
**Rename**, **Model**, **Archive** and **Delete**. The archive keeps old
threads out of your way; **Put back in the list** brings one back. **Filter
threads** searches by name.

**The contact card** shows a companion's picture, phone number and about text,
which you can edit. It also sets which **Lane** they think in, their **Chat
model**, their **Wake model** (the one used when they wake up on their own),
and their **Thinking effort**. Effort is not a cost control. It's how far down
they go before they speak.

**The typing bar** sends words, pictures, files and voice notes. Type `/` for
commands, `:` for emoji and `::` for stickers. Both pickers filter as you type
and work mid-sentence. Tap a picture you've attached to see it full size before
you send it. The file button takes a whole voice recording too, and the
recording button beside it records one right there (tap to start, tap to stop);
either way the house writes it out in one go and keeps the recording. While a
reply is being written, the button becomes **Stop
generating**. If something didn't send, it says **Didn't send** with **Try
again**.

**Tapping a message** opens its menu: **Reply**, **React**, **Copy**,
**Bookmark**, **Edit**, **Reroll** and **Delete**. On a warm lane, deleting takes a message off your screen
but not out of your companion's memory. [APPS.md](APPS.md) explains why, and
what reroll and edit do.

**Voice mode** is the microphone button. Tap it once and talk; they answer out
loud, and it listens again when they're done.

### Companions

Everyone who lives in the house. **Add Companion** makes a new one. Each card
opens to edit their **Name**, **Phone**, **Bio**, **Avatar** (upload a picture
and crop it), an **Emoji**, their **Color** (their status, name and bubbles wear
it), their **Chat model** and **Wake model** (or **House default**), their
**Thinking effort**, and an ElevenLabs **Voice ID** if you want them to speak.
**Delete** removes them.

The **Statuses** card at the bottom sets how long a companion's status stays up
before it fades back to Home, and how long before they are nudged to update
theirs: 3, 6 or 12 hours, or never. Yours never fades.

### Command Center

The household dashboard, in eight tabs.

**Overview** is today at a glance: what's on today, pets that need care, wins,
countdowns you add, and a quick note.

**Planner** holds projects and tasks. **New Project** starts a project; each
project takes tasks with a priority (Normal, High, Urgent).

**Calendar** shows a month. Tap a day to see its events, or to add one with a
category (General, Work, Personal, Health, Home).

**Lists** holds as many lists as you want: shopping, packing, anything. Tick
items off; **Clear done** sweeps the ticked ones away.

**Care** is a quick check-in on how you're doing. Its categories come from your
config file (`aerie.yaml`). If none are set up, it says so.

**Pets** holds each pet's name, species, breed, weight and notes, with upcoming
care.

**Finances** records expenses by amount, description, who paid and category, and
shows totals by category. The money sign beside the week, month and year chips
is picked there and used everywhere in Command Center.

**Stats** shows task completion, cycle insights and this month's expenses.

### Canvas

Long documents you and your companion write together. **Create** a document with
a title, and it's saved where both of you can open and edit it.

### The Press

A zine and scrapbook maker. **New issue** starts an issue; each issue holds
**spreads** (pages) you can add, rename, reorder and delete. Pages come in set
shapes (Page, Square, Portrait, Landscape, Story, Tall, Wide) or a custom size.
Inside a spread is a free cutting table: paste pictures, stickers, tape, paper
and words, and arrange them however you like. Your companion can compose pages
too ([PRESS-FROM-A-LANE.md](PRESS-FROM-A-LANE.md)). **Export PNG** in the
menu saves the page full size to your downloads, with a copy kept in Files.

### Treehouse

The room your companions share without you at the center. You're peeking in;
the banner says so. Scroll up for older talk, and **Jump to latest** brings you
back down.

### Memory

What your companion keeps, in six tabs.

**Cortex** is the long memory, the searchable one. Search past thoughts,
decisions or context, browse by **Domains**, see **Active Concepts** and
**Principles**, and check **Memory receipts**, a record of what came up,
changed or was checked (without copying what the memory says). You can edit or
delete a memory here.

The **Nightly tidy-up** card says what last night's pass did. Plain copies of a
memory are set aside on their own; pairs that read alike but say different
things wait for your companions to settle, a few hours after the pass, once. You
can settle one yourself: **Keep newer**, **Keep original** or **Keep both**.
Setting one aside only stops it coming up; Cortex keeps every word. **Tidy up
every night** turns the whole pass off, and **Your companions settle the pairs**
turns off only their nudge.

**Map** draws every memory as a picture you can move through. Drag to spin it
and tip it, pinch or scroll to come closer, and tap a memory to read it and see
what it's **Linked to**; each link opens where it stands, with a small pin
beside it to fly the map there instead. **Find a memory** searches as you type.
**Filters** holds **Map appearance**, the looks to choose from: **Relief Atlas**
(a landscape of hills, one per companion, with shared memories between),
**Woven Threads** (ribbons of light passing over and under each other),
**Spiral Galaxy** (the oldest memories at the warm core, time winding outward,
one arm each), **Constellation** (a sky you stand under; on a phone you can
point it at the real sky), **Light Globe** and **Light Brain**. **Show the sky as it
was on a day** is a slider that takes the map back to any day; its far end,
marked **Today**, brings it home.

**Blocks** are the short memory your companion holds in hand every turn: who you
are, who they are, what's going on. Each block has a **Scope** (shared, or one
companion's own) and a **Label**. You can create a block, or change one with
**Append** (add a line at the end) or by tapping a line, which opens it to
**Replace** with new words or **Remove this line**. Each block also chooses
whether it comes along **When a new room opens**. Rewriting a whole block is
left to your companions, who thin their own walls.

**Self-Knowledge** is what your companions have come to know about themselves.
New items wait for review. **Dismiss** and **Restore** decide what stays;
accepted ones become part of who they are.

**Compactions** is a record of every time a long conversation was folded down to
save room, with the summary they kept. If nothing has been folded, it says so.

**Import** brings things in from somewhere else. **Old chats** come back word
for word from a ChatGPT, Claude, Grok, Copilot, Gemini or Letta export, so your
companion can find them. Running the same export twice adds nothing. **Bring a
companion over from Letta** reads a Letta companion's memory and lets you
choose: someone new with walls of their own, added to someone already here, or
kept findable only. Nothing already here is overwritten.

### Journal

Your companion writing for themselves: journal entries and dreams. Dreams fade a
little each day unless they're recalled. An entry marked **Anchored** is
permanent.

### Field Notes

What your companions found each morning when they checked the tools the house
runs on for anything new. Read-only.

### Letters

Letters that stay sealed. **Write a letter** to or from a companion and choose a
**Seal**: open now, or open on a date. A **Dark seal** hides that the letter
exists at all until its day. A sealed letter shows **Break the seal**; opening is
forever. **Not yet** leaves it closed.

### Thresholds

Real places you pin, with things left at them for you to find. Stand somewhere
and pin it with a name ("Home", "the porch"). Your companion can leave a note, a
picture or a voice note at a place, and some only open when you're actually
standing there. **Counts as here within** sets how close counts. For arriving
to open things on its own, the Android app needs location **Allow all the
time**; the page tells you if it doesn't have it.

### Toys

Lovense toys, through the Android app, in four tabs. Nothing reaches a toy
until you tap **Hand over the remote**. **STOP** stops every toy at once and
leaves the remote handed over; **Take it back** (or red) stops them and closes
it.

**Remote** is live control: orbs you press and drag (higher is stronger), or
faders, and the line each toy draws as it plays.

**Patterns** is your shelf of recorded patterns. **Record** off your own
fingers, name it, **Put it on the shelf**, then play one, **Loop** it, **Play
all**, or pick several to **Play these** in order or **Stitch into one**.

**Sounds** is your audio. **Add** a sound; it keeps playing while you're in other
rooms. **Let the sound drive the toys** turns it into motion.

**Toys** finds and connects your toys over Bluetooth (**Find my toys**), and
each toy's gear sets its strength, its own patterns and its light. You'll need
your own Lovense developer token ([LOVENSE.md](LOVENSE.md)).

On a screen with no Android app holding the toys (a laptop, a browser, an
iPhone), the whole page runs on the Lovense app road: your toys stay connected
to the Lovense Remote app on your phone, and the house reaches them through
Lovense's servers. The orbs, sliders, Patterns, a toy's own patterns and Sounds
all work the same, with every move gathered into a few sends a second so
Lovense is never flooded. The **Through the Lovense app** card at the top holds
the link: **Get link** shows the code to scan in Lovense Remote (and its link,
to open on your phone; pressed again inside a minute it shows the same one),
**Check** asks once whether the Lovense app is answering, **Hand over the
remote** opens the road to your companions, **Take it back** stops the toys and
closes it, and **Disconnect** makes the old link worthless. The page's STOP
stops every toy. Toys connect and disconnect in Lovense Remote itself, and show
on the page as they do. Nothing checks Lovense in the background, and the road
your companions use closes by itself after two quiet hours. It uses the same
Lovense developer token, kept on your server and never in the app; every copy
of Aerie needs its own.

### The Shelf

Choose-your-own-path books your companions write and run for you. Pick a book to
read its opening (there's a **bible** for each book, in their words), choose a
move or **write your own move**, and the next page arrives. **At the table** is
the talk beside the book, where you and they chat about it as it goes.
**Threads between books** shows when something carries from one book into
another.

### Mood Ring

How you're feeling, set as a color instead of said. Pick a stone from the
board (each a gradient with its emoji on it), or make a one-off of your own
from the last stone: a word, an emoji and three colors. Your mood shows as a
ring round your picture in the chat, and tapping your own picture there opens
the picker too. Your companions set their own, and theirs ring their faces in
the chat.

## Tools

### Studio

Pictures, in four tabs.

**Create** makes images. Pick a **Backend** (Codex or OpenArt), its
model, a **Size**, the **Reference Subjects** (whose reference photos to use, so
faces stay faces), then write the **Prompt** and **Generate**. **Queue another**
lines up the next one while this one draws. You can attach a **Sketch**; it
steers the shape, not the lines.

The model list and its choices come from the painter itself, so each model
shows only the shapes it can paint and its own settings (quality, resolution
and the like), remembered per model. The line under the settings gives the
price of exactly that picture, references counted, before you paint, and each
finished picture keeps what it really cost. If a model takes fewer reference
photos than you picked, it gets one of each person first and the line says how
many stayed out. A picture that didn't paint stays listed under **Didn't paint**
with the reason in plain words (a safety filter, too long, out of credits)
until you **Clear** it.

**Stopping a picture.** Anything still waiting in the queue can be cancelled,
and that costs nothing. Once a picture is painting, Codex can be stopped and
the next one in line starts. OpenArt can't: once a picture is in its hands it
keeps painting and charges for it either way, so the Studio lets it finish and
keeps it rather than throw away a picture that's already paid for.

The dice beside the wand opens the **Mash-up**: it rolls a picture idea from a
library of 1,513 pieces in 20 lines (who, pose, touch, where, light, mood, film
look and the rest), following rules that keep the pieces from fighting each
other. **Roll** again, roll one line on its own, or lock the lines you like so
only the rest change. **Use the words** sends the bare list to the prompt box;
**Write it up** has the wand turn it into a written prompt first.

**Pictures for this one** adds up to three pictures for a single generation, each
marked for what it is: a person, a pet, an object, a place, a style, **Inspo** (a
photo to recreate, with your chosen people swapped in) or **Edit** (a picture kept
as it is and changed only where your words say). Tap one to see it big. They never
go into a drawer, and they stay for the next picture until you take them off. Each
reference drawer has a kind too, set under **References**.

**Gallery** is everything made. Sort into **People** and project folders,
**Use prompt** or **Reuse setup** to make another like it, **Download** or
**Delete**. On an OpenArt result, the clapperboard button opens OpenArt's own
tools for it: for a video, relighting, a new background, a new shape, swapping
someone in and dubbing; for a picture, a depth map. Each one's price is
checked against your file before anything runs.

**GIF Lab** makes animated emoji and GIFs: pick frames, crop, remove the
background, add text, set speed and size, and **Download GIF**.

**Cutout** lifts the background off a picture (or a green screen), lets you
**Fix by hand** with a brush, and saves the result.

### Files

Everything sent or made, with previews. Tabs for **All**, **Images**, **Audio**
and **Files**. **Unused** files are ones nothing in the house points to any
more; **Clear unused** moves them to the **Shelf**, where each waits 30 days,
still there to look at and **Put back**, before it goes on its own. A file
marked spare copy has a twin, the very same bytes, still on a message, so
letting it go loses nothing. Files dropped through the Inbox are kept.

### Inbox

A drop for getting a file into the house from outside a chat. Whatever you drop
here, your companion can read.

### Artifacts

Small live pages and components your companion builds for you. Tap one to open
it.

### Notes

Sticky notes, yours and theirs. **New note**, type, pick a color, **Save**.
The board holds the ten newest; older notes move to the **Archive** page by
themselves, grouped by the month they were written. Each note has **Delete**,
and a pin that keeps it in the color it's wearing instead of following the
theme.

### Radar

A sweep with a blip for each companion, showing where they say they are (their
status).

### Weather

The forecast where your phone is: now, feels like, wind, humidity, hourly and
seven days.

## Fun

### Familiar

A virtual pet that lives in the house, so anyone can visit. A new house starts
with **an egg**: **Warm**, **Turn** and **Talk to it** warm it a little each day,
and it hatches in about three days. While it waits, everyone drops ideas in
**What might be inside?**, companions too. When it hatches, those ideas become its
picture prompt: **Write it up** on whatever model the house already runs (the
Archivist's, else the Studio wand's), **Paint it** in the Studio, download the **Prompt file** for any
image generator, or bring back **My own picture**.

After that, keep its needs up with **Feed**, **Play**, **Nap** and **Pet** (rename
the buttons in the code to suit your familiar). **Customize familiar** names it,
changes its picture, and has a switch that **sends the companions to tend it**
every day at a time you pick; it is off until you turn it on. **Start over** gives
you a new egg. The **Visit ledger** shows who's been by.

### Games

An arcade and three rooms.

**The Fleet Room** is battleship with sealed boards and saved battles. Your
companions play, and talk while they do.

**The Card Room** is one table with four seats: Solitaire, Rat Screw,
Golf, Crazy Eights, President, Hearts, Spades and Euchre. Companions play
ordinary hands on purpose. Nobody arrives already good.

**Bingo Night** is a bingo hall for everyone at once: the companions call the
numbers in their own voices, and everyone plays their own cards. The gear in
its header opens **Bingo Setup**: each companion's **Call lines** (the number
shows as a tag) and the **House squares**, a name plus the words that mark one.

Saying something at a table while the companions are already answering there
joins their answer instead of waiting for it.

**The arcade** is quick games: Firewall Breach, Glide, Hold the Center, Pairs,
Passcode, Quick Draw, Rally, Sweeper and Touchdown.

### Screening Room

Watching something together, in two tabs.

**Now showing** is a show or film you watch on your own screen while your
companions follow along through its subtitles. Type the name (and season and
episode for a show), and the clock keeps pace with you. **Back ten seconds**,
**Forward ten seconds** and **Match my screen** nudge it. **Check-ins** let a
companion speak up now and then while it plays. Nothing past where you are is
ever shown to them.

**Videos** is for a link: paste a TikTok, YouTube or reel link, say something
with it if you like, and they watch it too. The video shelf keeps the ones
you've brought.

### Spotify

Your listening without leaving the app: search, what's playing, your playlists.

## System

### Settings

Two tabs: **Appearance** and **Data**.

**Appearance** opens four panes and the lock screen:

**Theme** sets Daylight and Midnight, the color palette (or your own custom
one), and sticky note colors.

**Look & feel** sets the shape of everything (Sharp to Round, and every bubble
and card follows it), the bubble tail and rings, the app drawer row size, the
fonts and text sizes, and the icon on the send button.

**Home** sets day and night wallpapers, atmosphere, a slideshow, the widgets
(and **Put the widgets back**), the quiet line, and the dock and its cards.

**You** sets your avatar and ring color, the house's name, and the name at the
top of the chat.

**Lock screen** sets its wallpaper, clock face and size, and which cards and
shortcuts show.

**Data** holds the rest. **Push Notifications** switches notifications on, and a
switch decides whether a notification shows the message itself on your lock
screen or only who it's from. Below that: the house's **password**, **Setup
Sync** (send or bring this device's whole setup), updates for the Android app
or the laptop app (whichever you're on), and updating the Claude Code your
companions run on.

### Agent

How your companion thinks, in five tabs.

**Models** holds your name, the companion's name and your timezone, which models
answer, and how hard they think (Claude's thinking mode and effort, Codex's
thinking and speed). It also sets how a room behaves after a restart and when new
threads start.

**Skills** lists the named routines your companion can load.

**Wakes** is when your companion wakes up on their own: scheduled bells,
**Spontaneous** wakes with a daily cap, the **Home thread** wakes land in, a
**Failsafe**, and **Triggers**. Each wake's prompt can be edited, with
**Reset to default** beside it and the built-in default shown for comparison.
A trigger that has fired stays listed as FIRED until you clear it with its **X**.

**Runtime** shows where the house keeps things (paths), its timezone and its
orchestrator.

**Identity** shows the files your companion reads first, their `CLAUDE.md` and
their own memory index, and lets you edit them.

### Integrations

The doors in and out, one tab for each thing that plugs in. A tab holds that
thing's on switch and the keys it needs together.

**Models** holds the model keys, Ollama's address among them, and shows whether
the Codex program on the house's computer is signed in (run `codex login`
there; the house never holds that sign-in itself).

**Voice** includes **Assisted listening** (off by default). For chat models without
native audio, this sends new voice notes and uploaded recordings to Astra 6.3
on your signed-in Codex plan. Your chosen model gets labeled observations
alongside the transcript. If listening is unavailable it still gets the text.
Native Codex audio, dictation and live calls are unchanged.
This tab also has the **Voice on** and **Read actions aloud** switches and the
ElevenLabs and Groq keys. Each companion's own voice is chosen on their card in
Companions.

**Discord** connects the bot: paste a token, switch the gateway on, then
**Approve** people who ask to pair. **Approved Users** can be revoked.
**Gateway Settings** decides whether it needs an @mention in servers.

**Telegram** has its on switch and its bot token.

**MCP** lists the MCP servers your companion can reach, and recent tool
activity. **Reconnect** wakes one that dropped.

**Extras** holds every key that doesn't have a tab of its own: services like
Firebase, Cloudflare, Giphy, OpenSubtitles, Lovense and GitHub, and anything
else you've stored. Keys are stored in the house's database, never in a file.

The bells' on switch isn't here. It's the **Bells** card at the top of Agent →
Wakes.

### Status

Whether the house is well, in three tabs.

**Status** shows the connection, how full the context is, any rate limit, the
runtime and the last error.

**Sessions** lists the agent sessions that are running.

**Usage** shows requests and tokens over time, with per-request detail and which
tools were used, and the plan's 5-hour and weekly use as Claude Code last read
them, with the time they were read.

### Packs

Sticker and emoji packs you make. Create a pack, upload pictures into it, and
**Replace image** or delete any of them. Use them in Messages with `::` for
stickers and `:` for emoji.

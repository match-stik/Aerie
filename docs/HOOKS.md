# Context Injection & Hooks

## What your companion is handed each turn

The companion's room is a long-running Claude Code session (or a Codex one), so
it already holds the conversation. Each turn, ahead of your message, the house
adds a few short blocks (`services/heartbeat/turn-extras.ts`, the same for both
lanes):

1. **The message line itself**, with the time on your clock, where it came from
   (the app, a Discord channel) and who sent it
2. **Who is in the room**, when a thread holds only some of the companions
3. **Recall**: a memory or a passage from an old conversation that matches what
   you said, when one does
4. **The Archivist's noticings** that have not been filed yet
5. **The sticker shelf**, so the companion can answer in stickers
6. **Your reactions** since its last reply, and **your status** if you set one

A turn from a guest (somebody on Discord who is not you) gets none of 3 to 6,
since every one of them is about you.

## Adding Your Own Context

Your companion's personality and instructions live in `CLAUDE.md`, which the
house writes into the lane's folder from `companions/` and the memory blocks.
For long-term memory, the memory blocks and Claude Code's own `memory.md`
carry it across sessions.

(The `integrations.life_api_url` setting the wizard writes, a URL fetched and
injected on every message, belonged to the retired SDK lane described below.
Nothing reads it now. To bring outside data in, give the companion an MCP
server for it.)

### Memory your companion can write

The memory blocks are written by your companion as well as read, and they ride into every session. If you want a memory of a different shape, a notebook, a database, something of your own, give your companion an MCP server for it in `.mcp.json`. A server is a small program the session starts and talks to, and its tools appear in your companion's hands:

```json
{
  "mcpServers": {
    "notebook": {
      "command": "node",
      "args": ["./notebook-server.mjs"]
    }
  }
}
```

None of this is required. The house works without any MCP server at all.

## The Hooks the Companion Runs Under

The companion's room is a Claude Code session, and Aerie writes that session's `.claude/settings.json` (`services/heartbeat/provision.ts`). These are the hooks in it (the scripts live in the lane's folder, `data/heartbeat/<lane>/hooks/`):

- **Stop** (`hooks/heartbeat.cjs`): keeps the session alive between messages and hands it the next one.
- **PreToolUse, the guest gate** (`hooks/gate.cjs`): on a turn from somebody who is not you (a Discord guest), refuses commands, file changes and outside tools; the guest's turn can read what it was handed and answers through `hooks/reply.cjs`. On your own turns and the house's scheduled ones it lets everything through.
- **PreToolUse and PostToolUse, activity** (`hooks/activity.cjs`): writes one line per tool call to `io/activity.jsonl`, which the app shows as live tool chips. It never blocks anything.
- **PreCompact, PostCompact and SessionStart**: mark a compaction as work in progress so the house does not take it for a hang, and tell the room afterwards that it was squashed.

### What these hooks do NOT do

There is no destructive-command filter, no folder fence on writes, and no audit log of tool calls on the lanes you can pick. An older version of Aerie ran the companion through the Agent SDK with those checks (`services/hooks.ts`, `createHooks()`); that lane was retired in July 2026 and nothing calls it now. The `hooks.safe_write_prefixes` setting the setup wizard writes into `aerie.yaml` is read only by that retired code.

On your own turns the companion runs with Claude Code's permission prompts switched off: it can run any command and change any file the account running Aerie can. The API lane's `shell_exec` tool is the same, unsandboxed. The machine and the account are the boundary, which is why Aerie should run under an ordinary account of its own and never as root. See "What your companion can do" in [SECURITY.md](../SECURITY.md).

## Ideas for bringing more in

None of these come with the house. They're shapes other houses have used, to show what a little glue can do.

**A household board.** Meals, water, the day's appointments and the shopping list, kept somewhere small (a Cloudflare Worker is plenty) with an MCP server in front of it. Your companion asks it for the day and gets back two lines it can plan around, like "meals 1 of 3, dentist at 2".

**A notes vault.** Your companion can already read and write any folder its account can reach, so an Obsidian vault needs nothing but a line in `CLAUDE.md` saying where it lives. One house keeps session notes, ongoing threads and a writing workspace there, and the companion tends it during its scheduled bells.

**Knowing whether you're around.** This one is already built in: every scheduled bell tells your companion what the house actually measured about you, whether the app is open and active, open but idle, or closed, and when you last did anything. So a bell can tell an empty room from a busy one without guessing from the clock.

## Building Custom Hooks

The lane's hooks are Claude Code hooks, written into
`data/heartbeat/<lane>/.claude/settings.json` by `provisionSessionDir()` in
`services/heartbeat/provision.ts`. That file is rewritten every time the lane
starts, so a hook added to it by hand does not last: add it in
`provision.ts`, beside the ones listed above, or as a user-level hook in
`~/.claude/settings.json`, which every Claude Code session on the account
runs. Claude Code's own documentation lists the events (`PreToolUse`,
`PostToolUse`, `Stop`, `PreCompact`, `SessionStart` and the rest) and what a
hook may return; exit code 2 from a `PreToolUse` hook refuses the tool call.

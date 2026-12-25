# Co-GM: Claude at your Mage table (MCP server)

This lets an AI assistant that speaks the Model Context Protocol (Claude Desktop, Claude Code and others) help you run a
Mage: The Ascension game in Foundry VTT. Phase one is a **co-GM**: you stay the Storyteller; the AI can see the table and
talk, but it can't move tokens or change the world.

## What it can do

| Look | Talk |
| --- | --- |
| `table_status`: who is online, the scene, combat, each player character's health, Willpower, Arete, Quintessence and Paradox | `narrate`: narration in chat, for everyone or only you, optionally read aloud in the narrator's voice |
| `describe_scene`: grid, lighting, zones, every token (cell, zone, hidden, hostile or friendly, health), map notes | `npc_say`: an NPC speaks, in chat and in its own voice (never a player's character) |
| `view_map`: a picture of your current view of the map | `request_roll`: a card with a **Roll** button; the player clicks it and the roll opens filled in |
| `get_character`: a sheet in brief | `whisper_storyteller`: advice, rulings and twists for your eyes only |
| `read_chat`, `wait_for_activity`: follow what happens (chat, rolls, turns, moves) | |
| `combat_status`, `search_journals`, `read_journal` | |
| `lookup_rule`: the Mage Reference tables, plus your own rulebooks if the PDF library is set up | `give_ruling`: a rules ruling with its source, or labelled **Judgement call** when it has none |

The system does every bit of dice maths, and works out difficulties itself: the AI names the circumstances (modifiers) and gives the number it expects; when the two differ, you see both and the system's number is used. Rulings cite a Mage Reference section or a book and page; calls the book leaves to you (coincidental or vulgar, witnesses, what's plausible) come as the AI's view, with a question.

## How it connects

The AI client starts `server.mjs` on your computer. Your Foundry browser (logged in as the Storyteller) connects
to it at `ws://127.0.0.1:30099`. Each tool call goes to Foundry, the system does it, and the answer comes back. Only
pages from your Foundry address may connect, and only a GM's browser offers the bridge.

## Setup

Follow **Co-GM: Claude at your table** in the [system README](../README.md#co-gm-claude-at-your-table). In short:

- **Windows and macOS:** install `mta20-cogm.mcpb` in Claude Desktop (Settings → Extensions → Advanced settings → Install Extension…, then Install, and enter your Foundry address). Nothing else to install: Claude Desktop runs it.
- **Linux, or with Claude Code anywhere:** Node.js 18+, then `claude mcp add mta20-cogm -e MTA20_FOUNDRY_URL=<your Foundry address> -- node <path to>/dist/server.mjs`.
- **In Foundry**, as the Storyteller: System Settings → **Set up the co-GM** → tick **Co-GM bridge**.

### Building (developers)

```
npm install
npm run pack
```

This bundles `server.mjs` and its packages into one file, `dist/server.mjs`, and packs the Claude Desktop extension `mta20-cogm.mcpb` from `extension/` (manifest and icon). Commit both outputs; users never run npm. `npm start` runs the unbundled server.

### Settings

| Variable | Default | What it is |
| --- | --- | --- |
| `MTA20_FOUNDRY_URL` | `http://localhost:30000` | The address you open Foundry at. Only pages from there may connect. Several, separated by commas. For a hosted Foundry, use its address (for example `https://foundry.example.com`). |
| `MTA20_MCP_PORT` | `30099` | The local port. Change "Co-GM bridge port" in Foundry to match. |

## Good to know

- Everything the co-GM posts shows in chat as the Narrator, the NPC, the Storyteller (roll requests) or Co-GM (whispers to you).
- The browser console logs each call (`mta20 | co-GM: <tool>`).
- Turn the bridge off in System Settings at any time; the AI then sees nothing.
- AI usage is billed by your AI client, not by the system's own AI settings. Reading aloud and NPC voices use the
  system's voice provider, as usual.

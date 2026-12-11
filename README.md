# Roblox 0.3.368.0 (2007) browser port

**[Play it in your browser](https://raul488.github.io/roblox2007web/)**

The March 2007 Roblox client, rebuilt for the browser. Numbers and behavior
come from the decompiled `Roblox.exe` and the files it shipped with, not from
later Roblox versions.

Built with claude and opencode. The original client is MaximumADHD's
[Roblox_0.3.368.0](https://github.com/MaximumADHD/Roblox_0.3.368.0).

## Running it

Open `web/index.html` in a modern browser. No server or install needed, and it
works offline. Everything it needs is in `web/`.

Pick a place on the start page, or drag a `.rbxl`/`.rbxm` XML file onto the
window. You can change your body colors, T-shirt and face there too.

## Controls

- **WASD** move, **Space** jump, **right-drag** camera, **wheel** zoom
- **1-0** hotbar
- **/** then **Enter** to chat. The speech-bubble button opens Safe Chat.

## What is ported

- Scripts run on real Lua 5.1 (compiled to WebAssembly) with the 2007 API only.
- The character, physics, lighting and HUD follow the exe's code and constants.
- `AGENTS.md` lists what is exact and what is still a guess.

## Multiplayer

One player hosts a room in their browser and others join through a private
relay (not included here). Players never connect directly, so IP addresses stay
hidden. The host runs the game, so a modified host can cheat in its own room.
The host's tab must stay open and visible.

The relay sees room names, display names, chat, avatars and game state.

## Chat and names

Chat is ASCII-only, limited to 100 characters, and filtered for profanity and
slurs. Sending a slur mutes you for one minute. Safe Chat mode allows only the
preset phrases. Names are limited to 20 characters, and a filtered name becomes
`Player1`.

## Safety

The bundled places are archived 2007 content. Imported place files run their
scripts, so only load files you trust. The page blocks outside URLs and place
scripts have no network access.

## Tests

```
for t in test/*.js; do node $t; done
```

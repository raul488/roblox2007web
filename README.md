# Roblox 0.3.368.0 (March 2007) in the browser

**[Play it in your browser](https://raul488.github.io/roblox2007web/)**

The March 2007 Roblox client, rebuilt in Rust from its decompiled code and compiled to WebAssembly. Physics, humanoids,
scripts, tools, rendering, chat and the editor follow the original program and measurements of it running, not later
versions of Roblox.

This replaces the older port that used to be in this repository. That one is still in the commit history.

## Playing

Pick a place on the first screen, or drop your own `.rbxl` file on the page, then choose **Play Alone** or **Host a Game**.
The first visit downloads about 10 MB. It needs a browser with WebGL 2; it was tested in Chromium and Google Chrome.

- **WASD** or arrow keys to walk, **Space** to jump
- **Right-drag** or push the mouse against the border to look around, **wheel** to zoom
- **1-0** for tools, **/** to chat
- **F8** caps the frame rate
- **Esc** frees the mouse

**My ROBLOX** changes your body colors. **Edit** opens the 2007 editor. What you save there is kept in your browser and
downloaded as well.

## Playing together

Host a game and send your friends the code that is copied for you; they paste it under **Join a Friend**. Up to 10 people
fit in a game. It runs on the host's computer, so the host's tab has to stay open.

Everything goes through the public relays of [iroh](https://www.iroh.computer/), which are slow: joining a big place can take
half a minute or longer, and answers come late for the first seconds. With several guests it may be too slow to play.

Only let people run scripts in your game if you trust them, and only open place files you trust.

## What comes from Roblox

Catalog pictures, T-shirts, Toolbox models and what places load by ID come from Roblox through a small Cloudflare Worker.
You never need to log in or enter a cookie here, and this page never asks for one. If those things stop loading, the Worker
has lost its access or is busy; everything else keeps working.

The Toolbox's Inventory tab stays empty, as the page doesn't know who you are on Roblox.

## Files

This repository holds the finished build, not the source. To run it yourself, serve the folder with any web server,
such as `python3 -m http.server`, and open the address it gives.

## Credits

Built with Claude. The original client comes from MaximumADHD's
[Roblox_0.3.368.0](https://github.com/MaximumADHD/Roblox_0.3.368.0).

A fan project, not affiliated with Roblox Corporation. Roblox's pictures, sounds and places belong to their owners.

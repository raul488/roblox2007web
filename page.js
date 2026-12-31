// What the page does around the program: files, the clock, and what browsers do with keys, the wheel and drops.
const say = text => { const s = document.getElementById("say"); s.textContent = text; s.hidden = !text; };
const canvas = document.getElementById("canvas");
const HOME = "/home/web_user";

var Module = {
    canvas,
    // index.html?extra/Places/Crossroads.rbxl&--edit&--fps&60
    arguments: location.search.slice(1).split("&").filter(Boolean).map(decodeURIComponent),
    print: t => console.log(t),
    // Files used as they are call themselves by the Linux port's name.
    printErr: t => console.warn(t.replace(/^roblox-linux:/, "roblox-web:")),
    setStatus: t => t && say(t.replace(/^Downloading data\.\.\. \((\d+)\/(\d+)\)$/, (_, a, b) => `Loading Roblox... ${Math.round(a / b * 100)}%`)),
    onAbort: why => { stopped = true; say("Roblox has crashed. Reload the page to start it again. " + why); },
    preRun: [() => {
        // The player's folder is kept in the browser's database, and written there whenever it changes.
        Module.addRunDependency("home");
        FS.mount(IDBFS, { autoPersist: true }, HOME);
        FS.syncfs(true, e => {
            if (e) console.warn("what was saved in this browser cannot be read", e);
            Module.removeRunDependency("home");
        });
        const memory = navigator.deviceMemory ? `${navigator.deviceMemory * 1048576} kB` : "";
        FS.writeFile("/proc/meminfo", `MemTotal: ${memory}\n`);
    }],
    webStart: () => { say(""); step(); requestAnimationFrame(refreshed); },
    webExit: () => {
        stopped = true;
        say("Roblox has closed. Reload the page to start it again.");
        canvas.hidden = true;
        if (document.fullscreenElement) document.exitFullscreen();
        close();
    },
};
let stopped = false;

// Every refresh of the screen gets a frame, and more are made in what time is left before the next one, as the Linux port
// makes as many as it can. Without leaving the browser its time, most of them would never be shown.
// Timers of a page are slow and stand still in a hidden tab, where a host has to go on for the others: a worker's do not.
const again = new MessageChannel();
const timer = new Worker(URL.createObjectURL(new Blob(["onmessage = m => setTimeout(postMessage, m.data[0], m.data[1])"])));
let refresh = 0, gap = 1000 / 60, cost = 1, due = 0, turn = 0, gl;
// Frames the graphics card has not finished. More than two would only make everything late.
const drawing = [];
const behind = () => {
    while (drawing.length && gl.getSyncParameter(drawing[0], gl.SYNC_STATUS) === gl.SIGNALED) gl.deleteSync(drawing.shift());
    return drawing.length;
};
const later = ms => timer.postMessage([ms, ++turn]);
const step = () => {
    if (stopped) return;
    if (behind() > 1) return later(4);
    const from = performance.now(), ms = Module._web_tick(), now = performance.now();
    if (stopped || ms < 0) return;
    cost += (now - from - cost) / 8;
    due = now + ms;
    gl ??= canvas.getContext("webgl2");
    const free = !behind();
    drawing.push(gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0));
    if (ms > 3) later(ms - 2);
    else if (document.hidden || free && now + 1.5 * cost < refresh + gap) again.port2.postMessage(++turn);
    // If the screen does not ask, as in a window that is covered.
    else later(100);
};
again.port1.onmessage = timer.onmessage = m => m.data === turn && step();
const refreshed = now => {
    if (stopped) return;
    requestAnimationFrame(refreshed);
    if (now - refresh < 50) gap += (now - refresh - gap) / 8;
    refresh = now;
    if (performance.now() >= due - 1) step();
};

addEventListener("beforeunload", e => { if (!stopped && Module._web_busy?.()) e.preventDefault(); });
addEventListener("contextmenu", e => e.preventDefault());
// Alt with a letter opens the editor's menus, not the browser's.
addEventListener("keydown", e => { if (e.altKey && !e.ctrlKey && e.key !== "F4") e.preventDefault(); }, true);

// A text can only be had from a paste event, so Ctrl+V waits for that and then goes to the game.
const key = (type, code, keyCode) => {
    const e = new KeyboardEvent(type, { code, key: code === "KeyV" ? "v" : "Control", ctrlKey: type === "keydown" || code === "KeyV", bubbles: true, cancelable: true });
    Object.defineProperty(e, "keyCode", { value: keyCode });
    e.ours = true;
    canvas.dispatchEvent(e);
};
const hold = e => {
    if (e.ours || e.code !== "KeyV" && e.key !== "v" || !(e.ctrlKey || e.metaKey) || e.altKey) return;
    e.stopImmediatePropagation();
};
addEventListener("keydown", hold, true);
addEventListener("paste", e => {
    e.preventDefault();
    Module.webPaste(e.clipboardData.getData("text/plain"), false);
});
Module.webPaste = (text, alone) => {
    Module.webClip(text);
    if (alone) key("keydown", "ControlLeft", 17);
    key("keydown", "KeyV", 86);
    key("keyup", "KeyV", 86);
    if (alone) key("keyup", "ControlLeft", 17);
};

// One notch is one step. SDL takes 100 pixels for one, but browsers send anything from 53 to 120.
canvas.addEventListener("wheel", e => {
    if (e.ours) return;
    e.preventDefault();
    const n = -(e.wheelDeltaY ?? 0) / 120;
    if (!n || n % 1) return;
    e.stopImmediatePropagation();
    const o = new WheelEvent("wheel", { deltaY: n * 100, clientX: e.clientX, clientY: e.clientY, bubbles: true, cancelable: true });
    o.ours = true;
    canvas.dispatchEvent(o);
}, { capture: true, passive: false });

// Places are kept in the player's folder, so that they are still there next time; models are only read.
let drops = 0;
addEventListener("dragover", e => e.preventDefault());
addEventListener("drop", async e => {
    e.preventDefault();
    if (!Module._web_tick) return;
    for (const f of [...e.dataTransfer.files]) {
        const data = new Uint8Array(await f.arrayBuffer());
        const place = /\.rbxl$/i.test(f.name), dir = place ? HOME + "/Dropped" : "/tmp/" + ++drops;
        FS.mkdirTree(dir);
        const same = p => { const b = FS.readFile(p); return b.length === data.length && b.every((x, i) => x === data[i]); };
        let path = `${dir}/${f.name}`;
        for (let n = 2; FS.analyzePath(path).exists && !same(path); n++) path = `${dir}/${f.name.replace(/(\.[^.]*)?$/, ` (${n})$1`)}`;
        if (!FS.analyzePath(path).exists) FS.writeFile(path, data);
        Module.webDrop(path);
    }
});

// While the game has the mouse there is no system cursor, so its shapes are drawn: arrow, up-down, left-right, text.
const shapes = ["", "M0 0V16L4 12.5L6.5 18.5L9 17.5L6.5 11.5H11.5Z", "M0-10L4-5H1V5H4L0 10L-4 5H-1V-5H-4Z", "M-10 0L-5-4V-1H5V-4L10 0L5 4V1H-5V4Z", "M-3-8H3V-7H.5V7H3V8H-3V7H-.5V-7H-3Z"];
const cursor = document.getElementById("cursor");
let shown = 0;
Module.webCursor = (shape, x, y) => {
    if (shape !== shown) {
        shown = shape;
        cursor.style.display = shape ? "block" : "none";
        cursor.innerHTML = `<path d="${shapes[shape]}"/>`;
    }
    if (shape) cursor.style.transform = `translate(${x - 16}px, ${y - 16}px)`;
};

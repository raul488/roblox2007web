// The worker that plays with others: hosts or joins through iroh, away from the game so that neither waits for the other.
import init, { host, join } from "./net_wasm.js";
let node, early = [];
const say = (kind, line, data) => postMessage([kind, line, data], [data.buffer]);
const act = ([what, line, data]) => what === "close" ? node.close().finally(close) : node[what](line, data);
onmessage = async ({ data: m }) => {
    if (m[0] !== "open") return node ? act(m) : early.push(m);
    try {
        await init();
        node = m[1] ? await join(m[1], m[2], say) : await host(say);
        early.forEach(act);
    } catch (e) {
        say(4, 0, new TextEncoder().encode(typeof e === "string" ? e : "Cannot use the network: " + e));
        // Nothing will come of this one.
        onmessage = ({ data: m }) => m[0] === "close" && close();
        if (early.some(m => m[0] === "close")) close();
    }
};

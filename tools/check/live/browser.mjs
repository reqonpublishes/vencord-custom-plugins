// A hidden browser with no way out: the only server it can find is the one on this PC.
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const WHERE = [
    process.env.BROWSER,
    "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Microsoft/Edge/Application/msedge.exe",
    "C:/Program Files/Google/Chrome/Application/chrome.exe",
    "/usr/bin/google-chrome",
    "/usr/bin/chromium"
];

const wait = ms => new Promise(done => setTimeout(done, ms));

export async function openBrowser() {
    const exe = WHERE.find(path => path && existsSync(path));
    if (!exe) throw new Error("No browser found");

    const home = mkdtempSync(join(tmpdir(), "vc-live-"));
    const child = spawn(exe, [
        "--headless=new", "--remote-debugging-port=0", `--user-data-dir=${home}`,
        "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--disable-sync",
        "--disable-background-networking", "--disable-component-update", "--mute-audio",
        "--disable-features=Translate,msEdgeSidebarV2", "--window-size=1400,900",
        "--disable-gpu", "--force-prefers-reduced-motion",
        // no other server can be found, whatever it tries
        "--host-resolver-rules=MAP * ~NOTFOUND , EXCLUDE 127.0.0.1",
        "--no-sandbox", "about:blank"
    ], { stdio: "ignore", windowsHide: true });
    // gone with the script, however that ends
    const kill = () => child.kill();
    process.once("exit", kill);

    let port, path;
    for (let i = 0; i < 100 && !port; i++) {
        await wait(100);
        try {
            [port, path] = readFileSync(join(home, "DevToolsActivePort"), "utf8").trim().split("\n");
        } catch { /* not yet */ }
    }
    if (!port) throw new Error("The browser did not start");

    const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`);
    await new Promise((done, failed) => { socket.onopen = done; socket.onerror = failed; });

    let last = 0;
    const waiting = new Map();
    const listeners = new Map();

    socket.onmessage = ({ data }) => {
        const { id, result, error, method, params, sessionId } = JSON.parse(data);
        if (id) {
            const { done, failed, method: asked } = waiting.get(id) ?? {};
            waiting.delete(id);
            return error ? failed?.(new Error(`${asked}: ${error.message}`)) : done?.(result);
        }
        for (const run of listeners.get(`${sessionId ?? ""}:${method}`) ?? []) run(params);
    };

    // a browser that is gone answers nothing any more, and nobody is to wait for it
    let gone = false;
    const left = () => {
        gone = true;
        for (const { failed, method } of waiting.values()) failed(new Error(method + ": the browser is gone"));
        waiting.clear();
    };
    socket.onclose = left;
    child.once("exit", left);

    const send = (method, params = {}, sessionId) => new Promise((done, failed) => {
        if (gone) return failed(new Error(method + ": the browser is gone"));
        const id = ++last;
        waiting.set(id, { done, failed, method });
        socket.send(JSON.stringify({ id, method, params, sessionId }));
    });

    async function newPage() {
        // a session of its own: nothing saved in one page is there in another
        const { browserContextId } = await send("Target.createBrowserContext");
        const { targetId } = await send("Target.createTarget", { url: "about:blank", browserContextId });
        const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
        return {
            send: (method, params) => send(method, params, sessionId),
            on(method, run) {
                const key = `${sessionId}:${method}`;
                listeners.set(key, [...listeners.get(key) ?? [], run]);
            },
            close: () => send("Target.disposeBrowserContext", { browserContextId })
        };
    }

    return {
        newPage,
        async close() {
            await send("Browser.close").catch(() => { });
            await Promise.race([new Promise(done => child.once("exit", done)), wait(5000)]);
            child.kill();
            process.off("exit", kill);
            for (let i = 0; i < 20; i++) {
                try { rmSync(home, { recursive: true, force: true }); break; } catch { await wait(250); }
            }
        }
    };
}

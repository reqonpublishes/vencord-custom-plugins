// The real Discord client, with a made-up account and a made-up server behind it.
//
// The app is Discord's own, run in a hidden browser with these plugins in it. Its files are public
// and downloaded once; everything else it asks for is answered on this PC (see server.mjs). Nothing
// reaches Discord, and no real account is used.

import { writeFileSync } from "node:fs";

import { serve } from "./server.mjs";

const wait = ms => new Promise(done => setTimeout(done, ms));

/**
 * Open the app, signed in to the account.
 *
 * `plugins` switches plugins on or off or gives their settings, `api` answers a request itself
 * (undefined leaves it to the usual answers), `gap` is the wait between the two parts Discord sends on
 * connecting, and `store` is put in the page's own storage first.
 */
export async function openDiscord(browser, { account, path = "/channels/@me", settings = {}, api, gap = 300, store, plugins = {} }) {
    const token = Buffer.from(account.ready.user.id).toString("base64").replace(/=+$/, "") + ".made-up.made-up-made-up-made-up-made-up";
    const all = { plugins: {}, notifications: { useNative: "never" }, autoUpdate: false, ...settings };
    for (const [name, on] of Object.entries(plugins)) all.plugins[name] = typeof on === "object" ? { enabled: true, ...on } : { enabled: on };

    const server = await serve({ account, api, live: { token, ready: account.ready, supplemental: account.supplemental, gap, settings: all, store } });
    const page = await browser.newPage();

    const log = [];
    page.on("Runtime.consoleAPICalled", ({ type, args }) => log.push({ type, text: args.map(a => a.value ?? a.description ?? a.preview?.description ?? "").join(" ") }));
    page.on("Runtime.exceptionThrown", ({ exceptionDetails: e }) => log.push({ type: "thrown", text: e.exception?.description ?? e.text }));

    await page.send("Page.enable");
    await page.send("Runtime.enable");
    await page.send("Emulation.setDeviceMetricsOverride", { width: 1400, height: 900, deviceScaleFactor: 1, mobile: false });
    await page.send("Emulation.setFocusEmulationEnabled", { enabled: true });

    const evaluate = async (code, { byValue = true } = {}) => {
        const { result, exceptionDetails } = await page.send("Runtime.evaluate", { expression: code, awaitPromise: true, returnByValue: byValue, userGesture: true });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
    };

    /** Run a function in the page. What it is given has to be plain data */
    const run = (fn, ...given) => evaluate(`(${fn})(...${JSON.stringify(given)})`);

    /** Wait until a function in the page gives something. An element counts, but cannot leave the page */
    async function until(fn, ms = 20_000, what = String(fn)) {
        for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
            try { const got = await evaluate(`(got => got instanceof Node || got)((${fn})())`); if (got) return got; } catch { /* not yet */ }
        }
        throw new Error("Never happened: " + what);
    }

    const goto = (where = path) => page.send("Page.navigate", { url: server.origin + where });

    async function shot(file) {
        const { data } = await page.send("Page.captureScreenshot", { format: "png" });
        writeFileSync(file, Buffer.from(data, "base64"));
    }

    /** Where something is on screen, by a selector and, if given, the text in it. One that says exactly that comes first */
    const find = (selector, text) => run((s, t) => {
        const all = [...document.querySelectorAll(s)].filter(one => one.getBoundingClientRect().width && (!t || one.textContent.includes(t) || one.getAttribute("aria-label")?.includes(t)));
        const one = all.find(some => t && (some.textContent.trim() === t || some.getAttribute("aria-label") === t)) ?? all[0];
        if (!one) return null;
        one.scrollIntoView({ block: "nearest" });
        const box = one.getBoundingClientRect();
        return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    }, selector, text);

    /** The same, given a few seconds to come up */
    async function wanted(selector, text, ms = 10_000) {
        for (const end = Date.now() + ms; Date.now() < end; await wait(50)) {
            const at = await find(selector, text);
            if (at) return at;
        }
        throw new Error(`Not on screen: ${selector} ${text ?? ""}`);
    }

    const mouse = (type, at, more) => page.send("Input.dispatchMouseEvent", { type, ...at, ...more });

    /** The same, once it has come to rest: lists open and windows slide in */
    async function still(selector, text) {
        for (let before = await wanted(selector, text), tries = 0; ; tries++) {
            await wait(40);
            const now = await wanted(selector, text);
            if (tries > 40 || now.x === before.x && now.y === before.y) return now;
            before = now;
        }
    }

    async function press(selector, text, button) {
        const at = await still(selector, text);
        await mouse("mouseMoved", at);
        await mouse("mousePressed", at, { button, clickCount: 1 });
        await mouse("mouseReleased", at, { button, clickCount: 1 });
    }
    const click = (selector, text) => press(selector, text, "left");
    const rightClick = (selector, text) => press(selector, text, "right");
    async function hover(selector, text) {
        const at = await still(selector, text);
        // from a little beside it, so it is a movement wherever the mouse was
        await mouse("mouseMoved", { x: at.x - 3, y: at.y });
        await mouse("mouseMoved", at);
    }

    /** Turn the mouse wheel over something, up with a number below zero */
    async function wheel(selector, by) {
        const at = await wanted(selector);
        const box = await run(s => { const { x, y, width, height } = document.querySelector(s).getBoundingClientRect(); return { x: x + width / 2, top: Math.max(0, y), bottom: Math.min(innerHeight, y + height) }; }, selector);
        await mouse("mouseWheel", box ? { x: box.x, y: (box.top + box.bottom) / 2 } : at, { deltaX: 0, deltaY: by });
    }

    const type = text => page.send("Input.insertText", { text });
    async function key(name, { ctrl, shift, alt } = {}, code = name.length === 1 ? "Key" + name.toUpperCase() : name) {
        const vk = { Enter: 13, Escape: 27, ArrowDown: 40, ArrowUp: 38, Backspace: 8 }[name] ?? name.toUpperCase().charCodeAt(0);
        const modifiers = (alt ? 1 : 0) + (ctrl ? 2 : 0) + (shift ? 8 : 0);
        for (const t of ["rawKeyDown", "keyUp"]) await page.send("Input.dispatchKeyEvent", { type: t, key: name, code, windowsVirtualKeyCode: vk, modifiers });
    }

    const entries = () => run(() => [...document.querySelectorAll('[role^="menuitem"]')].map(one => one.textContent.trim()));

    /** What the open menu says */
    async function menu() {
        await wanted('[role^="menuitem"]');
        return entries();
    }

    /** Rest the mouse on an entry of the open menu until what is in it comes up */
    async function openEntry(entry, inside) {
        for (let tries = 0; tries < 8; tries++) {
            await hover('[role^="menuitem"]', entry);
            for (const end = Date.now() + 700; Date.now() < end; await wait(40)) if ((await entries()).includes(inside)) return;
        }
        throw new Error(`No ${inside} in ${entry}: ${await entries()}`);
    }

    /**
     * Right-click something until its menu is there, or click a button that has one. One that is still
     * closing takes the first click, and the first of its kind is only downloaded then, so each try
     * waits longer than the last.
     */
    async function openMenu(selector, text, how = rightClick) {
        for (const patience of [1000, 3000, 6000, 15_000]) {
            await how(selector, text);
            for (const end = Date.now() + patience; Date.now() < end; await wait(40)) if ((await entries()).length) return;
        }
        throw new Error(`No menu on ${selector} ${text ?? ""}`);
    }

    /** Right-click something and choose an entry from its menu, one level at a time */
    async function choose(selector, text, ...path) {
        await openMenu(selector, text);
        for (const [i, entry] of path.entries()) {
            if (i < path.length - 1) await openEntry(entry, path[i + 1]);
            else await click('[role^="menuitem"]', entry);
        }
        for (const end = Date.now() + 2000; Date.now() < end && (await entries()).length;) await wait(40);
    }

    async function close() {
        await page.close().catch(() => { });
        server.close();
    }

    return { choose, openMenu, openEntry, find, wanted, click, rightClick, hover, wheel, type, key, menu, page, log, asked: server.asked, evaluate, run, until, goto, shot, wait, close };
}

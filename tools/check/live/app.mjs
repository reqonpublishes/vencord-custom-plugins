// What the live tests are written with: an app of its own for each test, and words for what is on
// its screen.
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { isDeepStrictEqual } from "node:util";

import { openBrowser } from "./browser.mjs";
import { openDiscord } from "./discord.mjs";
import { serverOf, world } from "./world.mjs";

/** Where things are. All of it Discord's own ids and labels, which stay the same from build to build */
export const DM = '[data-list-item-id^="private-channels"]';
export const PERSON = '[data-list-item-id^="people___"]';
export const SERVER = n => `[data-list-item-id="guildsnav___${serverOf(n)}"]`;
export const CHANNEL = id => `[data-list-item-id="channels___${id}"]`;
export const TAB = '[role="tab"]';
export const ENTRY = '[role^="menuitem"]';
export const WINDOW = ':is([role="dialog"],[role="alertdialog"])';
export const MESSAGE = '[id^="message-content-"]';
export const YOU = '[class*="accountPopoutButtonWrapper"]';

const wait = ms => new Promise(done => setTimeout(done, ms));

/** Wait until it is so. When it never is, says what it was instead */
export async function becomes(read, expected, what) {
    let got;
    for (const end = Date.now() + 10_000; Date.now() < end; await wait(40)) {
        got = await read();
        if (isDeepStrictEqual(got, expected)) return;
    }
    assert.deepEqual(got, expected, ...what ? [what] : []);
}

/** Make sure it is so and still is a moment later, for what must not happen */
export async function stays(read, expected, what, ms = 700) {
    await becomes(read, expected, what);
    for (const end = Date.now() + ms; Date.now() < end; await wait(60)) assert.deepEqual(await read(), expected, ...what ? [what] : []);
}

/** Requests the app makes by itself, which say nothing about what a plugin did */
const BY_ITSELF = /\/(science|metrics|track|sessions|content-inventory|quests|promotions|billing|ack|typing|settings-proto|attachments\/refresh-urls|migrate-command-scope|messages\/search\/tabs)\b/;

/** Other plugins of Vencord to have on in every test: LIVE_PLUGINS=MessageLogger,Translate */
const others = Object.fromEntries((process.env.LIVE_PLUGINS ?? "").split(",").filter(Boolean).map(name => [name, true]));

async function openApp(browser, { account = world(), plugins = {}, path, ...more } = {}) {
    // the fakes are off until they are asked for, which is what most of these are about
    const d = await openDiscord(browser, { account, path, plugins: { ...others, PluginHub: { off: [] }, ...plugins }, ...more });

    async function load(where) {
        await d.goto(where);
        await d.until(() => document.querySelectorAll('[data-list-item-id^="private-channels"], [data-list-item-id^="channels___"]').length > 1, 40_000, "Discord on screen");
        await d.until(() => !/^\/channels\/[^/]+\/\d+/.test(location.pathname) || document.querySelector('[data-list-id="chat-messages"]'), 40_000, "the chat on screen");
        // the rest of what Discord sends on connecting, and the plugins that start with it
        await d.until(() => window.Vencord.Plugins.plugins.PluginHub.started, 10_000, "the plugins on");
        await wait(700);
    }
    await load();

    const texts = (selector, inside) => d.run((selector, inside) => [...document.querySelectorAll(selector)]
        .filter(one => one.getClientRects().length)
        .map(one => (inside ? one.querySelector(inside) : one)?.textContent.trim())
        .filter(Boolean), selector, inside);

    const app = {
        ...d,
        account,
        load,
        texts,
        /** What is on screen, from top to bottom */
        dms: () => d.run(() => [...document.querySelectorAll('[data-list-item-id^="private-channels"]')]
            .filter(one => /___\d+$/.test(one.dataset.listItemId))
            .map(one => one.querySelector('[class*="name"]').textContent.trim())),
        friends: () => d.run(() => [...document.querySelectorAll('[data-list-item-id^="people___"]')]
            .map(one => one.parentElement.querySelector('[class*="username"]').textContent.trim())),
        servers: () => d.run(() => [...document.querySelectorAll('[data-list-item-id^="guildsnav___4"]')]
            .filter(one => one.getClientRects().length)
            .map(one => /Server \d+/.exec(one.textContent)?.[0])),
        /** A server's channels and the names of its categories */
        channels: () => d.run(() => [...document.querySelectorAll('[data-list-item-id^="channels___"]')]
            .filter(one => /___\d+$/.test(one.dataset.listItemId) && one.getClientRects().length)
            .map(one => (one.getAttribute("aria-label") ?? one.textContent).replace(/^unread, | \((text|voice) channel\).*$/g, "").replace(/ \(category\).*$/, ":"))),
        messages: () => texts(MESSAGE),
        tabs: () => texts(TAB),
        /** Go to a tab of the friends page */
        async tab(name) {
            const open = () => d.run(name => [...document.querySelectorAll('[role="tab"][aria-selected="true"]')].some(one => one.textContent.startsWith(name)), name);
            // a window that is still closing takes the first click
            for (let tries = 0; tries < 10 && !await open(); tries++) {
                await d.click(TAB, name);
                await wait(150);
            }
        },
        /** Go to a server */
        async server(n) {
            const there = `/channels/${serverOf(n)}/`;
            for (let tries = 0; tries < 10 && !(await app.path()).startsWith(there); tries++) {
                await d.click(SERVER(n));
                await wait(200);
            }
        },
        title: () => d.run(() => document.title),
        path: () => d.run(() => location.pathname),
        windows: () => texts(WINDOW),

        /** Everything that was on screen at any time since the page was loaded */
        seen: () => d.run(() => [...window.__live.seen]),

        /** What went to Discord that changes something there: "PUT /users/@me/relationships/2 {}" */
        sent: () => d.asked
            .filter(({ method, url }) => method !== "GET" && method !== "OPTIONS" && !BY_ITSELF.test(url))
            .map(({ method, url, body }) => `${method} ${url.replace(/^\/api\/v\d+/, "")}${body ? " " + body : ""}`),

        /** Discord's server says something happened */
        real: (type, data) => d.run((type, data) => window.__live.event(type, data), type, data),

        /** The option on a right-click of your own account */
        showHidden: () => d.choose(YOU, undefined, "Show Hidden"),
        hideAgain: () => d.choose(YOU, undefined, "Hide Again"),

        /** A screen share as far as the plugins are concerned. Streamer Mode counts as one */
        share: on => d.run(on => window.Vencord.Webpack.Common.FluxDispatcher.dispatch({ type: "STREAMER_MODE_UPDATE", key: "enabled", value: on }), on),

        /** Switch a plugin on or off while the app is running */
        plugin: (name, on) => d.run((name, on) => {
            const { plugins, startPlugin, stopPlugin } = window.Vencord.Plugins;
            return on ? startPlugin(plugins[name]) : stopPlugin(plugins[name]);
        }, name, on),

        /** Ask one of Discord's stores */
        ask: (store, method, ...given) => d.run((store, method, given) => {
            const got = window.Vencord.Webpack.findStore(store)[method](...given);
            return got instanceof Map ? Object.fromEntries(got) : got instanceof Set ? [...got] : got;
        }, store, method, given),

        /** Errors that have to do with the plugins */
        faults: () => d.log
            .filter(({ type, text }) => ["error", "thrown"].includes(type) && /VencordWeb|vencord/i.test(text) && !/Sentry successfully disabled/.test(text))
            .map(({ text }) => text.replace(/%c|(background|color|font-weight|border-radius): ?[^;]+;/g, "").replace(/\s+/g, " ").trim().slice(0, 400))
    };
    return app;
}

const PICTURES = process.env.PICTURES ?? join(tmpdir(), "vencord-live-tests");

/**
 * A file's tests, side by side in one hidden browser. Each is given `open`, which opens an app with
 * an account of its own. A picture of the screen is kept when one fails.
 */
export function live(name, tests) {
    describe(name, { concurrency: Number(process.env.LIVE_AT_ONCE) || 5, timeout: 120_000 * (process.env.LIVE_AT_ONCE ? 3 : 1) }, () => {
        let browser;
        before(async () => { browser = await openBrowser(); });
        after(() => browser?.close());

        for (const [what, run] of Object.entries(tests)) {
            it(what, async () => {
                const apps = [];
                try {
                    await run(async options => {
                        const app = await openApp(browser, options);
                        apps.push(app);
                        return app;
                    });
                    for (const app of apps) assert.deepEqual(app.faults(), [], "no errors from the plugins");
                } catch (error) {
                    mkdirSync(PICTURES, { recursive: true });
                    for (const [i, app] of apps.entries()) {
                        const file = join(PICTURES, `${name} - ${what}${i ? ` ${i + 1}` : ""}.png`.replace(/[^\w .,'-]/g, ""));
                        await app.shot(file).then(() => console.log("The screen when it failed: " + file), () => { });
                    }
                    throw error;
                } finally {
                    await Promise.all(apps.map(app => app.close().catch(() => { })));
                }
            });
        }
    });
}

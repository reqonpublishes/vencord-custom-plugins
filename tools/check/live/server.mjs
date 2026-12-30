// A little server on this PC that answers as Discord's does. Each app has one to itself, so what is
// asked of it is that app's alone. Nothing else can reach it, and nothing is passed on.

import { createReadStream, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, statSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const DISCORD = "https://discord.com";

/** What `pnpm buildWeb` made. The browser version, as this is a browser */
const BUILD = process.env.BUILD ?? join(process.env.VENCORD_DIR ?? join(homedir(), "Vencord"), "dist");

/** Where Discord's files are kept between runs. The same folder patches.mjs uses will do */
const FILES = process.env.DISCORD_SCRIPTS;

const TYPES = { js: "text/javascript", css: "text/css", svg: "image/svg+xml", png: "image/png", woff2: "font/woff2", wasm: "application/wasm", json: "application/json", mp3: "audio/mpeg", webm: "video/webm", mp4: "video/mp4", webp: "image/webp", gif: "image/gif", ico: "image/x-icon" };

/** Discord's own file with this name, downloaded the first time. Null when there is none */
async function file(name) {
    if (!/^[\w.-]+$/.test(name)) return null;
    const at = join(FILES, name);
    if (existsSync(at)) return at;

    const answer = await fetch(`${DISCORD}/assets/${name}`, { signal: AbortSignal.timeout(60_000) });
    if (!answer.ok) return null;
    const part = `${at}.${process.pid}.part`;
    writeFileSync(part, Buffer.from(await answer.arrayBuffer()));
    renameSync(part, at);
    return at;
}

/** Discord's page, no more than a day old. It names the files the app is made of */
async function appPage() {
    const at = join(FILES, "app.html");
    if (!existsSync(at) || Date.now() - statSync(at).mtimeMs > 86_400_000) {
        const answer = await fetch(DISCORD + "/app", { signal: AbortSignal.timeout(60_000) });
        if (!answer.ok) throw new Error("Could not download Discord's page: " + answer.status);
        writeFileSync(at, await answer.text());
    }
    return readFileSync(at, "utf8");
}

/** The plugins in the build have to be the ones in this repo, or the tests say nothing about these */
function checkBuild() {
    const built = join(BUILD, "extension.js");
    if (!existsSync(built)) throw new Error(`There is no ${built}. Copy the plugins into Vencord and run pnpm buildWeb`);
    const plugins = join(here, "../../../plugins");
    const newest = Math.max(...readdirSync(plugins, { recursive: true, withFileTypes: true })
        .filter(one => one.isFile() && /\.(tsx?|css)$/.test(one.name))
        .map(one => statSync(join(one.parentPath, one.name)).mtimeMs));
    if (newest > statSync(built).mtimeMs) throw new Error("The plugins changed since the last build. Copy them into Vencord and run pnpm buildWeb");
}

let html, vencord;

/** Where page.js sends what is meant for another server */
const AWAY = "/__live/away/";

/** What a search finds in these chats, newest first */
function found(account, chats, { content = "", offset = 0, limit = 25 }) {
    const all = chats.flatMap(id => account.messages[id] ?? [])
        .filter(one => one.content.toLowerCase().includes(content.toLowerCase()))
        .sort((a, b) => BigInt(a.id) < BigInt(b.id) ? 1 : -1);
    return { messages: all.slice(+offset, +offset + +limit).map(one => [{ ...one, hit: true }]), total_results: all.length, channels: [], threads: [], members: [] };
}

/** What a request is answered with unless a test says otherwise */
function usual({ method, body }, url, account) {
    // asking for the DM with somebody
    if (method === "POST" && url.pathname.endsWith("/users/@me/channels")) {
        const [who] = JSON.parse(body || "{}").recipients ?? [];
        const { ready } = account;
        const known = ready.private_channels.find(one => one.type === 1 && one.recipient_ids[0] === who);
        const { recipient_ids, ...channel } = known ?? { id: "39" + who.slice(2), type: 1, last_message_id: null, flags: 0 };
        return { ...channel, recipients: ready.users.filter(one => one.id === who) };
    }
    // a chat's messages, newest first
    const channel = method === "GET" && /\/channels\/(\d+)\/messages$/.exec(url.pathname)?.[1];
    if (channel) {
        const { before, after, around, limit = 50 } = Object.fromEntries(url.searchParams);
        const all = [...account.messages[channel] ?? []].reverse();
        const older = id => all.filter(one => BigInt(one.id) < BigInt(id));
        const newer = id => all.filter(one => BigInt(one.id) > BigInt(id));
        if (around) return [...newer(around).slice(-Math.floor(limit / 2)), ...all.filter(one => one.id === around), ...older(around).slice(0, Math.floor(limit / 2))];
        return (before ? older(before) : after ? newer(after).slice(-limit) : all).slice(0, limit);
    }
    const pinned = method === "GET" && /\/channels\/(\d+)\/messages\/pins$/.exec(url.pathname)?.[1];
    if (pinned) return { items: (account.messages[pinned] ?? []).filter(one => one.pinned).reverse().map(message => ({ pinned_at: message.timestamp, message })), has_more: false };
    // a search in one chat, and one in every DM, which has a tab for each kind of thing it finds
    const searched = method === "GET" && /\/channels\/(\d+)\/messages\/search$/.exec(url.pathname)?.[1];
    if (searched) return { analytics_id: "made-up", ...found(account, [searched], Object.fromEntries(url.searchParams)) };
    if (method === "POST" && url.pathname.endsWith("/users/@me/messages/search/tabs")) {
        const { tabs, ...all } = JSON.parse(body);
        const chats = account.ready.private_channels.map(one => one.id);
        const answer = ([name, tab]) => [name, { ...found(account, name === "messages" ? chats : [], { ...all, ...tab }), cursor: null }];
        return { analytics_id: "made-up", tabs: Object.fromEntries(Object.entries(tabs).map(answer)) };
    }
    // a server's channel, asked for when the app opens in it. Without an answer Discord takes it for deleted
    const opened = method === "GET" && /\/channels\/(\d+)$/.exec(url.pathname)?.[1];
    if (opened) {
        const server = account.ready.guilds.find(({ channels }) => channels.some(one => one.id === opened));
        return server && { ...server.channels.find(one => one.id === opened), guild_id: server.id };
    }
    if (method === "GET" && url.pathname.endsWith("/users/@me/affinities/guilds")) return { guild_affinities: [] };
    // adding, answering, removing and blocking somebody, reactions, and "somebody is typing"
    if (method !== "GET" && /\/(relationships(\/\d+)?|reactions\/.+|typing)$/.test(url.pathname)) return {};
}

/**
 * Start one. `live` is what page.js is given, `api` answers a request itself (undefined leaves it to
 * the usual answers) and `asked` is everything it was asked for.
 */
export async function serve({ account, api = () => undefined, live }) {
    if (!FILES) throw new Error("Set DISCORD_SCRIPTS to a folder to keep Discord's files in");
    mkdirSync(FILES, { recursive: true });
    if (!vencord) {
        checkBuild();
        vencord = { js: readFileSync(join(BUILD, "extension.js"), "utf8") + "\n;window.Vencord = Vencord;", css: readFileSync(join(BUILD, "extension.css"), "utf8") };
    }
    html ??= await appPage();

    const asked = [];
    const server = createServer(async (request, reply) => {
        const url = new URL(request.url, "http://" + request.headers.host);
        const answer = (code, type, body = "", caching = "no-store") => {
            reply.writeHead(code, { "Content-Type": type, "Cache-Control": caching });
            reply.end(body);
        };
        const { pathname } = url;

        if (pathname.startsWith("/assets/")) {
            const at = await file(pathname.slice("/assets/".length)).catch(() => null);
            if (!at) return answer(404, "text/plain");
            reply.writeHead(200, { "Content-Type": TYPES[at.split(".").pop()] ?? "application/octet-stream", "Cache-Control": "max-age=86400, immutable" });
            return createReadStream(at).pipe(reply);
        }
        if (pathname === "/__live/page.js") return answer(200, TYPES.js, `const LIVE = ${JSON.stringify(live)};\n${readFileSync(join(here, "page.js"), "utf8")}`);
        if (pathname === "/__live/Vencord.js") return answer(200, TYPES.js, vencord.js);
        if (pathname === "/__live/Vencord.css") return answer(200, TYPES.css, vencord.css);

        // what it asks Discord for, and what it asks any other server for (see page.js)
        const away = pathname.startsWith(AWAY) && new URL(decodeURIComponent(pathname.slice(AWAY.length)) + url.search);
        if (away || pathname.startsWith("/api/")) {
            const parts = [];
            for await (const part of request) parts.push(part);
            const what = { method: request.method, url: away ? away.href : request.url, body: Buffer.concat(parts).toString() };
            asked.push(what);
            const given = api(what, away || url) ?? usual(what, away || url, account);
            if (given !== undefined) return answer(200, TYPES.json, JSON.stringify(given));
            if (/\/(science|metrics|track)/.test(pathname)) return answer(204, TYPES.json);
            return answer(404, TYPES.json, JSON.stringify({ message: "404: Not Found", code: 0 }));
        }
        if (request.method !== "GET" || /\.\w+$/.test(pathname)) return answer(404, "text/plain");

        // the page itself, told that this server is Discord's, with the plugins put in first
        answer(200, "text/html", html
            .replaceAll('"//discord.com', `"//${request.headers.host}`)
            .replace("<head>", '<head><script src="/__live/page.js"></script><script src="/__live/Vencord.js"></script>'));
    });
    await new Promise((done, failed) => server.once("error", failed).listen(0, "127.0.0.1", done));
    server.unref();

    return {
        asked,
        origin: `http://127.0.0.1:${server.address().port}`,
        close: () => { server.closeAllConnections(); server.close(); }
    };
}

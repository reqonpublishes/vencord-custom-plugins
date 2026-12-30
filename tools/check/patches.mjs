// Checks every patch against the code Discord is serving right now.
//
// Discord's scripts are public. They are downloaded and searched as text; none of it is run.
// Give a folder to keep the downloads in, so running it again only fetches what is new.

import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Script } from "node:vm";

import { fromVencord, loadPlugin, pluginFolders, PLUGINS, vencordPatchTools } from "./load.mjs";

const SITE = process.env.DISCORD_URL ?? "https://discord.com";
const AT_ONCE = 16;

const folder = process.argv[2];
if (!folder) {
    console.error("Usage: node tools/check/patches.mjs <folder for Discord's scripts>");
    process.exit(2);
}
const cache = resolve(folder);
mkdirSync(cache, { recursive: true });

// ---------------------------------------------------------------- Discord's scripts

async function download(url) {
    for (let tries = 1; ; tries++) {
        try {
            const answer = await fetch(url, { signal: AbortSignal.timeout(60_000) });
            if (!answer.ok) throw new Error(`${answer.status}`);
            return await answer.text();
        } catch (e) {
            if (tries === 4) throw new Error(`Could not download ${url}: ${e.message}`);
            await new Promise(done => setTimeout(done, tries * 1000));
        }
    }
}

/** A script's name has a hash of what is in it, so one that is here already is never stale */
async function script(name) {
    const path = join(cache, name);
    if (existsSync(path)) return readFileSync(path, "utf8");

    const text = await download(`${SITE}/assets/${name}`);
    writeFileSync(path + ".part", text);
    renameSync(path + ".part", path);
    return text;
}

async function eachScript(use) {
    const page = await download(SITE + "/app");
    const named = new Set([...page.matchAll(/\/assets\/([\w.-]+\.js)/g)].map(m => m[1]));

    const main = [...named].find(name => name.startsWith("web."));
    if (!main) throw new Error("Discord's main script was not found on its page");

    // The rest are listed in the main one, as the function that turns a script's number into
    // its name: some one at a time, then all the others in one table.
    const text = await script(main);
    const from = text.search(/\.u=\w+=>\{/);
    const to = text.indexOf('+".js"}', from);
    const list = from === -1 || to === -1 ? "" : text.slice(from, to);

    for (const [, id, hash] of list.matchAll(/if\((\d+)===\w+\)return""\+\w+\+"\.([0-9a-f]+)\.js"/g)) named.add(`${id}.${hash}.js`);
    // the ones in the table go by their hash alone
    for (const [, hash] of list.matchAll(/[{,]"?\w+"?:"([0-9a-f]{16})"/g)) named.add(`${hash}.js`);

    if (named.size < 1000) throw new Error(`Only ${named.size} scripts were found, so how Discord lists them has changed`);

    const left = [...named];
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
        for (let name; (name = left.pop());) use(name, await script(name));
    }));
    return named.size;
}

// ---------------------------------------------------------------- our patches

const { canonicalizeMatch, canonicalizeReplace } = await vencordPatchTools();

const patches = [];
for (const name of pluginFolders()) {
    const { default: plugin } = await loadPlugin(`${name}/index.tsx`);

    for (const patch of plugin.patches ?? []) {
        patches.push({
            plugin: plugin.name,
            patch,
            find: canonicalizeMatch(patch.find),
            replacements: [patch.replacement].flat(),
            modules: new Map()
        });
    }
}

// What the plugins change or ask of Discord's stores, and the events they listen to, read out of
// their own code: answers.change("Store", "method", ...), truly("Store", "method"), listen("EVENT").
const asked = new Map();
const events = new Set();

for (const file of readdirSync(PLUGINS, { recursive: true })) {
    if (!/\.tsx?$/.test(file)) continue;

    const text = readFileSync(join(PLUGINS, file), "utf8");
    for (const [, store, method] of text.matchAll(/(?:\.change|\btruly|\breworked)\(\s*"(\w+)",\s*"(\w+)"/g)) {
        asked.set(store, (asked.get(store) ?? new Set()).add(method));
    }
    for (const [, event] of text.matchAll(/(?:\b(?:subscribe|listen)\(|\bdispatch\(\{\s*type: )"([A-Z_]+)"/g)) events.add(event);
}

// Discord's own controls, each told by what is in its code, and its icons, by name
const { MARKS } = await loadPlugin("_shared/native.tsx");
const controls = Object.entries(MARKS).map(([name, marks]) => ({ name, marks: marks.map(canonicalizeMatch), modules: new Set() }));
const icons = new Set([...readFileSync(join(PLUGINS, "_shared/icons.tsx"), "utf8").matchAll(/= (?:icon|crossed)\("(\w+)"/g)].map(found => found[1]));
const seenIcons = new Set();

const finds = (find, code) => typeof find === "string" ? code.includes(find) : new RegExp(find.source, find.flags.replace("g", "")).test(code);

// ---------------------------------------------------------------- looking

const ts = fromVencord("typescript");

/** Every module in a script, by number, as the text Vencord would see */
function modulesOf(text) {
    const file = ts.createSourceFile("script.js", text, ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    const out = [];

    const visit = node => {
        const isModule = (ts.isMethodDeclaration(node) || ts.isPropertyAssignment(node))
            && (ts.isNumericLiteral(node.name) || ts.isStringLiteral(node.name)) && /^\d+$/.test(node.name.text);
        const factory = isModule && (ts.isMethodDeclaration(node) ? node
            : ts.isFunctionExpression(node.initializer) || ts.isArrowFunction(node.initializer) ? node.initializer : null);

        if (factory) out.push([node.name.text, text.slice(factory.getStart(file), factory.end)]);
        else ts.forEachChild(node, visit);
    };
    visit(file);

    return out;
}

/** What a class has, by name, given where something in it is in a script */
function membersAt(text, inside) {
    const from = text.lastIndexOf("class", inside);
    // Only as far as any of them goes. What comes after the class is read as nonsense and left out
    const file = ts.createSourceFile("class.js", text.slice(from, inside + 60_000), ts.ScriptTarget.Latest, false, ts.ScriptKind.JS);
    return new Map((file.statements[0]?.members ?? []).map(member => [member.name?.text, file.text.slice(member.getStart(file), member.end)]));
}

/** Every place some text is */
function* placesOf(text, what) {
    for (let at = text.indexOf(what); at !== -1; at = text.indexOf(what, at + 1)) yield at;
}

const stores = new Map();
const seenEvents = new Set();

// Fakes are kept from Discord by wrapping addRelationship, removeRelationship and
// updateRelationship. That only works while nothing else adds, removes or renames one person, and
// Accept, Cancel, Remove and Unblock go through them by way of the object they are on - see
// _shared/friends/buttons.ts.
const senders = new Set();
const routes = new Set();
const ROUTES = {
    acceptFriendRequest: "addRelationship",
    cancelFriendRequest: "removeRelationship",
    removeFriend: "removeRelationship",
    unblockUser: "removeRelationship"
};

// What else has to be written the way a plugin knows it, somewhere in Discord's scripts
const SHAPES = [
    ["HideFriends: the Implicit tab still has the id it is hidden by", /toLowerCase\(\)\}-tab-label`/],
    ["HideServers: the server bar is still drawn from a tree of servers and folders", /getNode\(\w+\)\{return this\.nodes\[\w+\]\}getRoots\(\)\{return this\.root\.children\}/],
    ["HideServers: channel lists still go by what each category says it shows", /getRows\(\)\{let (\w+)=this\.getShownChannelIds\(\);return 0===\1\.length&&this\.shouldShowEmptyCategory\(\)\?/],
    ["HideServers: a channel list is still worked out again when it is told to", /invalidate\(\)\{this\.shownChannelIds=null\}/],
    ["HideServers: a channel still says whether it shows with a number", /\.renderLevel>=3/]
];
const shapes = new Set();

// A chat's messages, and everything on that which goes through them. Hide Messages leaves hidden ones
// out of each of these - see withoutHidden() in shown.ts. One it does not know would show them all.
const CHAT = "toArray(){return[...this._array]}";
const THROUGH = new Set([
    "length", "toArray", "forEach", "reduce", "some", "filter", "map", "indexOf", "getByIndex", "getAfter",
    "getManyAfter", "getManyBefore", "hasAnyAfter", "forAll", "findOldest", "findNewest",
    // Left to the real ones: scrolling back goes on from the first and last, and the rest change a chat
    "first", "last", "mutate", "insertInOrder", "addCachedMessages"
]);
let through = null;

// Fake messages and calls are kept from Discord by wrapping the one object its requests go
// through - see guarded() in guard.ts. That needs there to be one, with its methods looked up
// on it each time, and for marking a chat as read to still look the way the guard knows it.
const senderObjects = new Set();
let acks = 0;
let otherAcks = 0;

const count = await eachScript((name, text) => {
    for (const found of text.matchAll(/\{get:\w+,post:\w+,put:\w+,patch:\w+,del:\w+\}/g)) senderObjects.add(`${name}@${found.index}`);
    for (const { index } of text.matchAll(/\.MESSAGE_ACK\(/g)) {
        if (/[\w$]+\.[\w$]+\.post\(\{url:[\w$]+\.[\w$]+$/.test(text.slice(index - 60, index))) acks++;
        else otherAcks++;
    }
    for (const [what, how] of SHAPES) if (!shapes.has(what) && how.test(text)) shapes.add(what);
    for (const found of text.matchAll(/\.(put|post|patch|del)\(\{url:[\w$.]+\.USER_RELATIONSHIP\(/g)) senders.add(`${name}@${found.index} ${found[1]}`);
    for (const [from, to] of Object.entries(ROUTES)) {
        if (new RegExp(`[{,]${from}(?::(?:\\w+|\\([\\w,]*\\))=>|\\([\\w,]*\\)\\{)[\\w$]+\\.${to}\\(`).test(text)) routes.add(from);
    }

    // A few names are used by more than one store. The one that can be asked is the one that is asked
    for (const store of asked.keys()) for (const at of placesOf(text, `displayName="${store}"`)) {
        stores.set(store, new Set([...stores.get(store) ?? [], ...membersAt(text, at).keys()]));
    }

    const chat = text.indexOf(CHAT);
    if (chat !== -1) through = [...membersAt(text, chat)]
        .filter(([, code]) => /this\._array\b(?!=)/.test(code) && !/this\.mutate\(|this\._array=/.test(code))
        .map(([name]) => name);

    for (const event of events) {
        if (!seenEvents.has(event) && text.includes(`${event}:`)) seenEvents.add(event);
    }

    for (const name of icons) if (!seenIcons.has(name) && new RegExp(`[{,]${name}:function\\(`).test(text)) seenIcons.add(name);

    const here = controls.filter(({ marks }) => marks.every(mark => finds(mark, text)));
    if (here.length) for (const [id, code] of modulesOf(text)) {
        for (const { marks, modules } of here) if (marks.every(mark => finds(mark, code))) modules.add(id);
    }

    const maybe = patches.filter(one => finds(one.find, text));
    if (!maybe.length) return;

    for (const [id, code] of modulesOf(text)) {
        for (const one of maybe) if (finds(one.find, code)) one.modules.set(id, code);
    }
});

/** The module as a plain expression, the way Vencord wraps it, read for mistakes but not run */
function parses(code) {
    try {
        new Script("0," + (code.startsWith("(") ? "" : "function") + code.slice(code.indexOf("(")));
        return true;
    } catch {
        return false;
    }
}

// Patches build on each other where they share a module, so each is tried on what the ones
// before it made of it. One with noWarn is an extra: the plugin does what it says without it, so
// it is shown here, and what works is still sent out.
const patched = new Map();
let broken = 0;
let extras = 0;

for (const { plugin, patch, find, replacements, modules } of patches) {
    const what = `${plugin}: ${String(patch.find)}`;
    const problems = [];

    if (!modules.size) problems.push("nothing in Discord matches its find");
    if (modules.size > 1 && !patch.all) problems.push(`its find matches ${modules.size} modules (${[...modules.keys()].join(", ")}), so it could change the wrong one`);

    for (const [id, original] of modules.size === 1 || patch.all ? modules : []) {
        let code = patched.get(id) ?? original;

        for (const { match, replace } of replacements) {
            const next = code.replace(canonicalizeMatch(match), canonicalizeReplace(replace, `Vencord.Plugins.plugins[${JSON.stringify(plugin)}]`));

            if (next === code) problems.push(`no effect on module ${id}: ${match}`);
            else if (!parses(next)) problems.push(`breaks module ${id}: ${match}`);
            else code = next;
        }

        patched.set(id, code);
    }

    if (problems.length) patch.noWarn ? extras++ : broken++;
    console.log(`${!problems.length ? "ok    " : patch.noWarn ? "extra " : "BROKEN"} ${what}`);
    for (const problem of problems) console.log(`         ${problem}`);
}

const missing = Object.keys(ROUTES).filter(name => !routes.has(name));
const kinds = [...senders].map(one => one.split(" ")[1]).sort().join();
const guarded = !missing.length && kinds === "del,patch,put";

console.log(`${guarded ? "ok    " : "BROKEN"} FakeFriends: its guard covers everything that adds, removes or renames a friend`);
if (missing.length) console.log(`         no longer seen going through it: ${missing.join(", ")}`);
if (kinds !== "del,patch,put") console.log(`         expected one put, one patch and one del, found: ${[...senders].join("; ") || "nothing"}`);

for (const [what] of SHAPES) console.log(`${shapes.has(what) ? "ok    " : "BROKEN"} ${what}`);

const unknown = through?.filter(name => !THROUGH.has(name)) ?? [];
const chatKnown = !!through && !unknown.length && [...THROUGH].every(name => through.includes(name));

console.log(`${chatKnown ? "ok    " : "BROKEN"} HideMessages: it covers everything that goes through a chat's messages`);
if (!through) console.log("         a chat's messages were not found");
else if (!chatKnown) console.log(`         new: ${unknown.join(", ") || "nothing"}. Gone: ${[...THROUGH].filter(name => !through.includes(name)).join(", ") || "nothing"}`);

const sendsGuarded = senderObjects.size === 1 && acks > 0 && !otherAcks;

console.log(`${sendsGuarded ? "ok    " : "BROKEN"} FakeMessages, FakeCalls: their guard covers what Discord sends`);
if (senderObjects.size !== 1) console.log(`         expected one object that sends requests, found: ${[...senderObjects].join("; ") || "none"}`);
if (!acks || otherAcks) console.log(`         marking as read: ${acks} the way the guard knows, ${otherAcks} another way`);

const gone = [...asked].flatMap(([store, methods]) =>
    !stores.has(store) ? [`the ${store} itself`] : [...methods].filter(method => !stores.get(store).has(method)).map(method => `${store}.${method}`));
const quiet = [...events].filter(event => !seenEvents.has(event));
const answers = [...asked.values()].reduce((n, methods) => n + methods.size, 0);

console.log(`${gone.length ? "BROKEN" : "ok    "} Discord's stores still have all ${answers} things the plugins ask them`);
if (gone.length) console.log(`         no longer there: ${gone.join(", ")}`);
console.log(`${quiet.length ? "BROKEN" : "ok    "} Discord still knows all ${events.size} events the plugins use`);
if (quiet.length) console.log(`         no longer seen: ${quiet.join(", ")}`);

const unclear = controls.filter(({ modules }) => modules.size !== 1);
const undrawn = [...icons].filter(name => !seenIcons.has(name));

console.log(`${unclear.length ? "BROKEN" : "ok    "} Discord's ${controls.length} controls the plugins are drawn with`);
for (const { name, modules } of unclear) console.log(`         ${name}: found in ${modules.size} modules`);
console.log(`${undrawn.length ? "BROKEN" : "ok    "} Discord's ${icons.size} icons the plugins are drawn with`);
if (undrawn.length) console.log(`         no longer there: ${undrawn.join(", ")}`);

console.log(`\n${patches.length - broken - extras} of ${patches.length} patches work, checked against ${count} scripts.`);
if (extras) console.log(`${extras} that ${extras === 1 ? "does" : "do"} not ${extras === 1 ? "is an extra" : "are extras"} the plugins do without.`);
process.exitCode = broken || !guarded || shapes.size < SHAPES.length || !chatKnown || !sendsGuarded || gone.length || quiet.length || unclear.length || undrawn.length || !patches.length ? 1 : 0;

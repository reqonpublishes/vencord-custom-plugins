// Hide Servers, on a small page of its own. See README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { fakeDiscord } from "./discord.mjs";
import { fakeDisk } from "./disk.mjs";
import { loadTogether } from "./load.mjs";

/** The part of a page Hide Servers draws on: its two style sheets, and the server bar once there is one */
function fakePage() {
    const sheets = [];
    const rows = new Map();
    const page = {
        bar: null,
        /** Discord draws its bar, with these servers on it */
        draw(ids) {
            page.bar = { isConnected: true };
            for (const id of ids) {
                const classes = new Set();
                rows.set(id, { classList: { add: name => classes.add(name), remove: name => classes.delete(name), contains: name => classes.has(name) } });
            }
        },
        rules: () => sheets.map(sheet => sheet.textContent).join("\n"),
        /** Whether a server can be seen: neither marked, nor named in a rule */
        seen: id => !rows.get(id)?.classList.contains("vc-chs-gone") && !page.rules().includes(`guildsnav___${id}"`),
        document: {
            head: { append: sheet => void sheets.push(sheet), appendChild: sheet => (sheets.push(sheet), sheet) },
            createElement: () => {
                const sheet = { textContent: "", remove: () => void sheets.splice(sheets.indexOf(sheet), 1) };
                return sheet;
            },
            querySelector(what) {
                if (what === '[data-list-id="guildsnav"]') return page.bar;
                const row = rows.get(/guildsnav___(\w+)/.exec(what)?.[1]);
                return row ? { closest: () => row } : null;
            },
            querySelectorAll: () => [...rows.values()].filter(row => row.classList.contains("vc-chs-gone"))
        }
    };
    return page;
}

async function open({ disk = fakeDisk(), hidden = [], channels = [], options = {} } = {}) {
    if (hidden.length) disk.data.set("HideServers_Hidden", hidden.map(id => [id, `saved ${id}`]));
    if (channels.length) disk.data.set("HideServers_Channels", channels.map(id => [id, { name: `saved ${id}`, guild: "1" }]));

    const discord = fakeDiscord();
    const page = fakePage();
    const ticks = [];
    const store = { persist: true, switcher: true, guildMenu: true, channelMenu: true, ...options };

    const { Store } = discord.modules["@webpack/common"].Flux;
    class Profiles extends Store {
        mutual = [{ guild: { id: "1" } }, { guild: { id: "2" } }];
        getMutualGuilds() { return this.mutual; }
    }
    const profiles = new Profiles("UserProfileStore");

    const [{ default: plugin }, servers] = await loadTogether(["hideServers/index.tsx", "hideServers/store.ts"], {
        modules: {
            ...discord.modules,
            "@webpack/common": {
                ...discord.modules["@webpack/common"],
                GuildStore: { getGuild: id => ({ id, name: `Server ${id}` }), getGuilds: () => ({ 1: {}, 2: {}, 3: {} }) },
                SortedGuildStore: { getFlattenedGuildIds: () => ["1", "2", "3"], getGuildFolders: () => [{ folderId: null, guildIds: ["1"] }, { folderId: 77, guildIds: ["2", "3"] }] }
            },
            "@api/DataStore": disk,
            "@api/Settings": { definePluginSettings: () => ({ store }), migratePluginSettings() { } }
        },
        globals: {
            document: page.document,
            setInterval: run => (ticks.push(run), ticks.length),
            clearInterval: id => void (ticks[id - 1] = null),
            MutationObserver: class { observe() { } disconnect() { } }
        }
    });

    await wait(5); // it reads its lists while Discord is still loading
    const saved = () => (disk.data.get("HideServers_Hidden") ?? []).map(([id]) => id);
    return { discord, disk, page, plugin, servers, profiles, store, saved, tick: () => ticks.forEach(run => run?.()) };
}

test("a hidden server is out of sight from before the bar is drawn, and after", async () => {
    const { page, plugin, tick } = await open({ hidden: ["1"], channels: ["55"] });

    await plugin.start();
    assert.equal(page.seen("1"), false, "before there is a bar");
    assert.match(page.rules(), /channels___55/);

    page.draw(["1", "2", "3"]);
    assert.equal(page.seen("1"), false, "as it is drawn");
    tick();
    assert.equal(page.seen("1"), false, "and once it is there");
    assert.doesNotMatch(page.rules(), /guildsnav/, "by then without the slow rule");
    assert.equal(page.seen("2"), true);

    plugin.stop();
    assert.equal(page.seen("1"), true);
    assert.equal(page.rules(), "");
});

test("Show Hidden shows hidden servers everywhere, and Hide Again puts them away", async () => {
    const { page, plugin, profiles } = await open({ hidden: ["1"] });
    await plugin.start();
    page.draw(["1", "2", "3"]);
    const found = () => {
        const results = [{ type: "GUILD", record: { id: "1" } }, { type: "GUILD", record: { id: "2" } }];
        plugin.leaveOutHidden(results);
        return results.length;
    };

    assert.equal(profiles.getMutualGuilds().length, 1);
    assert.equal(profiles.getMutualGuilds(), profiles.getMutualGuilds());
    assert.equal(found(), 1);

    plugin.hubShow(true);
    assert.equal(plugin.hubShowing(), true);
    assert.equal(page.seen("1"), true);
    assert.equal(profiles.getMutualGuilds().length, 2);
    assert.equal(found(), 2);

    plugin.hubShow(false);
    assert.equal(page.seen("1"), false);
    assert.equal(profiles.getMutualGuilds().length, 1);
    assert.equal(found(), 1);
    plugin.stop();
    assert.equal(profiles.getMutualGuilds(), profiles.mutual);
});

test("a server you join is never hidden by itself, and one a share hid before comes back", async () => {
    const disk = fakeDisk({ HideServers_Known: ["1"], HideServers_Known_Lent: ["3"] });
    const { discord, page, plugin, saved } = await open({ disk, hidden: ["1", "3"] });
    await plugin.start();
    page.draw(["1", "2", "3"]);
    discord.connect();
    discord.dispatch({ type: "GUILD_CREATE", guild: { id: "2" } });
    await wait(5);

    assert.equal(page.seen("3"), true);
    assert.equal(page.seen("2"), true);
    assert.deepEqual(saved(), ["1"]);
    assert.deepEqual([...disk.data.keys()], ["HideServers_Hidden"]);
    plugin.stop();
});

test("a sync puts other lists in place, without anything showing in between", async () => {
    const { disk, page, plugin } = await open({ hidden: ["1"], channels: ["55"] });
    await plugin.start();
    page.draw(["1", "2", "3"]);

    disk.data.set("HideServers_Hidden", { 1: "a", 2: "b" });
    disk.data.delete("HideServers_Channels");
    plugin.dataChanged();
    assert.equal(page.seen("1"), false);
    await wait(5);
    assert.deepEqual([page.seen("1"), page.seen("2"), page.seen("3")], [false, false, true]);
    assert.doesNotMatch(page.rules(), /channels___55/);
    plugin.stop();
});

test("switched off and on while its lists are still being read, it ends up on once", async () => {
    const { page, plugin } = await open({ hidden: ["1"] });
    const first = plugin.start();
    plugin.stop();
    const second = plugin.start();
    await Promise.all([first, second]);
    assert.equal(page.seen("1"), false);
    plugin.stop();
    assert.equal(page.rules(), "", "one of each to take away");
});

test("the quick switcher loses hidden servers, and headings left with nothing", async () => {
    const { plugin, store } = await open({ hidden: ["1"] });

    const heading = text => ({ type: "HEADER", record: { text } });
    const guild = id => ({ type: "GUILD", record: { id } });
    const channel = (id, guild_id) => ({ type: "TEXT_CHANNEL", record: { id, guild_id } });
    const all = () => [heading("a"), channel("10", "1"), heading("b"), guild("1"), guild("2"), channel("20", "2"), heading("c"), channel("11", "1")];
    const run = () => {
        const list = all();
        plugin.leaveOutHidden(list);
        return list;
    };

    assert.deepEqual(run(), all(), "nothing while it is off");
    await plugin.start();
    assert.deepEqual(run(), [heading("b"), guild("2"), channel("20", "2")]);

    const untouched = [heading("empty"), heading("x"), guild("2")];
    plugin.leaveOutHidden(untouched);
    assert.equal(untouched.length, 3, "Discord's own headings are left alone when nothing is hidden");
    for (const odd of [null, undefined, "x", [null, guild("1")]]) plugin.leaveOutHidden(odd);

    store.switcher = false;
    assert.deepEqual(run(), all());
    store.switcher = true;
    plugin.stop();
    assert.deepEqual(run(), all());
});

// What must never happen to saved data, and to fakes. See README.md for how to run these.

import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";
import { test } from "node:test";

import { loadPlugin, pluginFolders } from "./load.mjs";

/** A disk that can be slow or broken. Copies on the way in and out, the way the real one does */
function fakeDisk(saved = {}) {
    const data = new Map(Object.entries(structuredClone(saved)));
    const disk = {
        data,
        failReads: 0,
        failWrites: 0,
        writes: 0,
        /** set to a promise to hold reads until it is done */
        gate: null,

        async get(key) {
            if (disk.gate) await disk.gate;
            if (disk.failReads > 0) {
                disk.failReads--;
                throw new Error("read failed");
            }
            return structuredClone(data.get(key));
        },
        async set(key, value) {
            if (disk.failWrites > 0) {
                disk.failWrites--;
                throw new Error("write failed");
            }
            disk.writes++;
            data.set(key, structuredClone(value));
        },
        async del(key) {
            data.delete(key);
        },
        async update(key, change) {
            await disk.set(key, change(structuredClone(data.get(key))));
        }
    };
    return disk;
}

function gate() {
    let open;
    const promise = new Promise(resolve => open = resolve);
    return { promise, open };
}

test("every plugin is on in a new install", async () => {
    for (const folder of pluginFolders()) {
        const { default: plugin } = await loadPlugin(`${folder}/index.tsx`);
        assert.equal(plugin.enabledByDefault, true, folder);
    }
});

// ---------------------------------------------------------------- the shared storage helper

async function list(disk, options = {}) {
    const { saved } = await loadPlugin("bookmarks/saved.ts", { modules: { "@api/DataStore": disk } });
    const box = { items: {}, keeps: true };
    const store = saved({
        key: "K",
        logger: { error() { } },
        keeps: () => box.keeps,
        take: stored => void (box.items = { ...stored, ...box.items }),
        current: () => box.items,
        clear: () => void (box.items = {}),
        ...options
    });
    return { store, box };
}

test("a change made while the list is still being read joins it", async () => {
    const disk = fakeDisk({ K: { old: 1 } });
    const { promise, open } = gate();
    disk.gate = promise;
    const { store, box } = await list(disk);

    const loading = store.load();
    box.items.fresh = 1;
    store.save();
    await wait(5);
    assert.equal(disk.writes, 0, "nothing is written before the read is done");

    open();
    await loading;
    await wait(5);
    assert.deepEqual(disk.data.get("K"), { old: 1, fresh: 1 });
});

test("a failed read is tried again and never written over", async () => {
    const disk = fakeDisk({ K: { old: 1 } });
    disk.failReads = 1;
    const { store, box } = await list(disk);

    const loading = store.load();
    box.items.fresh = 1;
    store.save();
    await wait(20);
    assert.deepEqual(disk.data.get("K"), { old: 1 });
    assert.notEqual(store.problem(), "");

    await loading;
    await wait(5);
    assert.deepEqual(disk.data.get("K"), { old: 1, fresh: 1 });
    assert.equal(store.problem(), "");
});

test("a failed save is tried again", async () => {
    const disk = fakeDisk();
    const { store, box } = await list(disk);
    await store.load();

    disk.failWrites = 1;
    box.items.fresh = 1;
    store.save();
    await wait(20);
    assert.notEqual(store.problem(), "");

    await wait(400);
    assert.deepEqual(disk.data.get("K"), { fresh: 1 });
    assert.equal(store.problem(), "");
});

test("a save still waiting when a sync lands does not undo the sync", async () => {
    const disk = fakeDisk({ K: { old: 1 } });
    const { store, box } = await list(disk);
    await store.load();

    disk.data.set("K", { synced: 1 });
    store.save();
    store.invalidate();
    await store.load();
    await wait(5);

    assert.deepEqual(disk.data.get("K"), { synced: 1 });
    assert.deepEqual(box.items, { synced: 1 });
});

test("a read that a sync overtook is dropped, and whoever waited gets the new list", async () => {
    const disk = fakeDisk({ K: { old: 1 } });
    const first = gate();
    disk.gate = first.promise;
    const { store, box } = await list(disk);

    const loading = store.load();
    disk.data.set("K", { synced: 1 });
    store.invalidate();
    first.open();
    await loading;

    assert.deepEqual(box.items, { synced: 1 });
});

test("Keep after restart: off never touches the disk, on saves straight away, off again deletes", async () => {
    const disk = fakeDisk();
    const { store, box } = await list(disk);
    box.keeps = false;
    await store.load();

    box.items.mine = 1;
    store.save();
    store.invalidate();
    await wait(5);
    assert.equal(disk.writes, 0);
    assert.deepEqual(box.items, { mine: 1 }, "memory is the only copy, so it stays");

    box.keeps = true;
    store.keep();
    await wait(20);
    assert.deepEqual(disk.data.get("K"), { mine: 1 });

    box.keeps = false;
    store.forget();
    await wait(5);
    assert.equal(disk.data.has("K"), false);
});

// ---------------------------------------------------------------- plugins' own lists

test("Bookmarks: one added while loading does not replace the rest", async () => {
    const disk = fakeDisk({ Bookmarks_People: [{ id: "1", username: "old", name: "Old", avatar: null, addedAt: 1 }] });
    const { promise, open } = gate();
    disk.gate = promise;
    const store = await loadPlugin("bookmarks/store.ts", { modules: { "@api/DataStore": disk } });

    const loading = store.load();
    store.add({ id: "2", username: "new" });
    open();
    await loading;
    await wait(5);

    assert.deepEqual(store.all().map(one => one.id), ["1", "2"]);
    assert.deepEqual(disk.data.get("Bookmarks_People").map(one => one.id), ["1", "2"]);
});

test("Hide Messages: everything saved comes back, and what was hidden meanwhile is added", async () => {
    const before = {
        messages: ["10:100"], ranges: [["10", [["1", "5"]]]], channels: [["20", "999"]],
        keywords: [["10", ["word"]]], globalWords: ["everywhere"], allowedChats: ["30"],
        wordTimes: [["*|everywhere", [1, null]]], searchOff: ["40"]
    };
    const disk = fakeDisk({ HideMessages_Hidden: before });
    const { promise, open } = gate();
    disk.gate = promise;

    const store = await loadPlugin("hideMessages/store.ts", {
        modules: { "@api/DataStore": disk, "@api/Settings": { definePluginSettings: () => ({ store: { persist: true } }) } },
        globals: {
            requestAnimationFrame() { },
            MutationObserver: class { observe() { } disconnect() { } },
            // a page with nothing on it: the catch-all stand-in never runs out of style rules
            document: {
                querySelector: () => null,
                querySelectorAll: () => [],
                createElement: () => ({ sheet: null, textContent: "", remove() { } }),
                head: { appendChild() { } }
            }
        }
    });
    const starting = store.startStore();
    store.setOffSearch("41", true);
    open();
    await starting;
    await wait(5);

    assert.deepEqual(disk.data.get("HideMessages_Hidden"), { ...before, searchOff: ["40", "41"] });
    store.stopStore();
});

test("Known lists: a reconnect before the list is read does not count new as seen", async () => {
    const disk = fakeDisk({ HideDMs_Known: ["1"] });
    const { promise, open } = gate();
    disk.gate = promise;
    const { knownList } = await loadPlugin("hideDMs/known.ts", { modules: { "@api/DataStore": disk } });

    const hidden = [];
    const hide = ids => (hidden.push(...ids), ids);
    const known = knownList("HideDMs_Known", () => ["1", "2"], () => true);

    const loading = known.load();
    known.catchUp(true, hide);
    assert.equal(disk.writes, 0);

    open();
    await loading;
    known.catchUp(true, hide);
    assert.deepEqual(hidden, ["2"]);
});

test("Hide Servers: the quick switcher loses hidden servers, and headings left with nothing", async () => {
    const disk = fakeDisk({ HideServers_Hidden: [["1", "Hidden"]] });
    const options = { persist: true, switcher: true };

    // the store and the switcher have to share one list, so the plugin itself is loaded
    const { default: plugin } = await loadPlugin("hideServers/index.tsx", {
        modules: { "@api/DataStore": disk, "@api/Settings": { definePluginSettings: () => ({ store: options }), migratePluginSettings() { } } },
        globals: { setInterval: () => 0, clearInterval() { }, MutationObserver: class { observe() { } disconnect() { } } }
    });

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

    options.switcher = false;
    assert.deepEqual(run(), all());
    options.switcher = true;
    plugin.stop();
    assert.deepEqual(run(), all());
});

// ---------------------------------------------------------------- friends

async function friends({ saved = {}, actions, file = "fakeFriends/friends.ts", globals = {}, disk = fakeDisk(saved) } = {}) {
    const calls = [];
    actions ??= {
        addRelationship: (...args) => void calls.push(["add", ...args]),
        removeRelationship: (...args) => void calls.push(["remove", ...args])
    };

    const shown = [];
    const engine = await loadPlugin(file, {
        modules: {
            "@api/DataStore": disk,
            "@webpack": { findByProps: () => actions },
            "@webpack/common": {
                Flux: {},
                FluxDispatcher: { addInterceptor() { }, dispatch: action => void shown.push(action) },
                RelationshipStore: { getMutableRelationships: () => new Map([["9", 1]]), getNickname: () => null, getSince: () => null },
                UserStore: { getUser: () => null, getCurrentUser: () => ({ id: "me" }) }
            }
        },
        globals
    });
    return { engine, actions, calls, shown, disk };
}

test("Fake Friends: Accept and Decline on a fake never reach Discord, and real ones do", async () => {
    const { engine, actions, calls } = await friends();
    await engine.load("fake");
    engine.attach("fake");
    engine.fakeAs("1", "incoming");
    engine.fakeAs("2", "pending");

    await actions.addRelationship({ userId: "1" });
    assert.equal(engine.fakeOf("1"), "friended");
    await actions.removeRelationship("2");
    assert.equal(engine.fakeOf("2"), null);
    assert.deepEqual(calls, []);

    actions.addRelationship({ userId: "3" });
    actions.removeRelationship("9");
    assert.deepEqual(calls, [["add", { userId: "3" }], ["remove", "9"]]);
    engine.detach("fake");
});

test("Fake Friends: nothing fake is shown while its buttons cannot be caught", async () => {
    const blocked = { addRelationship() { }, removeRelationship() { } };
    const frozen = Object.freeze({ ...blocked });
    const stuck = Object.defineProperties({}, {
        addRelationship: { get: () => blocked.addRelationship, set() { } },
        removeRelationship: { get: () => blocked.removeRelationship, set() { } }
    });

    for (const actions of [null, {}, frozen, stuck]) {
        const { engine, shown } = await friends({ actions: actions ?? { addRelationship: null } });
        await engine.load("fake");
        engine.attach("fake");
        engine.fakeAs("1", "incoming");

        assert.deepEqual(shown, []);
        assert.equal(engine.isOn("fake"), false);
        assert.notEqual(engine.problem("fake"), "");
        engine.detach("fake");
        assert.equal(engine.problem("fake"), "");
    }
});

test("Fake Friends: half a guard is taken out again", async () => {
    const add = () => { };
    const actions = { addRelationship: add };
    Object.defineProperty(actions, "removeRelationship", { value() { }, writable: false });

    const { engine } = await friends({ actions });
    await engine.load("fake");
    engine.attach("fake");
    assert.equal(actions.addRelationship, add);
    engine.detach("fake");
});

test("Fake Friends: still caught while a long list is being switched off", async () => {
    const { engine, actions, calls, shown } = await friends();
    await engine.load("fake");
    engine.attach("fake");
    for (let i = 100; i < 160; i++) engine.fakeAs(String(i), "incoming");

    // Make every step slow enough that switching off takes several turns
    const real = performance.now;
    let clock = 0;
    performance.now = () => clock += 5;
    try {
        shown.length = 0;
        engine.detach("fake");
        assert.ok(shown.length < 60, "some are still on screen");

        await actions.addRelationship({ userId: "159" });
        await actions.removeRelationship("158");
        assert.deepEqual(calls, []);

        // 159 is the last in line, and is said twice: by the press above, and in its turn
        const turns = () => shown.filter(action => action.relationship.id === "159").length;
        for (let i = 0; i < 1000 && turns() < 2; i++) await wait(5);
        assert.equal(turns(), 2);
    } finally {
        performance.now = real;
    }

    actions.addRelationship({ userId: "157" });
    assert.equal(calls.length, 1, "once they are all back, buttons are real again");
});

test("Fake Friends: clearing part way through a switch off still puts everybody back", async () => {
    const { engine, shown } = await friends();
    await engine.load("fake");
    engine.attach("fake");
    for (let i = 100; i < 600; i++) engine.fakeAs(String(i), "incoming");

    const real = performance.now;
    let clock = 0;
    performance.now = () => clock += 5;
    shown.length = 0;
    engine.detach("fake");
    performance.now = real;
    engine.clearAll("fake");

    assert.equal(new Set(shown.filter(a => a.type === "RELATIONSHIP_REMOVE").map(a => a.relationship.id)).size, 500);
});

test("Friends: a failed move of old fakes is tried again, and loses none", async () => {
    const disk = fakeDisk({ HideFriends_State: { hidden: { 1: "a" }, blocked: { 2: "b" } } });
    disk.failWrites = 1;
    const { engine } = await friends({ disk, file: "hideFriends/friends.ts" });

    await engine.load("hide");
    engine.hideFriend("3");
    await wait(5);
    await engine.load("fake");

    assert.equal(engine.fakeOf("2"), "blocked");
    assert.deepEqual(disk.data.get("FakeFriends_State").blocked, { 2: "b" });
    assert.deepEqual(Object.keys(disk.data.get("HideFriends_State").hidden), ["1", "3"]);
});

test("Friends: both plugins' copies work on the same lists", async () => {
    const globals = {};
    const disk = fakeDisk();
    const page = {};
    const shared = { set __vcFriends(v) { page.v = v; }, get __vcFriends() { return page.v; } };
    // the same window for both, the way Discord's is
    const a = await friends({ disk, globals: { ...globals, window: shared } });
    const b = await friends({ disk, file: "hideFriends/friends.ts", globals: { ...globals, window: shared } });

    await a.engine.load("fake");
    a.engine.fakeAs("1", "friended");
    assert.equal(b.engine.isFriended("1"), true);
    assert.equal(b.engine.isLoaded("fake"), true);
});

// ---------------------------------------------------------------- cloud sync

const ENABLED = ["HideMessages", "InspectMessages", "FakeMessages", "HideDMs", "HideFriends", "FakeFriends", "HideServers", "FakeCalls"];

async function sync({ disk = fakeDisk(), answers = [], log = [], answerOf } = {}) {
    const page = { Vencord: { Plugins: { plugins: {} }, Settings: { plugins: { FakeNotifications: { friends: 5, requests: 6 } } } } };
    const modules = {
        "@api/DataStore": disk,
        "@api/Settings": {
            definePluginSettings: () => ({ store: { link: "abcdefghijklmnop" } }),
            Settings: { plugins: Object.fromEntries(ENABLED.map(name => [name, { enabled: true }])) }
        },
        "@api/PluginManager": { isPluginEnabled: name => ENABLED.includes(name) }
    };
    const request = async (url, method, body) => {
        log.push({ method, body: body && JSON.parse(body) });
        if (answerOf) return answerOf(method);
        return method === "PUT" ? { status: 200, text: "{}" } : answers.length > 1 ? answers.shift() : answers[0];
    };
    const VencordNative = { pluginHelpers: { CloudSync: { request } } };
    const globals = { ...page, VencordNative, window: page };

    return {
        ...await loadPlugin("cloudSync/sync.ts", { modules, globals }),
        ...await loadPlugin("cloudSync/adapters.ts", { modules, globals }),
        disk, log, page
    };
}

const shelf = plugins => ({ status: 200, text: JSON.stringify({ at: "now", data: { version: 1, plugins } }) });

test("Sync: a shelf without fakes leaves this computer's fakes alone", async () => {
    const mine = { friended: { 5: "mine" }, incoming: {}, pending: {}, blocked: {}, blockedWas: {} };
    const disk = fakeDisk({ FakeFriends_State: mine, HideFriends_State: { hidden: { 1: "a" } } });
    const { bringDown } = await sync({ disk, answers: [shelf({ hideFriends: { hidden: { 2: "b" } } })] });

    const { applied } = await bringDown();
    assert.deepEqual(applied, ["Hide Friends"]);
    assert.deepEqual(disk.data.get("FakeFriends_State"), mine);
    assert.deepEqual(disk.data.get("HideFriends_State").hidden, { 2: "b" });
});

test("Sync: an empty list that was really sent still empties the one here", async () => {
    const disk = fakeDisk({ HideDMs_Hidden: [["1", "a"]] });
    const { bringDown } = await sync({ disk, answers: [shelf({ hideDMs: { chats: {} } })] });

    await bringDown();
    assert.deepEqual(disk.data.get("HideDMs_Hidden"), []);
});

test("Sync: a shelf without words keeps the words here", async () => {
    const words = { keywords: [["1", ["word"]]], globalWords: ["all"], allowedChats: ["2"], wordTimes: [], searchOff: ["3"] };
    const disk = fakeDisk({ HideMessages_Hidden: { messages: ["1:2"], ranges: [], channels: [], ...words } });
    const { bringDown } = await sync({ disk, answers: [shelf({ hideMessages: { messages: { 1: ["9"] } } })] });

    await bringDown();
    assert.deepEqual(disk.data.get("HideMessages_Hidden"), { messages: ["1:9"], ranges: [], channels: [], ...words });
});

test("Sync: fakes not moved out of Hide Friends yet survive part of them being replaced", async () => {
    const disk = fakeDisk({ HideFriends_State: { hidden: {}, blocked: { 1: "old" }, friended: { 2: "old" } } });
    const { bringDown } = await sync({ disk, answers: [shelf({ hideFriends: { friended: { 3: "new" } } })] });

    await bringDown();
    assert.deepEqual(disk.data.get("FakeFriends_State"), { blocked: { 1: "old" }, friended: { 3: "new" } });
});

test("Sync: fields of the wrong kind are left out rather than saved", async () => {
    const disk = fakeDisk({ HideDMs_Hidden: [["1", "a"]], FakeMessages_Added: [["1", []]] });
    const answers = [shelf({ hideDMs: { chats: "broken" }, fakeMessages: { messages: { 1: [{ id: "5" }], 2: "broken" } }, hideServers: [] })];
    const { bringDown } = await sync({ disk, answers });

    assert.deepEqual((await bringDown()).applied, ["Fake Messages"]);
    assert.deepEqual(disk.data.get("HideDMs_Hidden"), [["1", "a"]]);
    assert.deepEqual(disk.data.get("FakeMessages_Added"), [["1", [{ id: "5" }]]]);
});

test("Sync: an answer that is not a shelf is never sent over", async () => {
    for (const text of ["{}", "[]", "null", '"hi"', "<html>", '{"data":{}}', '{"data":{"plugins":[]}}', '{"plugins":null}']) {
        const { sendUp, log } = await sync({ disk: fakeDisk({ HideDMs_Hidden: [["1", "a"]] }), answers: [{ status: 200, text }] });
        await assert.rejects(sendUp(), undefined, text);
        assert.equal(log.some(one => one.method === "PUT"), false, text);
    }
});

test("Sync: a new code starts from nothing, whichever way the server says so", async () => {
    for (const answer of [{ status: 404, text: "" }, { status: 200, text: '{"data":null}' }]) {
        const { sendUp, log } = await sync({ disk: fakeDisk({ HideDMs_Hidden: [["1", "a"]] }), answers: [answer] });
        await sendUp();
        assert.deepEqual(log.at(-1).body.plugins, { hideDMs: { chats: { 1: "a" } } });
    }
});

test("Sync: sending keeps everything on the shelf this computer does not know", async () => {
    const text = JSON.stringify({ data: { version: 3, phoneOnly: "kept", plugins: { other: { a: 1 }, hideDMs: { chats: {}, phone: 1 } } } });
    const { sendUp, log } = await sync({ disk: fakeDisk({ HideDMs_Hidden: [["1", "a"]] }), answers: [{ status: 200, text }] });

    await sendUp();
    assert.deepEqual(log.at(-1).body, {
        version: 3, phoneOnly: "kept", from: "desktop",
        plugins: { other: { a: 1 }, hideDMs: { chats: { 1: "a" }, phone: 1 } }
    });
});

test("Sync: reading is tried twice, sending only once, and never two syncs at once", async () => {
    const down = { status: 503, text: "" };
    const first = await sync({ answers: [down, shelf({})] });
    await first.bringDown();
    assert.equal(first.log.length, 2);

    const second = await sync({ answerOf: method => method === "PUT" ? down : shelf({}) });
    await assert.rejects(second.sendUp(), /503/);
    assert.equal(second.log.filter(one => one.method === "PUT").length, 1);

    const third = await sync({ answers: [shelf({})] });
    const going = third.bringDown();
    await assert.rejects(third.bringDown(), /already/);
    await going;
    await third.bringDown();
});

test("Sync: one plugin that cannot be saved does not stop the rest, and is named", async () => {
    const disk = fakeDisk();
    disk.failWrites = 1;
    const { bringDown } = await sync({ disk, answers: [shelf({ hideMessages: { messages: {} }, hideDMs: { chats: { 1: "a" } } })] });

    await assert.rejects(bringDown(), /Could not save Hide Messages\. Synced Hide DMs\./);
    assert.deepEqual(disk.data.get("HideDMs_Hidden"), [["1", "a"]]);
});

test("Sync: badge numbers take null as an answer, and missing as none", async () => {
    const { ADAPTERS, page } = await sync();
    const badges = ADAPTERS.find(one => one.plugin === "FakeNotifications");

    assert.equal(await badges.write({ friends: null }), true);
    assert.deepEqual(page.Vencord.Settings.plugins.FakeNotifications, { friends: null, requests: 6 });
    assert.equal(await badges.write({}), false);
});

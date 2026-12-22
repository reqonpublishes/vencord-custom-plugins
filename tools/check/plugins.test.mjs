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

/** Plugin Hub on a new install: its own defaults, and every plugin enabled and started */
async function newInstall(change = {}) {
    const hubSettings = {};
    const plugins = { PluginHub: hubSettings };
    const started = {};
    const manager = {
        plugins: started,
        startPlugin: plugin => plugin.started = true,
        stopPlugin: plugin => !(plugin.started = false),
        startDependenciesRecursive: () => ({ restartNeeded: false, failures: [] })
    };
    const options = {
        modules: {
            "@api/Settings": {
                Settings: { plugins },
                migratePluginSettings() { },
                definePluginSettings(def) {
                    for (const [name, one] of Object.entries(def)) if ("default" in one) hubSettings[name] ??= one.default;
                    return { store: hubSettings, use: () => hubSettings, def };
                }
            },
            "@webpack/common": { Flux: {} }
        },
        globals: { window: { Vencord: { Plugins: manager }, addEventListener() { }, removeEventListener() { } } }
    };

    await loadPlugin("pluginHub/index.tsx", options);
    Object.assign(hubSettings, change);

    for (const folder of pluginFolders()) {
        const { default: plugin } = await loadPlugin(`${folder}/index.tsx`);
        if (plugin.name !== "PluginHub") plugins[plugin.name] = { enabled: plugin.enabledByDefault };
        started[plugin.name] = { name: plugin.name, started: true };
    }

    const hub = await loadPlugin("pluginHub/hub.ts", options);
    return { hub, hubSettings, on: () => Object.values(started).filter(one => one.started).map(one => one.name).sort() };
}

const FAKE_PLUGINS = ["FakeCalls", "FakeFriends", "FakeMessages", "FakeMod", "FakeNotifications", "FakeTime"];

test("A new install: fakes are off, everything else is on, and so are the usual buttons", async () => {
    const { hub, hubSettings, on } = await newInstall();
    const all = on();

    hub.applyOffList();
    assert.deepEqual(on(), all.filter(name => !FAKE_PLUGINS.includes(name)));
    assert.deepEqual([...hubSettings.shareSkip].sort(), FAKE_PLUGINS);
    assert.deepEqual([hubSettings.menuButtons, hubSettings.hoverButtons], ["always", "ctrl"]);
    assert.equal(hubSettings.shareProtection, true);

    // one switched on stays on, and the lists do not change each other
    assert.equal(hub.setOn("FakeCalls", true), "done");
    hub.applyOffList();
    assert.ok(on().includes("FakeCalls"));
    assert.ok(hubSettings.shareSkip.includes("FakeCalls"));
    assert.ok(hub.FAKES.includes("FakeCalls"));
});

test("A new install's choices never replace ones already made", async () => {
    const { hub, on } = await newInstall({ off: ["HideDMs"] });
    const all = on();
    hub.applyOffList();
    assert.deepEqual(on(), all.filter(name => name !== "HideDMs"));
});

test("Reset puts every plugin back to how it starts", async () => {
    const { hub, hubSettings, on } = await newInstall();
    hub.applyOffList();
    const start = on();

    hub.setOn("FakeCalls", true);
    hub.setOn("HideDMs", false);
    hub.setOn("Bookmarks", false);
    assert.notDeepEqual(on(), start);

    assert.deepEqual(hub.resetOn(), []);
    assert.deepEqual(on(), start);
    assert.deepEqual([...hubSettings.off].sort(), FAKE_PLUGINS);
});

test("Cloud Sync is not one of the plugins Turn Off and screen shares are about", async () => {
    const { hub, on } = await newInstall();
    assert.equal(hub.ENTRIES.find(entry => entry.plugin === "CloudSync").section, "sync");
    hub.flipAll([]);
    assert.ok(on().includes("CloudSync") && on().includes("Bookmarks"));
});

test("Turn On brings back what was on, and never fakes nobody turned on", async () => {
    const { hub, on } = await newInstall();
    hub.applyOffList();
    const usual = on();

    const { remember } = hub.flipAll([]);
    assert.ok(!on().some(name => name.startsWith("Hide") || name.startsWith("Inspect")));
    hub.flipAll(remember);
    assert.deepEqual(on(), usual);

    hub.flipAll([]);
    hub.flipAll([]);
    assert.deepEqual(on(), usual, "with nothing to bring back");

    hub.setOn("FakeTime", true);
    hub.flipAll(hub.flipAll([]).remember);
    assert.ok(on().includes("FakeTime"), "one that was on comes back");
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
    const store = await loadPlugin("bookmarks/store.ts", { modules: { "@api/DataStore": disk, "@webpack/common": { UserStore: { getUser() { } } } } });

    const loading = store.load();
    store.add({ id: "2", username: "new" });
    open();
    await loading;
    await wait(5);

    assert.deepEqual(store.all().map(one => one.id), ["1", "2"]);
    assert.deepEqual(disk.data.get("Bookmarks_People").map(one => one.id), ["1", "2"]);
});

test("Bookmarks: the newest real name is written down, never one Inspect Profiles made up", async () => {
    const disk = fakeDisk({ Bookmarks_People: ["1", "2"].map(id => ({ id, username: "old", name: "Old", avatar: null, addedAt: 1 })) });
    const plugins = { InspectProfiles: { started: true, realUser: id => id === "1" ? { id, username: "new", globalName: "Real", avatar: "a" } : undefined } };
    const store = await loadPlugin("bookmarks/store.ts", {
        modules: { "@api/DataStore": disk, "@webpack/common": { UserStore: { getUser: id => ({ id, username: "fake", globalName: "Fake" }) } } },
        globals: { Vencord: { Plugins: { plugins } } }
    });

    await store.load();
    store.refresh();
    await wait(5);
    assert.deepEqual(disk.data.get("Bookmarks_People"), [
        { id: "1", username: "new", name: "Real", avatar: "a", addedAt: 1 },
        { id: "2", username: "old", name: "Old", avatar: null, addedAt: 1 }
    ]);

    const { writes } = disk;
    store.refresh();
    await wait(5);
    assert.equal(disk.writes, writes, "nothing changed, so nothing is saved");
});

test("Fake Notifications: a badge of 0 still leaves a way to real message requests", async () => {
    const { default: plugin } = await loadPlugin("fakeNotifications/index.tsx");
    const store = (shown, real) => ({ getMessageRequestsCount: () => shown, vcRealRequestsCount: () => real });

    assert.equal(plugin.waiting(store(0, 3)), 3);
    assert.equal(plugin.waiting(store(5, 0)), 5);
    assert.equal(plugin.waiting(store(0, 0)), 0);
    assert.equal(plugin.waiting({ getMessageRequestsCount: () => 2 }), 2);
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
    known.catchUp(true, hide, () => { });
    assert.equal(disk.writes, 0);

    open();
    await loading;
    known.catchUp(true, hide, () => { });
    assert.deepEqual(hidden, ["2"]);
});

test("Known lists: a DM the share hid and you opened is not hidden again when it comes back", async () => {
    const disk = fakeDisk({ HideDMs_Known: ["1"] });
    const win = { vcShareHideNew: true };
    const { knownList } = await loadPlugin("hideDMs/known.ts", { modules: { "@api/DataStore": disk }, globals: { window: win } });

    let list = ["1"];
    const hiddenNow = new Set();
    const hide = ids => (ids.forEach(id => hiddenNow.add(id)), ids);
    const known = knownList("HideDMs_Known", () => list, id => hiddenNow.has(id));

    await known.load();
    known.catchUp(false, hide, () => { });

    // somebody new messages you mid-share: hidden
    list = ["1", "2"];
    known.arrived(hide);
    assert.ok(hiddenNow.has("2"));

    // you open it, so it is shown and Discord puts it back on the list
    hiddenNow.delete("2");
    known.arrived(hide);
    assert.ok(!hiddenNow.has("2"), "opening it is seeing it");

    // and somebody else new is still hidden
    list = ["1", "2", "3"];
    known.arrived(hide);
    assert.ok(hiddenNow.has("3"));
});

test("Known lists: what a share hid is shown again after a reload in the middle of it", async () => {
    const disk = fakeDisk({ HideDMs_Known: ["1"] });
    const hiddenNow = new Set();
    const hide = ids => (ids.forEach(id => hiddenNow.add(id)), ids);
    const show = ids => ids.forEach(id => hiddenNow.delete(id));
    const run = async sharing => {
        const { knownList } = await loadPlugin("hideDMs/known.ts", { modules: { "@api/DataStore": disk }, globals: { window: { vcShareHideNew: sharing } } });
        const known = knownList("HideDMs_Known", () => ["1", "2", "3"], id => hiddenNow.has(id));
        await known.load();
        known.catchUp(false, hide, show);
        await wait(5);
    };

    disk.data.set("HideDMs_Known", ["1", "3"]);
    hiddenNow.add("3"); // hidden by hand
    await run(true);
    assert.deepEqual([...hiddenNow], ["3", "2"]);
    await run(true);
    assert.deepEqual([...hiddenNow], ["3", "2"], "still sharing: still hidden");
    await run(false);
    assert.deepEqual([...hiddenNow], ["3"]);
});

test("Known lists: a server joined during a share is not hidden, and one hidden before comes back", async () => {
    // 2 was hidden by you; 3 by a share, before this was written down
    const disk = fakeDisk({ HideServers_Known: ["1", "2"] });
    const { knownList } = await loadPlugin("hideServers/known.ts", { modules: { "@api/DataStore": disk }, globals: { window: { vcShareHideNew: true } } });

    let list = ["1", "2", "3"];
    const hiddenNow = new Set(["2", "3"]);
    const hide = ids => (ids.forEach(id => hiddenNow.add(id)), ids);
    const known = knownList("HideServers_Known", () => list, id => hiddenNow.has(id), false);

    await known.load();
    known.catchUp(false, hide, ids => ids.forEach(id => hiddenNow.delete(id)));
    assert.deepEqual([...hiddenNow], ["2"]);

    list = ["1", "2", "3", "4"];
    known.arrived(hide);
    assert.deepEqual([...hiddenNow], ["2"]);
    known.leave();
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

async function friends({ saved = {}, actions, file = "fakeFriends/friends.ts", globals = {}, disk = fakeDisk(saved), interceptors = [] } = {}) {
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
                FluxDispatcher: { addInterceptor: one => void interceptors.push(one), dispatch: action => void shown.push(action) },
                RelationshipStore: { getMutableRelationships: () => new Map([["9", 1]]), getNickname: () => null, getSince: () => null },
                UserStore: { getUser: () => null, getCurrentUser: () => ({ id: "me" }) }
            }
        },
        globals
    });
    return { engine, actions, calls, shown, disk };
}

test("Hide Friends: a hide is never announced as somebody removing you, and a real removal is", async () => {
    const told = [];
    const notifier = { started: true, removeFriend: id => void told.push(id) };
    const interceptors = [];
    const { engine } = await friends({ file: "hideFriends/friends.ts", interceptors, globals: { Vencord: { Plugins: { plugins: { RelationshipNotifier: notifier } } } } });
    await engine.load("hide");
    engine.attach("hide");
    assert.equal(interceptors.length, 1);

    const remove = (id, more) => interceptors[0]({ type: "RELATIONSHIP_REMOVE", relationship: { id, type: 1 }, ...more });
    assert.equal(remove("1", { __vcHideFriends: true }), false);
    remove("2", { __vcHideFriends: true });
    remove("3");
    assert.deepEqual(told, ["1", "2"]);

    notifier.started = false;
    remove("4", { __vcHideFriends: true });
    assert.deepEqual(told, ["1", "2"], "one that is off would hold on to it, and miss a real removal later");
});

test("Hide DMs: hiding a group is never announced as being removed from it", async () => {
    const told = [];
    const plugins = { RelationshipNotifier: { started: true, removeGroup: id => void told.push(id) } };
    const { noteReal } = await loadPlugin("hideDMs/store.ts", { globals: { Vencord: { Plugins: { plugins } } } });

    noteReal({ type: "CHANNEL_DELETE", channel: { id: "1", type: 3 }, __vcHideDMs: true });
    noteReal({ type: "CHANNEL_DELETE", channel: { id: "2", type: 1 }, __vcHideDMs: true });
    noteReal({ type: "CHANNEL_CREATE", channel: { id: "3", type: 3 }, __vcHideDMs: true });
    noteReal({ type: "CHANNEL_DELETE", channel: { id: "4", type: 3 } });
    assert.deepEqual(told, ["1"]);
});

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
        assert.equal(engine.problem("fake"), "", "it is tried again without a word");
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

// ---------------------------------------------------------------- nothing made up reaches Discord

/** The guard, with Discord's request object and one chat: real 100 and 300, made up 200 and 400 */
async function guard({ api, loaded = ["100", "200", "300", "400"], file = "fakeMessages/guard.ts", page = {} } = {}) {
    const sent = [];
    const real = {};
    if (!api) {
        api = {};
        for (const method of ["get", "post", "put", "patch", "del"]) {
            api[method] = real[method] = async request => {
                sent.push([method, request]);
                return { ok: true, status: 200, body: { token: "new" } };
            };
        }
    }

    const made = await loadPlugin(file, {
        modules: { "@webpack/common": { RestAPI: api, MessageStore: { getMessages: () => ({ _array: loaded.map(id => ({ id })) }) } } },
        globals: { window: page }
    });
    const removed = [];
    for (const id of ["200", "400"]) made.noteFake(id, () => removed.push(id));
    return { ...made, api, real, sent, removed };
}

const inChat = rest => "/channels/10/messages" + rest;

test("Guard: real requests go exactly as they were", async () => {
    const { guarded, api, sent } = await guard();
    assert.equal(guarded(), true);

    const requests = [
        ["post", { url: inChat("/300/ack"), body: { token: "t" } }],
        ["put", { url: inChat("/300/reactions/x/@me") }],
        ["post", { url: inChat(""), body: { content: "200", message_reference: { message_id: "300" } } }],
        ["get", { url: inChat(""), query: { before: "100", limit: 50 } }],
        ["post", { url: "/read-states/ack-bulk", body: { read_states: [{ channel_id: "10", message_id: "300" }] } }],
        ["get", "/users/@me"],
        ["del", { url: inChat("/2000") }]
    ];
    for (const [method, request] of requests) await api[method](request);
    sent.forEach(([, request], i) => assert.equal(request, requests[i][1], "the very same object"));
    assert.equal(sent.length, requests.length);
});

test("Guard: a chat is marked as read up to the real message", async () => {
    const { guarded, api, sent } = await guard();
    guarded();
    const request = { url: inChat("/400/ack"), body: { token: "t" }, oldFormErrors: true };

    assert.equal((await api.post(request)).body.token, "new");
    assert.deepEqual(sent, [["post", { ...request, url: inChat("/300/ack") }]]);
    assert.equal(request.url, inChat("/400/ack"), "Discord's own copy is left as it was");

    await api.post({ url: "/read-states/ack-bulk", body: { read_states: [{ channel_id: "10", message_id: "400" }, { channel_id: "11", message_id: "5" }] } });
    assert.deepEqual(sent[1][1].body.read_states, [{ channel_id: "10", message_id: "300" }, { channel_id: "11", message_id: "5" }]);

    const alone = await guard({ loaded: ["200", "400"] });
    alone.guarded();
    assert.equal((await alone.api.post(request)).body.token, "t");
    assert.equal((await alone.api.post({ url: "/read-states/ack-bulk", body: { read_states: [{ channel_id: "10", message_id: "400" }] } })).ok, true);
    assert.deepEqual(alone.sent, [], "with nothing real to name, nothing is sent");
});

test("Guard: reactions, pins and deletes stay here, and everything else is refused", async () => {
    const { guarded, api, sent, removed } = await guard();
    guarded();

    for (const [method, url] of [["put", inChat("/200/reactions/x/@me")], ["del", inChat("/200/reactions/x/@me")], ["put", "/channels/10/pins/200"], ["put", inChat("/pins/200")]]) {
        assert.equal((await api[method]({ url })).status, 204, url);
    }
    assert.deepEqual(removed, []);
    await api.del({ url: inChat("/200") });
    assert.deepEqual(removed, ["200"], "a fake call deleted is really gone");

    const refused = [
        ["patch", { url: inChat("/200"), body: { content: "x" } }],
        ["post", { url: inChat("/200/threads"), body: { name: "x" } }],
        ["get", { url: inChat("/200") }],
        ["get", { url: "/somewhere?message=200" }],
        ["get", { url: "/somewhere", query: { message_id: "200" } }],
        ["post", { url: "/channels/11/messages", body: { message_reference: { type: 1, message_id: "400" } } }],
        ["post", { url: "/report", body: { a: [{ b: { c: "200" } }] } }]
    ];
    for (const [method, request] of refused) await assert.rejects(api[method](request), { status: 404 }, JSON.stringify(request));
    assert.deepEqual(sent, []);

    let answer;
    await api.put({ url: inChat("/200/reactions/x/@me") }, one => answer = one);
    assert.equal(answer.status, 204, "Discord's older way of waiting");
});

test("Guard: more of a chat is asked for from the real message beside a made up one", async () => {
    const { guarded, api, sent } = await guard();
    guarded();
    const query = async one => (await api.get({ url: inChat(""), query: one }), sent.at(-1)[1].query);

    assert.deepEqual(await query({ before: "200", limit: 50 }), { before: "300", limit: 50 });
    assert.deepEqual(await query({ after: "400" }), { after: "300" });
    assert.deepEqual(await query({ around: "200" }), { around: "100" });
    assert.deepEqual(await query({ before: "400", limit: 50 }), { limit: 50 }, "nothing real is newer, so the newest page");
});

test("Guard: when it cannot check a request, only one with nothing made up in it goes", async () => {
    const { guarded, api, sent } = await guard();
    guarded();
    const broken = extra => ({ url: inChat("/400/ack"), get body() { throw new Error("no"); }, ...extra });
    await assert.rejects(api.post(broken()));
    assert.deepEqual(sent, []);
});

test("Guard: all of it goes in or none, and both plugins share one", async () => {
    const methods = () => Object.fromEntries(["get", "post", "put", "patch", "del"].map(name => [name, () => { }]));

    const frozen = Object.freeze(methods());
    assert.equal((await guard({ api: frozen })).guarded(), false);
    assert.equal((await guard({ api: { get() { } } })).guarded(), false);

    const half = methods();
    const before = { ...half };
    Object.defineProperty(half, "del", { value: half.del, writable: false });
    assert.equal((await guard({ api: half })).guarded(), false);
    assert.deepEqual({ ...half }, before, "what did go in is taken out");

    const page = {};
    const a = await guard({ page });
    const b = await guard({ page, api: a.api, file: "fakeCalls/guard.ts" });
    a.guarded();
    const { post } = a.api;
    assert.equal(b.guarded(), true);
    assert.equal(a.api.post, post, "not put in twice");
});

test("Guard: when Discord is not ready, it is tried again quietly, and only while wanted", async () => {
    const api = {};
    const { whenGuarded } = await guard({ api });
    const ran = [];
    let wanted = true;

    whenGuarded(() => true, () => ran.push("a"), 5);
    whenGuarded(() => wanted, () => ran.push("b"), 5);
    await wait(40);
    assert.deepEqual(ran, []);

    wanted = false;
    for (const name of ["get", "post", "put", "patch", "del"]) api[name] = () => { };
    await wait(150);
    assert.deepEqual(ran, ["a"]);

    whenGuarded(() => true, () => ran.push("c"));
    assert.deepEqual(ran, ["a", "c"], "at once when it is in already");
});

test("Fake Friends: fakes turn up by themselves once they can be shown safely", async () => {
    const actions = { addRelationship: null };
    const timers = [];
    const { engine, shown } = await friends({ actions, globals: { setTimeout: (run, ms) => timers.push({ run, ms }), clearTimeout() { } } });
    await engine.load("fake");
    engine.fakeAs("1", "incoming");
    engine.attach("fake");

    // long past the half a minute it used to give up after
    const waits = [];
    for (let i = 0; i < 25; i++) {
        const { run, ms } = timers.pop();
        waits.push(ms);
        run();
    }
    assert.deepEqual(shown, []);
    assert.deepEqual([waits[0], Math.max(...waits)], [2000, 30000]);

    actions.addRelationship = actions.removeRelationship = () => { };
    timers.pop().run();
    assert.equal(engine.isOn("fake"), true);
    assert.equal(shown.length, 1);
});

// ---------------------------------------------------------------- presets

async function presets(saved = {}) {
    const disk = fakeDisk({ InspectProfiles_State: { profiles: {}, presets: {}, switcher: [], ...saved } });
    const store = await loadPlugin("inspectProfiles/store.ts", { modules: { "@api/DataStore": disk } });
    await store.load();
    return { store, disk };
}

test("Presets: renaming keeps what is in it and its place, and never takes another's name", async () => {
    const { store, disk } = await presets({ presets: { A: { bio: "a" }, B: { bio: "b" }, C: { bio: "c" } }, switcher: ["C", "A", "B"] });

    assert.equal(store.renamePreset("A", "  New   name "), "renamed");
    assert.deepEqual(store.presetCalled("New name"), { bio: "a" });
    assert.equal(store.presetCalled("A"), undefined);
    assert.deepEqual(store.switcherNames(), ["C", "New name", "B"]);

    assert.equal(store.renamePreset("B", "C"), "taken");
    assert.equal(store.renamePreset("B", "   "), "unnamed");
    assert.equal(store.renamePreset("gone", "D"), "unnamed");
    assert.equal(store.renamePreset("B", "B"), "renamed");
    await wait(5);
    assert.deepEqual(disk.data.get("InspectProfiles_State").presets, { "New name": { bio: "a" }, B: { bio: "b" }, C: { bio: "c" } });
});

test("Presets: one that names itself never goes over another", async () => {
    const long = "x".repeat(40);
    const { store } = await presets({ presets: { Sam: { bio: "a" }, "Sam 2": { bio: "b" }, [long]: { bio: "c" } } });

    assert.equal(store.freeName("Sam", { bio: "new" }), "Sam 3");
    assert.equal(store.freeName("Sam", { bio: "b", pronouns: undefined }), "Sam 2", "the very same look again");
    assert.equal(store.freeName("Alex", {}), "Alex");
    assert.equal(store.freeName("constructor", {}), "constructor");

    const next = store.freeName(long, {});
    assert.ok(next.length <= 40 && next.endsWith(" 2"));
    assert.equal(store.savePreset(next, { bio: "d" }), "saved");
    assert.deepEqual(store.presetCalled(next), { bio: "d" });
});

test("Presets: knows which is worn, and whether a look can be had again", async () => {
    const { store } = await presets({ presets: { A: { bio: "a" } }, profiles: { me: { bio: "a" } } });
    assert.equal(store.isWearing("me", "A"), true);
    assert.equal(store.isPreset(store.lookFor("me")), true);

    store.setLook("me", { bio: "made by hand" });
    assert.equal(store.isWearing("me", "A"), false);
    assert.equal(store.isPreset(store.lookFor("me")), false);
    assert.equal(store.isWearing("nobody", "A"), false);
    assert.equal(store.isWearing("nobody", "gone"), false);
});

/** Enough of a conversation Discord holds for placeIn.ts: what is on screen, and nothing set aside */
function heldChat(messages) {
    const stretch = () => ({ _messages: [], _map: {}, has: () => false });
    return {
        ready: true,
        hasMoreBefore: false,
        hasMoreAfter: false,
        _array: messages,
        _map: Object.fromEntries(messages.map(message => [message.id, message])),
        _before: stretch(),
        _after: stretch(),
        mutate(change) {
            const next = heldChat([...this._array]);
            change(next);
            return next;
        },
        receiveMessage(raw) {
            return this.mutate(next => {
                next._array.push(raw);
                next._map[raw.id] = raw;
            });
        },
        get(id) {
            return this._map[id];
        }
    };
}

for (const [plugin, add, one] of [
    ["fakeMessages", "addMessage", { channelId: "10", authorId: "1", content: "x", sentAt: 1.7e12 }],
    ["fakeCalls", "addCall", { channelId: "10", authorId: "1", startedAt: 1.7e12, endedAt: null, participants: [] }]
]) {
    test(`${plugin}: only on screen behind the guard, and still known once removed`, async () => {
        for (const works of [true, false]) {
            const shown = [];
            const sent = [];
            const api = Object.fromEntries(["get", "post", "put", "patch", "del"].map(name => [name, async request => void sent.push(request)]));
            const store = await loadPlugin(plugin + "/store.ts", {
                modules: {
                    "@api/DataStore": fakeDisk(),
                    "@api/Settings": { definePluginSettings: () => ({ store: { persist: true } }) },
                    "@webpack/common": {
                        RestAPI: works ? api : Object.freeze(api),
                        Flux: {},
                        FluxDispatcher: { dispatch() { } },
                        MessageStore: { getMessages: () => ({ _array: [{ id: "5" }] }), emitChange() { } },
                        MessageCache: { get: () => heldChat([{ id: "5" }]), commit: chat => void shown.push(chat) },
                        SelectedChannelStore: { getChannelId: () => "10" },
                        ChannelStore: { getChannel: () => null },
                        UserStore: { getUser: () => null, getCurrentUser: () => ({ id: "me" }) }
                    }
                }
            });
            store.setRunning(true);
            await store.load();
            const { id } = store[add](one);

            const page = { type: "LOAD_MESSAGES_SUCCESS", channelId: "10", messages: [{ id: "5" }] };
            store.interceptor(page);
            assert.equal(shown.length, works ? 1 : 0);
            if (works) assert.deepEqual(shown[0]._array.map(message => message.id), ["5", id], "put in where its date puts it");
            assert.equal(page.messages.length, works ? 2 : 1);
            assert.equal(store.problem(), "");
            if (!works) continue;

            await api.del({ url: inChat("/" + id) });
            assert.equal(store.countIn("10"), 0, "deleting it takes it away for good");
            await api.post({ url: inChat(`/${id}/ack`), body: {} });
            assert.deepEqual(sent.map(request => request.url), [inChat("/5/ack")], "Discord was still holding its id");
        }
    });
}

test("Extra searches and leaving a call are off in a new install", async () => {
    for (const [file, name] of [["hideMessages/settings.ts", "fillSearch"], ["inspectProfiles/index.tsx", "leaveCall"]]) {
        const defs = [];
        await loadPlugin(file, {
            modules: {
                "@api/Settings": {
                    Settings: { plugins: {} },
                    migratePluginSettings() { },
                    definePluginSettings: def => (defs.push(def), { store: {}, use: () => ({}) })
                }
            }
        });
        assert.equal(defs.find(def => name in def)[name].default, false, name);
    }
});

// ---------------------------------------------------------------- putting two devices together

test("Merge: additions and removals on both sides are all kept", async () => {
    const { merge } = await loadPlugin("cloudSync/merge.ts");
    const chats = (...ids) => ({ chats: Object.fromEntries(ids.map(id => [id, "n" + id])) });

    assert.deepEqual(merge(chats(1, 2, 3), chats(2, 3, 4), chats(1, 3, 5)), chats(3, 4, 5));
    assert.deepEqual(merge(null, chats(1), chats(2)), chats(1, 2), "nothing to go by, so nothing is taken off");

    const ids = (...list) => ({ messages: { 10: list } });
    assert.deepEqual(merge(ids("1", "2"), ids("2", "3"), ids("1", "2", "4")), { messages: { 10: ["2", "4", "3"] } });
    // the last one in a chat unhidden here, another hidden in it there
    assert.deepEqual(merge(ids("1"), { messages: {} }, ids("1", "2")), ids("2"));
    assert.deepEqual(merge(ids("1"), { messages: {} }, ids("1")), { messages: {} });
});

test("Merge: the same thing changed on both sides", async () => {
    const { merge } = await loadPlugin("cloudSync/merge.ts");
    const edit = (content, more) => ({ edits: { 1: { content, ...more } } });

    assert.deepEqual(merge(edit("a"), edit("b"), edit("c")), edit("b"), "this device's is kept");
    assert.deepEqual(merge(edit("a"), edit("a"), edit("c")), edit("c"));
    assert.deepEqual(merge(edit("a"), { edits: {} }, edit("c")), edit("c"), "taken off here, changed there");
    assert.deepEqual(merge(edit("a"), edit("b"), { edits: {} }), edit("b"), "changed here, taken off there");
    assert.deepEqual(merge(edit("a", { by: "p" }), edit("b"), edit("a", { by: "p" })), edit("b", { by: "p" }), "what only the phone knows stays");
    assert.deepEqual(merge(edit("a", { at: 1 }), edit("b", { at: 1 }), edit("a", { at: 2 })), edit("b", { at: 2 }));
});

test("Merge: lists of things with ids, stretches, and time frames", async () => {
    const { merge } = await loadPlugin("cloudSync/merge.ts");
    const one = (id, content = "x") => ({ id, content });
    const list = (...items) => ({ messages: { 10: items } });

    assert.deepEqual(merge(list(one("9")), list(one("9"), one("100")), list(one("9", "new"), one("20"))), list(one("9", "new"), one("20"), one("100")));
    assert.deepEqual(merge(list(one("9")), list(one("9", "mine")), list(one("9", "theirs"))), list(one("9", "mine")), "never the same id twice");

    const ranges = (...all) => ({ ranges: { 10: all } });
    assert.deepEqual(merge(ranges(["1", "5"]), ranges(["1", "5"], ["7", "8"]), ranges()), ranges(["7", "8"]));

    const time = span => ({ wordTimes: { "*|a": span } });
    assert.deepEqual(merge(time([1, null]), time([1, 5]), time([1, null])), time([1, 5]), "a time frame is changed whole");
    assert.deepEqual(merge(time([1, null]), time([1, null]), { wordTimes: {} }), { wordTimes: {} });
});

test("Merge: a field one side does not keep, badge numbers, and odd keys", async () => {
    const { merge } = await loadPlugin("cloudSync/merge.ts");

    assert.deepEqual(merge({ a: { 1: 1 }, b: { 1: 1 } }, { a: { 1: 1 } }, { b: { 1: 1 } }), { a: { 1: 1 }, b: { 1: 1 } });
    assert.deepEqual(merge({ friends: 5 }, { friends: null }, { friends: 5 }), { friends: null }, "put back to the real number");
    assert.deepEqual(merge(null, { friends: null }, { friends: 5 }), { friends: 5 });
    assert.deepEqual(merge({ friends: 5 }, { friends: 5 }, { friends: -2 }), { friends: -2 });

    const odd = JSON.parse('{"chats":{"__proto__":{"x":1},"constructor":"n"}}');
    const merged = merge(null, { chats: {} }, odd);
    assert.deepEqual(Object.keys(merged.chats).sort(), ["__proto__", "constructor"]);
    assert.equal({}.x, undefined);
});

test("Merge: undoing the last few is kept, and a whole list suddenly gone is not", async () => {
    const { merge } = await loadPlugin("cloudSync/merge.ts");
    const chats = n => ({ chats: Object.fromEntries(Array.from({ length: n }, (_, i) => [i + 1, "n"])) });

    for (const n of [1, 2, 3]) {
        assert.deepEqual(merge(chats(n), chats(0), chats(n)), chats(0));
        assert.deepEqual(merge(chats(n), chats(n), chats(0)), chats(0));
    }
    assert.deepEqual(merge(chats(4), chats(0), chats(4)), chats(4));
    assert.deepEqual(merge(chats(4), chats(4), chats(0)), chats(4));
    assert.deepEqual(merge(chats(4), chats(1), chats(4)), chats(1), "not gone, only fewer");
});

test("Merge: a person faked two ways stays the way this device has them", async () => {
    const { oneFakeEach } = await loadPlugin("cloudSync/merge.ts");
    const merged = { friended: { 1: "a", 2: "b" }, blocked: { 1: "a" }, pending: {}, incoming: {}, hidden: { 1: "a" } };

    assert.deepEqual(oneFakeEach(merged, { blocked: { 1: "a" } }), { ...merged, friended: { 2: "b" } });
    assert.deepEqual(oneFakeEach(merged, {}), { ...merged, blocked: {} });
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
        if (answerOf) return answerOf(method, body && JSON.parse(body), url);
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

/** Cloud Sync's file, with Vencord's settings as they would be on this computer */
async function fileOf(saved, settings, { failData = false } = {}) {
    const data = new Map(Object.entries(saved));
    const now = { settings, quickCss: "mine" };
    const order = [];
    const file = await loadPlugin("cloudSync/file.ts", {
        modules: {
            "@api/DataStore": {
                entries: async () => [...data],
                del: async key => void (order.push("forget"), data.delete(key)),
                async setMany(all) {
                    if (failData) throw new Error("write failed");
                    order.push("data");
                    for (const [key, value] of all) data.set(key, value);
                }
            },
            "@api/SettingsSync/offline": {
                exportSettings: async () => JSON.stringify(now),
                importSettings: async text => void (order.push("settings"), Object.assign(now, JSON.parse(text)))
            }
        }
    });
    return { ...file, data, now, order };
}

test("File: everything comes back on another Discord, pictures too, and each keeps its own code", async () => {
    const bytes = new Uint8Array(70_000).map((_, i) => i % 256);
    const from = await fileOf({
        InspectProfiles_Image_a: new Blob([bytes], { type: "image/webp" }),
        InspectProfiles_State: { presets: { constructor: { bio: "odd name" } } },
        InspectMessages_Edits: new Map([["1", { content: "text" }]]),
        Bookmarks_People: [{ id: "1" }],
        InspectProfiles_ShopList: "only a cache",
        CloudSync_Base: { code: "secret-code-secret" },
        SomebodyElse_Token: "not ours"
    }, { cloud: { url: "theirs" }, plugins: { CloudSync: { enabled: true, link: "secret-code-secret" }, A: { enabled: true } } });

    const text = await from.makeFile();
    for (const part of ["secret-code", "not ours", "only a cache", "theirs"]) assert.equal(text.includes(part), false, part);

    const to = await fileOf({ HideDMs_Hidden: ["kept"], CloudSync_Base: { old: true } },
        { cloud: { url: "here" }, plugins: { CloudSync: { link: "my-own-code-here" }, B: { enabled: true } } });
    await to.useFile(text);

    const picture = to.data.get("InspectProfiles_Image_a");
    assert.equal(picture.type, "image/webp");
    assert.deepEqual(new Uint8Array(await picture.arrayBuffer()), bytes);
    assert.deepEqual(to.data.get("InspectMessages_Edits"), new Map([["1", { content: "text" }]]));
    assert.deepEqual(to.data.get("InspectProfiles_State"), { presets: { constructor: { bio: "odd name" } } });
    assert.deepEqual(to.data.get("HideDMs_Hidden"), ["kept"], "a file with nothing for a plugin leaves it alone");
    assert.equal(to.data.has("CloudSync_Base"), false, "or the next sync would take things off the cloud");
    assert.deepEqual(to.now.settings, { cloud: { url: "here" }, plugins: { CloudSync: { enabled: true, link: "my-own-code-here" }, A: { enabled: true } } });
    assert.deepEqual(to.order, ["forget", "settings", "data"]);
});

test("File: one that is not right changes nothing", async () => {
    const good = { customPlugins: 1, settings: { plugins: {} }, quickCss: "", data: {} };
    const bad = [
        "", "[]", "null", "{}", JSON.stringify({ settings: {}, quickCss: "" }),
        JSON.stringify({ ...good, customPlugins: 2 }), JSON.stringify({ ...good, data: [] }), JSON.stringify({ ...good, settings: { plugins: [] } }),
        JSON.stringify({ ...good, data: { InspectProfiles_Image_a: { __vcKind: "blob", type: "", data: "***" } } })
    ];
    for (const text of bad) {
        const { useFile, order } = await fileOf({ HideDMs_Hidden: ["kept"] }, { plugins: {} });
        await assert.rejects(useFile(text), undefined, text);
        assert.deepEqual(order, [], text);
    }

    const other = await fileOf({}, { plugins: {} });
    await other.useFile(JSON.stringify({ ...good, data: { SomebodyElse_Token: "x", CloudSync_Base: {} } }));
    assert.deepEqual([...other.data.keys()], [], "only what belongs to these plugins is ever saved");
});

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
        version: 3, phoneOnly: "kept", from: "desktop", merges: true,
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

/** A sync server the way ours works, that can be made to misbehave */
function fakeServer({ revs = true } = {}) {
    const server = { held: null, rev: 0, puts: 0, before: null, loseAnswer: false };

    server.answer = async (method, body, url) => {
        if (method === "GET") {
            return server.held
                ? { status: 200, text: JSON.stringify({ at: "now", ...revs && { rev: "r" + server.rev }, data: server.held }) }
                : { status: 404, text: "{}" };
        }

        await server.before?.();
        const only = new URL(url).searchParams.get("if");
        if (revs && only !== null && only !== (server.held ? "r" + server.rev : "none")) return { status: 412, text: "{}" };

        server.held = body;
        server.rev++;
        server.puts++;

        if (server.loseAnswer) {
            server.loseAnswer = false;
            return { status: 0, text: "lost" };
        }
        return { status: 200, text: "{}" };
    };
    return server;
}

/** A computer with hidden DMs, joined to a server */
async function computer(server, ...chats) {
    const disk = fakeDisk({ HideDMs_Hidden: chats.map(id => [id, "n" + id]) });
    const made = await sync({ disk, answerOf: server.answer });
    return {
        ...made,
        has: () => disk.data.get("HideDMs_Hidden").map(([id]) => id).sort(),
        set: (...ids) => disk.data.set("HideDMs_Hidden", ids.map(id => [id, "n" + id]))
    };
}

test("Two-way sync: hours apart, what each device added and took off reaches both", async () => {
    const server = fakeServer();
    const a = await computer(server, "1", "2");
    const b = await computer(server);

    await a.syncNow();
    await b.syncNow();
    assert.deepEqual(b.has(), ["1", "2"]);

    a.set("2", "3");
    b.set("1", "2", "4");
    await a.syncNow();
    await b.syncNow();
    await a.syncNow();
    assert.deepEqual(a.has(), ["2", "3", "4"]);
    assert.deepEqual(b.has(), ["2", "3", "4"]);
});

test("Two-way sync: at the same moment, the second starts again from what the first sent", async () => {
    const server = fakeServer();
    const a = await computer(server, "1");
    const b = await computer(server, "2");

    server.before = async () => {
        server.before = null;
        await b.syncNow();
    };
    await a.syncNow();
    assert.deepEqual(a.has(), ["1", "2"]);

    // the same for Upload, which must not go over what it does not own
    server.before = async () => {
        server.before = null;
        server.held = { ...server.held, plugins: { ...server.held.plugins, other: { kept: 1 } } };
        server.rev++;
    };
    await a.sendUp();
    assert.deepEqual(server.held.plugins.other, { kept: 1 });
});

test("Two-way sync: gives up rather than going over somebody, and changes nothing here", async () => {
    const server = fakeServer();
    const a = await computer(server, "1");
    server.held = { version: 1, plugins: { hideDMs: { chats: { 9: "n9" } } } };
    server.before = () => void server.rev++;

    await assert.rejects(a.syncNow(), /Another device/);
    assert.equal(server.puts, 0);
    assert.deepEqual(a.has(), ["1"]);
});

test("Two-way sync: an answer that is lost after the send landed does no harm", async () => {
    const server = fakeServer();
    const a = await computer(server, "1");
    const b = await computer(server, "2");
    await b.syncNow();

    server.loseAnswer = true;
    await assert.rejects(a.syncNow());
    assert.deepEqual(a.has(), ["1"]);

    await a.syncNow();
    assert.deepEqual(a.has(), ["1", "2"]);
    assert.deepEqual(Object.keys(server.held.plugins.hideDMs.chats).sort(), ["1", "2"]);
});

test("Two-way sync: a change made while it is sending is kept, and goes up next time", async () => {
    const server = fakeServer();
    const a = await computer(server, "1", "2");
    const b = await computer(server, "3");
    await b.syncNow();

    server.before = () => {
        server.before = null;
        a.set("2", "4");
    };
    await a.syncNow();
    assert.deepEqual(a.has(), ["2", "3", "4"]);

    await a.syncNow();
    assert.deepEqual(Object.keys(server.held.plugins.hideDMs.chats).sort(), ["2", "3", "4"]);
});

test("Two-way sync: an upload from an older app takes nothing off here", async () => {
    const server = fakeServer();
    const a = await computer(server, "1", "2");
    await a.syncNow();

    // rebuilt from scratch, the way the older phone app does, so without the mark
    server.held = { version: 1, from: "phone", plugins: { hideDMs: { chats: { 5: "n5" } } } };
    server.rev++;
    await a.syncNow();
    assert.deepEqual(a.has(), ["1", "2", "5"]);
    assert.equal(server.held.merges, true);
});

test("Two-way sync: what was remembered for another code is not used", async () => {
    const server = fakeServer();
    const a = await computer(server, "1", "2");
    await a.syncNow();

    a.disk.data.set("CloudSync_Base", { ...a.disk.data.get("CloudSync_Base"), code: "another-code-entirely" });
    server.held = { version: 1, merges: true, plugins: { hideDMs: { chats: { 1: "n1" } } } };
    server.rev++;
    await a.syncNow();
    assert.deepEqual(a.has(), ["1", "2"]);
});

test("Two-way sync: Download throws away changes here, and a sync after it does not bring them back", async () => {
    const server = fakeServer();
    const a = await computer(server, "1", "2");
    await a.syncNow();

    a.set("1", "2", "3");
    await a.bringDown();
    assert.deepEqual(a.has(), ["1", "2"]);

    a.set("1");
    await a.syncNow();
    assert.deepEqual(Object.keys(server.held.plugins.hideDMs.chats), ["1"]);
});

test("Two-way sync: works with a server from before revs", async () => {
    const server = fakeServer({ revs: false });
    const a = await computer(server, "1");
    const b = await computer(server, "2");
    await a.syncNow();
    await b.syncNow();
    assert.deepEqual(b.has(), ["1", "2"]);
});

test("Two-way sync: Hide Friends and Fake Friends share a record without taking each other's", async () => {
    const server = fakeServer();
    server.held = { version: 1, merges: true, plugins: { hideFriends: { hidden: { 1: "a" }, friended: { 2: "b" }, phoneOnly: { 3: 1 } } } };

    const disk = fakeDisk({ HideFriends_State: { hidden: { 4: "d" } }, FakeFriends_State: { blocked: { 2: "b" } } });
    const { syncNow } = await sync({ disk, answerOf: server.answer });
    await syncNow();

    assert.deepEqual(disk.data.get("HideFriends_State").hidden, { 1: "a", 4: "d" });
    assert.equal("phoneOnly" in disk.data.get("HideFriends_State"), false);
    assert.deepEqual(disk.data.get("FakeFriends_State").blocked, { 2: "b" });
    assert.deepEqual(server.held.plugins.hideFriends.friended, {}, "one fake each, the one here");
    assert.deepEqual(disk.data.get("FakeFriends_State").friended ?? {}, {});
    assert.deepEqual(server.held.plugins.hideFriends.phoneOnly, { 3: 1 });

    const writes = disk.writes;
    await syncNow();
    assert.equal(disk.writes, writes + 1, "nothing changed, so only what was agreed is saved");
});

test("Sync: badge numbers take null as an answer, and missing as none", async () => {
    const { ADAPTERS, page } = await sync();
    const badges = ADAPTERS.find(one => one.plugin === "FakeNotifications");

    assert.equal(await badges.write({ friends: null }), true);
    assert.deepEqual(page.Vencord.Settings.plugins.FakeNotifications, { friends: null, requests: 6 });
    assert.equal(await badges.write({}), false);
});

test("fakeMessages: one added at 4:53 goes before what shows 4:54, even sent at 4:52", async () => {
    const idAt = time => String((BigInt(Date.parse(time)) - 1420070400000n) << 22n);
    const chat = [
        { id: idAt("2025-09-09T04:51:00Z"), timestamp: "2025-09-09T04:51:00Z" },
        // really sent at 4:52, shown at 4:54: its time was changed
        { id: idAt("2025-09-09T04:52:00Z"), timestamp: "2025-09-09T04:54:00Z" }
    ];
    const shown = [];
    const store = await loadPlugin("fakeMessages/store.ts", {
        modules: {
            "@api/DataStore": fakeDisk(),
            "@api/Settings": { definePluginSettings: () => ({ store: { persist: true } }) },
            "@webpack/common": {
                RestAPI: Object.fromEntries(["get", "post", "put", "patch", "del"].map(name => [name, async () => { }])),
                Flux: {},
                FluxDispatcher: { dispatch() { } },
                MessageStore: { getMessages: () => ({ _array: chat }), emitChange() { } },
                MessageCache: { get: () => heldChat(chat), commit: held => void shown.push(held) },
                ChannelStore: { getChannel: () => null },
                UserStore: { getUser: () => null, getCurrentUser: () => ({ id: "me" }) }
            }
        }
    });
    store.setRunning(true);
    await store.load();

    const { id } = store.addMessage({ channelId: "10", authorId: "1", content: "x", sentAt: Date.parse("2025-09-09T04:53:00Z") });
    assert.deepEqual(shown.at(-1)._array.map(message => message.id), [chat[0].id, id, chat[1].id]);

    // with nothing moved, its own time places it
    const later = store.addMessage({ channelId: "10", authorId: "1", content: "y", sentAt: Date.parse("2025-09-09T05:10:00Z") });
    assert.equal(later.id, idAt("2025-09-09T05:10:00Z"));
});

test("fakeMessages: a fake reply is built like Discord's own, and follows a fake it answers", async () => {
    const chat = [{ id: "1000000000000000000", timestamp: "2025-09-09T04:51:00Z" }];
    const shown = [];
    const store = await loadPlugin("fakeMessages/store.ts", {
        modules: {
            "@api/DataStore": fakeDisk(),
            "@api/Settings": { definePluginSettings: () => ({ store: { persist: true } }) },
            "@webpack/common": {
                RestAPI: Object.fromEntries(["get", "post", "put", "patch", "del"].map(name => [name, async () => { }])),
                Flux: {},
                FluxDispatcher: { dispatch() { } },
                MessageStore: { getMessages: () => ({ _array: chat }), emitChange() { } },
                MessageCache: { get: () => heldChat(chat), commit: held => void shown.push(held) },
                ChannelStore: { getChannel: () => null },
                UserStore: { getUser: id => ({ id, username: "u" + id }), getCurrentUser: () => ({ id: "me" }) }
            }
        }
    });
    store.setRunning(true);
    await store.load();
    const last = id => shown.at(-1)._array.find(message => message.id === id);

    const reply = { messageId: chat[0].id, authorId: "me", content: "real one", sentAt: Date.parse(chat[0].timestamp), ping: true };
    const { id } = store.addMessage({ channelId: "10", authorId: "2", content: "answer", sentAt: Date.parse("2025-09-09T04:52:00Z"), reply });
    const made = last(id);
    assert.equal(made.type, 19);
    assert.deepEqual([made.message_reference.message_id, made.message_reference.channel_id], [chat[0].id, "10"]);
    assert.equal(made.referenced_message.content, "real one");
    assert.equal(made.referenced_message.author.id, "me");
    assert.deepEqual(made.mentions.map(m => m.id), ["me"], "@ On mentions who it answers");

    // a reply to a fake shows what that fake says now
    const fake = store.addMessage({ channelId: "10", authorId: "2", content: "first words", sentAt: Date.parse("2025-09-09T05:00:00Z") });
    const answer = store.addMessage({
        channelId: "10", authorId: "me", content: "ok", sentAt: Date.parse("2025-09-09T05:01:00Z"),
        reply: { messageId: fake.id, authorId: "2", content: "first words", sentAt: fake.sentAt }
    });
    assert.equal(last(answer.id).referenced_message.content, "first words");
    assert.deepEqual(last(answer.id).mentions, [], "no mention without @ On");
});

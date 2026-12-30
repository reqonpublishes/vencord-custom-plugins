// What the plugins share, in plugins/_shared. See README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { fakeDiscord } from "./discord.mjs";
import { fakeDisk, gate } from "./disk.mjs";
import { loadPlugin, loadTogether } from "./load.mjs";

const DMS = [{ id: "101", with: "1", last: 3 }, { id: "102", with: "2", last: 2 }, { id: "103", with: "3", last: 1 }];

async function answers(more = {}) {
    const discord = fakeDiscord({ dms: DMS });
    const errors = [];
    const modules = {
        ...discord.modules,
        "@utils/Logger": { Logger: class { constructor(name) { this.name = name; } error(...what) { errors.push([this.name, ...what]); } } },
        ...more
    };
    const all = await loadPlugin("_shared/answers.ts", { modules });
    discord.connect();
    return { discord, errors, ...all };
}

test("Answers: two plugins changing the same one both count, and each gives back only its own", async () => {
    const { discord, answersFor, leavingOut, truly } = await answers();
    const sort = discord.stores.PrivateChannelSortStore;
    const [one, two] = [answersFor("One"), answersFor("Two")];

    one.change("PrivateChannelSortStore", "getPrivateChannelIds", leavingOut(() => 1, id => id === "101"));
    two.change("PrivateChannelSortStore", "getPrivateChannelIds", leavingOut(() => 1, id => id === "102"));
    assert.deepEqual(sort.getPrivateChannelIds(), ["103"]);
    assert.equal(sort.getPrivateChannelIds(), sort.getPrivateChannelIds());
    assert.deepEqual(truly("PrivateChannelSortStore", "getPrivateChannelIds"), ["101", "102", "103"]);

    one.giveBack();
    assert.deepEqual(sort.getPrivateChannelIds(), ["101", "103"]);
    two.giveBack();
    assert.deepEqual(sort.getPrivateChannelIds(), ["101", "102", "103"]);
    assert.ok(!Object.hasOwn(sort, "getPrivateChannelIds"), "nothing of ours is left on it");

    one.change("PrivateChannelSortStore", "getPrivateChannelIds", leavingOut(() => 1, id => id === "101"));
    assert.deepEqual(sort.getPrivateChannelIds(), ["102", "103"], "and it can be changed again");
});

test("Answers: a mistake in one plugin gives the real answer, and is logged once", async () => {
    const { discord, errors, answersFor } = await answers();
    const sort = discord.stores.PrivateChannelSortStore;

    answersFor("Broken").change("PrivateChannelSortStore", "getPrivateChannelIds", () => { throw new Error("no"); });
    answersFor("Fine").change("PrivateChannelSortStore", "getPrivateChannelIds", ids => ids.slice(1));
    for (let i = 0; i < 50; i++) assert.deepEqual(sort.getPrivateChannelIds(), ["102", "103"]);
    assert.equal(errors.length, 1);
    assert.equal(errors[0][0], "Broken");
});

test("Answers: something another plugin put there stays, whichever of them goes first", async () => {
    const { discord, answersFor } = await answers();
    const sort = discord.stores.PrivateChannelSortStore;

    // theirs first, ours over it
    const theirs = () => ["1", "2"];
    sort.getPrivateChannelIds = theirs;
    const ours = answersFor("Ours");
    ours.change("PrivateChannelSortStore", "getPrivateChannelIds", ids => ids.slice(1));
    assert.deepEqual(sort.getPrivateChannelIds(), ["2"]);
    ours.giveBack();
    assert.equal(sort.getPrivateChannelIds, theirs);
    delete sort.getPrivateChannelIds;

    // ours first, theirs over it: ours goes, and theirs keeps working
    ours.change("PrivateChannelSortStore", "getPrivateChannelIds", ids => ids.slice(1));
    const before = sort.getPrivateChannelIds;
    sort.getPrivateChannelIds = function () { return [...before.call(this), "extra"]; };
    assert.deepEqual(sort.getPrivateChannelIds(), ["102", "103", "extra"]);
    ours.giveBack();
    assert.deepEqual(sort.getPrivateChannelIds(), ["101", "102", "103", "extra"]);

    // and changing it again does not put ours on twice
    ours.change("PrivateChannelSortStore", "getPrivateChannelIds", ids => ids.slice(1));
    assert.deepEqual(sort.getPrivateChannelIds(), ["102", "103", "extra"]);
});

test("Answers: a store Discord makes later is changed then, unless the plugin is off by then", async () => {
    const { discord, answersFor } = await answers();
    const [on, off] = [answersFor("On"), answersFor("Off")];
    on.change("LateStore", "getThing", n => n + 1);
    off.change("LateStore", "getThing", n => n + 10);
    off.giveBack();

    assert.equal(discord.make("LateStore", { getThing: () => 1 }).getThing(), 2);
    assert.equal(on.problem(), "");
});

test("Answers: something Discord no longer has is said, and forgotten once it is off", async () => {
    const { answersFor } = await answers();
    const one = answersFor("One");
    one.change("PrivateChannelSortStore", "notThereAnyMore", x => x);
    assert.match(one.problem(), /Discord changed something/);
    one.giveBack();
    assert.equal(one.problem(), "");
});

test("Answers: one that could not be changed is said too, and Discord gets its own", async () => {
    const { discord, answersFor, remade } = await answers();
    const one = answersFor("One");
    one.change("PrivateChannelSortStore", "getPrivateChannelIds", remade(() => 1, list => list.notThereAnyMore.length));
    assert.equal(one.problem(), "", "not before it was asked");
    assert.deepEqual(discord.list(), ["101", "102", "103"]);
    assert.match(one.problem(), /Discord changed something/);
    one.giveBack();
    assert.equal(one.problem(), "");
});

test("Stores: each is there as soon as Discord has made it, and drawn again only once it has started", async () => {
    const discord = fakeDiscord({ dms: DMS, loading: true });
    const early = [];
    const { redraw, storeNamed, whenStore } = await loadPlugin("_shared/stores.ts", { modules: { ...discord.modules, "@webpack/common": discord.common(early) } });
    const sort = discord.stores.PrivateChannelSortStore;
    const got = [];
    let drawn = 0;
    sort.addChangeListener(() => drawn++);

    assert.equal(storeNamed("PrivateChannelSortStore"), null);
    for (const name of ["PrivateChannelSortStore", "PrivateChannelSortStore", "LateStore"]) whenStore(name, store => got.push(store.getName()));
    redraw("PrivateChannelSortStore");
    assert.deepEqual([got, early, drawn], [[], [], 0]);

    discord.load();
    assert.deepEqual(got.splice(0), ["PrivateChannelSortStore", "PrivateChannelSortStore"]);
    assert.equal(storeNamed("PrivateChannelSortStore"), sort);
    whenStore("PrivateChannelSortStore", store => got.push(store.getName()));
    assert.deepEqual(got.splice(0), ["PrivateChannelSortStore"], "one that is there already");
    redraw("PrivateChannelSortStore");
    assert.equal(drawn, 0);

    discord.connect();
    await wait(0);
    drawn = 0;
    const draws = discord.draws();
    redraw("PrivateChannelSortStore", "NeverStore", "ReadStateStore");
    assert.equal(drawn, 1);
    assert.equal(discord.draws(), draws + 1, "all of them at once");

    const late = discord.make("LateStore");
    discord.make("LateStore");
    assert.deepEqual(got, ["LateStore"], "one that is only made later, once");
    assert.equal(storeNamed("NeverStore"), null);
    assert.equal(storeNamed("LateStore"), late, "the first of that name");
    assert.equal(discord.modules["@webpack"].moduleListeners.size, 0, "and nothing is looked for any more");
});

test("Stores: with two of one name, the one that can be asked", async () => {
    const discord = fakeDiscord({ dms: DMS, loading: true });
    const { answersFor, storeNamed, truly, whenStore, redraw } = Object.assign({}, ...await loadTogether(["_shared/answers.ts", "_shared/stores.ts"], { modules: discord.modules }));
    discord.load();
    discord.connect();
    await wait(0);

    const one = answersFor("One");
    one.change("TwinStore", "getSecond", n => n + 1);
    const found = [];
    const stop = whenStore("TwinStore", () => found.push("stopped"), "getSecond");
    whenStore("TwinStore", store => found.push(store), "getSecond");
    stop();

    const first = discord.make("TwinStore", { getFirst: () => 1 });
    assert.match(one.problem(), /Discord changed something/, "none of them can be asked that");
    assert.deepEqual([found, storeNamed("TwinStore"), storeNamed("TwinStore", "getSecond")], [[], first, null]);

    const second = discord.make("TwinStore", { getSecond: () => 2 });
    assert.equal(one.problem(), "");
    assert.deepEqual(found, [second]);
    assert.deepEqual([second.getSecond(), truly("TwinStore", "getSecond"), storeNamed("TwinStore")], [3, 2, first]);

    const drawn = [];
    first.addChangeListener(() => drawn.push("first"));
    second.addChangeListener(() => drawn.push("second"));
    redraw("TwinStore");
    assert.deepEqual(drawn, ["first", "second"]);
});

test("Events: heard from the first one on, until stopped", async () => {
    const discord = fakeDiscord({ dms: DMS, loading: true });
    const { listen } = await loadPlugin("_shared/events.ts", { modules: discord.modules });
    const heard = [];
    const stops = ["kept", "stopped", "stopped early"].map(name => listen("CONNECTION_OPEN", () => heard.push(name)));

    stops[2]();
    discord.load();
    discord.connect();
    assert.deepEqual(heard.splice(0), ["kept", "stopped"]);

    stops[1]();
    const late = listen("CONNECTION_OPEN", () => heard.push("late"));
    discord.connect();
    assert.deepEqual(heard.splice(0), ["kept", "late"]);
    late();
    discord.connect();
    assert.deepEqual(heard, ["kept"]);
});

test("Events: looked at before Discord hears them, and one can be kept from it", async () => {
    const discord = fakeDiscord({ dms: DMS, loading: true });
    const errors = [];
    const { listen, lookAt } = await loadPlugin("_shared/events.ts", {
        modules: { ...discord.modules, "@utils/Logger": { Logger: class { error(...what) { errors.push(what); } } } }
    });
    const heard = [];
    listen("PING", ({ n }) => heard.push(n));
    const seen = [];
    const stops = [
        lookAt(({ type, n }) => type === "PING" && void seen.push(n)),
        lookAt(({ n }) => n === 2),
        lookAt(({ n }) => { if (n === 3) throw new Error("no"); })
    ];

    discord.load();
    for (const n of [1, 2, 3]) discord.dispatch({ type: "PING", n });
    assert.deepEqual([seen, heard], [[1, 2, 3], [1, 3]]);
    assert.equal(errors.length, 1, "one that goes wrong keeps nothing from Discord");

    for (const stop of stops) stop();
    discord.dispatch({ type: "PING", n: 2 });
    assert.deepEqual([seen, heard], [[1, 2, 3], [1, 3, 2]]);
});

/** A list of what was hidden, on this disk */
async function hiddenOn(disk, more = {}) {
    const told = [];
    const set = { keeps: true };
    const { hiddenList } = await loadPlugin("_shared/hidden.ts", { modules: { "@api/DataStore": disk } });
    const list = hiddenList({ key: "Key", logger: { error() { } }, keeps: () => set.keeps, changed: ids => void told.push(ids ?? "all"), ...more });
    return { list, told, set };
}

test("What you hid: what is hidden or shown before the saved ones are read counts too", async () => {
    const slow = gate();
    const disk = fakeDisk({ Key: [["1", "one"], ["2", "two"]] });
    disk.gate = slow.promise;
    const { list, told } = await hiddenOn(disk);

    const read = list.load();
    list.add(["3"], () => "three");
    list.remove(["2"]);
    list.add(["2"], () => "newer");
    list.remove(["1"]);
    assert.deepEqual([list.has("1"), list.has("2"), list.has("3")], [false, true, true]);
    slow.open();
    await read;
    assert.deepEqual(list.ids().sort(), ["2", "3"]);
    assert.equal(list.get("2"), "newer");
    assert.equal(told.at(-1), "all");
    await wait(5);
    assert.deepEqual(disk.data.get("Key").sort(), [["2", "newer"], ["3", "three"]]);
});

test("What you hid: undo brings back exactly what was there, whatever was hidden since", async () => {
    const disk = fakeDisk({ Key: { 1: "one" } });
    const { list, told } = await hiddenOn(disk);
    await list.load();

    const undoAdd = list.add(["1", "2"], id => "new " + id);
    list.add(["5"], () => "five");
    undoAdd();
    assert.deepEqual(list.ids().map(id => [id, list.get(id)]), [["1", "one"], ["5", "five"]]);
    list.remove(["1", "5"])();
    assert.deepEqual(list.ids().sort(), ["1", "5"]);

    const before = told.length;
    list.add([], () => "x")();
    list.remove([])();
    assert.equal(told.length, before, "nothing hidden is nothing to tell");
    assert.equal(list.has(null), false);
    assert.equal(list.has(undefined), false);
});

test("What you hid: a sync, read again without anything showing, and only what it brought after", async () => {
    const disk = fakeDisk({ Key: [["1", "one"], ["2", "two"]] });
    const { list } = await hiddenOn(disk);
    await list.load();

    const slow = gate();
    disk.gate = slow.promise;
    disk.data.set("Key", [["2", "two"], ["3", "three"]]);
    list.reload();
    assert.equal(list.has("1"), true, "still out of sight while it is read");
    list.remove(["2"]);
    assert.equal(list.has("2"), false);
    slow.open();
    await wait(5);
    assert.deepEqual(list.ids(), ["3"]);
    assert.equal(list.has("1"), false);
    assert.deepEqual(disk.data.get("Key"), [["3", "three"]]);

    // the next one hides again what was shown here before it
    disk.data.set("Key", [["2", "two"]]);
    list.reload();
    await wait(5);
    assert.deepEqual(list.ids(), ["2"]);
});

test("What you hid: not on disk while that is off, and there again once it is on", async () => {
    const disk = fakeDisk({ Key: [["1", "one"]] });
    const { list, set } = await hiddenOn(disk);
    await list.load();

    set.keeps = false;
    list.keep(false);
    list.add(["2"], () => "two");
    await wait(5);
    assert.equal(disk.data.has("Key"), false);
    assert.deepEqual(list.ids(), ["1", "2"], "hidden until Discord is closed");

    set.keeps = true;
    list.keep(true);
    await wait(5);
    assert.deepEqual(disk.data.get("Key"), [["1", "one"], ["2", "two"]]);
});

test("What you hid: a failed read is said, and never saved over", async () => {
    const disk = fakeDisk({ Key: [["1", "one"]] });
    disk.failReads = 1;
    const { list } = await hiddenOn(disk);

    const read = list.load();
    await wait(5);
    assert.match(list.problem(), /could not be read/);
    list.add(["2"], () => "two");
    await wait(5);
    assert.deepEqual(disk.data.get("Key"), [["1", "one"]]);
    await read;
    assert.equal(list.problem(), "");
    await wait(5);
    assert.deepEqual(disk.data.get("Key"), [["1", "one"], ["2", "two"]]);
});

test("Leaving things out: the same list while nothing changed, and never a changed one of Discord's", async () => {
    const { leavingOut } = await answers();
    let version = 0;
    let gone = new Set(["2"]);
    const out = leavingOut(() => version, id => gone.has(id));

    const list = ["1", "2", "3"];
    const set = new Set(list);
    assert.deepEqual(out(list), ["1", "3"]);
    assert.equal(out(list), out(list));
    assert.deepEqual([...out(set)], ["1", "3"]);
    assert.deepEqual(list, ["1", "2", "3"]);
    assert.equal(set.size, 3);

    // Discord added to its own list instead of making a new one
    list.push("4");
    assert.deepEqual(out(list), ["1", "3", "4"]);

    gone = new Set();
    version++;
    assert.equal(out(list), list, "with nothing left out it is Discord's own");
    assert.equal(out(null), null);
    assert.equal(out(7), 7);
});

test("Shares: plugins loaded together all hear about one, once per change", async () => {
    const discord = fakeDiscord({ dms: DMS });
    const [share, loaded] = await loadTogether(["_shared/share.ts", "_shared/loaded.ts"], { modules: discord.modules });
    let told = 0;
    const stop = share.onShare(() => told++);

    let ids = ["1", "2"];
    let changes = 0;
    const list = share.newWhileSharing(() => ids, () => changes++);
    list.start();
    share.askOfShare({ hideNew: true });
    share.askOfShare({ hideNew: true });
    assert.equal(told, 1);
    assert.equal(list.isNew("3"), false, "not before Discord has sent its lists");

    discord.connect();
    assert.equal(loaded.isLoaded(), true);
    ids = ["1", "2", "3"];
    assert.equal(list.isNew("3"), true);
    assert.equal(list.isNew("1"), false);
    list.know("3", "1");
    assert.equal(list.isNew("3"), false);
    assert.equal(changes, 2);

    share.askOfShare({ hideNew: false });
    assert.equal(list.isNew("4"), false);
    list.stop();
    stop();
    share.askOfShare({ hideNew: true, hideButtons: true });
    assert.equal(list.isNew("4"), false);
    assert.equal(share.hidesButtons(), true);
    assert.equal(told, 2);
});

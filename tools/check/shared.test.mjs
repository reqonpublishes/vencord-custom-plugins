// What the plugins share, in plugins/_shared. See README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";

import { fakeDiscord } from "./discord.mjs";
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
    const waiting = [];
    const { discord, answersFor } = await answers({ "@webpack": { filters: { byStoreName: name => name }, waitFor: (name, found) => void waiting.push([name, found]) } });
    class Late { getThing() { return 1; } }

    const [on, off] = [answersFor("On"), answersFor("Off")];
    on.change("LateStore", "getThing", n => n + 1);
    off.change("LateStore", "getThing", n => n + 10);
    off.giveBack();

    const late = new Late();
    for (const [name, found] of waiting) if (name === "LateStore") found(late);
    assert.equal(late.getThing(), 2);
    assert.equal(on.problem(), "");
    assert.ok(discord);
});

test("Answers: something Discord no longer has is said, and forgotten once it is off", async () => {
    const { answersFor } = await answers();
    const one = answersFor("One");
    one.change("PrivateChannelSortStore", "notThereAnyMore", x => x);
    assert.match(one.problem(), /Discord changed something/);
    one.giveBack();
    assert.equal(one.problem(), "");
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

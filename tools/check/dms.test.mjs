// Hide DMs, on a small Discord of its own. See README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { fakeDiscord } from "./discord.mjs";
import { fakeDisk, gate } from "./disk.mjs";
import { loadTogether } from "./load.mjs";

const DMS = [
    { id: "101", with: "1", last: 5 },
    { id: "102", with: "2", last: 4 },
    { id: "103", with: "3", last: 3 },
    { id: "104", group: "Us", with: ["1", "4"], last: 2 }
];

/** Discord started up with Hide DMs in it, and these already hidden */
async function open({ hidden = [], dms = DMS, path, disk = fakeDisk(), start = true, others = [], options = {}, plugins = {} } = {}) {
    if (hidden.length) disk.data.set("HideDMs_Hidden", hidden.map(id => [id, `saved ${id}`]));

    const discord = fakeDiscord({ dms, path, loading: true });
    const store = { persist: true, channelMenu: true, userMenu: true, ...options };
    const early = [];
    const [{ default: plugin }, share, opened, ...rest] = await loadTogether(
        ["hideDMs/index.tsx", "_shared/share.ts", "_shared/opened.ts", ...others],
        {
            modules: { ...discord.modules, "@webpack/common": discord.common(early), "@api/PluginManager": { plugins }, "@api/DataStore": disk, "@api/Settings": { definePluginSettings: () => ({ store }), migratePluginSettings() { } } },
            globals: { location: discord.location }
        }
    );

    // Whatever Discord draws, from its first list on
    const drawn = [];
    discord.stores.PrivateChannelSortStore.addChangeListener(() => drawn.push([...discord.list()]));

    if (start) void plugin.start();
    if (!disk.gate) await wait(5); // it reads its list while Discord is still loading
    assert.deepEqual(early, [], "nothing is asked of Discord meanwhile");
    discord.load();
    discord.connect();
    await wait(0);

    /** Nothing Discord could take for something that happened. Only told to add up its own numbers again */
    const nothingMadeUp = () => {
        const real = new Set(["CONNECTION_OPEN", "CONNECTION_OPEN_SUPPLEMENTAL", "CHANNEL_SELECT", "VOICE_CHANNEL_SELECT", "MESSAGE_CREATE", "MESSAGE_ACK", "CALL_CREATE", "RECOMPUTE_READ_STATES", "LOGOUT"]);
        const { said } = discord;
        const opened = said.filter(({ type }) => type === "CHANNEL_CREATE" || type === "CHANNEL_DELETE");
        return { odd: said.filter(({ type }) => !real.has(type) && !opened.some(one => one.type === type)).map(one => one.type), channels: opened.length };
    };

    return { discord, disk, drawn, plugin, share, opened, others: rest, store, nothingMadeUp, saved: () => (disk.data.get("HideDMs_Hidden") ?? []).map(([id]) => id) };
}

/** The entry a right-click menu gets, or nothing */
function menuOf(plugin, menu, props) {
    const children = [];
    plugin.contextMenus[menu](children, props);
    return children.length > 0;
}

test("a hidden DM is off the list, and Discord is told nothing happened", async () => {
    const { discord, plugin, nothingMadeUp, saved } = await open({ hidden: ["102"] });

    assert.deepEqual(discord.list(), ["101", "103", "104"]);
    assert.ok(discord.stores.ChannelStore.getChannel("102"), "Discord still has it");
    assert.equal(discord.stores.ChannelStore.getDMFromUserId("2"), "102", "and still knows whose it is");

    plugin.stop();
    assert.deepEqual(discord.list(), ["101", "102", "103", "104"], "off shows every one of them");
    assert.deepEqual(saved(), ["102"], "and remembers which were hidden");

    await plugin.start();
    assert.deepEqual(discord.list(), ["101", "103", "104"]);
    assert.deepEqual(nothingMadeUp(), { odd: [], channels: 0 });
});

test("a hidden DM never shows for a moment while Discord starts", async () => {
    const { discord, drawn } = await open({ hidden: ["102"] });
    assert.ok(!discord.list().includes("102"));
    assert.ok(drawn.length && !drawn.some(list => list.includes("102")));
});

test("Discord sending its DMs again does not bring a hidden one back", async () => {
    const { discord } = await open({ hidden: ["102"] });

    for (let i = 0; i < 3; i++) {
        discord.connect();
        assert.ok(!discord.list().includes("102"));
    }

    // closed, and opened again by a message
    discord.close("102");
    discord.message("102", "2", { with: "2" });
    assert.ok(!discord.list().includes("102"));
});

test("Show Hidden shows every hidden DM, whatever happened to it meanwhile", async () => {
    const { discord, plugin } = await open({ hidden: ["101", "102", "103"] });

    // one a message search came across, one that got messages, one closed and opened again
    discord.stores.ChannelStore.found["101"] = discord.stores.ChannelStore.getChannel("101");
    discord.message("102", "2");
    discord.close("103");
    discord.message("103", "3", { with: "3" });
    discord.connect();
    assert.deepEqual(discord.list(), ["104"]);

    plugin.hubShow(true);
    assert.equal(plugin.hubShowing(), true);
    assert.deepEqual([...discord.list()].sort(), ["101", "102", "103", "104"]);

    plugin.hubShow(false);
    assert.equal(plugin.hubShowing(), false);
    assert.deepEqual(discord.list(), ["104"]);
});

test("a DM that only a message search still knew comes back when it is unhidden", async () => {
    const { discord, saved } = await open({ hidden: ["102"] });
    const channel = discord.stores.ChannelStore.getChannel("102");
    discord.stores.ChannelStore.found["102"] = channel;

    discord.go("/channels/@me/102");
    assert.ok(discord.list().includes("102"));

    discord.go("/channels/@me");
    assert.ok(discord.list().includes("102"), "still there after leaving it");
    await wait(0);
    assert.deepEqual(saved(), []);
});

test("opening a hidden DM unhides it for good, and leaving it does not hide it again", async () => {
    const disk = fakeDisk();
    const { discord } = await open({ hidden: ["102", "103"], disk });

    discord.go("/channels/@me/102");
    await wait(0);
    assert.deepEqual(discord.list(), ["101", "102", "104"]);
    for (const path of ["/channels/@me/101", "/channels/900/901", "/channels/@me"]) {
        discord.go(path);
        assert.deepEqual(discord.list(), ["101", "102", "104"], path);
    }

    const again = await open({ disk });
    assert.deepEqual(again.discord.list(), ["101", "102", "104"], "and it stays that way after a restart");
});

test("Show Hidden: looking at a DM does not unhide it, and Hide Again takes it off the screen", async () => {
    const { discord, plugin, saved } = await open({ hidden: ["102"] });

    plugin.hubShow(true);
    discord.go("/channels/@me/102");
    assert.deepEqual(saved(), ["102"]);

    plugin.hubShow(false);
    assert.equal(discord.location.pathname, "/channels/@me");
    assert.ok(!discord.list().includes("102"));
    assert.deepEqual(saved(), ["102"]);
});

test("hiding the DM on screen goes to Friends, and the home button does not go back to it", async () => {
    const { discord, others: [{ hideChat }] } = await open({ others: ["hideDMs/store.ts"] });

    discord.go("/channels/@me/102");
    assert.equal(discord.stores.AppViewStore.getHomeLink(), "/channels/@me/102");

    hideChat("102");
    assert.equal(discord.location.pathname, "/channels/@me");
    assert.ok(!discord.list().includes("102"));

    discord.go("/channels/900/901");
    discord.stores.AppViewStore.link = "/channels/@me/102";
    assert.equal(discord.stores.AppViewStore.getHomeLink(), "/channels/@me");

    // one that is not on screen leaves you where you are
    discord.go("/channels/@me/101");
    hideChat("103");
    assert.equal(discord.location.pathname, "/channels/@me/101");
});

test("a message in a hidden DM is quiet, and unread once it is back", async () => {
    const { discord, plugin } = await open({ hidden: ["102", "104"] });
    const { GuildReadStateStore, ReadStateStore } = discord.stores;

    discord.message("102", "2");
    discord.message("102", "2");
    discord.message("104", "4");
    assert.deepEqual(discord.notified, []);
    assert.equal(GuildReadStateStore.getTotal(), 0, "no number on the app");
    assert.deepEqual(discord.bubbles, []);
    assert.equal(ReadStateStore.getMentionCount("102"), 0);
    assert.deepEqual(ReadStateStore.getMentionChannelIds(), []);

    discord.message("101", "1");
    assert.deepEqual(discord.notified, ["101"], "the others notify as always");
    assert.equal(GuildReadStateStore.getTotal(), 1);
    assert.deepEqual(discord.bubbles, ["101"]);

    plugin.hubShow(true);
    assert.equal(ReadStateStore.getMentionCount("102"), 2);
    assert.equal(GuildReadStateStore.getTotal(), 4);
    assert.deepEqual([...discord.bubbles].sort(), ["101", "102", "104"]);

    // marked as read from its menu, without opening it
    discord.read("104");
    discord.read("102");
    assert.deepEqual(discord.bubbles, ["101"]);
    assert.equal(GuildReadStateStore.getTotal(), 1);

    plugin.stop();
    assert.equal(GuildReadStateStore.getTotal(), 1);
    assert.deepEqual(discord.bubbles, ["101"]);
});

test("unread DMs are right again after the plugin is switched off", async () => {
    const { discord, plugin } = await open({ hidden: ["102"] });
    discord.message("102", "2");
    assert.deepEqual(discord.bubbles, []);

    plugin.stop();
    assert.deepEqual(discord.bubbles, ["102"]);
    discord.read("102");
    assert.deepEqual(discord.bubbles, []);
});

test("somebody hidden calling does not ring, and somebody else does", async () => {
    const { discord, plugin } = await open({ hidden: ["102"] });
    const { IncomingCallStore } = discord.stores;

    discord.call("102");
    assert.equal(IncomingCallStore.hasIncomingCalls(), false);
    assert.equal(IncomingCallStore.getFirstIncomingCallId(), null);
    assert.deepEqual(IncomingCallStore.getIncomingCalls(), []);
    assert.equal(IncomingCallStore.getIncomingCallChannelIds().size, 0);

    discord.call("101");
    assert.equal(IncomingCallStore.hasIncomingCalls(), true);
    assert.equal(IncomingCallStore.getFirstIncomingCallId(), "101");
    assert.equal(IncomingCallStore.getIncomingCalls().length, 1);

    plugin.hubShow(true);
    assert.equal(IncomingCallStore.getIncomingCalls().length, 2);
});

test("the DM of the call you are in shows while you are on it, and stays hidden", async () => {
    const { discord, saved } = await open({ hidden: ["102"] });
    discord.join("102");

    discord.go("/channels/@me/102");
    assert.ok(discord.list().includes("102"));
    discord.go("/channels/@me/101");
    assert.ok(!discord.list().includes("102"));
    assert.deepEqual(saved(), ["102"]);
});

test("Discord closed on a hidden DM starts on Friends instead", async () => {
    // Ctrl+R: the address is there from the start
    const reloaded = await open({ hidden: ["102"], path: "/channels/@me/102" });
    assert.equal(reloaded.discord.location.pathname, "/channels/@me");
    assert.ok(!reloaded.discord.list().includes("102"));
    assert.deepEqual(reloaded.saved(), ["102"]);

    // a full start: it goes there by itself, a moment after the plugin is on
    const started = await open({ hidden: ["102"], path: "/app" });
    started.discord.go("/channels/@me/102");
    await wait(5);
    assert.equal(started.discord.location.pathname, "/channels/@me");
    assert.ok(!started.discord.list().includes("102"));
    assert.deepEqual(started.saved(), ["102"]);

    // and going to it after that is you
    started.discord.go("/channels/@me/102");
    await wait(5);
    assert.equal(started.discord.location.pathname, "/channels/@me/102");
    assert.deepEqual(started.saved(), []);
});

test("while you share: new DMs wait until it is over, and nothing is written down about them", async () => {
    const { discord, disk, share, plugin, saved } = await open({ hidden: ["102"] });
    const writes = disk.writes;

    discord.message("201", "21", { with: "21" });
    assert.ok(discord.list().includes("201"), "not sharing: shown");

    share.askOfShare({ hideNew: true });
    assert.ok(discord.list().includes("201"), "it was there before the share");

    discord.message("202", "22", { with: "22" });
    assert.ok(!discord.list().includes("202"));
    assert.deepEqual(discord.notified, ["201"]);
    assert.equal(plugin.hubSummary(), "2 DMs hidden");

    plugin.hubShow(true);
    assert.ok(discord.list().includes("202"), "Show Hidden shows them too");
    plugin.hubShow(false);

    share.askOfShare({ hideNew: false });
    assert.ok(discord.list().includes("202"));
    assert.ok(!discord.list().includes("102"), "what you hid yourself stays hidden");
    assert.deepEqual(discord.bubbles, ["202", "201"]);

    assert.deepEqual(saved(), ["102"]);
    assert.equal(disk.writes, writes);
});

test("while you share: undoing an unhide of a new DM hides it for the share again, not for good", async () => {
    const { discord, share, others: [own], saved } = await open({ others: ["hideDMs/store.ts"] });
    share.askOfShare({ hideNew: true });
    discord.message("201", "21", { with: "21" });

    const undo = own.showChat("201");
    assert.ok(discord.list().includes("201"));
    undo();
    assert.ok(!discord.list().includes("201"));
    await wait(0);
    assert.deepEqual(saved(), []);
    share.askOfShare({ hideNew: false });
    assert.ok(discord.list().includes("201"));
});

test("undoing a hide or an unhide brings back exactly what it was", async () => {
    const { discord, others: [own], saved } = await open({ hidden: ["102"], others: ["hideDMs/store.ts"] });

    const all = own.hideAll();
    assert.deepEqual(discord.list(), []);
    all();
    assert.deepEqual(discord.list(), ["101", "103", "104"], "but for the one that was hidden before");
    const none = own.showAll();
    assert.deepEqual(discord.list(), ["101", "102", "103", "104"]);
    none();
    assert.deepEqual(discord.list(), ["101", "103", "104"]);
    await wait(0);
    assert.deepEqual(saved(), ["102"]);
    assert.equal(own.infoOf("102").name, "user2");
});

test("while you share: a new DM you open, or write in from your phone, is not hidden", async () => {
    const { discord, share } = await open();
    share.askOfShare({ hideNew: true });

    discord.message("201", "21", { with: "21" });
    discord.go("/channels/@me/201");
    discord.go("/channels/@me");
    assert.ok(discord.list().includes("201"));

    discord.message("202", "me", { with: "22" });
    assert.ok(discord.list().includes("202"));
    discord.message("202", "22");
    assert.ok(discord.list().includes("202"));

    // nor does Discord connecting again make the others look new
    discord.connect();
    assert.deepEqual([...discord.list()].sort(), ["101", "102", "103", "104", "201", "202"]);
});

test("a share that is on while Discord loads hides nothing that was already there", async () => {
    const { discord, plugin, share } = await open({ start: false });
    share.askOfShare({ hideNew: true });
    await plugin.start();
    assert.equal(discord.list().length, 4);

    // signed out and in to another account
    discord.dispatch({ type: "LOGOUT" });
    discord.message("301", "31", { with: "31" });
    discord.dispatch({ type: "CONNECTION_OPEN_SUPPLEMENTAL" });
    assert.ok(discord.list().includes("301"));
});

test("Message in a menu with Quiet DMs on brings a hidden DM back", async () => {
    const { discord, opened, saved } = await open({ hidden: ["102"] });
    opened.opened("102");
    assert.ok(discord.list().includes("102"));
    await wait(0);
    assert.deepEqual(saved(), []);
});

test("nothing is saved or drawn again when nothing changed", async () => {
    const { discord, disk, plugin } = await open({ hidden: ["102"] });
    const { writes } = disk;
    let drawn = 0;
    for (const store of Object.values(discord.stores)) store.addChangeListener(() => drawn++);

    for (let i = 0; i < 200; i++) {
        discord.dispatch({ type: "CHANNEL_CREATE_SERVER", channel: { id: `9${i}` } });
        discord.go(`/channels/900/9${i}`);
    }
    const selects = drawn;
    assert.equal(discord.list(), discord.list(), "the same list, or Discord would draw it forever");
    assert.equal(discord.stores.IncomingCallStore.getIncomingCallChannelIds(), discord.stores.IncomingCallStore.getIncomingCallChannelIds());
    await wait(5);

    assert.equal(disk.writes, writes);
    assert.ok(selects <= 200 * 2, `only what Discord itself redraws for a new page: ${selects}`);
    assert.equal(discord.said.filter(one => one.type === "RECOMPUTE_READ_STATES").length, 0);
    plugin.stop();
});

test("switched on and off while Discord is running, the list is drawn again each time", async () => {
    const { plugin, drawn } = await open({ hidden: ["102"] });
    plugin.stop();
    assert.deepEqual(drawn.at(-1), ["101", "102", "103", "104"]);
    void plugin.start();
    assert.deepEqual(drawn.at(-1), ["101", "103", "104"]);
});

test("Discord closed on a hidden DM starts on Friends, however long the list takes to read", async () => {
    const disk = fakeDisk({ HideDMs_Hidden: [["102", "saved"]] });
    const { promise, open: let_go } = gate();
    disk.gate = promise;

    const { discord, saved } = await open({ disk, path: "/channels/@me/102" });
    await wait(5);
    let_go();
    await wait(5);
    assert.equal(discord.location.pathname, "/channels/@me");
    assert.deepEqual(discord.list(), ["101", "103", "104"]);
    assert.deepEqual(saved(), ["102"]);
});

test("hidden before the list was read is hidden after it", async () => {
    const disk = fakeDisk({ HideDMs_Hidden: [["102", "saved"]] });
    const { promise, open: let_go } = gate();
    disk.gate = promise;

    const { discord, plugin, others: [store], saved } = await open({ disk, start: false, others: ["hideDMs/store.ts"] });
    const starting = plugin.start();
    store.hideChat("103");
    assert.deepEqual(discord.list(), ["101", "102", "104"]);

    let_go();
    await starting;
    await wait(0);
    assert.deepEqual(discord.list(), ["101", "104"]);
    assert.deepEqual(saved(), ["102", "103"]);
});

test("a sync puts another list in place, without anything showing in between", async () => {
    const { discord, disk, plugin } = await open({ hidden: ["102", "103"] });
    let shown = false;
    discord.stores.PrivateChannelSortStore.addChangeListener(() => shown ||= discord.list().includes("103"));

    disk.data.set("HideDMs_Hidden", { 101: "a", 103: "b" }); // the shape the phone writes
    plugin.dataChanged();
    assert.deepEqual(discord.list(), ["101", "104"], "the old one until the new one is there");
    await wait(5);
    assert.deepEqual(discord.list(), ["102", "104"]);
    assert.equal(shown, false);

    // nothing left there at all
    disk.data.delete("HideDMs_Hidden");
    plugin.dataChanged();
    await wait(5);
    assert.deepEqual(discord.list(), ["101", "102", "103", "104"]);
});

test("a sync that hides the DM on screen lets you finish", async () => {
    const { discord, disk, plugin } = await open();
    discord.go("/channels/@me/102");
    disk.data.set("HideDMs_Hidden", [["102", "a"]]);
    plugin.dataChanged();
    await wait(5);
    assert.equal(discord.location.pathname, "/channels/@me/102");
    assert.ok(discord.list().includes("102"));

    discord.go("/channels/@me");
    assert.ok(!discord.list().includes("102"));
});

test("DMs an older version hid for a share come back, and its notes are deleted", async () => {
    const disk = fakeDisk({ HideDMs_Known: ["101", "102"], HideDMs_Known_Lent: ["103"] });
    const { discord, saved } = await open({ hidden: ["102", "103"], disk });
    await wait(5);
    assert.deepEqual(discord.list(), ["101", "103", "104"]);
    assert.deepEqual(saved(), ["102"]);
    assert.deepEqual([...disk.data.keys()], ["HideDMs_Hidden"]);
});

test("a menu on somebody in a server is about the DM with them, never the server's channel", async () => {
    const { others: [{ dmOf }], plugin } = await open({ others: ["hideDMs/store.ts"] });

    assert.equal(dmOf({ id: "900", type: 0 }, { id: "2" }), "102");
    assert.equal(dmOf({ id: "900", type: 0 }, { id: "77" }), null);
    assert.equal(dmOf({ id: "104", type: 3 }, { id: "77" }), null, "somebody in a group is not the group");
    assert.equal(dmOf({ id: "104", type: 3 }), "104");
    assert.equal(dmOf({ id: "900", type: 0 }), null);

    assert.equal(menuOf(plugin, "channel-context", { channel: { id: "900", type: 0 } }), false);
    assert.equal(menuOf(plugin, "gdm-context", { channel: { id: "104", type: 3 } }), true);
    assert.equal(menuOf(plugin, "user-context", { user: { id: "2" }, channel: { id: "900", type: 0 } }), true);
    assert.equal(menuOf(plugin, "user-context", { user: { id: "77" }, channel: { id: "900", type: 0 } }), false);
});

test("Hide All hides the list but for the DM on screen, and Unhide All brings it all back", async () => {
    const { discord, others: [store], saved } = await open({ hidden: ["103"], others: ["hideDMs/store.ts"] });
    discord.go("/channels/@me/101");

    store.hideAll();
    await wait(0);
    assert.deepEqual(discord.list(), ["101"]);
    assert.deepEqual(saved().sort(), ["102", "103", "104"]);

    store.showAll();
    await wait(0);
    assert.deepEqual(discord.list(), ["101", "102", "103", "104"]);
    assert.deepEqual(saved(), []);
});

test("the list in settings: who it is, and one that is closed says so", async () => {
    const disk = fakeDisk({ HideDMs_Hidden: [["102", "saved"], ["999", "Somebody"]] });
    const { others: [{ listed, infoOf }], discord, share } = await open({ disk, others: ["hideDMs/store.ts"] });

    assert.deepEqual(listed(), ["102", "999"]);
    assert.deepEqual(infoOf("102"), { name: "user2", image: null, detail: "@user2", group: false });
    assert.deepEqual(infoOf("999"), { name: "Somebody", image: null, detail: "DM · Closed", group: false });
    assert.equal(infoOf("104").detail, "Group · 3 members");

    share.askOfShare({ hideNew: true });
    discord.message("201", "21", { with: "21" });
    assert.deepEqual(listed(), ["201", "102", "999"]);
    assert.equal(infoOf("201").detail, "@user21 · Hidden while you share");
});

test("the quick switcher: hidden DMs are not suggested, and typing a name still finds the person", async () => {
    const { plugin, discord } = await open({ hidden: ["102", "104"] });
    const heading = { type: "HEADER", record: { text: "Previous" } };
    const person = id => ({ type: "USER", record: { id } });
    const group = id => ({ type: "GROUP_DM", record: { id } });
    const run = (typed, ...results) => {
        plugin.leaveOutHidden(results, typed);
        return results;
    };

    assert.deepEqual(run("", heading, person("2"), group("104")), []);
    assert.deepEqual(run("", heading, person("2"), person("1")), [heading, person("1")]);
    assert.deepEqual(run("us", person("2"), group("104")), [person("2")]);

    discord.stores.QuickSwitcherStore.history = ["900", "102", "101"];
    assert.deepEqual(discord.stores.QuickSwitcherStore.getChannelHistory(), ["900", "101"]);
    discord.stores.FrecencyStore.often = [{ id: "104" }, { id: "101" }];
    assert.deepEqual(discord.stores.FrecencyStore.getFrequentlyWithoutFetchingLatest(), [{ id: "101" }]);

    plugin.stop();
    assert.deepEqual(run("", heading, person("2"), group("104")), [heading, person("2"), group("104")]);
    assert.deepEqual(discord.stores.QuickSwitcherStore.getChannelHistory(), ["900", "102", "101"]);
});

test("a hidden DM that is pinned is hidden with the rest", async () => {
    const category = { channels: ["102", "101"] };
    const pins = {
        instance: { props: { channels: null } },
        isChannelIndex: section => section === 1,
        isChannelHidden: () => false,
        getChannel: (_, row, channels) => ({ channel: channels[category.channels[row]], category }),
        getAllUncollapsedChannels: () => [...category.channels]
    };
    const { discord, plugin } = await open({ hidden: ["102"], plugins: { PinDMs: pins } });
    pins.instance.props.channels = discord.stores.ChannelStore.getMutablePrivateChannels();

    assert.equal(pins.isChannelHidden(1, 0), true);
    assert.equal(pins.isChannelHidden(1, 1), false);
    assert.equal(pins.isChannelHidden(2, 0), false, "not one of the pinned");
    assert.deepEqual(pins.getAllUncollapsedChannels(), ["101"]);

    plugin.stop();
    assert.equal(pins.isChannelHidden(1, 0), false);
    assert.deepEqual(pins.getAllUncollapsedChannels(), ["102", "101"]);
});

test("Keep after restart: off, nothing is on the disk", async () => {
    const { discord, disk, others: [store] } = await open({ options: { persist: false }, others: ["hideDMs/store.ts"] });
    store.hideChat("102");
    await wait(0);
    assert.ok(!discord.list().includes("102"));
    assert.equal(disk.data.size, 0);
});

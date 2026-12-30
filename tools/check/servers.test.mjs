// Hide Servers. See README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { fakeDiscord } from "./discord.mjs";
import { fakeDisk, gate } from "./disk.mjs";
import { loadTogether } from "./load.mjs";

const channel = (id, type, position, parent, more) => ({ id, type, position, parent, name: `#${id}`, ...more });
const CHANNELS = [
    channel("11", 0, 0), channel("12", 2, 1),
    { id: "20", type: 4, name: "Clips", position: 2 }, channel("21", 0, 0, "20"), channel("22", 0, 1, "20"), channel("23", 2, 0, "20"),
    { id: "30", type: 4, name: "Nothing yet", position: 3 }
];
/** Server 1, a folder with 2 and 3 in it, and server 4 */
const SERVERS = [{ id: "1", channels: CHANNELS }, { id: "2", folder: "Work" }, { id: "3", folder: "Work" }, { id: "4" }];

/** Draws from a store the way Discord does: again once the store says so, if what it says is another then */
function drawn(store, ask, draw) {
    let last = ask();
    const screen = { now: draw(last), times: 0, all: [draw(last)] };
    store.addChangeListener(() => {
        const next = ask();
        if (next.every((one, i) => one === last[i])) return;
        last = next;
        screen.now = draw(next);
        screen.all.push(screen.now);
        screen.times++;
    });
    return screen;
}

async function open({ disk = fakeDisk(), hidden = [], channels = [], servers = SERVERS, options = {}, start = true, before = () => { } } = {}) {
    if (hidden.length) disk.data.set("HideServers_Hidden", hidden.map(id => [id, `Saved ${id}`]));
    if (channels.length) disk.data.set("HideServers_Channels", channels.map(id => [id, { name: `saved-${id}`, guild: "1" }]));

    const discord = fakeDiscord({ servers, loading: true });
    const { SortedGuildStore, ChannelListStore, UserProfileStore } = discord.stores;
    UserProfileStore.guilds = [{ guild: { id: "1" } }, { guild: { id: "2" } }];
    const store = { persist: true, switcher: true, guildMenu: true, channelMenu: true, ...options };
    const early = [];

    const [{ default: plugin }, own] = await loadTogether(["hideServers/index.tsx", "hideServers/store.ts"], {
        modules: {
            ...discord.modules,
            "@webpack/common": discord.common(early),
            "@api/DataStore": disk,
            "@api/Settings": { definePluginSettings: () => ({ store }), migratePluginSettings() { } }
        }
    });

    if (start) plugin.start();
    if (!disk.gate) await wait(5); // it reads its lists while Discord is still loading
    assert.deepEqual(early, [], "nothing is asked of Discord meanwhile");
    discord.load();
    before(discord);

    const bar = drawn(SortedGuildStore, () => [SortedGuildStore.getGuildsTree(), SortedGuildStore.getGuildsTree().version], ([tree]) =>
        tree.getRoots().map(node => node.type === "folder" ? [node.name, ...node.children.map(one => one.id)] : node.id));
    const list = drawn(ChannelListStore, () => Object.values(ChannelListStore.getGuild("1")), ([, all]) =>
        all.getRows().filter(([name, ...ids]) => ids.length).map(([name, ...ids]) => [...name ? [name] : [], ...ids].join(" ")));

    discord.connect();
    await wait(0);
    return {
        discord, disk, plugin, own, store, bar, list, SortedGuildStore, ChannelListStore, UserProfileStore,
        saved: () => (disk.data.get("HideServers_Hidden") ?? []).map(([id]) => id),
        shortcuts: () => plugin.shortcutOrder(SortedGuildStore.getFlattenedGuildIds()),
        markers: () => plugin.markedFolders(SortedGuildStore.getGuildFolders()).map(one => one.guildIds.join()),
        mutual: () => UserProfileStore.getMutualGuilds().map(one => one.guild.id)
    };
}

const WHOLE_BAR = ["1", ["Work", "2", "3"], "4"];
const WHOLE_LIST = ["11 12", "Clips 21 22 23", "Nothing yet (empty)"];

test("a hidden server is gone from everywhere it was listed, and what Discord saves is still whole", async () => {
    const { bar, shortcuts, markers, mutual, own, SortedGuildStore } = await open({ hidden: ["2"] });

    assert.deepEqual(bar.now, ["1", ["Work", "3"], "4"]);
    assert.deepEqual(shortcuts(), ["1", "3", "4"]);
    assert.deepEqual(markers(), ["1", "3", "4"]);
    assert.deepEqual(mutual(), ["1"]);

    own.hideServer("3");
    assert.deepEqual(bar.now, ["1", "4"], "a folder with nothing left in it");
    assert.deepEqual(markers(), ["1", "4"]);
    const tree = SortedGuildStore.getGuildsTree();
    assert.deepEqual([tree.size, tree.getNode("2"), tree.getNode("Work"), tree.sortedGuildNodes().length], [2, undefined, undefined, 2]);
    assert.notEqual(tree.version, SortedGuildStore.tree.version, "another one for whoever only looks at that");

    // the order on your other devices is saved from these
    assert.deepEqual(SortedGuildStore.getCompatibleGuildFolders().map(one => one.guildIds.join()), ["1", "2,3", "4"]);
    assert.deepEqual(SortedGuildStore.getFlattenedGuildIds(), ["1", "2", "3", "4"]);
    assert.equal(SortedGuildStore.tree.size, 5);
});

test("Show Hidden shows every one of them, Hide Again puts them away, and off gives Discord its own back", async () => {
    const { bar, list, plugin, shortcuts, mutual, SortedGuildStore, ChannelListStore, UserProfileStore } = await open({ hidden: ["1", "2"], channels: ["11", "23"] });
    const away = () => assert.deepEqual([bar.now, list.now, shortcuts(), mutual()], [[["Work", "3"], "4"], ["12", "Clips 21 22", "Nothing yet (empty)"], ["3", "4"], []]);
    const all = () => assert.deepEqual([bar.now, list.now, shortcuts(), mutual()], [WHOLE_BAR, WHOLE_LIST, ["1", "2", "3", "4"], ["1", "2"]]);
    away();

    plugin.hubShow(true);
    assert.equal(plugin.hubShowing(), true);
    all();
    assert.equal(SortedGuildStore.getGuildsTree(), SortedGuildStore.tree);
    plugin.hubShow(false);
    away();

    plugin.stop();
    all();
    assert.equal(SortedGuildStore.getGuildsTree(), SortedGuildStore.tree);
    assert.equal(UserProfileStore.getMutualGuilds(), UserProfileStore.guilds);
    for (const one of ChannelListStore.lists.get("1").all) assert.deepEqual(Object.keys(one).filter(key => typeof one[key] === "function"), []);
    assert.equal(plugin.hubProblem(), "");

    plugin.start();
    away();
    plugin.stop();
});

test("a channel is gone whatever kind it is, and a category with nothing left to show in it too", async () => {
    const { list, own, plugin, discord } = await open();
    assert.deepEqual(list.now, WHOLE_LIST);
    const hide = id => own.hideChannel({ id, name: id, guild_id: "1" });

    hide("12");
    assert.deepEqual(list.now, ["11", "Clips 21 22 23", "Nothing yet (empty)"], "a voice channel");
    const back = [hide("21"), hide("22")];
    assert.deepEqual(list.now, ["11", "Clips 23", "Nothing yet (empty)"]);
    hide("23");
    assert.deepEqual(list.now, ["11", "Nothing yet (empty)"], "with its name. One that never had any stays");
    back[1]();
    assert.deepEqual(list.now, ["11", "Clips 22", "Nothing yet (empty)"]);

    // collapsed, its name stays for as long as there is something in it to open it for
    const collapsed = more => ({ type: "CHANNEL_UPDATES", server: { ...SERVERS[0], channels: CHANNELS.map(one => one.parent === "20" ? { ...one, level: 3, ...more?.(one.id) } : one) } });
    discord.dispatch(collapsed());
    assert.deepEqual(list.now, ["11", "Clips (empty)", "Nothing yet (empty)"]);
    hide("22");
    assert.deepEqual(list.now, ["11", "Nothing yet (empty)"]);
    own.showChannel("22");
    discord.dispatch(collapsed(id => id === "22" ? { level: 2 } : {}));
    assert.deepEqual(list.now, ["11", "Nothing yet (empty)"], "a muted one that does not show either");

    // Discord made a new list each time. The one it has now is the one to put right
    plugin.stop();
    assert.deepEqual(list.now, ["11 12", "Clips (empty)", "Nothing yet (empty)"]);
});

test("voice channels kept apart go too, with the name above them", async () => {
    const apart = level => [channel("12", 2, 1, undefined, { level }), { id: "20", type: 4, name: "Clips", position: 2, level }, channel("23", 2, 0, "20", { level })];
    const server = level => ({ id: "1", apart: apart(level) });
    const { list, own, discord } = await open({ servers: [server(4)] });

    assert.deepEqual(list.now, ["12 20 23"]);
    own.hideChannel({ id: "23", name: "23", guild_id: "1" });
    assert.deepEqual(list.now, ["12"]);

    discord.dispatch({ type: "CHANNEL_UPDATES", server: server(3) });
    assert.deepEqual(list.now, ["(empty)"], "closed, with one behind it");
    own.hideChannel({ id: "12", name: "12", guild_id: "1" });
    assert.deepEqual(list.now, []);
});

test("Discord draws once for a change, and not at all for nothing", async () => {
    const { bar, list, own, plugin, SortedGuildStore, ChannelListStore } = await open({ hidden: ["2"], channels: ["11"] });
    const before = [bar.times, list.times];
    const again = () => { SortedGuildStore.emitChange(); ChannelListStore.emitChange(); };

    for (let i = 0; i < 5; i++) again();
    assert.deepEqual([bar.times, list.times], before);
    assert.equal(SortedGuildStore.getGuildsTree(), SortedGuildStore.getGuildsTree());

    own.hideServer("4");
    assert.equal(bar.times, before[0] + 1);
    again();
    assert.equal(bar.times, before[0] + 1);

    SortedGuildStore.tree.add({ type: "guild", id: "5", children: [] });
    again();
    assert.deepEqual(bar.now, ["1", ["Work", "3"], "5"], "what Discord changes in place is drawn");
    plugin.stop();
});

test("what is hidden is never drawn once first while Discord loads", async () => {
    const { bar, list, SortedGuildStore } = await open({
        hidden: ["2"], channels: ["11"],
        // Discord draws as soon as it has something to draw, before Vencord says it is ready
        before: ({ stores }) => assert.deepEqual([stores.SortedGuildStore.getGuildsTree().size, stores.ChannelListStore.getGuild("1").guildChannels.getRows()[0]], [4, [undefined, "12"]])
    });
    assert.deepEqual(bar.all.filter(one => JSON.stringify(one).includes('"2"')), []);
    assert.deepEqual(list.all.filter(one => one[0] !== "12"), []);
    assert.equal(SortedGuildStore.tree.size, 5);
});

test("hidden as soon as its lists are read, however long that takes", async () => {
    const slow = gate();
    const disk = fakeDisk();
    disk.gate = slow.promise;
    const { bar, plugin, disk: { data } } = await open({ disk, hidden: ["1"] });
    assert.deepEqual(bar.now, WHOLE_BAR);

    // off and on again meanwhile
    plugin.stop();
    plugin.start();
    slow.open();
    await wait(5);
    assert.deepEqual(bar.now, WHOLE_BAR.slice(1));
    assert.deepEqual(data.get("HideServers_Hidden"), [["1", "Saved 1"]]);
    plugin.stop();
    assert.deepEqual(bar.now, WHOLE_BAR);
});

test("a server you join is never hidden by itself, and one a share hid before comes back", async () => {
    const disk = fakeDisk({ HideServers_Known: ["1"], HideServers_Known_Lent: ["3"] });
    const { discord, bar, saved } = await open({ disk, hidden: ["1", "3"] });
    discord.connect();
    discord.dispatch({ type: "STREAMER_MODE_UPDATE", key: "enabled", value: true });
    discord.dispatch({ type: "GUILD_CREATE", guild: { id: "5" } });
    await wait(5);

    assert.deepEqual(bar.now, [["Work", "2", "3"], "4", "5"]);
    assert.deepEqual(saved(), ["1"]);
    assert.deepEqual([...disk.data.keys()], ["HideServers_Hidden"]);
});

test("a sync puts other lists in place, without anything showing in between", async () => {
    const { disk, bar, list, plugin } = await open({ hidden: ["1"], channels: ["11"] });

    disk.data.set("HideServers_Hidden", { 1: "a", 4: "b" });
    disk.data.delete("HideServers_Channels");
    plugin.dataChanged();
    assert.deepEqual([bar.now, list.now[0]], [WHOLE_BAR.slice(1), "12"]);
    await wait(5);
    assert.deepEqual([bar.now, list.now[0]], [[["Work", "2", "3"]], "11 12"]);
    assert.deepEqual(plugin.hubSummary(), "2 servers hidden");
    assert.deepEqual(disk.data.get("HideServers_Hidden"), { 1: "a", 4: "b" }, "and what came is not written over");
});

test("undoing brings back exactly what it was", async () => {
    const { bar, own, saved } = await open({ hidden: ["4"] });

    const undoHide = own.hideServer("1");
    const undoShow = own.showServer("4");
    assert.deepEqual(bar.now, WHOLE_BAR.slice(1));
    undoHide();
    assert.deepEqual(bar.now, WHOLE_BAR);
    undoShow();
    assert.deepEqual(bar.now, WHOLE_BAR.slice(0, 2));
    await wait(5);
    assert.deepEqual(saved(), ["4"]);

    own.hideAll("1");
    assert.deepEqual(bar.now, ["1"], "all but the one you are in");
    own.showAll();
    assert.deepEqual(bar.now, WHOLE_BAR);
});

test("the list in its settings still knows one you left, and says when one is gone", async () => {
    const { own, discord } = await open({ hidden: ["1", "4"], channels: ["11", "99"] });
    discord.stores.SortedGuildStore.tree.remove(discord.stores.SortedGuildStore.tree.getNode("4"));
    discord.stores.ChannelStore.servers["11"] = { id: "11", name: "general", guild_id: "1" };

    assert.deepEqual(own.serverInfo("1"), { name: "Server 1", image: null, detail: undefined });
    assert.deepEqual(own.serverInfo("4"), { name: "Saved 4", image: null, detail: "You are not in this server" });
    assert.deepEqual(own.channelInfo("11"), { name: "#general", detail: "Server 1" });
    assert.deepEqual(own.channelInfo("99"), { name: "#saved-99", detail: "Server 1 · Deleted" });
});

test("the quick switcher loses hidden servers, and headings left with nothing", async () => {
    const { plugin, store } = await open({ hidden: ["1"], start: false });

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
    plugin.start();
    assert.deepEqual(run(), [heading("b"), guild("2"), channel("20", "2")]);
    plugin.hubShow(true);
    assert.deepEqual(run(), all());
    plugin.hubShow(false);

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

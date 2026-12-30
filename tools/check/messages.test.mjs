// Hide Messages, on a small Discord of its own. See README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { fakeDiscord } from "./discord.mjs";
import { fakeDisk, gate } from "./disk.mjs";
import { loadTogether } from "./load.mjs";

// Message n of a chat was sent n minutes after this. Its id says so, as Discord's do
const START = Date.UTC(2026, 9, 1);
const EPOCH = 1420070400000;
const at = n => START + n * 60_000;
const id = n => String(BigInt(at(n) - EPOCH) << 22n);
const numberOf = one => (Number(BigInt(one) >> 22n) + EPOCH - START) / 60_000;
/** The id of something sent this many minutes from now */
const soon = minutes => String(BigInt(Date.now() + minutes * 60_000 - EPOCH) << 22n);

const range = (from, to) => Array.from({ length: to - from + 1 }, (_, i) => from + i);
const messages = (from, to, more = () => ({})) => range(from, to).map(n => ({ id: id(n), content: `message ${n}`, author: { id: n % 2 ? "1" : "me", username: "somebody" }, ...more(n) }));

const DM = "10", OTHER = "20", CHANNEL = "900";
const DMS = [{ id: DM, with: "1", last: 2 }, { id: OTHER, with: "2", last: 1 }];

/** Elements as plain things that can be looked at */
const elements = {
    createElement: (type, props, ...children) => ({ type, key: props?.key, props: { ...props, children: children.length > 1 ? children : children[0] } })
};
const React = { cloneElement: (one, { key }) => ({ ...one, key }) };

/** Discord started up with Hide Messages in it, on this chat, and with this hidden already */
async function open({ saved, chats = { [DM]: messages(1, 30), [OTHER]: messages(1, 30) }, chat = DM, disk = fakeDisk(), options = {}, start = true, made = {} } = {}) {
    if (saved) disk.data.set("HideMessages_Hidden", saved);

    const discord = fakeDiscord({ dms: DMS, chats, path: `/channels/@me/${chat}`, loading: true });
    const store = { persist: true, button: "always", messageMenu: true, channelMenu: true, userMenu: true, profileMenu: true, ...options };
    for (const [name, answers] of Object.entries(made)) discord.make(name, answers);

    const early = [];
    const [{ default: plugin }, hidden, { hideChat }, search, { makes, tellMade }, { chatOf }, { noteFake }] = await loadTogether(
        ["hideMessages/index.tsx", "hideMessages/hidden.ts", "hideMessages/store.ts", "hideMessages/search.ts", "_shared/made.ts", "_shared/messages.ts", "_shared/guard.ts"],
        {
            modules: { ...discord.modules, "@webpack/common": { ...discord.common(early), React }, "@api/DataStore": disk, "@api/Settings": { definePluginSettings: () => ({ store }), migratePluginSettings() { } } },
            globals: elements
        }
    );
    // Where its patches get at what is loaded, and what the server is asked for
    discord.toLoad = load => plugin.toLoad(load);
    discord.ask = (chat, query) => plugin.ask(chat, query);

    // Whatever Discord draws of the chat on screen, from the first time on
    const drawn = [];
    discord.stores.MessageStore.addChangeListener(() => drawn.push(discord.chats.shown(chat).map(numberOf)));

    if (start) void plugin.start();
    if (!disk.gate) await wait(5); // it reads its list while Discord is still loading
    assert.deepEqual(early, [], "nothing is asked of Discord meanwhile");
    discord.load();
    discord.connect();
    discord.go(`/channels/@me/${chat}`);
    await discord.chats.read(chat);
    await wait(0);

    const { asked } = discord.chats;
    return {
        discord, disk, drawn, plugin, hidden, hideChat, search, makes, tellMade, noteFake, chatOf, store,
        chats: discord.chats,
        /** What a chat shows, by number */
        shown: (chat = DM) => discord.chats.shown(chat).map(numberOf),
        /** One message, as Discord has it */
        real: (n, chat = DM) => discord.stores.MessageStore.getMessage(chat, id(n)),
        /** What the server was asked for since the last time this was called */
        asked: () => asked.splice(0).map(({ channelId, ...query }) => ({ channelId, ...Object.fromEntries(["before", "after", "around"].filter(key => query[key]).map(key => [key, numberOf(query[key])])) })),
        /** Go to a message, as from a link to it */
        jump: (n, chat = DM) => discord.chats.loader.fetchMessages({ channelId: chat, limit: 30, jump: { messageId: id(n) } }),
        saved: () => disk.data.get("HideMessages_Hidden"),
        /** What Discord was told that is not from its server or you */
        madeUp: () => discord.said.map(({ type }) => type).filter(type => !["CONNECTION_OPEN", "CONNECTION_OPEN_SUPPLEMENTAL", "CHANNEL_SELECT", "LOAD_MESSAGES_SUCCESS", "MESSAGE_CREATE", "MESSAGE_UPDATE", "MESSAGE_DELETE"].includes(type))
    };
}

/** The entries of ours in a right-click menu, as { label: what it does } */
function menu(plugin, name, props) {
    const children = [];
    plugin.contextMenus[name](children, props);

    const all = one => !one ? [] : Array.isArray(one) ? one.flatMap(all) : [...one.props?.action ? [[one.props.label, one.props.action]] : [], ...all(one.props?.children)];
    return Object.fromEntries(all(children));
}

const without = (list, ...gone) => list.filter(n => !gone.flat().includes(n));
const ALL = range(1, 30);

test("a hidden message is out of its chat, and Discord has it as ever", async () => {
    const { plugin, hidden, shown, real, chatOf, asked, saved, madeUp, discord, drawn } = await open();
    const { MessageStore } = discord.stores;
    asked();
    assert.deepEqual(shown(), ALL);
    assert.equal(MessageStore.getMessages(DM), chatOf(DM), "a chat with nothing hidden is Discord's own");
    hidden.setWords(DM, { here: [{ word: "nobody said this" }] });
    assert.equal(MessageStore.getMessages(DM), chatOf(DM), "and so is one with nothing hidden that is loaded");

    hidden.hideMessage(real(7));
    hidden.hideMessage(real(30));
    assert.deepEqual(shown(), without(ALL, 7, 30));
    assert.equal(real(7).content, "message 7");
    assert.equal(chatOf(DM).length, 30);
    await wait(0);
    assert.deepEqual(saved().messages, [`${DM}:${id(7)}`, `${DM}:${id(30)}`]);

    plugin.stop();
    assert.deepEqual([shown(), drawn.at(-1)], [ALL, ALL], "off shows all of them");
    assert.equal(Object.hasOwn(MessageStore, "getMessages"), false, "and leaves nothing behind");
    await plugin.start();
    assert.deepEqual([shown(), drawn.at(-1)], [without(ALL, 7, 30), without(ALL, 7, 30)]);
    assert.deepEqual(asked(), [], "and the chat was never loaded again for it");
    assert.deepEqual(madeUp(), []);
});

test("everything a chat can be asked leaves the hidden ones out", async () => {
    const { hidden, real, discord, chats } = await open();
    const { MessageStore } = discord.stores;
    const [first, last] = [real(1), real(30)];

    // Some of it is set aside, as Discord does with a chat you scrolled far in
    chats.MessageCache.commit(chats.MessageCache.get(DM).mutate({ _before: Object.assign(Object.create(Object.getPrototypeOf(chats.MessageCache.get(DM)._before)), { _messages: [{ id: id(0), channel_id: DM, content: "" }] }) }));
    hidden.hideMessage({ id: id(0), channel_id: DM });
    assert.equal(MessageStore.getMessages(DM).has(id(0)), false, "with only that one hidden");
    for (const n of [1, 10, 30]) hidden.hideMessage({ id: id(n), channel_id: DM });

    const chat = MessageStore.getMessages(DM);
    const numbers = list => list.map(one => numberOf(one.id));
    const kept = without(ALL, 1, 10, 30);
    const each = [];
    chat.forEach(one => each.push(one));
    const every = [];
    chat.forAll(one => every.push(one));

    assert.equal(chat.length, 27);
    for (const [what, list] of Object.entries({ toArray: chat.toArray(), forEach: each, map: chat.map(one => one), filter: chat.filter(() => true), forAll: every })) assert.deepEqual(numbers(list), kept, what);
    assert.equal(chat.reduce(n => n + 1, 0), 27);
    assert.equal(chat.some(one => one.id === id(10)), false);
    assert.equal(numberOf(chat.getByIndex(0).id), 2);
    assert.equal(chat.indexOf(id(11)), 8);
    assert.equal(numberOf(chat.getAfter(id(9)).id), 11);
    assert.equal(numberOf(chat.findOldest(() => true).id), 2);
    assert.equal(numberOf(chat.findNewest(() => true).id), 29);
    for (const n of [0, 1, 10, 30]) assert.equal(chat.has(id(n)), false, `has ${n}`);
    assert.equal(chat.has(id(11)), true);
    assert.equal(numberOf(MessageStore.getLastMessage(DM).id), 29, "the last one, for editing with the up arrow");
    assert.deepEqual([chat.first(), chat.last()], [first, last], "more of the chat is asked for from the real ends");
    assert.equal(MessageStore.getMessages(DM), chat, "the same one while nothing changed, or Discord would draw forever");
});

test("nothing hidden is on screen for a moment while Discord starts", async () => {
    const saved = { messages: [`${DM}:${id(5)}`], ranges: [[DM, [[id(10), id(12)]]]], keywords: [[DM, ["message 20"]]] };
    const { drawn, shown } = await open({ saved });

    assert.deepEqual(shown(), without(ALL, 5, range(10, 12), 20));
    assert.ok(drawn.some(list => list.length));
    for (const list of drawn) assert.deepEqual(list.filter(n => [5, 10, 11, 12, 20].includes(n)), []);
});

test("Show Hidden shows all of it, and Hide Again hides it, with nothing loaded again", async () => {
    const { plugin, hidden, hideChat, shown, real, asked } = await open();
    hidden.hideMessage(real(3));
    hidden.setWords(DM, { here: [{ word: "message 2" }] });
    asked();

    plugin.hubShow(true);
    assert.equal(plugin.hubShowing(), true);
    assert.deepEqual(shown(), ALL);

    hidden.hideMessage(real(4));
    assert.deepEqual(shown(), ALL, "one hidden meanwhile goes with the others");
    plugin.hubShow(false);
    assert.equal(plugin.hubShowing(), false);
    assert.deepEqual(shown(), without(ALL, 2, 3, 4, range(20, 29)));

    hideChat(DM);
    assert.deepEqual(shown(), []);
    plugin.hubShow(true);
    assert.deepEqual(shown(), ALL);
    assert.deepEqual(asked(), []);
});

test("switched off nothing is hidden, and the settings page still has the list", async () => {
    const { plugin, hidden, shown } = await open({ saved: { messages: [`${DM}:${id(3)}`] }, start: false });
    assert.deepEqual([shown(), hidden.countHidden()], [ALL, 1]);
    await plugin.start();
    assert.deepEqual(shown(), without(ALL, 3));
    assert.equal(plugin.patchesLive(), true, "with no reload for it");
});

test("ranges that reach into each other become one, in any order", async () => {
    const { hidden, shown } = await open();
    for (const [a, b] of [[20, 22], [12, 10], [11, 21]]) hidden.hideRange(DM, id(a), id(b));
    assert.deepEqual(hidden.hiddenIn(DM).ranges, [[id(10), id(22)]]);
    assert.deepEqual(shown(), without(ALL, range(10, 22)));
});

test("a stretch hides what is loaded later too, and scrolling back goes right past it", async () => {
    const chats = { [DM]: messages(1, 1000) };
    const { hidden, chats: discord, shown, asked } = await open({ chats });
    assert.deepEqual(shown(), range(951, 1000));

    hidden.hideRange(DM, id(980), id(81));
    assert.deepEqual(shown(), range(981, 1000));
    asked();

    assert.equal(await discord.more(DM), true);
    assert.deepEqual(asked(), [{ channelId: DM, before: 81 }]);
    assert.deepEqual(shown(), [...range(31, 80), ...range(981, 1000)]);

    await discord.more(DM);
    assert.deepEqual(shown(), [...range(1, 80), ...range(981, 1000)]);
    assert.equal(await discord.more(DM), false);
    assert.deepEqual(discord.stale, [], "Discord never threw a page away");
});

test("scrolling back past a stretch that starts right at the top, and one with nothing under it", async () => {
    const { discord, plugin, hidden, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 1000) } });
    const undo = hidden.hideRange(DM, id(951), id(1000));
    assert.deepEqual([shown(), discord.stores.MessageStore.getMessages(DM).hasMoreBefore], [[], true], "there is more, further back");
    undo();

    hidden.hideRange(DM, id(101), id(951));
    asked();
    plugin.hubShow(true);
    await chats.more(DM);
    assert.deepEqual(asked(), [{ channelId: DM, before: 951 }], "not while it all shows");
    plugin.hubShow(false);

    await chats.loader.fetchMessages({ channelId: DM });
    asked();
    await chats.more(DM);
    assert.deepEqual(asked(), [{ channelId: DM, before: 101 }]);
});

test("scrolling stops at each one that shows in a hidden stretch", async () => {
    const { hidden, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 1000) } });
    hidden.hideRange(DM, id(101), id(960));
    for (const n of [300, 600]) hidden.showMessage(DM, id(n));

    asked();
    for (const n of [600, 300]) {
        await chats.more(DM);
        const [{ before }] = asked();
        assert.ok(before > n && before < n + 1, `right after ${n}`);
    }
    assert.deepEqual(shown(), [300, 600, ...range(961, 1000)]);

    // Going down it would be missed that way
    await chats.loader.fetchMessages({ channelId: DM, jump: { messageId: id(90) } });
    asked();
    await chats.more(DM, false);
    assert.deepEqual(asked(), [{ channelId: DM, after: 114 }]);
});

test("scrolling down goes past a hidden stretch as well", async () => {
    const { hidden, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 1000) } });
    hidden.hideRange(DM, id(200), id(899));

    await chats.loader.fetchMessages({ channelId: DM, jump: { messageId: id(180) } });
    assert.deepEqual(shown(), range(155, 199));
    asked();
    await chats.more(DM, false);
    assert.deepEqual(asked(), [{ channelId: DM, after: 899 }]);
    assert.deepEqual(shown(), [...range(155, 199), ...range(900, 949)]);
    assert.deepEqual(chats.stale, []);
});

test("Hide Again, somewhere far in the hidden part of a chat, goes to where that ends", async () => {
    const { plugin, jump, shown, asked } = await open({ saved: { channels: [[DM, id(650)]] }, chats: { [DM]: messages(1, 1000) } });
    plugin.hubShow(true);
    await jump(400);
    assert.deepEqual([asked().at(-1), shown()], [{ channelId: DM, around: 400 }, range(385, 414)]);

    plugin.hubShow(false);
    assert.deepEqual(shown(), []);
    await wait(5);
    assert.deepEqual(asked(), [{ channelId: DM, after: 650 }]);
    assert.deepEqual(shown(), range(651, 700));
});

test("going to a message in a hidden stretch goes to where that ends", async () => {
    const { hidden, makes, jump, shown, chats, asked } = await open({ chats: { [DM]: messages(1, 400) } });
    const goesTo = async n => {
        asked();
        await jump(n);
        await wait(5);
        return asked().map(({ around, before, after }) => around ?? { before, after });
    };

    hidden.hideRange(DM, id(100), id(300));
    assert.deepEqual([await goesTo(200), shown()], [[300], range(301, 314)]);
    await chats.more(DM);
    assert.deepEqual(shown(), [...range(50, 99), ...range(301, 314)], "and on from there both ways");
    assert.deepEqual([await goesTo(50), await goesTo(310)], [[50], [310]], "one that shows is left alone");

    hidden.hideRange(DM, id(200), id(400));
    assert.deepEqual([await goesTo(200), shown()], [[100], range(85, 99)], "to what comes before, with nothing after it");

    hidden.showMessage(DM, id(200));
    assert.deepEqual([await goesTo(200), shown()], [[200], [200]], "one that shows in there");

    // Where it ends is one that was made up, which Discord has never heard of
    hidden.showChat(DM);
    makes((chat, one) => chat === DM && one === id(300.5));
    hidden.hideRange(DM, id(100), id(300.5));
    assert.deepEqual([(await goesTo(299))[0], shown()], [299, range(301, 313)]);

    hidden.hideUpTo(DM, id(400));
    assert.deepEqual([(await goesTo(200))[0], shown()], [200, []], "nothing shows anywhere");
});

/** Until nothing more is asked for */
async function done({ asked }) {
    for (let before = -1; before !== asked.length; await wait(60)) before = asked.length;
}

test("a chat with nothing to show is loaded further, until something does", async () => {
    const spam = from => n => n >= from ? { content: "spam" } : {};
    const { discord, hidden, chats, shown, asked } = await open({
        saved: { globalWords: ["spam"] },
        chats: { [DM]: messages(1, 1000, spam(821)), [OTHER]: messages(1, 1000, spam(1)) }
    });
    await done(chats);
    assert.deepEqual(asked(), [{ channelId: DM }, ...[951, 901, 851].map(before => ({ channelId: DM, before }))]);
    assert.deepEqual(shown(), range(801, 820));

    // Not one you are not looking at
    await chats.read(OTHER);
    await done(chats);
    assert.deepEqual(asked(), [{ channelId: OTHER }]);

    // And not without end: after that it is up to you
    discord.go(`/channels/@me/${OTHER}`);
    await done(chats);
    assert.deepEqual(asked(), [951, 901, 851, 801, 751].map(before => ({ channelId: OTHER, before })));
    await chats.more(OTHER);
    await done(chats);
    assert.deepEqual([asked(), shown(OTHER)], [[{ channelId: OTHER, before: 701 }], []]);
    discord.dispatch({ type: "LOAD_MESSAGES_SUCCESS_CACHED", channelId: OTHER });
    await done(chats);
    assert.deepEqual(asked(), []);

    // From the start again once something did show, or Discord loads it again
    hidden.setWords(OTHER, { allowed: true });
    await done(chats);
    hidden.setWords(OTHER, { allowed: false });
    await done(chats);
    assert.equal(asked().length, 5);
    await chats.loader.fetchMessages({ channelId: OTHER });
    await done(chats);
    assert.equal(asked().length, 6);
    assert.deepEqual(chats.stale, []);
});

test("more of a chat takes the place of what is hidden on screen", async () => {
    const { discord, hidden, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 1000) } });
    asked();
    const undo = hidden.hideRange(DM, id(951), id(1000));
    assert.deepEqual(shown(), []);
    await done(chats);
    assert.deepEqual([asked(), shown()], [[{ channelId: DM, before: 951 }], range(901, 950)]);
    undo();

    // Discord was already loading more by itself
    hidden.hideRange(DM, id(901), id(1000));
    void chats.more(DM);
    await done(chats);
    assert.deepEqual([asked(), shown()], [[{ channelId: DM, before: 901 }], range(851, 900)]);

    // It had some more set aside, which it takes without asking. All of that is hidden too
    const { MessageCache } = chats;
    hidden.hideRange(DM, id(851), id(900));
    MessageCache.commit(MessageCache.get(DM).mutate({ loadingMore: true }));
    await done(chats);
    assert.deepEqual(asked(), []);
    MessageCache.commit(MessageCache.get(DM).mutate({ loadingMore: false }));
    discord.dispatch({ type: "LOAD_MESSAGES_SUCCESS_CACHED", channelId: DM });
    await done(chats);
    assert.deepEqual([asked(), shown()], [[{ channelId: DM, before: 851 }], range(801, 850)]);
    assert.deepEqual(chats.stale, []);
});

test("with many loaded, Discord sets some aside by how many show, not by how many there are", async () => {
    const spam = n => n > 870 ? { content: "spam" } : {};
    const { chats, chatOf, shown } = await open({ saved: { globalWords: ["spam"] }, chats: { [DM]: messages(1, 1000, spam) } });
    await done(chats);
    assert.deepEqual([shown(), chatOf(DM).length], [range(851, 870), 150]);

    // With the end of the chat set aside, what is sent next would not show
    await chats.more(DM);
    assert.deepEqual([shown(), chatOf(DM).length], [range(801, 870), 200]);
    chats.send(DM, { id: id(1001), content: "something new" });
    assert.equal(shown().at(-1), 1001);

    await chats.more(DM);
    assert.deepEqual([shown(), chatOf(DM).hasMoreAfter], [range(751, 810), true], "far enough back it does so as ever");
});

test("scrolling back past a stretch that starts with something made up", async () => {
    const { hidden, makes, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 1000) } });
    makes((chat, one) => chat === DM && one === id(200.5));
    hidden.hideRange(DM, id(200.5), id(960));
    asked();

    await chats.more(DM);
    const [{ before }] = asked();
    assert.ok(before > 200.5 && before < 201, "never by an id that was made up");
    assert.deepEqual(shown(), [...range(151, 200), ...range(961, 1000)]);
});

test("unhiding a stretch that was gone past loads the chat again, once, and not otherwise", async () => {
    const { plugin, hidden, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 1000) } });
    const undo = hidden.hideRange(DM, id(101), id(980));
    await chats.more(DM);
    asked();

    hidden.hideMessage({ id: id(990), channel_id: DM });
    hidden.hideRange(DM, id(60), id(70));
    await wait(0);
    assert.deepEqual(asked(), [], "all that is missing is still hidden");

    undo();
    await wait(0);
    assert.deepEqual(asked(), [{ channelId: DM }]);
    assert.deepEqual(shown(), without(range(951, 1000), 990));

    // the same for Show Hidden, in a chat that is not on screen: that is loaded when you go there
    hidden.hideRange(DM, id(101), id(980));
    await chats.more(DM);
    plugin.hubShow(true);
    await wait(0);
    assert.equal(asked().length, 2);
    assert.deepEqual(shown(), range(951, 1000));
    plugin.hubShow(false);

    // and once Discord loaded the chat anew by itself, nothing is missing
    await chats.more(DM);
    await chats.loader.fetchMessages({ channelId: DM });
    asked();
    hidden.showChat(DM);
    await wait(0);
    assert.deepEqual(asked(), []);
});

test("a whole chat: gone up to now, what is sent later shows, and it never loads again", async () => {
    const { hideChat, hidden, chats, discord, shown, asked, saved } = await open();
    asked();

    hideChat(DM);
    assert.deepEqual(shown(), []);
    assert.equal(discord.stores.MessageStore.getMessages(DM).hasMoreBefore, false, "this is where the chat starts now");
    assert.equal(await chats.more(DM), false);
    await wait(0);
    assert.deepEqual(saved().channels, [[DM, id(30)]]);

    chats.send(DM, { id: id(31), content: "after" });
    assert.deepEqual(shown(), [31]);
    for (const chat of [OTHER, DM]) {
        discord.go(`/channels/@me/${chat}`);
        await chats.read(chat);
    }
    assert.deepEqual(asked(), [{ channelId: OTHER }], "going back to it loads nothing");

    const undo = hideChat(DM);
    assert.deepEqual(shown(), [], "again takes in what was sent since");
    undo();
    assert.deepEqual(shown(), [31], "and taking that back is only that");

    hidden.showChat(DM);
    assert.deepEqual(shown(), range(1, 31), "all of it at once, as it was there all along");
    assert.deepEqual(asked(), []);
});

test("a whole chat hidden while it was not loaded, and one on a server", async () => {
    const { discord, hidden, hideChat, chats, shown } = await open({ chats: { [DM]: messages(1, 30), [OTHER]: messages(1, 80), [CHANNEL]: messages(1, 30) } });

    // Discord was never told of this one
    const undo = hidden.setEverywhere([{ word: "secret" }]);
    chats.send(OTHER, { id: id(81), content: "secret" });
    hideChat(OTHER);
    undo();
    await chats.read(OTHER);
    assert.deepEqual(shown(OTHER), []);
    chats.send(OTHER, { id: id(82) });
    assert.deepEqual(shown(OTHER), [82]);

    // Discord does not always know the newest message of a channel, so it goes by the time
    discord.stores.ReadStateStore.last.set(CHANNEL, id(20));
    hideChat(CHANNEL);
    await chats.read(CHANNEL);
    assert.deepEqual(shown(CHANNEL), []);
    chats.send(CHANNEL, { id: soon(1) });
    assert.equal(shown(CHANNEL).length, 1);
});

test("a message of yours still on its way is hidden with the chat, and what you send next is not", async () => {
    const { hideChat, chats, shown, discord } = await open();
    const nonce = soon(0);
    discord.dispatch({ type: "MESSAGE_CREATE", channelId: DM, optimistic: true, message: { id: nonce, channel_id: DM, content: "sending", author: { id: "me" } } });
    assert.equal(shown().length, 31);

    hideChat(DM);
    assert.deepEqual(shown(), []);
    chats.send(DM, { id: soon(1), author: { id: "me" } });
    assert.equal(shown().length, 1);
});

test("something made up for later is hidden with the chat, and what really comes before then is not", async () => {
    const { hideChat, noteFake, chats, shown } = await open();
    const fake = soon(10);
    noteFake(fake, () => { });
    chats.send(DM, { id: fake });
    hideChat(DM);
    assert.deepEqual(shown(), []);
    chats.send(DM, { id: soon(5) });
    assert.equal(shown().length, 1);
});

test("words: in one chat or all of them, any case, anywhere in a message", async () => {
    const odd = [
        { content: "Hello THERE" }, { content: "other" },
        { embeds: [{ title: "x", description: "say hello" }] }, { embeds: [{ rawTitle: "Hello" }] }, { embeds: [{ fields: [{ name: "a", value: "hello" }] }] },
        { poll: { question: { text: "Hello?" }, answers: [] } }, { poll: { question: { text: "?" }, answers: [{ poll_media: { text: "hello" } }] } },
        { message_snapshots: [{ message: { content: "a hello forwarded" } }] }, { messageSnapshots: [{ message: { content: "hello" } }] },
        { components: [{ components: [{ label: "hello" }] }] }, { editHistory: [{ content: "hello before" }] },
        { content: "good   \n bye" }, { content: "good" }, { embeds: [{ title: "good", description: "bye" }] }
    ];
    const chats = { [DM]: messages(1, odd.length, n => ({ content: "", ...odd[n - 1] })), [OTHER]: messages(1, 3, () => ({ content: "hello" })) };
    const { hidden, shown, chats: discord } = await open({ chats });
    await discord.read(OTHER);

    const undo = hidden.setWords(DM, { here: [{ word: " HELLO " }] });
    assert.deepEqual(shown(), [2, 12, 13, 14]);
    assert.deepEqual(shown(OTHER), [1, 2, 3]);
    undo();
    assert.deepEqual(shown(), range(1, odd.length));

    hidden.setEverywhere([{ word: "hello" }, { word: "good bye" }]);
    assert.deepEqual(shown(), [2, 13, 14], "but never half in one text and half in the next");
    assert.deepEqual(shown(OTHER), []);
    hidden.setWords(OTHER, { allowed: true });
    assert.deepEqual(shown(OTHER), [1, 2, 3], "unless a chat is let off");
});

test("words between two dates only hide what was sent then", async () => {
    const { hidden, shown } = await open();
    hidden.setWords(DM, { here: [{ word: "message", span: [at(10), at(12)] }] });
    assert.deepEqual(shown(), without(ALL, range(10, 12)));
    hidden.setWords(DM, { here: [{ word: "message", span: [at(25), null] }] });
    assert.deepEqual(shown(), range(1, 24));
    hidden.setWords(DM, { here: [{ word: "message", span: [null, at(25)] }] });
    assert.deepEqual(shown(), range(26, 30));
});

test("a new message with a hidden word makes no sound, and is there once the word is not hidden", async () => {
    const { hidden, chats, discord, plugin, shown, asked } = await open();
    await chats.read(OTHER);
    hidden.setEverywhere([{ word: "secret" }]);
    asked();
    const told = () => discord.said.filter(({ type }) => type === "MESSAGE_CREATE").length;

    chats.send(OTHER, { id: id(31), author: { id: "2" }, content: "a SECRET" });
    chats.send(DM, { id: id(31), content: "secret" });
    chats.send(DM, { id: id(32), content: "fine" });
    assert.equal(told(), 1, "Discord never hears of them");
    assert.equal(discord.stores.ReadStateStore.getMentionCount(OTHER), 0);
    assert.deepEqual(shown(), [...ALL, 32]);

    chats.send(DM, { id: id(33), author: { id: "me" }, content: "my own secret" });
    assert.equal(told(), 2, "your own is let through, as Discord waits for it");
    assert.deepEqual(shown(), [...ALL, 32], "but not on screen");

    hidden.setWords(DM, { here: [{ word: "nothing" }] });
    await wait(0);
    assert.deepEqual(asked(), [], "still hidden, so nothing to load");

    plugin.hubShow(true);
    await wait(0);
    assert.deepEqual(asked(), [{ channelId: DM }], "the chat on screen is loaded again");
    assert.deepEqual(shown(), range(1, 33));
    await chats.read(OTHER);
    assert.deepEqual(asked(), [{ channelId: OTHER }], "the other once you go there");
    assert.deepEqual(shown(OTHER), range(1, 31));
});

test("taking the word off brings the message back, unless the chat was hidden since", async () => {
    const { hidden, hideChat, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 30), 555: messages(1, 5) }, made: { ChannelSectionStore: { getCurrentSidebarChannelId: () => "555" } } });
    await chats.read("555");
    const send = (chat, n) => {
        hidden.setEverywhere([{ word: "secret" }]);
        chats.send(chat, { id: id(n), content: "secret" });
        asked();
    };

    send(DM, 31);
    hidden.setEverywhere([]);
    await wait(0);
    assert.deepEqual([asked(), shown()], [[{ channelId: DM }], range(1, 31)]);

    send("555", 31);
    hidden.setEverywhere([]);
    await wait(0);
    assert.deepEqual(asked(), [{ channelId: "555" }], "a thread open next to the chat is on screen too");

    send(DM, 32);
    hideChat(DM);
    hidden.setEverywhere([]);
    await wait(0);
    assert.deepEqual([asked(), shown()], [[], []]);
});

test("an edit can hide a message by its words, and bring it back", async () => {
    const { hidden, chats, shown, asked } = await open();
    hidden.setEverywhere([{ word: "secret" }]);

    chats.edit(DM, { id: id(9), content: "now a secret" });
    assert.deepEqual(shown(), without(ALL, 9));
    chats.edit(DM, { id: id(9), content: "not now" });
    assert.deepEqual(shown(), ALL);

    asked();
    chats.send(DM, { id: id(31), content: "secret" });
    chats.edit(DM, { id: id(31), content: "secret still" });
    await wait(5);
    assert.deepEqual([shown(), asked()], [ALL, []]);
    chats.edit(DM, { id: id(31), content: "nothing" });
    await wait(5);
    assert.deepEqual([shown(), asked().length], [range(1, 31), 1], "one Discord was never told about too");

    chats.send(DM, { id: id(32), content: "secret" });
    asked();
    chats.edit(DM, { id: id(32), embeds: [{ title: "x" }] });
    await wait(5);
    assert.deepEqual([shown(), asked()], [range(1, 31), []], "a link preview coming in is not an edit of the word");
    chats.edit(DM, { id: id(32), content: "", embeds: [{ title: "secret" }] });
    chats.edit(DM, { id: id(32), embeds: [] });
    await wait(5);
    assert.deepEqual(shown(), range(1, 32), "one edit after the other");
});

test("an edit never takes you away from the older messages you are reading", async () => {
    const { hidden, chats, shown, asked } = await open({ chats: { [DM]: messages(1, 300) } });
    hidden.setEverywhere([{ word: "secret" }]);
    await chats.loader.fetchMessages({ channelId: DM, jump: { messageId: id(50) } });
    asked();
    chats.send(DM, { id: id(301), content: "secret" });
    chats.edit(DM, { id: id(301), content: "fine" });
    await wait(5);
    assert.deepEqual([shown(), asked()], [range(25, 74), []]);
});

test("a reply to a hidden message shows as a reply to a deleted one", async () => {
    const answers = {};
    const { plugin, hidden, real, discord } = await open({ made: { ReferencedMessageStore: { getMessageByReference: ({ message_id }) => answers[message_id] } } });
    const store = discord.stores.ReferencedMessageStore;
    for (const n of [5, 6]) answers[id(n)] = { state: 0, message: real(n) };
    const ask = n => store.getMessageByReference({ channel_id: DM, message_id: id(n) });
    const line = n => plugin.quote({ referencedMessage: ask(n), repliedAuthor: "Ada", isReplySpineClickable: true });

    hidden.hideMessage(real(5));
    assert.deepEqual([ask(5).state, ask(5).message.author.id, ask(5).message.content], [0, "1", ""], "sending that reply still says who it answers");
    assert.equal(ask(5), ask(5));
    assert.deepEqual([line(5).referencedMessage.state, line(5).repliedAuthor, line(5).isReplySpineClickable], [2, null, false]);
    assert.deepEqual([line(6).referencedMessage.message.content, line(6).repliedAuthor], ["message 6", "Ada"]);
    assert.equal(real(5).content, "message 5");

    plugin.stop();
    assert.equal(ask(5).message.content, "message 5");
});

test("pins, the inbox, saved messages and threads leave hidden ones out", async () => {
    const one = n => ({ id: id(n), channel_id: DM, content: `message ${n}` });
    const pins = { items: [{ message: one(5), pinnedAt: 1 }, { message: one(6), pinnedAt: 2 }], state: 1 };
    const saves = [{ message: one(5), saveData: {} }, { message: null, saveData: { channelId: DM, messageId: id(5) } }, { message: null, saveData: { channelId: DM, messageId: id(6) } }];
    const { hidden, discord, plugin } = await open({
        made: {
            ChannelPinsStore: { getPins: () => pins },
            RecentMentionsStore: { getMentions() { return this.none ? null : this.list ??= [one(5), one(6)]; }, getSettingsFilteredMentions: () => [one(5), one(6)] },
            NotificationsInboxStore: { getInboxMessages: () => [{ message: one(5) }, { message: one(6) }] },
            SavedMessagesStore: { getSavedMessages: () => saves, getMessageBookmarks: () => saves, getMessageReminders: () => saves },
            ThreadMessageStore: { getMostRecentMessage: n => one(n) },
            ForumPostMessagesStore: { getMessage: n => ({ loaded: true, firstMessage: one(n) }) }
        }
    });
    hidden.hideMessage(one(5));

    const { ChannelPinsStore, RecentMentionsStore, NotificationsInboxStore, SavedMessagesStore, ThreadMessageStore, ForumPostMessagesStore } = discord.stores;
    const numbers = list => list.map(entry => numberOf(entry.message?.id ?? entry.id ?? entry.saveData.messageId));

    assert.deepEqual(numbers(ChannelPinsStore.getPins(DM).items), [6]);
    assert.equal(ChannelPinsStore.getPins(DM).items, ChannelPinsStore.getPins(DM).items);
    pins.items = [...pins.items, { message: one(7), pinnedAt: 3 }];
    assert.deepEqual(numbers(ChannelPinsStore.getPins(DM).items), [6, 7], "Discord puts another list in the same one");
    assert.deepEqual(numbers(RecentMentionsStore.getMentions()), [6]);
    assert.deepEqual(numbers(RecentMentionsStore.getSettingsFilteredMentions()), [6]);
    RecentMentionsStore.none = true;
    assert.equal(RecentMentionsStore.getMentions(), null, "not loaded yet");
    assert.deepEqual(numbers(NotificationsInboxStore.getInboxMessages()), [6]);
    for (const what of ["getSavedMessages", "getMessageBookmarks", "getMessageReminders"]) assert.deepEqual(numbers(SavedMessagesStore[what]()), [6], what);
    assert.deepEqual([ThreadMessageStore.getMostRecentMessage(5), ForumPostMessagesStore.getMessage(5)], [null, { loaded: true, firstMessage: null }]);
    assert.equal(numberOf(ThreadMessageStore.getMostRecentMessage(6).id), 6);
    assert.equal(plugin.hubProblem(), "");
});

test("the copy of a message that a thread starts with goes with it", async () => {
    const start = { id: "555", type: 21, message_reference: { channel_id: DM, message_id: id(5) } };
    const { hidden, shown, real, chats, discord } = await open({ chats: { [DM]: messages(1, 30), 555: [{ content: "", ...start }, ...messages(31, 32)] } });
    await chats.read("555");
    assert.equal(discord.chats.shown("555").length, 3);
    hidden.hideMessage(real(5));
    assert.deepEqual(shown("555"), [31, 32]);
});

test("search results: hidden ones, chats out of search, and Not In", async () => {
    const hit = (n, chat = DM) => ({ id: id(n), channel_id: chat, content: `message ${n}` });
    const found = [hit(3), hit(4), hit(3, OTHER), hit(9, OTHER)];
    // Discord has two of that name
    const { hidden, search, hideChat, discord, plugin } = await open({ made: { SearchMessageStore: { getMessage() { } } }, options: { fillSearch: false } });
    const results = discord.make("SearchMessageStore", { getMessages(which) { return which === "mine" ? found : null; }, getTotalCount: which => which === "mine" ? 100 : 0 });
    const now = () => [results.getMessages("mine").map(one => `${one.channel_id}:${numberOf(one.id)}`), results.getTotalCount("mine")];
    let draws = 0;
    results.addChangeListener(() => draws++);

    hidden.hideMessage(hit(3));
    assert.deepEqual(now(), [["10:4", "20:3", "20:9"], 99]);
    assert.ok(draws > 0, "at once, with the results on screen");
    assert.deepEqual([results.getMessages("other"), results.getTotalCount("other")], [null, 0]);

    const undo = hidden.setOffSearch(OTHER, true);
    assert.deepEqual(now(), [["10:4"], 97]);
    undo();

    draws = 0;
    search.setNotIn([OTHER]);
    assert.ok(draws > 0);
    assert.deepEqual(now(), [["10:4"], 97]);
    plugin.hubShow(true);
    assert.deepEqual(now(), [["10:3", "10:4"], 98], "Not In is part of the search, so Show Hidden leaves it");
    plugin.hubShow(false);
    discord.dispatch({ type: "SEARCH_QUERY_TEXT_CLEAR" });
    assert.deepEqual(search.chatsNotIn(), [], "and goes with it");

    const back = hidden.setOffSearch(OTHER, true);
    plugin.hubShow(true);
    assert.deepEqual(now(), [["10:3", "10:4", "20:3", "20:9"], 100], "a chat you left out is hidden, so it shows then");
    plugin.hubShow(false);
    back();

    hideChat(OTHER);
    assert.deepEqual(now(), [["10:4"], 97]);
    assert.deepEqual(search.searchCuts(), [{ channelId: OTHER, before: id(30) }]);
    for (const n of [9, 30, 31]) assert.equal(search.cutFromSearch(hit(n, OTHER)), n <= 30, `${n}`);
    assert.equal(search.cutFromSearch(hit(3)), false, "one hidden by itself has to be counted by itself");

    hidden.setEverywhere([{ word: "secret" }, { word: "then", span: [1, 2] }]);
    assert.deepEqual(["my Secrets", "then", "other", ""].map(search.queryIsHidden), [true, false, false, false]);
    hidden.setWords(DM, { allowed: true });
    assert.equal(search.queryIsHidden("secret"), false);

    plugin.stop();
    assert.equal(now()[1], 100);
    assert.equal(search.searchFiltering(), false);
});

test("something made up in a hidden chat or stretch shows, and hiding it again takes it too", async () => {
    const { hidden, hideChat, tellMade, chats, shown, asked, saved, discord } = await open({ chats: { [DM]: messages(1, 1000) } });
    hideChat(DM);

    // Fake Messages puts it in what is loaded, and in what is loaded later
    const fake = n => ({ id: id(n), channel_id: DM, content: "made up", author: { id: "1" } });
    const putIn = n => discord.chats.MessageCache.commit(chats.MessageCache.get(DM).mutate({ _array: [...chats.MessageCache.get(DM)._array, fake(n)].sort((a, b) => a.id - b.id) }));
    putIn(960.5);
    assert.deepEqual(shown(), []);
    tellMade(DM, id(960.5));
    assert.deepEqual(shown(), [960.5]);

    // one far back: the chat goes on past it, and goes there at once
    tellMade(DM, id(200.5));
    asked();
    assert.equal(await chats.more(DM), true);
    const [{ before }] = asked();
    assert.ok(before > 200.5 && before < 201, "never by an id that was made up");
    putIn(200.5);
    assert.deepEqual(shown(), [200.5, 960.5]);
    assert.equal(await chats.more(DM), false, "nothing before that one shows");
    await wait(0);
    assert.deepEqual(saved().spared, [`${DM}:${id(960.5)}`, `${DM}:${id(200.5)}`]);

    hideChat(DM);
    assert.deepEqual(shown(), []);
    await wait(0);
    assert.equal("spared" in saved(), false);

    tellMade(OTHER, id(5.5));
    assert.equal(hidden.hiddenIn(OTHER).spared.length, 0, "nothing is hidden there");
});

test("one message out of a hidden stretch can be brought back by itself", async () => {
    const { plugin, hidden, real, shown } = await open();
    hidden.hideRange(DM, id(5), id(15));
    plugin.hubShow(true);

    const entries = n => menu(plugin, "message", { message: real(n) });
    assert.ok("Hide Message" in entries(3) && !("Unhide Message" in entries(3)));
    assert.equal(plugin.messagePopoverButton.render(real(9)).label, "Unhide Message");
    entries(9)["Unhide Message"]();
    assert.equal(plugin.messagePopoverButton.render(real(9)).label, "Hide Message");
    plugin.hubShow(false);
    assert.deepEqual(shown(), without(ALL, range(5, 8), range(10, 15)));

    hidden.hideRange(DM, id(9), id(9));
    assert.deepEqual(shown(), without(ALL, range(5, 15)));

    hidden.hideMessage(real(20));
    entries(20)["Unhide Message"]();
    assert.deepEqual(shown(), without(ALL, range(5, 15)), "one hidden by itself too");

    entries(9)["Unhide Message"]();
    hidden.hideMessage(real(20));
    hidden.showRange(DM, hidden.hiddenIn(DM).ranges[0]);
    assert.deepEqual(hidden.hiddenIn(DM).spared, [], "nothing is kept about it once the range is gone");
});

test("one that shows in a hidden chat still does after a reload", async () => {
    const { shown } = await open({ saved: { channels: [[DM, id(30)]], spared: [`${DM}:${id(5)}`] } });
    assert.deepEqual(shown(), [5]);
});

test("the right-click menus do what they say", async () => {
    const { plugin, hidden, real, shown, discord } = await open();
    const message = n => menu(plugin, "message", { message: real(n) });
    const channel = discord.stores.ChannelStore.getChannel(DM);

    message(10)["Hide From Here..."]();
    assert.deepEqual(Object.keys(message(12)), ["Hide Message", "Hide Up To Here", "Cancel Selection", "Hide Words...", "Hide From Search"]);
    message(12)["Cancel Selection"]();
    message(12)["Hide From Here..."]();
    assert.ok("Hide From Here..." in menu(plugin, "message", { message: { id: id(10), channel_id: OTHER } }), "both have to be in the same chat");
    message(10)["Hide Up To Here"]();
    assert.deepEqual(shown(), without(ALL, 10, 11, 12));

    for (const [name, props] of [["channel-context", { channel }], ["user-context", { user: { id: "1" } }], ["user-profile-actions", { user: { id: "1" } }]]) {
        assert.deepEqual(Object.keys(menu(plugin, name, props)), ["Hide Messages", "Unhide Messages", "Hide Words...", "Hide From Search"], name);
    }
    menu(plugin, "channel-context", { channel })["Hide Messages"]();
    assert.deepEqual(shown(), []);
    menu(plugin, "channel-context", { channel })["Hide From Search"]();
    assert.ok("Show In Search" in menu(plugin, "channel-context", { channel }));
    menu(plugin, "channel-context", { channel })["Unhide Messages"]();
    assert.deepEqual(shown(), ALL);
    assert.equal(hidden.countHidden(), 0);
    assert.ok(!("Unhide Messages" in menu(plugin, "channel-context", { channel })));
    hidden.setWords(DM, { here: [{ word: "x" }] });
    assert.ok("Unhide Messages" in menu(plugin, "channel-context", { channel }), "a word is something to unhide too");
});

test("undo takes back exactly that one change, whatever was done since", async () => {
    const { hidden, hideChat, real, shown, chats } = await open();
    const undoOne = hidden.hideMessage(real(1));
    const undoRange = hidden.hideRange(DM, id(5), id(8));
    const undoWords = hidden.setWords(DM, { here: [{ word: "message 12" }], everywhere: [{ word: "message 13" }] });
    hidden.hideRange(DM, id(7), id(9));
    hidden.hideMessage(real(2));
    hidden.setEverywhere([...hidden.everywhere(), { word: "message 14" }]);
    assert.deepEqual(shown(), without(ALL, 1, 2, range(5, 9), 12, 13, 14));

    undoOne();
    assert.deepEqual(shown(), without(ALL, 2, range(5, 9), 12, 13, 14));
    undoWords();
    assert.deepEqual(shown(), without(ALL, 2, range(5, 9), 14));
    undoRange();
    assert.deepEqual(shown(), without(ALL, 2, range(5, 9), 14), "joined into another one since, so that one stays");

    const undoAll = hidden.showAll();
    assert.deepEqual(shown(), ALL);
    hidden.hideMessage(real(20));
    undoAll();
    assert.deepEqual(shown(), without(ALL, 2, range(5, 9), 14, 20));

    hideChat(DM)();
    assert.deepEqual(shown(), without(ALL, 2, range(5, 9), 14, 20));
    const undoFirst = hideChat(DM);
    chats.send(DM, { id: id(31) });
    hideChat(DM);
    undoFirst();
    assert.deepEqual(shown(), [], "hidden again since, and further");

    hidden.setEverywhere([{ word: "a" }, { word: "b" }]);
    hidden.setEverywhere([{ word: "b" }])();
    assert.deepEqual(hidden.everywhere().map(({ word }) => word), ["a", "b"], "in the order they were");
});

const EVERYTHING = {
    messages: [`${DM}:${id(3)}`], ranges: [[DM, [[id(5), id(6)]]]], channels: [[OTHER, id(20)]],
    keywords: [[DM, ["message 9"]]], globalWords: ["message 10"], allowedChats: ["30"],
    wordTimes: [["*|message 10", [1, null]]], searchOff: ["40"]
};

test("everything saved comes back, and what was hidden meanwhile is added", async () => {
    const [first, last] = [3, 30].map(n => `${DM}:${id(n)}`);
    const disk = fakeDisk({ HideMessages_Hidden: EVERYTHING, HideMessages_Previews: { [first]: { a: "1", n: "somebody", t: "message 3" } } });
    const { promise, open: letGo } = gate();
    disk.gate = promise;

    const { hidden, shown, real, chats, saved } = await open({ disk });
    assert.deepEqual(shown(), ALL);
    hidden.setOffSearch("41", true);
    hidden.hideMessage(real(30));
    assert.deepEqual(shown(), range(1, 29), "at once, whether or not the list was read");
    letGo();
    await wait(5);

    assert.deepEqual(shown(), without(ALL, 3, 5, 6, 9, 10, 30));
    await chats.read(OTHER);
    assert.deepEqual(shown(OTHER), without(range(21, 30), 10));
    assert.deepEqual(saved(), { ...EVERYTHING, messages: [first, last], searchOff: ["40", "41"] });
    assert.deepEqual(Object.keys(disk.data.get("HideMessages_Previews")), [first, last]);
});

test("a chat hidden by an old version, saved as the messages it left in sight", async () => {
    const { shown } = await open({ saved: { channels: [[DM, [id(28), id(27)]]] } });
    assert.deepEqual(shown(), [27, 28, 29, 30]);
});

test("a sync replaces the list with nothing hidden on screen meanwhile", async () => {
    const { disk, drawn, plugin, hidden, shown, real, saved } = await open({ saved: EVERYTHING });
    const { promise, open: letGo } = gate();
    disk.gate = promise;
    disk.data.set("HideMessages_Hidden", { ...EVERYTHING, messages: [`${DM}:${id(4)}`] });
    drawn.length = 0;

    plugin.dataChanged();
    assert.ok(!shown().includes(3), "the old one counts until the new one is there");
    hidden.hideMessage(real(7));
    letGo();
    await wait(5);
    assert.deepEqual(shown(), without(ALL, 4, 5, 6, 7, 9, 10));
    assert.deepEqual(saved().messages, [`${DM}:${id(4)}`, `${DM}:${id(7)}`]);
    for (const list of drawn) for (const n of [5, 6, 9, 10]) assert.ok(!list.includes(n));
});

test("words are not in what is saved until there are any, so a sync cannot take the phone's away", async () => {
    const { hidden, real, saved } = await open();
    hidden.hideMessage(real(1));
    await wait(0);
    assert.deepEqual(Object.keys(saved()), ["messages", "ranges", "channels", "searchOff"]);
    hidden.setEverywhere([{ word: "x" }]);
    hidden.setEverywhere([]);
    await wait(0);
    assert.deepEqual([saved().keywords, saved().globalWords, saved().allowedChats], [[], [], []]);
});

test("what a hidden message said is kept for the list, and only while it is hidden", async () => {
    const { disk, hidden, real } = await open();
    const undo = hidden.hideMessage(real(5));
    await wait(0);
    assert.deepEqual(disk.data.get("HideMessages_Previews"), { [`${DM}:${id(5)}`]: { a: "1", n: "somebody", t: "message 5" } });
    assert.equal(hidden.previewOf(DM, id(5)).t, "message 5");
    undo();
    await wait(0);
    assert.deepEqual(disk.data.get("HideMessages_Previews"), {});
});

test("with Keep after restart off nothing is saved, and it is once that is on", async () => {
    const { disk, hidden, real, shown, store, saved } = await open({ options: { persist: false } });
    hidden.hideMessage(real(5));
    await wait(0);
    assert.deepEqual(shown(), without(ALL, 5));
    assert.equal(disk.data.size, 0);

    store.persist = true;
    hidden.keep(true);
    await wait(5);
    assert.equal(saved().messages.length, 1);
    store.persist = false;
    hidden.keep(false);
    await wait(5);
    assert.equal(disk.data.size, 0);
    assert.deepEqual(shown(), without(ALL, 5), "still hidden for now");
});

test("the summary for Reqord Settings", async () => {
    const { plugin, hidden, hideChat, real } = await open();
    assert.equal(plugin.hubSummary(), "");
    hidden.hideMessage(real(1));
    hidden.hideRange(DM, id(3), id(4));
    hideChat(OTHER);
    hidden.setWords(DM, { here: [{ word: "a" }], everywhere: [{ word: "b" }] });
    assert.equal(plugin.hubSummary(), "1 message, 1 range, 1 whole conversation, 2 words hidden");
    assert.equal(plugin.hubList.count(), 5);
    hidden.setOffSearch(DM, true);
    assert.match(plugin.hubSummary(), /, 1 chat out of search$/);
});

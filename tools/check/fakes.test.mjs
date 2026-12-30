// Fake Time, Fake Calls, Fake Messages and Inspect Messages, on a small Discord of their own. See
// README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setTimeout as wait } from "node:timers/promises";

import { fakeDiscord } from "./discord.mjs";
import { fakeDisk, gate } from "./disk.mjs";
import { loadTogether } from "./load.mjs";
import { at, DM, DMS, elements, id, menu, messages, minuteOf, numberOf, OTHER, range, React, windows } from "./samples.mjs";

const PLUGINS = ["fakeTime", "fakeCalls", "fakeMessages", "inspectMessages", "hideMessages"];
/** What is looked at of them, by the name it has here */
const PARTS = {
    time: "fakeTime/store.ts",
    openTime: "fakeTime/TimeModal.tsx",
    call: "fakeCalls/store.ts",
    fake: "fakeMessages/store.ts",
    edit: "inspectMessages/store.ts",
    hidden: "hideMessages/hidden.ts",
    place: "_shared/made/place.ts",
    undo: "_shared/undo.ts"
};

const ALL = range(1, 30);
const MINUTE = 60_000;

/** Discord started up with these plugins on, on this chat, and with this saved already */
async function open({ on = PLUGINS.slice(0, 4), saved = {}, disk = fakeDisk(saved), chats = { [DM]: messages(1, 30), [OTHER]: messages(1, 30) }, chat = DM, made = {}, strangers = [], options = {}, safe = true, between } = {}) {
    const discord = fakeDiscord({ dms: DMS, chats, path: `/channels/@me/${chat}`, loading: true });
    // The one call that is really going, by its message
    discord.make("CallStore", { going: null, isCallActive(chat, message) { return message === this.going; } });
    for (const [name, answers] of Object.entries(made)) discord.make(name, answers);
    for (const one of strangers) discord.stores.UserStore.strangers.add(one);
    if (!safe) Object.freeze(discord.modules["@webpack/common"].RestAPI);

    const store = { persist: true, button: "always", messageMenu: true, channelMenu: true, userMenu: true, ...options };
    const settings = {};
    const heard = { click: new Set(), keydown: new Set() };
    /** Something you do on the page. Says whether Discord hears of it */
    function does(type, event) {
        let reaches = true;
        for (const run of [...heard[type]]) run({ ...event, stopPropagation: () => reaches = false, preventDefault() { } });
        return reaches;
    }
    const own = { ...discord.chats.actions };
    const { open: windowsOpen, modules: react } = windows();

    const early = [];
    const loaded = await loadTogether([...PLUGINS.map(name => `${name}/index.tsx`), ...Object.values(PARTS)], {
        modules: {
            ...discord.modules,
            "@webpack/common": { ...discord.common(early), ...react, React, IconUtils: { getUserAvatarURL: ({ id }) => `face-${id}` } },
            "@api/DataStore": disk,
            "@api/Settings": { definePluginSettings: def => (Object.assign(settings, def), { store }), migratePluginSettings() { } }
        },
        globals: {
            ...elements,
            document: { activeElement: null, body: { classList: { toggle() { } } } },
            addEventListener: (type, run) => void heard[type]?.add(run),
            removeEventListener: (type, run) => void heard[type]?.delete(run)
        }
    });
    const plugins = Object.fromEntries(PLUGINS.map((name, i) => [name, loaded[i].default]));
    const parts = Object.fromEntries(Object.keys(PARTS).map((name, i) => [name, loaded[PLUGINS.length + i]]));

    const { MessageStore } = discord.stores;
    const shown = (chat = DM) => MessageStore.getMessages(chat).toArray();
    const numbers = chat => shown(chat).map(one => numberOf(one.id));

    // Whatever Discord draws of the chat on screen, from the first time on
    const drawn = [];
    MessageStore.addChangeListener(() => shown(chat).length && drawn.push({ numbers: numbers(chat), texts: shown(chat).map(one => one.content), times: shown(chat).map(one => minuteOf(one.timestamp)) }));

    for (const name of on) void plugins[name].start();
    if (!disk.gate) await wait(5); // they read their lists while Discord is still loading
    assert.deepEqual(early, [], "nothing is asked of Discord meanwhile");
    discord.load();
    await between?.(discord);
    discord.connect();
    discord.go(`/channels/@me/${chat}`);
    await discord.chats.read(chat);
    await wait(0);

    return {
        discord, disk, drawn, plugins, store, settings, chats: discord.chats, act: discord.chats.actions, own, ...parts,
        shown,
        /** What a chat shows, by number */
        numbers,
        /** What a chat shows, by when each shows as sent */
        times: chat => shown(chat).map(one => minuteOf(one.timestamp)),
        /** One message as it shows, by its number */
        see: (n, chat = DM) => MessageStore.getMessage(chat, id(n)),
        /** One message as Discord really has it */
        real: (n, chat = DM) => discord.chats.MessageCache.get(chat)?.get(id(n), true),
        /** What the server was asked to do since the last time this was called, as "how where" */
        asked: () => discord.requests.splice(0).filter(([method]) => method !== "get").map(([method, { url, body }]) => body === undefined ? `${method} ${url}` : [`${method} ${url}`, body]),
        /** The window that is open */
        window: () => {
            assert.equal(windowsOpen.length, 1, "one window is open");
            return windowsOpen[0];
        },
        isOpen: () => windowsOpen.length > 0,
        /** Choose something from what you get when you right-click a message */
        choose: (plugin, n, label) => menu(plugins[plugin], "message", { message: MessageStore.getMessage(DM, id(n)) })[label](),
        /** Click on what a message says, or on something else in its row, like the buttons over it */
        click(n, where = "message-content") {
            const row = { id: `chat-messages-${DM}-${id(n)}` };
            const inside = { [where]: { closest: () => row }, "chat-messages": row };
            return does("click", { target: { closest: selector => inside[selector.match(/"(.+)-"/)[1]] ?? null } });
        },
        undoLast: () => does("keydown", { ctrlKey: true, key: "z" }),
        saved: key => disk.data.get(key)
    };
}

const message = (n, more) => ({ id: id(n), channelId: DM, authorId: "1", content: `fake ${n}`, sentAt: at(n), ...more });
const call_ = (n, more) => ({ id: id(n), channelId: DM, authorId: "1", startedAt: at(n), endedAt: at(n) + 5 * MINUTE, participants: ["1", "me"], ...more });

/** The two kinds of made up ones, which work the same way */
const KINDS = {
    fakeMessages: { key: "FakeMessages_Added", one: message, list: ({ fake }) => fake.messages },
    fakeCalls: { key: "FakeCalls_Added", one: call_, list: ({ call }) => call.calls }
};

/** Both of them, each with a list of its own */
function both(name, run) {
    for (const [plugin, kind] of Object.entries(KINDS)) test(`${plugin}: ${name}`, test => run({ plugin, ...kind }, test));
}
const with5 = range(1, 30).toSpliced(5, 0, 5.5);

// ---------------------------------------------------------------- what is made up in a chat

both("in its place among the real ones, and Discord itself never has it", async ({ plugin, key, one, list }) => {
    const app = await open({ on: [plugin], saved: { [key]: [[DM, [one(5.5)]]] } });
    const { plugins, chats, numbers, drawn, discord } = app;
    const all = list(app);

    assert.deepEqual(numbers(), with5);
    assert.ok(drawn.length && drawn.every(({ numbers }) => numbers.includes(5.5)), "from the first time on");
    assert.equal(chats.MessageCache.get(DM).length, 30);

    all.add(one(30.5));
    assert.deepEqual(numbers(), [...with5, 30.5]);
    assert.deepEqual(app.see(30.5), app.shown().at(-1), "asked for by itself too");
    assert.equal(discord.stores.MessageStore.getMessages(DM), discord.stores.MessageStore.getMessages(DM), "the same one while nothing changed");
    await wait(0);
    assert.deepEqual(app.saved(key), [[DM, [one(5.5), one(30.5)]]]);

    plugins[plugin].stop();
    assert.deepEqual([numbers(), drawn.at(-1).numbers, all.count()], [ALL, ALL, 2], "off takes them off the screen, not off the list");
    assert.equal(app.see(30.5), undefined);
    await plugins[plugin].start();
    assert.deepEqual(numbers(), [...with5, 30.5]);
    assert.equal(plugins[plugin].hubProblem(), "");
});

both("nothing shows until nothing of it can be sent to Discord", async ({ plugin, key, one, list }, test) => {
    const app = await open({ on: [plugin], saved: { [key]: [[DM, [one(5.5)]]] }, safe: false });
    // It goes on trying for as long as it is on
    test.after(() => app.plugins[plugin].stop());
    assert.deepEqual(app.numbers(), ALL);
    assert.equal(list(app).count(), 1);
    assert.match(app.plugins[plugin].hubProblem(), /Discord changed something/);
    app.plugins[plugin].stop();
    assert.equal(app.plugins[plugin].hubProblem(), "");
});

both("nothing of it is ever sent", async ({ plugin, key, one, list }) => {
    const { act, asked, discord, chats, numbers, ...app } = await open({ on: [plugin], saved: { [key]: [[DM, [one(30.5), one(5.5)]]] } });
    asked();

    await act.ack(DM, id(30.5));
    assert.deepEqual(asked(), [[`post /channels/10/messages/${id(30)}/ack`, { token: "t" }]], "read up to the real one before it");
    await act.react(DM, id(5.5), "👍");
    await assert.rejects(discord.modules["@webpack/common"].RestAPI.post({ url: "/channels/20/messages", body: { message_reference: { message_id: id(5.5) } } }));
    assert.deepEqual(asked(), []);

    await act.deleteMessage(DM, id(30.5));
    assert.deepEqual([asked(), numbers(), list({ ...app }).count()], [[], with5, 1], "deleting one takes it away for good");
    await act.ack(DM, id(30.5));
    assert.deepEqual(asked().length, 1, "Discord can still be holding its id after that");

    // Discord loads more of a chat from the first or last one it has, which is a real one
    assert.equal(chats.MessageCache.get(DM).first().id, id(1));
});

both("your reactions stay on it, also after a restart", async ({ plugin, key, one, list }) => {
    const { act, see, disk } = await open({ on: [plugin], saved: { [key]: [[DM, [one(5.5)]]] } });
    const reactions = () => see(5.5).reactions.map(({ emoji, count, me }) => [emoji.name, count, me]);

    await act.react(DM, id(5.5), "👍");
    await act.react(DM, id(5.5), "🎉", { type: 1 });
    await act.react(DM, id(5.5), "👀", { by: "1" });
    await act.react(DM, id(6), "👍");
    assert.deepEqual(reactions(), [["👍", 1, true], ["🎉", 1, true]], "somebody else can't");

    await wait(0);
    const again = await open({ on: [plugin], disk });
    assert.deepEqual(again.see(5.5).reactions.map(({ emoji }) => emoji.name), ["👍", "🎉"]);
    await again.act.react(DM, id(5.5), "👍", { on: false });
    await again.act.react(DM, id(5.5), "🎉", { on: false });
    assert.deepEqual([again.see(5.5).reactions, list(again).find(DM, id(5.5)).reactions], [[], undefined]);
});

both("adding, changing and removing can each be undone, whatever was done since", async ({ plugin, one, list }) => {
    const app = await open({ on: [plugin] });
    const { numbers } = app;
    const all = list(app);
    const fakes = () => numbers().filter(n => n % 1);

    const unadd = all.add(one(5.5));
    all.add(one(6.5));
    const unchange = all.replace(all.find(DM, id(6.5)), one(7.5));
    assert.deepEqual(fakes(), [5.5, 7.5]);
    const unremove = all.remove(...all.inChat(DM));
    assert.deepEqual([fakes(), all.count(), all.inChat(DM)], [[], 0, []]);

    all.add(one(20.5));
    unremove();
    assert.deepEqual(fakes(), [5.5, 7.5, 20.5]);
    unchange();
    assert.deepEqual(fakes(), [5.5, 6.5, 20.5]);
    unadd();
    assert.deepEqual(fakes(), [6.5, 20.5]);
});

both("whoever it is from shows by their name once Discord knows them", async ({ plugin, key, one }) => {
    const { see, discord, drawn } = await open({ on: [plugin], saved: { [key]: [[DM, [one(5.5, { authorId: "77" }), one(6.5)]]] }, strangers: ["77", "78"] });
    assert.deepEqual([see(5.5).author.username, see(6.5).author.username], ["unknown", "user1"]);
    const before = drawn.length;
    discord.stores.UserStore.meet("78");
    assert.equal(drawn.length, before, "not for just anybody");
    discord.stores.UserStore.meet("77");
    assert.deepEqual([see(5.5).author.username, drawn.length], ["user77", before + 1], "and Discord draws it again by itself");
    assert.equal(discord.stores.UserStore.listeners.size, 0);
});

both("saved as another app or an older version left it", async ({ plugin, key, one, list }) => {
    const phone = await open({ on: [plugin], saved: { [key]: { [DM]: [one(6.5), one(5.5), null, { content: "no id" }], [OTHER]: "nothing", 30: [] } } });
    assert.deepEqual([phone.numbers().filter(n => n % 1), list(phone).count()], [[5.5, 6.5], 2]);
});

both("one added while the saved ones are still being read joins them", async ({ plugin, key, one, list }) => {
    const disk = fakeDisk({ [key]: [[DM, [one(5.5), one(6.5)]]] });
    const { promise, open: go } = gate();
    disk.gate = promise;
    const app = await open({ on: [plugin], disk });
    list(app).add(one(5.5, { authorId: "2" }));
    go();
    await wait(5);
    assert.deepEqual(list(app).all().map(({ id, authorId }) => [numberOf(id), authorId]), [[5.5, "2"], [6.5, "1"]], "and the newer one of two stays");
    assert.deepEqual(app.saved(key)[0][1].length, 2);
});

both("a sync brings the ones there are now", async ({ plugin, key, one, list }) => {
    const app = await open({ on: [plugin], saved: { [key]: [[DM, [one(5.5)]]] } });
    let told = 0;
    list(app).onChange(() => told++);
    app.disk.data.set(key, [[DM, [one(9.5)]]]);
    app.plugins[plugin].dataChanged();
    await wait(5);
    assert.deepEqual([app.numbers().filter(n => n % 1), told > 0], [[9.5], true]);
});

both("with Keep after restart off nothing is on disk, and all of it is once that is on", async ({ plugin, key, one, list }) => {
    const app = await open({ on: [plugin], options: { persist: false } });
    list(app).add(one(5.5));
    await wait(5);
    assert.equal(app.saved(key), undefined);

    app.store.persist = true;
    list(app).keep(true);
    await wait(5);
    assert.deepEqual(app.saved(key), [[DM, [one(5.5)]]]);

    app.store.persist = false;
    list(app).keep(false);
    await wait(5);
    assert.deepEqual([app.saved(key), app.numbers()], [undefined, with5]);
});

// ---------------------------------------------------------------- where one goes

const more = (one, by) => String(BigInt(one) + by);
const between = (a, b) => String((BigInt(a) + BigInt(b)) / 2n);
/** A millisecond, in ids */
const MOMENT = 1n << 22n;

test("one goes where its time belongs among what shows, whatever was really sent when", async () => {
    // The second was sent at 52 and shows 60: its time was changed
    const { place, edit, real } = await open({ chats: { [DM]: messages(51, 54), [OTHER]: messages(5, 6) } });
    edit.change(real(52), { content: "message 52", sentAt: at(60), editedAt: null, files: [] });
    const goes = (n, by) => {
        const { id: to, sentAt } = place.placeAt(DM, at(n), by && id(by));
        assert.equal(sentAt, at(n));
        return to;
    };

    assert.equal(goes(52.5), between(id(51), id(52)), "before what shows 60, though it was sent earlier");
    assert.equal(goes(61), id(61), "with nothing in the way its own time places it");
    assert.equal(goes(53.5), id(53.5));
    assert.equal(goes(53.5, 51), between(id(51), id(52)), "in two places at once, the one next to the message it was added from");
    assert.equal(goes(53.5, 53), id(53.5));

    edit.change(real(51), { content: "message 51", sentAt: at(60), editedAt: null, files: [] });
    assert.equal(goes(40), id(40));
    assert.equal(goes(52.5), more(id(51), -MOMENT), "and before the very first");
    assert.deepEqual(place.placeAt("999", at(3)), { id: id(3), sentAt: at(3) }, "a chat that is not loaded");
});

test("in a chat that was moved in time it shows at the time you gave it", async () => {
    const { place, time, fake, call, discord } = await open();
    const add = (list, one, n) => {
        const { id, sentAt } = place.placeAt(DM, at(n));
        list.add({ ...one(0), id, sentAt, startedAt: sentAt, endedAt: sentAt + MINUTE });
        return id;
    };
    const showsAt = one => minuteOf(discord.stores.MessageStore.getMessage(DM, one).timestamp);

    time.setMove(DM, {}, 60 * MINUTE);
    const all = [add(fake.messages, message, 65.5), add(call.calls, call_, 66.5)];
    assert.deepEqual([all, all.map(showsAt)], [[id(5.5), id(6.5)], [65.5, 66.5]]);
    time.setMove(DM, { from: id(10), to: id(20) }, 55 * MINUTE);
    all.push(add(fake.messages, message, 72.5));
    assert.deepEqual([numberOf(all[2]), showsAt(all[2])], [17.5, 72.5], "one of its parts too");
    time.resetAll();
    assert.deepEqual(all.map(showsAt), [5.5, 6.5, 17.5], "and goes back with the others");
});

test("many at one spot, in any order, all show in the order of their times", async () => {
    const { place, edit, real, fake, times, shown } = await open({ chats: { [DM]: messages(51, 54) } });
    edit.change(real(52), { content: "message 52", sentAt: at(60), editedAt: null, files: [] });
    for (const n of [52.5, 52.1, 52.9, 52.3, 52.2, 59, 52.95, 52.05]) {
        const { id, sentAt } = place.placeAt(DM, at(n), shown()[0].id);
        fake.messages.add({ ...message(n), id, sentAt });
    }
    assert.deepEqual(times(), [51, 52.05, 52.1, 52.2, 52.3, 52.5, 52.9, 52.95, 59, 60, 53, 54]);
});

test("no two in a chat ever have the same id, whichever plugin they are from", async () => {
    const { place, fake, call, shown } = await open();
    const ids = [[fake.messages, message], [call.calls, call_], [fake.messages, message], [call.calls, call_]].map(([list, one]) => {
        const { id } = place.placeAt(DM, at(5.5));
        list.add({ ...one(5.5), id });
        return id;
    });
    assert.equal(new Set(ids).size, 4);
    assert.deepEqual(shown().slice(5, 9).map(one => one.id), ids, "at the same time, they are in the order they were added");
    assert.equal(place.placeAt(OTHER, at(5.5)).id, id(5.5), "another chat has its own");
});

// ---------------------------------------------------------------- Fake Messages

const TEXT = { rows: 3 };
const EDITED = { title: "Show \"(edited)\" tag" };
const HIGHLIGHT = { title: "Highlighted message" };
/** The field for a day and a time has this on it */
const TIME = "withTime";

test("fakeMessages: the window to add one, from a message", async () => {
    const { plugins, window, isOpen, numbers, see, choose, undoLast, fake } = await open();
    assert.deepEqual(Object.keys(menu(plugins.fakeMessages, "message", { message: see(5) })), ["Add Fake Message", "Fake Reply"]);

    choose("fakeMessages", 5, "Add Fake Message");
    const win = window();
    assert.deepEqual([win.title, win.buttons, win.find({ name: "user1" }).on], ["Add Fake Message", ["Add Message", "Cancel"], true]);
    win.press("Add Message");
    assert.equal(win.error, "Type what the message says, or add a file.");
    win.find(TEXT).onChange("hello <@me>");
    assert.equal(win.error, "");
    win.press("Add Message");
    assert.deepEqual([isOpen(), numbers()], [false, with5], "right after the one it was added from");
    assert.deepEqual([see(5.5).content, see(5.5).author.username, see(5.5).mentioned, see(5.5).isEdited()], ["hello <@me>", "user1", true, false]);

    undoLast();
    assert.deepEqual([numbers(), fake.messages.count()], [ALL, 0]);

    // From somebody who is not in the chat
    choose("fakeMessages", 6, "Add Fake Message");
    const other = window();
    other.find(TEXT).onChange("hi");
    other.find({ name: "Someone else" }).onPick();
    other.press("Add Message");
    assert.equal(other.error, "Choose who the message is from.");
    other.find({ placeholder: "User ID" }).onChange(" 77x ");
    other.press("Add Message");
    assert.equal(see(6.5).author.id, "77");
});

test("fakeMessages: the window to change one", async () => {
    const { window, numbers, see, choose, undoLast, fake, plugins } = await open({ saved: { FakeMessages_Added: [[DM, [message(5.5, { reactions: [{ emoji: { id: null, name: "👍" }, type: 0 }] })]]] } });
    assert.deepEqual(Object.keys(menu(plugins.fakeMessages, "message", { message: see(5.5) })), ["Fake Reply", "Edit Fake Message", "Remove Fake Message"]);

    const change = (n, how) => {
        choose("fakeMessages", n, "Edit Fake Message");
        how(window());
        window().press("Save");
    };
    change(5.5, win => {
        assert.deepEqual([win.title, win.find(TEXT).value, win.with(TIME).value], ["Edit Fake Message", "fake 5.5", at(5.5)]);
        win.find(TEXT).onChange("other");
        win.find(EDITED).onChange(true);
        win.find(HIGHLIGHT).onChange(true);
    });
    assert.deepEqual([numbers(), see(5.5).content, see(5.5).isEdited(), see(5.5).mentioned, see(5.5).reactions.length], [with5, "other", true, true, 1]);

    change(5.5, win => win.with(TIME).onChange(at(9.5)));
    assert.deepEqual([numbers().filter(n => n % 1), see(9.5).content], [[9.5], "other"]);
    undoLast();
    assert.deepEqual(numbers(), with5);
    undoLast();
    assert.deepEqual([see(5.5).content, see(5.5).isEdited()], ["fake 5.5", false]);

    choose("fakeMessages", 5.5, "Remove Fake Message");
    assert.equal(fake.messages.count(), 0);
    undoLast();
    assert.equal(fake.messages.count(), 1);
});

test("fakeMessages: from the menu of a chat, and all in it at once", async () => {
    const { plugins, window, fake, undoLast } = await open({ saved: { FakeMessages_Added: [[DM, [message(5.5), message(6.5)]]] } });
    const inMenu = channel => menu(plugins.fakeMessages, "gdm-context", { channel: { id: channel } });
    assert.deepEqual([Object.keys(inMenu(DM)), Object.keys(inMenu(OTHER))], [["Add Fake Message", "Remove 2 Fake Messages"], ["Add Fake Message"]]);

    inMenu(DM)["Remove 2 Fake Messages"]();
    assert.equal(fake.messages.count(), 0);
    undoLast();
    assert.equal(fake.messages.count(), 2);
    inMenu(OTHER)["Add Fake Message"]();
    assert.equal(window().find({ name: "user2" }).on, true, "from whoever that chat is with");
});

test("fakeMessages: a reply is from the other side, with what it answers above it", async () => {
    const { choose, window, see, discord, real, hidden, edit, fake, plugins } = await open({ on: PLUGINS });
    const quote = n => discord.stores.ReferencedMessageStore.getMessageByReference(see(n).messageReference);
    const reply = (n, how = () => { }) => {
        choose("fakeMessages", n, "Fake Reply");
        assert.equal(window().title, "Fake Reply");
        how(window());
        window().find(TEXT).onChange(`answer to ${n}`);
        window().press("Add Reply");
        return see(n + 0.5);
    };

    const { type, author, mentions, mentioned } = reply(5);
    assert.deepEqual([type, author.id, mentions, mentioned], [19, "me", ["1"], false], "yours, to theirs");
    assert.deepEqual([reply(6).author.id, see(6.5).mentioned], ["1", true], "theirs, to yours");
    assert.deepEqual([reply(8, win => win.find({ title: "Mention them" }).onChange(false)).mentions, see(8.5).mentioned], [[], false]);

    assert.deepEqual([quote(5.5).state, quote(5.5).message.content, quote(5.5).message.author.id], [0, "message 5", "1"]);
    assert.equal(quote(5.5), quote(5.5), "the same one while nothing changed");
    edit.change(real(5), { content: "never said", sentAt: at(5), editedAt: null, files: [] });
    assert.equal(quote(5.5).message.content, "never said");
    hidden.hideMessage(real(5));
    assert.deepEqual([quote(5.5).vcHidden, quote(5.5).message.content], [true, ""]);
    plugins.hideMessages.stop();
    plugins.inspectMessages.stop();

    // One that answers a fake goes with that, and stays once it is gone
    choose("fakeMessages", 5.5, "Fake Reply");
    window().find(TEXT).onChange("answer to a fake");
    window().press("Add Reply");
    const answered = () => fake.messages.find(DM, id(5.75)) && [quote(5.75).message.content, quote(5.75).message.author.id, see(5.75).mentions];
    assert.deepEqual(answered(), ["answer to 5", "me", ["me"]]);
    const was = fake.messages.find(DM, id(5.5));
    const undo = fake.messages.replace(was, { ...was, id: id(3.5), sentAt: at(3.5), content: "other", authorId: "2" });
    assert.deepEqual([answered(), see(5.75).messageReference.message_id], [["other", "2", ["2"]], id(3.5)]);
    fake.messages.remove(fake.messages.find(DM, id(3.5)));
    assert.deepEqual(answered(), ["other", "2", ["2"]]);
    undo();
    assert.deepEqual(answered(), ["answer to 5", "me", ["me"]]);
});

test("fakeMessages: a reply after a restart, with what it answers not loaded, and one Discord knows better", async () => {
    const answer = { messageId: id(3), authorId: "1", content: "far back", sentAt: at(3), attachments: [{ id: "9", filename: "a.png" }] };
    const chats = { [DM]: messages(1, 100, n => n === 99 ? { type: 19, message_reference: { channel_id: DM, message_id: id(4) }, referenced_message: { id: id(4), channel_id: DM, content: "from Discord", author: { id: "1" } } } : {}) };
    const { see, discord } = await open({ chats, saved: { FakeMessages_Added: [[DM, [message(90.5, { reply: answer }), message(91.5, { reply: { ...answer, messageId: id(4) } })]]] } });
    const above = n => discord.stores.ReferencedMessageStore.getMessageByReference(see(n).messageReference).message;
    assert.equal(see(3), undefined, "not loaded");
    assert.deepEqual([above(90.5).content, above(90.5).attachments.length, above(90.5).author.username], ["far back", 1, "user1"]);
    assert.equal(above(91.5).content, "from Discord");
});

test("fakeMessages: Discord's own Edit, Delete and Reply", async () => {
    const { act, own, see, window, asked, discord, plugins, numbers, chats } = await open({ saved: { FakeMessages_Added: [[DM, [message(5.5)]]] } });
    const isEditing = () => discord.said.splice(0).filter(({ type }) => type === "MESSAGE_START_EDIT").length;
    const pending = n => ({ channel: { id: DM }, message: see(n) });
    asked();
    isEditing();

    for (const start of [() => act.startEditMessageRecord(DM, see(5.5)), () => act.startEditMessage(DM, id(5.5), "x")]) {
        start();
        assert.equal(window().title, "Edit Fake Message");
        window().press("Cancel");
    }
    assert.equal(isEditing(), 0);
    act.startEditMessageRecord(DM, see(6));
    assert.equal(isEditing(), 1, "a real one is edited as ever");

    assert.deepEqual([act.getSendMessageOptionsForReply(pending(5.5)), act.getSendMessageOptionsForReply(null)], [{}, {}]);
    assert.equal(act.getSendMessageOptionsForReply(pending(5)).messageReference.message_id, id(5));

    await act.deleteMessage(DM, id(5.5));
    assert.deepEqual([numbers(), asked()], [ALL, []]);
    await act.deleteMessage(DM, id(6));
    assert.deepEqual([asked(), chats.MessageCache.get(DM).has(id(6))], [[`del /channels/10/messages/${id(6)}`], false]);

    plugins.fakeMessages.stop();
    for (const name in own) assert.equal(act[name], own[name], `${name} is Discord's own again`);
    await plugins.fakeMessages.start();
    assert.notEqual(act.deleteMessage, own.deleteMessage);
});

test("fakeMessages: Discord's own Forward puts a fake one in each chat", async () => {
    const { plugins, see, window, shown, fake, asked, time } = await open({ saved: { FakeMessages_Added: [[DM, [message(5.5)]]] } });
    assert.equal(plugins.fakeMessages.forward({ message: see(5) }), false, "a real one is Discord's to forward");
    time.setMove(DM, {}, 60 * MINUTE);
    assert.equal(plugins.fakeMessages.forward({ message: see(5.5) }), true);

    const win = window();
    assert.equal(win.title, "Forward To");
    win.press("Send");
    assert.equal(fake.messages.count(), 1, "nowhere to yet");
    win.find({ placeholder: "Search" }).onChange("USER2");
    assert.equal(win.find({ name: "user1" }), undefined);
    win.find({ name: "user2" }).onPick();
    win.find({ rows: 2 }).onChange("look");
    asked();
    win.press("Send");

    const [forward, note] = fake.messages.inChat(OTHER);
    assert.deepEqual([forward.authorId, forward.content, forward.forward.content, forward.forward.sentAt, note.content], ["me", "", "fake 5.5", at(65.5), "look"]);
    const { messageReference, messageSnapshots } = shown(OTHER).at(-2) ?? {};
    assert.deepEqual([asked(), messageReference, messageSnapshots], [[], undefined, undefined], "that chat is not loaded");
});

test("fakeMessages: how a forward looks, and one forwarded again", async () => {
    const forward = { channelId: OTHER, messageId: id(3), content: "first said", sentAt: at(3) };
    const { see, plugins, window, fake, choose } = await open({ saved: { FakeMessages_Added: [[DM, [message(5.5, { content: "", authorId: "me", forward })]]] } });
    const { messageReference, messageSnapshots, flags } = see(5.5);
    assert.deepEqual([messageReference.type, messageReference.message_id, messageSnapshots[0].message.content, minuteOf(messageSnapshots[0].message.timestamp), flags], [1, id(3), "first said", 3, 1 << 14]);

    choose("fakeMessages", 5.5, "Edit Fake Message");
    assert.equal(window().find(TEXT).value, "first said");
    window().find(TEXT).onChange("never said");
    window().press("Save");
    assert.deepEqual([see(5.5).content, see(5.5).messageSnapshots[0].message.content], ["", "never said"]);

    plugins.fakeMessages.forward({ message: see(5.5) });
    window().find({ name: "user2" }).onPick();
    window().press("Send");
    assert.deepEqual(fake.messages.inChat(OTHER)[0].forward, { ...forward, channelId: DM, messageId: id(5.5), content: "never said", files: undefined });
});

// ---------------------------------------------------------------- Fake Calls

const LENGTH = { "aria-label": "Length in minutes" };

test("fakeCalls: the window to add one, and to change it", async () => {
    const { plugins, window, see, choose, call, undoLast, discord } = await open();
    const lasts = n => (see(n).call.endedTimestamp - see(n).timestamp) / MINUTE;
    choose("fakeCalls", 5, "Add Fake Call");
    const win = window();
    assert.deepEqual([win.title, win.buttons, win.find({ name: "user1" }).on, win.with(TIME).value], ["Add Fake Call", ["Add Call", "Cancel"], true, at(6)]);
    win.with(TIME).onChange(at(5.5));
    for (const wrong of ["", "-1"]) {
        win.find(LENGTH).onChange(wrong);
        win.press("Add Call");
        assert.equal(win.error, "Type how long the call lasted, in minutes.");
    }
    win.find(LENGTH).onChange("1.5");
    win.press("Add Call");
    assert.deepEqual([see(5.5).type, see(5.5).call.participants, lasts(5.5)], [3, ["1", "me"], 1.5]);

    assert.deepEqual(Object.keys(menu(plugins.fakeCalls, "message", { message: see(5.5) })), ["Edit Fake Call", "Remove Fake Call"]);
    choose("fakeCalls", 5.5, "Edit Fake Call");
    const change = window();
    assert.deepEqual([change.title, change.find(LENGTH).value, change.with(TIME).value], ["Edit Fake Call", "1.5", at(5.5)]);
    change.find({ title: "Missed call" }).onChange(true);
    change.find({ name: "You" }).onPick();
    change.press("Save");
    assert.deepEqual([see(5.5).author.id, see(5.5).call.participants, lasts(5.5)], ["me", ["1"], 1.5]);
    undoLast();
    assert.deepEqual(see(5.5).call.participants, ["1", "me"]);

    choose("fakeCalls", 5.5, "Edit Fake Call");
    window().with(TIME).onChange(at(9.5));
    window().press("Save");
    assert.deepEqual([call.calls.count(), lasts(9.5)], [1, 1.5]);

    // Nobody can be called on a server
    discord.stores.ChannelStore.servers["900"] = { id: "900", guild_id: "100" };
    assert.deepEqual(Object.keys(menu(plugins.fakeCalls, "message", { message: { ...see(5), channel_id: "900" } })), []);
});

test("fakeCalls: one still going counts as live for its Join button, which does nothing", async () => {
    const { discord, click, see, call, plugins, choose, window } = await open({ saved: { FakeCalls_Added: [[DM, [call_(5.5, { endedAt: null }), call_(6.5)]]] } });
    const { CallStore } = discord.stores;
    const isActive = n => CallStore.isCallActive(DM, id(n));
    let draws = 0;
    CallStore.addChangeListener(() => draws++);

    assert.equal(see(5.5).call.endedTimestamp, null);
    assert.deepEqual([isActive(5.5), isActive(6.5), isActive(5), CallStore.isCallActive(DM)], [true, false, false, false]);
    assert.deepEqual([click(5.5), click(6.5), click(5)], [false, true, true]);
    assert.equal(click(5.5, "message-actions"), true, "the buttons over it are Discord's to answer");
    CallStore.going = id(5);
    assert.equal(isActive(5), true, "a real one is as live as it is");

    choose("fakeCalls", 5.5, "Edit Fake Call");
    window().find({ title: "Still going" }).onChange(false);
    window().press("Save");
    assert.deepEqual([isActive(5.5), click(5.5), draws > 0], [false, true, true]);

    call.calls.add(call_(7.5, { endedAt: null }));
    plugins.fakeCalls.stop();
    assert.deepEqual([isActive(7.5), click(7.5), Object.hasOwn(CallStore, "isCallActive")], [false, true, false]);
});

// ---------------------------------------------------------------- Fake Time

const OLD = { FakeTime_Shifts: [[DM, 60 * MINUTE], [OTHER, 0]] };

test("fakeTime: a whole chat, a part of it, and what is made up in it", async () => {
    const { time, times, real, see, drawn, saved, plugins, discord } = await open({ saved: { FakeTime_Moves: [[DM, [{ ms: 60 * MINUTE }]]], FakeMessages_Added: [[DM, [message(5.5, { edited: true })]]], FakeCalls_Added: [[DM, [call_(6.5)]]] } });
    const all = with5.toSpliced(7, 0, 6.5);
    const by = ms => all.map(n => n + ms);
    assert.deepEqual(times(), by(60));
    assert.ok(drawn.every(({ times }) => times.every(n => n > 60)), "from the first time on");
    assert.deepEqual([minuteOf(real(5).timestamp), minuteOf(see(5.5).editedTimestamp), minuteOf(see(6.5).call.endedTimestamp)], [5, 65.5, 71.5]);
    assert.equal(see(5), see(5), "the same one while nothing changed");

    time.setMove(DM, { from: id(10), to: id(12) }, 90 * MINUTE);
    const parts = all.map(n => n >= 10 && n <= 12 ? n + 90 : n + 60);
    assert.deepEqual(times(), parts, "the newest that covers a message counts");
    time.setMove(DM, {}, 30 * MINUTE);
    assert.deepEqual(times(), by(30), "whichever that is");
    await wait(0);
    assert.deepEqual(saved("FakeTime_Moves"), [[DM, [{ from: id(10), to: id(12), ms: 90 * MINUTE }, { ms: 30 * MINUTE }]]]);
    assert.equal(plugins.fakeTime.hubSummary(), "1 conversation moved");

    time.setMove(DM, {}, 0);
    assert.deepEqual([times()[1], times().includes(100)], [2, true], "0 takes one off");
    plugins.fakeTime.stop();
    assert.deepEqual([times(), Object.hasOwn(discord.stores.ReadStateStore, "getOldestUnreadTimestamp")], [all, false]);
});

test("fakeTime: the bar for new messages says since when they show", async () => {
    const { time, discord } = await open();
    const { ReadStateStore } = discord.stores;
    const since = () => ReadStateStore.getOldestUnreadTimestamp(DM);
    time.setMove(DM, { from: id(20) }, 60 * MINUTE);
    assert.equal(since(), 0, "with nothing new there is no bar");
    ReadStateStore.oldest.set(DM, { id: id(25), at: at(25) });
    assert.equal(since(), at(85));
    ReadStateStore.oldest.set(DM, { id: id(15), at: at(15) });
    assert.equal(since(), at(15));

    let draws = 0;
    ReadStateStore.addChangeListener(() => draws++);
    time.resetAll();
    assert.ok(draws > 0);
});

test("fakeTime: the window for a whole chat", async () => {
    const { plugins, window, isOpen, times, undoLast, time } = await open();
    const start = () => menu(plugins.fakeTime, "gdm-context", { channel: { id: DM, type: 1 } });
    start()["Fake Time"]();
    const win = window();
    assert.deepEqual([win.title, win.buttons, win.with(TIME).value], ["Fake Time", ["Apply", "Cancel"], at(30)], "it begins with the latest message");
    win.press("Apply");
    assert.deepEqual([isOpen(), time.movedChats()], [false, []], "nothing changed, nothing kept");

    start()["Fake Time"]();
    window().with(TIME).onChange(at(45));
    window().press("Apply");
    assert.deepEqual(times(), ALL.map(n => n + 15));

    start()["Change Fake Time"]();
    assert.deepEqual([window().with(TIME).value, window().buttons], [at(45), ["Apply", "Cancel", "Reset"]]);
    window().press("Reset");
    assert.deepEqual(times(), ALL);
    undoLast();
    assert.deepEqual(times(), ALL.map(n => n + 15));
    undoLast();
    assert.deepEqual(times(), ALL);
});

test("fakeTime: a part, from one message to another in either order", async () => {
    const { choose, window, times, plugins, see, time } = await open();
    const labels = n => Object.keys(menu(plugins.fakeTime, "message", { message: see(n) }));
    choose("fakeTime", 12, "Fake Time From Here...");
    assert.deepEqual(labels(10), ["Fake Time Up To Here", "Cancel Selection"]);
    choose("fakeTime", 10, "Fake Time Up To Here");
    assert.deepEqual([window().with(TIME).value, labels(10)], [at(10), ["Fake Time From Here..."]], "it begins with the first of them");

    assert.match(window().text, /“message 10” to “message 12” 3 messages/);
    window().with(TIME).onChange(at(8.5));
    assert.match(window().text, /earlier than the message before it/);
    window().with(TIME).onChange(at(11.5));
    assert.match(window().text, /later than the message after it/);
    window().press("Apply");
    assert.deepEqual(times().slice(8, 14), [9, 11.5, 12.5, 13.5, 13, 14]);
    assert.deepEqual([labels(11), time.movesOf(DM)], [["Change Fake Time", "Fake Time From Here..."], [{ from: id(10), to: id(12), ms: 1.5 * MINUTE, first: "message 10", last: "message 12" }]]);

    choose("fakeTime", 11, "Change Fake Time");
    assert.equal(window().with(TIME).value, at(11.5));
    window().with(TIME).onChange(at(10.5));
    assert.match(window().text, /These messages move under a minute later/);
    window().press("Reset");
    assert.deepEqual(times(), ALL);

    choose("fakeTime", 5, "Fake Time From Here...");
    choose("fakeTime", 5, "Cancel Selection");
    assert.deepEqual(labels(5), ["Fake Time From Here..."]);
});

test("fakeTime: from the list, for a chat that is not loaded", async () => {
    const part = { from: id(3), to: id(4) };
    const { time, openTime, window } = await open({ saved: { FakeTime_Moves: [[OTHER, [{ ...part, ms: 60 * MINUTE, first: "hello", last: "bye" }]]] } });
    openTime.openFakeTime(OTHER, part);
    assert.equal(window().with(TIME).value, at(63));
    assert.match(window().text, /“hello” to “bye”/);
    window().with(TIME).onChange(at(93));
    window().press("Apply");
    assert.deepEqual(time.movesOf(OTHER), [{ ...part, ms: 90 * MINUTE, first: "hello", last: "bye" }], "it is still called what it was");

    openTime.openFakeTime(OTHER);
    assert.equal(window().with(TIME).value, at(30), "its newest message says when in its id");
});

test("fakeTime: saved when a chat could only move as a whole", async () => {
    const { times, disk } = await open({ saved: OLD });
    assert.deepEqual([times(), disk.data.has("FakeTime_Shifts"), disk.data.get("FakeTime_Moves")], [ALL.map(n => n + 60), false, [[DM, [{ ms: 60 * MINUTE }]]]]);
});

// ---------------------------------------------------------------- Inspect Messages

/** What the window has to begin with, and what is changed in it */
const shows = (n, change) => ({ content: `message ${n}`, sentAt: at(n), editedAt: null, files: [], ...change });
const keptOf = ({ saved }) => Object.fromEntries([...saved("InspectMessages_Edits")].map(([one, { channelId, original, author, ...changes }]) => [numberOf(one), changes]));

test("inspectMessages: text, time, edited tag and highlight, on that message only and for you alone", async () => {
    const app = await open();
    const { edit, see, real, drawn, asked, plugins, discord, disk } = app;
    asked();
    const before = discord.said.length;

    edit.change(see(5), shows(5, { content: "never said", sentAt: at(3), editedAt: at(9) }));
    edit.change(see(6), shows(6, { highlight: true }));
    assert.deepEqual([see(5).content, minuteOf(see(5).timestamp), minuteOf(see(5).editedTimestamp), see(5).mentioned], ["never said", 3, 9, false]);
    assert.deepEqual([see(6).content, see(6).mentioned, see(6).mentions], ["message 6", true, []], "who it mentions stays, as that is sent when you edit it");
    assert.deepEqual([real(5).content, minuteOf(real(5).timestamp), real(6).mentioned], ["message 5", 5, false]);
    assert.equal(see(7), real(7));
    assert.equal(see(5), see(5));
    assert.deepEqual([asked(), discord.said.length], [[], before], "and nobody was told");
    await wait(0);
    assert.deepEqual(keptOf(app), { 5: { content: "never said", timestamp: at(3), editedTimestamp: at(9) }, 6: { highlight: true } });

    const again = await open({ disk });
    assert.equal(again.see(5).content, "never said");
    assert.ok(again.drawn.every(({ texts }) => !texts.includes("message 5")), "nor there for a moment after a restart");
    assert.equal(again.plugins.inspectMessages.hubSummary(), "2 changed messages");

    plugins.inspectMessages.stop();
    assert.deepEqual([see(5), drawn.at(-1).texts[4]], [real(5), "message 5"]);
});

test("inspectMessages: only what is different is kept, and nothing once it is as it was", async () => {
    const app = await open();
    const { edit, see } = app;
    assert.equal(edit.change(see(5), shows(5)), null);
    // The window goes down to the second
    assert.equal(edit.change(see(5), shows(5, { sentAt: at(5) + 400 })), null);

    const undo = edit.change(see(5), shows(5, { content: "other" }));
    edit.change(see(5), shows(5, { content: "other", editedAt: at(5) }));
    await wait(0);
    assert.deepEqual(keptOf(app), { 5: { content: "other", editedTimestamp: at(5) } });
    edit.change(see(5), shows(5));
    assert.equal(edit.count(), 0);
    undo();
    assert.equal(edit.count(), 0, "undo goes back to before that one");

    edit.change(see(5), shows(5, { content: "one" }));
    const back = edit.change(see(5), shows(5, { content: "two" }));
    back();
    assert.equal(see(5).content, "one");
    edit.revert(id(5))();
    assert.equal(see(5).content, "one");
});

test("inspectMessages: the highlight goes by what it says, until you choose", async () => {
    const pinged = n => n === 3 ? { mentions: [{ id: "me" }], content: "hey <@me>" } : n === 5 ? { mentions: [{ id: "me" }] } : {};
    const { edit, see } = await open({ chats: { [DM]: messages(1, 30, pinged) } });
    const says = (n, content, highlight) => {
        edit.change(see(n), shows(n, { content, highlight }));
        return see(n).mentioned;
    };
    assert.deepEqual([see(3).mentioned, see(5).mentioned, see(7).mentioned], [true, true, false]);
    assert.deepEqual([says(7, "hey <@me>"), says(7, "hey <@!me>"), says(7, "hey @everyone"), says(7, "a@here.com"), says(7, "hey you")], [true, true, true, false, false]);
    assert.deepEqual([says(3, "hey you"), says(3, "hey <@me>!")], [false, true]);
    assert.equal(says(5, "hey you"), true, "it pinged you by its reply or a role");
    assert.deepEqual([says(5, "hey you", false), says(7, "hey you", true), says(7, "hey <@me>", false)], [false, true, false]);
});

test("inspectMessages: what a link shows goes with the link", async () => {
    const embeds = [{ url: "https://a.b/c", type: "video" }, { url: "https://d.e/f", type: "image" }, { rawTitle: "a bot's", type: "rich" }];
    const linked = n => n === 5 ? { content: "https://a.b/c and https://d.e/f", embeds, editHistory: [{ content: "first" }] } : n === 7 ? { content: "discord.gg/abc" } : {};
    const { edit, see } = await open({ chats: { [DM]: messages(1, 30, linked) } });
    const left = content => {
        edit.change(see(5), shows(5, { content }));
        return see(5).embeds.map(one => one.url ?? one.rawTitle);
    };
    assert.deepEqual(see(7).codedLinks, [{ type: "INVITE", code: "abc" }]);
    assert.deepEqual([left("https://a.b/c still"), left("no link")], [["https://a.b/c", "a bot's"], ["a bot's"]]);
    assert.deepEqual(see(5).editHistory, [], "what Message Logger has of it would give it away");

    edit.change(see(7), shows(7, { content: "discord.gg/xyz discord.gift/free" }));
    assert.deepEqual([see(7).codedLinks, see(7).giftCodes], [[{ type: "INVITE", code: "xyz" }], ["free"]]);
    edit.change(see(7), shows(7, { content: "discord.gg/abc", sentAt: at(1) }));
    assert.deepEqual(see(7).codedLinks, [{ type: "INVITE", code: "abc" }]);
});

test("inspectMessages: a time set in a chat that is moved is the time it shows", async () => {
    const { edit, see, time, disk } = await open({ saved: { FakeTime_Moves: [[DM, [{ ms: 60 * MINUTE }]]] } });
    const { sentAt, reallySentAt } = edit.lookInto(see(5));
    assert.deepEqual([minuteOf(sentAt), minuteOf(reallySentAt)], [65, 65]);
    edit.change(see(5), shows(5, { sentAt: at(80), editedAt: at(81) }));
    const look = ({ see }) => [minuteOf(see(5).timestamp), minuteOf(see(5).editedTimestamp)];
    assert.deepEqual([look({ see }), minuteOf(edit.lookInto(see(5)).reallySentAt)], [[80, 81], 65]);
    await wait(0);
    assert.deepEqual(look(await open({ disk })), [80, 81], "after a restart too");
    time.resetAll();
    assert.deepEqual(look({ see }), [20, 21]);
});

test("inspectMessages: Discord's own Edit begins with what a message really says", async () => {
    const { edit, see, act, discord, chats } = await open();
    const { MessageStore } = discord.stores;
    const box = () => discord.said.findLast(({ type }) => type === "MESSAGE_START_EDIT").content;
    edit.change(see(30), shows(30, { content: "never said" }));
    assert.equal(see(30).content, "never said");

    act.startEditMessageRecord(DM, see(30));
    assert.equal(box(), "message 30");
    act.startEditMessage(DM, id(30), "what you typed");
    assert.equal(box(), "what you typed");
    assert.equal(MessageStore.getLastEditableMessage(DM).content, "message 30", "with the up arrow too");
    act.startEditMessageRecord(DM, see(28));
    assert.equal(box(), "message 28");

    // Then it really is edited
    chats.edit(DM, { id: id(30), content: "message 30!", edited_timestamp: at(31) });
    assert.deepEqual([see(30).content, minuteOf(see(30).editedTimestamp), edit.editOf(id(30)).original.content], ["never said", 31, "message 30!"]);
    act.startEditMessageRecord(DM, see(30));
    assert.equal(box(), "message 30!");
});

test("inspectMessages: files are changed here, and what Discord is asked is only about those it has", async () => {
    const file = name => ({ id: name, filename: `${name}.png`, url: `https://cdn/${name}` });
    const own = [file("1"), file("2"), file("3")];
    const { edit, see, real, act, asked, window, choose } = await open({ chats: { [DM]: messages(1, 30, n => n === 6 ? { attachments: own } : {}) } });
    const names = () => see(6).attachments.map(one => one.id);
    const mine = { id: "900", name: "mine.png", type: "image/png", size: 5, url: "https://local/mine" };
    const [first, second, third] = own.map(one => ({ id: one.id, keep: one.id, name: one.filename, type: "", size: 0, url: one.url }));

    // In another order, without the second and with one of yours
    edit.change(see(6), shows(6, { files: [third, mine, first] }));
    assert.deepEqual([names(), see(6).attachments[1].filename, real(6).attachments.length], [["3", "900", "1"], "mine.png", 3]);
    asked();
    const send = async list => {
        await act.patchMessageAttachments(DM, id(6), list);
        return asked().map(([, body]) => body.attachments.map(one => one.id));
    };

    assert.deepEqual([await send(see(6).attachments.filter(one => one.id !== "900")), names()], [[], ["3", "1"]], "yours comes off here");
    edit.change(see(6), shows(6, { files: [third, mine, first] }));
    assert.deepEqual([await send(see(6).attachments.filter(one => one.id !== "3")), names()], [[["1", "2"]], ["900", "1"]], "one of its own there, and the hidden one stays");

    edit.change(see(6), shows(6, { files: [third, mine, first] }));
    await act.patchMessageAttachments(DM, id(6), [{ id: "3" }, { id: "900", description: "a" }, { id: "1" }]);
    assert.deepEqual(asked(), [], "a description for yours");
    await act.patchMessageAttachments(DM, id(6), [{ id: "3", description: "a", is_spoiler: true }, { id: "900" }, { id: "1" }]);
    assert.deepEqual(asked(), [[`patch /channels/10/messages/${id(6)}`, { attachments: [{ id: "1" }, { id: "2" }, { id: "3", description: "a", is_spoiler: true }] }]]);

    // And the window has them the way they show
    choose("inspectMessages", 6, "Inspect Message");
    assert.deepEqual(window().with("files").files.map(one => one.id), ["3", "900", "1"]);
    edit.change(see(6), shows(6, { files: [first, second, third] }));
    assert.equal(edit.count(), 0, "as they were is no change");
    await act.patchMessageAttachments(DM, id(6), [{ id: "1" }]);
    assert.equal(asked().length, 1, "and then it is Discord's alone");
});

test("inspectMessages: its window", async () => {
    const { choose, window, see, undoLast, edit } = await open();
    const start = () => choose("inspectMessages", 5, "Inspect Message");
    start();
    const win = window();
    assert.deepEqual([win.title, win.buttons, win.find(TEXT).value, win.with(TIME).value, win.find(EDITED).value, win.find(HIGHLIGHT).value], ["Inspect Message", ["Apply", "Cancel"], "message 5", at(5), false, false]);
    win.find(TEXT).onChange("hey <@me>");
    assert.equal(win.find(HIGHLIGHT).value, true);
    win.find(EDITED).onChange(true);
    win.with(TIME).onChange(at(4));
    win.press("Apply");
    assert.deepEqual([see(5).content, see(5).mentioned, minuteOf(see(5).timestamp), minuteOf(see(5).editedTimestamp)], ["hey <@me>", true, 4, 5]);

    start();
    assert.deepEqual([window().buttons, window().find(TEXT).value], [["Apply", "Cancel", "Revert"], "hey <@me>"]);
    window().with(TIME).onChange(at(3));
    window().find({ children: "Original" }).onClick();
    assert.equal(window().with(TIME).value, at(5));
    window().press("Revert");
    assert.deepEqual([see(5).content, edit.count()], ["message 5", 0]);
    undoLast();
    assert.equal(see(5).content, "hey <@me>");
    undoLast();
    assert.equal(edit.count(), 0);
});

test("inspectMessages: what was made up has a window of its own, which takes over an older change to it", async () => {
    const original = { content: "fake 5.5", timestamp: at(5.5), editedTimestamp: null };
    const edits = new Map([[id(5.5), { channelId: DM, original, content: "changed", timestamp: at(5.7), highlight: true }], [id(6.5), { channelId: DM, original, timestamp: at(6.8) }]]);
    const { choose, window, see, edit, fake, call, undoLast } = await open({ saved: { FakeMessages_Added: [[DM, [message(5.5)]]], FakeCalls_Added: [[DM, [call_(6.5)]]], InspectMessages_Edits: edits } });
    const look = () => [see(5.5)?.content, see(5.5) && minuteOf(see(5.5).timestamp), see(5.5)?.mentioned, edit.count()];
    assert.deepEqual(look(), ["changed", 5.7, true, 2]);

    choose("inspectMessages", 5.5, "Inspect Message");
    assert.deepEqual([window().title, window().find(TEXT).value, window().with(TIME).value, window().find(HIGHLIGHT).value], ["Edit Fake Message", "changed", at(5.7), true]);
    window().press("Save");
    assert.deepEqual([look(), fake.messages.find(DM, id(5.5)).content], [["changed", 5.7, true, 1], "changed"]);
    undoLast();
    assert.deepEqual([look(), fake.messages.find(DM, id(5.5)).content], [["changed", 5.7, true, 2], "fake 5.5"]);

    choose("inspectMessages", 6.5, "Inspect Message");
    assert.deepEqual([window().title, window().with(TIME).value], ["Edit Fake Call", at(6.8)]);
    window().press("Save");
    assert.deepEqual([minuteOf(see(6.5).timestamp), minuteOf(see(6.5).call.endedTimestamp), call.calls.find(DM, id(6.5)).startedAt], [6.8, 11.8, at(6.8)]);
});

test("inspectMessages: from older versions, and a sync", async () => {
    const original = { content: "message 5", timestamp: at(5), editedTimestamp: null };
    const { see, disk, edit, plugins, saved } = await open({ saved: { QuickInspect_Edits: { [id(5)]: { channelId: DM, original, content: "old" }, [id(6)]: null } } });
    assert.deepEqual([see(5).content, disk.data.has("QuickInspect_Edits"), edit.count()], ["old", false, 1]);
    await wait(0);
    assert.equal(saved("InspectMessages_Edits").get(id(5)).author.username, "user1", "who it is from is learned as it shows");

    disk.data.set("InspectMessages_Edits", new Map([[id(7), { channelId: DM, original: { ...original, content: "message 7" }, content: "synced" }]]));
    plugins.inspectMessages.dataChanged();
    await wait(5);
    assert.deepEqual([see(5).content, see(7).content], ["message 5", "synced"]);
});

// ---------------------------------------------------------------- search

/** Discord has two stores of this name. The one with the results is only made when you first search */
const SEARCH = { SearchMessageStore: { getMessage() { } } };

/**
 * Search in a chat: what the server found there, by number, comes 25 at a time. Hands back what shows
 * of that page, and how many there are said to be.
 */
function searching({ discord, real }) {
    let now = {};
    const results = discord.make("SearchMessageStore", {
        getMessages: where => where === now.where ? now.page : null,
        getTotalCount: where => where === now.where ? now.total : 0
    });
    discord.make("SearchQueryStore", {
        getSearchResultsQuery: where => where === now.where ? now.query : null,
        getSearchResultsOffset: () => now.offset
    });

    const search = (query, hits, { offset = 0, where = DM } = {}) => {
        const found = hits.toSorted((a, b) => query.sort_order === "asc" ? a - b : b - a).map(n => real(n));
        now = { where, query, offset, total: found.length, page: found.slice(offset, offset + 25) };
        return [results.getMessages(where).map(one => numberOf(one.id)), results.getTotalCount(where)];
    };
    return { search, results, isLoading: () => void (now.page = null) };
}
const down = (from, to) => range(from, to).reverse();

test("search: a fake message is found where it belongs, on one page and no other", async () => {
    const fakes = [message(5.5), message(20.5), message(30.5, { content: "something", highlight: true })];
    const app = await open({ on: PLUGINS, made: SEARCH, options: { fillSearch: false }, saved: { FakeMessages_Added: [[DM, fakes]], FakeCalls_Added: [[DM, [call_(7.5)]]] } });
    const { search, results, isLoading } = searching(app);

    assert.deepEqual(search({ content: "e" }, ALL), [[30.5, ...down(21, 30), 20.5, ...down(6, 20)], 33]);
    assert.equal(results.getMessages(DM), results.getMessages(DM), "the same while nothing changes, or Discord would draw forever");
    assert.deepEqual(search({ content: "e", search_session_id: "2" }, ALL, { offset: 25 }), [[5.5, ...down(1, 5)], 33]);
    assert.deepEqual(search({ content: "e", sort_order: "asc" }, ALL), [[...range(1, 5), 5.5, ...range(6, 20), 20.5, ...range(21, 25)], 33]);
    assert.deepEqual(search({ content: "e", sort_order: "asc" }, ALL, { offset: 25 }), [[...range(26, 30), 30.5], 33]);
    assert.deepEqual(search({ content: "e", sort_by: "relevance" }, ALL), [[5.5, 20.5, 30.5, ...down(6, 30)], 33]);
    assert.deepEqual(search({ content: "e", sort_by: "relevance" }, ALL, { offset: 25 }), [down(1, 5), 33]);

    // And only by what fits it
    assert.deepEqual([{ content: "FAKE" }, { content: "\"fake 20\"" }, { mentions: ["me"] }, { author_id: ["2"] }, { author_id: "1", max_id: id(20) }, { content: "fake", slash_command: ["5"] }, { content: "no" }].map(query => search(query, [])), [
        [[20.5, 5.5], 2], [[20.5], 1], [[30.5], 1], [[], 0], [[5.5], 1], [[], 0], [[], 0]
    ]);
    assert.deepEqual([OTHER, "DMS", "77"].map(where => search({ content: "fake" }, [], { where })), [[[], 0], [[20.5, 5.5], 2], [[], 0]]);

    app.hidden.hideMessage(app.see(20.5));
    assert.deepEqual(search({ content: "fake" }, []), [[5.5], 1]);
    app.plugins.fakeMessages.stop();
    assert.deepEqual(search({ content: "fake" }, []), [[], 0]);
    isLoading();
    assert.equal(results.getMessages(DM), null);
});

test("search: nothing made up is found as long as it could be sent", async test => {
    const app = await open({ on: ["fakeMessages"], made: SEARCH, safe: false, saved: { FakeMessages_Added: [[DM, [message(5.5)]]] } });
    test.after(() => app.plugins.fakeMessages.stop());
    assert.deepEqual(searching(app).search({ content: "e" }, range(1, 5)), [down(1, 5), 5]);
});

test("search: a changed message is found by what it shows, not by what it says", async () => {
    const app = await open({ made: SEARCH, saved: { FakeTime_Moves: [[DM, [{ ms: 60 * MINUTE }]]] } });
    const { search, results } = searching(app);
    app.edit.change(app.see(5), shows(5, { content: "never said", sentAt: at(65) }));
    app.edit.change(app.see(9), shows(9, { sentAt: at(2) }));

    assert.deepEqual(search({ content: "message" }, ALL), [down(6, 30), 29]);
    assert.deepEqual(search({ content: "message" }, ALL, { offset: 25 }), [down(1, 4), 29]);
    assert.deepEqual(search({ content: "message 5" }, [5, 15, 25]), [[25, 15], 2]);
    assert.deepEqual(search({ content: "never" }, []), [[5], 1]);
    assert.deepEqual(search({ author_id: ["1"] }, [3, 5, 9]), [[9, 5, 3], 3]);
    assert.deepEqual(results.getMessages(DM).map(one => [one.content, minuteOf(one.timestamp)]), [["message 9", 2], ["never said", 65], ["message 3", 63]]);
    await wait(0);

    // In a chat that is not loaded it goes by what was kept of it
    const again = await open({ made: SEARCH, disk: app.disk, chat: OTHER });
    const later = searching(again);
    assert.deepEqual(later.search({ content: "never" }, [], { where: "DMS" }), [[5], 1]);
    assert.deepEqual(later.results.getMessages("DMS").map(one => [one.author.username, minuteOf(one.timestamp)]), [["user1", 65]]);
});

// ---------------------------------------------------------------- all of them together

test("all at once they come to the same, whichever starts first", async () => {
    const saved = () => ({
        FakeTime_Moves: [[DM, [{ from: id(4), to: id(6), ms: 60 * MINUTE }]]],
        FakeMessages_Added: [[DM, [message(5.2), message(8.5), message(9.5)]]],
        FakeCalls_Added: [[DM, [call_(5.6)]]],
        InspectMessages_Edits: new Map([5, 5.2, 7].map(n => [id(n), { channelId: DM, original: { content: "", timestamp: at(n), editedTimestamp: null }, content: `changed ${n}` }])),
        HideMessages_Hidden: { messages: [`${DM}:${id(6)}`, `${DM}:${id(8.5)}`], globalWords: ["changed 7"] }
    });
    const orders = [PLUGINS, PLUGINS.toReversed(), [...PLUGINS.slice(2), ...PLUGINS.slice(0, 2)]];
    for (const on of orders) {
        const { shown, plugins, drawn } = await open({ on, saved: saved() });
        const now = () => shown().slice(2, 10).map(one => [numberOf(one.id), one.content, minuteOf(one.timestamp)]);
        assert.deepEqual(now(), [
            [3, "message 3", 3], [4, "message 4", 64], [5, "changed 5", 65], [5.2, "changed 5.2", 65.2], [5.6, "", 65.6], [8, "message 8", 8], [9, "message 9", 9], [9.5, "fake 9.5", 9.5]
        ]);
        assert.ok(drawn.length && drawn.every(({ numbers, texts }) => numbers.includes(5.2) && !numbers.includes(6) && !texts.includes("message 5")), "and nothing else before that");

        for (const name of on) plugins[name].stop();
        assert.deepEqual(shown().map(one => one.content), ALL.map(n => `message ${n}`));
    }
});

both("one that was saved badly is left out, and the rest is there", async ({ plugin, key, one, list }) => {
    const app = await open({ saved: { [key]: [[DM, [{ id: id(9.5), channelId: DM }, one(5.5)]]] } });
    assert.deepEqual(app.numbers(), with5);
    assert.match(app.plugins[plugin].hubProblem(), /Discord changed something/);
    const all = list(app);
    all.remove(all.find(DM, id(9.5)));
    assert.deepEqual([app.plugins[plugin].hubProblem(), app.numbers()], ["", with5]);
});

test("they are there in a chat Discord shows before it has connected", async () => {
    const { drawn, see } = await open({
        saved: {
            FakeTime_Moves: [[DM, [{ ms: 60 * MINUTE }]]],
            FakeMessages_Added: [[DM, [message(5.5)]]],
            InspectMessages_Edits: new Map([[id(7), { channelId: DM, original: { content: "message 7", timestamp: at(7), editedTimestamp: null }, content: "changed" }]])
        },
        between: async discord => {
            await discord.chats.read(DM);
            assert.equal(discord.stores.MessageStore.getMessages(DM).length, 31);
        }
    });
    assert.ok(drawn.every(({ numbers, texts, times }) => numbers.length === 31 && texts[7] === "changed" && times[0] === 61));
    assert.equal(see(5.5).author.username, "user1");
});

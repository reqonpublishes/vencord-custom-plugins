// Hide Messages in the real app
import assert from "node:assert/strict";

import { becomes, DM, ENTRY, live, MESSAGE, stays, WINDOW } from "./app.mjs";
import { dmOf, idAt, ME, message, NOW, person, world } from "./world.mjs";

const ADA = dmOf(0);
const LIST = '[data-list-id="chat-messages"]';
const CHAT = LIST + " ";
const FOUND = '[class*="searchResult"] ';
const PINS = '[aria-label="Pinned Messages"]';

const ALL = ["are you around later?", "yes, after six", "great", "bring the red one", "found it", "see you soon"];
const without = (...texts) => ALL.filter(text => !texts.includes(text));

const user = (account, id) => account.ready.users.find(one => one.id === id);
const from = (account, id, text, at, more) => message(ADA, user(account, id), text, at, { channel_type: 1, ...more });

/** What you see in the chat, top to bottom. An edited one without its mark */
const said = app => async () => (await app.texts(CHAT + MESSAGE)).map(text => text.replace(/ ?\(edited\).*$/, ""));
const hide = (app, text, ...entry) => app.choose(CHAT + MESSAGE, text, "Hide Options", ...entry.length ? entry : ["Hide Message"]);

/** Whether a message is where you can see it, not just somewhere in the chat */
const inSight = (app, text) => () => app.run((selector, text) => {
    const one = [...document.querySelectorAll(selector)].find(found => found.textContent === text);
    const { x, y, height } = one?.getBoundingClientRect() ?? {};
    return !!one?.contains(document.elementFromPoint(x + 4, y + height / 2));
}, CHAT + MESSAGE, text);

/** How often the chat was asked for */
const loads = app => app.asked.filter(({ method, url }) => method === "GET" && url.includes(`/channels/${ADA}/messages?`)).length;
const queries = app => app.asked.filter(({ url }) => url.includes(`/channels/${ADA}/messages?`)).map(({ url }) => Object.fromEntries(new URL(url, "http://x").searchParams));

const path = "/channels/@me/" + ADA;

/** A chat with that many messages from Ada, one a minute until this hour */
function long(count) {
    const account = world();
    account.messages[ADA] = Array.from({ length: count }, (_, n) => from(account, person(0), "line " + n, NOW - (count - n) * 60_000));
    account.ready.private_channels[0].last_message_id = account.messages[ADA].at(-1).id;
    return account;
}

async function search(app, text) {
    await app.click('[aria-label="Search ada_x"]');
    await app.type(text);
    await app.key("Enter");
}

live("Messages", {
    async "a hidden message is gone, and still is after a reload"(open) {
        const app = await open({ path });
        await becomes(said(app), ALL);
        const before = loads(app);
        await hide(app, "great");
        await becomes(said(app), without("great"));
        assert.equal(loads(app), before, "the chat is not loaded again");

        await app.load();
        await stays(said(app), without("great"));
        assert.deepEqual((await app.seen()).filter(row => /great/.test(row)), [], "never on screen while loading");

        await app.showHidden();
        await becomes(said(app), ALL);
        await app.hideAgain();
        await becomes(said(app), without("great"));
        assert.deepEqual(app.sent(), []);
    },

    async "a stretch is hidden from one message up to another, and one of it can come back"(open) {
        const app = await open({ path });
        await hide(app, "found it", "Hide From Here...");
        await hide(app, "yes, after six", "Hide Up To Here");
        await becomes(said(app), ["are you around later?", "see you soon"]);

        await app.showHidden();
        await becomes(said(app), ALL);
        await hide(app, "great", "Unhide Message");
        await app.hideAgain();
        await becomes(said(app), ["are you around later?", "great", "see you soon"]);

        await app.load();
        await becomes(said(app), ["are you around later?", "great", "see you soon"]);
    },

    async "a chat hidden as a whole is empty, and goes on from there"(open) {
        const app = await open({ path });
        await app.choose(DM, "Ada", "Hide Options", "Hide Messages");
        await becomes(said(app), []);
        await app.real("MESSAGE_CREATE", from(app.account, person(0), "are you there?", Date.now()));
        await becomes(said(app), ["are you there?"]);

        // It is not loaded over and over for being empty
        const before = loads(app);
        for (const [name, n] of [["Cleo", 2], ["Ada", 0], ["Cleo", 2], ["Ada", 0]]) {
            await app.click(DM, name);
            await becomes(app.path, "/channels/@me/" + dmOf(n));
        }
        await stays(said(app), ["are you there?"]);
        assert.equal(loads(app), before);

        await app.choose(DM, "Ada", "Hide Options", "Unhide Messages");
        await becomes(said(app), [...ALL, "are you there?"]);
        assert.equal(loads(app), before);
        assert.deepEqual(app.sent(), []);
    },

    async "a word hides what is there and what comes in"(open) {
        const app = await open({ path });
        const inbox = () => app.ask("ReadStateStore", "getUnreadCount", dmOf(1));
        await hide(app, "great", "Hide Words...");
        await app.click(WINDOW + " button", "Every chat");
        await app.click('[placeholder^="A word or phrase"]');
        await app.type("Red");
        await app.key("Enter");
        await app.click(WINDOW + " button", "Apply");
        await becomes(said(app), without("bring the red one"));

        const late = from(app.account, person(0), "the red one, please", Date.now());
        await app.real("MESSAGE_CREATE", late);
        await app.real("MESSAGE_CREATE", { ...from(app.account, person(1), "a red one", Date.now()), channel_id: dmOf(1) });
        await stays(said(app), without("bring the red one"));
        assert.equal(await inbox(), 0, "nothing new in the other chat");

        // edited, it says something else now
        app.account.messages[ADA].push({ ...late, content: "the blue one, please" });
        await app.real("MESSAGE_UPDATE", { ...late, content: "the blue one, please", edited_timestamp: new Date().toISOString() });
        await becomes(said(app), [...without("bring the red one"), "the blue one, please"]);
        assert.deepEqual(app.sent(), []);
    },

    async "a reply to a hidden message does not show what it said"(open) {
        const account = world();
        const [, , great] = account.messages[ADA];
        account.messages[ADA].push(from(account, person(0), "about that", NOW + 1000, { type: 19, message_reference: { type: 0, channel_id: ADA, message_id: great.id }, referenced_message: great }));
        const app = await open({ account, path });
        const quotes = () => app.texts('[class*="repliedMessage"], [class*="repliedTextPreview"]');
        await becomes(async () => (await quotes()).some(text => text.includes("great")), true);
        await hide(app, "great");
        await becomes(said(app), [...without("great"), "about that"]);
        await becomes(async () => (await quotes()).every(text => /Original message was deleted/.test(text)), true);
        await app.load();
        await becomes(said(app), [...without("great"), "about that"]);
        assert.deepEqual((await app.seen()).filter(row => /great/.test(row)), []);
    },

    async "it is not among the pins, and not found by a search"(open) {
        const account = world();
        for (const n of [1, 3]) account.messages[ADA][n].pinned = true;
        const app = await open({ account, path });
        await hide(app, "bring the red one");
        await app.click(PINS);
        await becomes(async () => (await app.texts(MESSAGE)).slice(-1), ["yes, after six"]);
        assert.deepEqual((await app.texts(MESSAGE)).filter(text => /red one/.test(text)), []);
        await app.key("Escape");

        await search(app, "e");
        const results = () => app.texts(FOUND + MESSAGE);
        await becomes(results, ["see you soon", "great", "yes, after six", "are you around later?"]);
        // hidden from the results, it goes at once
        await app.choose(FOUND + MESSAGE, "great", "Hide Options", "Hide Message");
        await becomes(results, ["see you soon", "yes, after six", "are you around later?"]);
        await becomes(said(app), without("bring the red one", "great"));
        await app.showHidden();
        await becomes(async () => (await results()).length, 5);
    },

    async "scrolling back goes past a long hidden stretch"(open) {
        const account = long(700);
        const app = await open({ account, path });
        const first = async () => (await said(app)())[0];
        await becomes(async () => (await said(app)()).at(-1), "line 699");
        await hide(app, "line 690", "Hide From Here...");
        await app.run((channel, id) => window.Vencord.Webpack.Common.NavigationRouter.transitionTo(`/channels/@me/${channel}/${id}`), ADA, account.messages[ADA][60].id);
        await becomes(async () => (await said(app)()).includes("line 60"), true);
        await hide(app, "line 60", "Hide Up To Here");
        await becomes(async () => (await said(app)()).includes("line 60"), false);

        const before = loads(app);
        await app.load();
        for (let tries = 0; tries < 40 && await first() !== "line 0"; tries++) {
            await app.wheel(LIST, -3000);
            await app.wait(150);
        }
        assert.deepEqual(await said(app)(), account.messages[ADA].map(one => one.content).filter((text, n) => n < 60 || n > 690), "all the way back, with nothing in between");
        assert.ok(loads(app) - before <= 5, `with few requests: ${loads(app) - before}`);
        assert.ok(queries(app).every(({ before: id }) => !id || account.messages[ADA].some(one => one.id === id)), "none asks about a message that is not real");
    },

    async "a chat that ends with nothing but hidden messages shows what came before"(open) {
        const account = long(300);
        for (const one of account.messages[ADA].slice(150)) one.content = one.content.replace("line", "spam");
        const app = await open({ account, path });
        await becomes(async () => (await said(app)()).at(-1), "spam 299");
        await hide(app, "spam 299", "Hide Words...");
        await app.click('[placeholder^="A word or phrase"]');
        await app.type("spam");
        await app.key("Enter");
        await app.click(WINDOW + " button", "Apply");
        await becomes(inSight(app, "line 149"), true);

        await app.load();
        await becomes(inSight(app, "line 149"), true);
        assert.deepEqual((await app.seen()).filter(row => /spam/.test(row)), []);
        // and it is still the end of the chat, where what is new comes in
        await app.wheel(LIST, -300);
        await app.wait(500);
        await app.wheel(LIST, 3000);
        await app.real("MESSAGE_CREATE", from(account, person(0), "something new", Date.now()));
        await becomes(inSight(app, "something new"), true);
    },

    async "going to a hidden message ends up at the nearest one that shows"(open) {
        const account = long(700);
        const app = await open({ account, path });
        const goTo = n => app.run((channel, id) => window.Vencord.Webpack.Common.NavigationRouter.transitionTo(`/channels/@me/${channel}/${id}`), ADA, account.messages[ADA][n].id);
        await goTo(400);
        await becomes(async () => (await said(app)()).includes("line 400"), true);
        await hide(app, "line 400", "Hide From Here...");
        await goTo(10);
        await becomes(async () => (await said(app)()).includes("line 10"), true);
        await hide(app, "line 10", "Hide Up To Here");

        await goTo(699);
        await becomes(async () => (await said(app)()).includes("line 699"), true);
        const before = queries(app).length;
        await goTo(200);
        await becomes(inSight(app, "line 401"), true);
        assert.deepEqual(queries(app).slice(before).flatMap(({ around }) => around ?? []), [account.messages[ADA][400].id], "straight away");
        assert.deepEqual((await said(app)()).filter(text => +text.slice(5) >= 10 && +text.slice(5) <= 400), []);
    },

    async "Not In leaves chats out of a search"(open) {
        const account = world({ dms: 4 });
        const app = await open({ account, path });
        /** Whose chats the results are from */
        const results = () => app.run((found, chats) => [...document.querySelectorAll(found)].map(one => chats.find(([, ids]) => ids.some(id => one.id.endsWith(id)))?.[0]),
            FOUND + MESSAGE, Object.entries(account.messages).map(([id, all]) => [account.ready.private_channels.findIndex(one => one.id === id), all.map(one => one.id)]));
        await search(app, "great");
        await becomes(results, [0]);
        await app.openMenu('[class*="searchResultsWrap"] [aria-label="Settings"]', undefined, app.click);
        await app.click(ENTRY, "Search all DMs");
        await becomes(results, [0, 1, 2, 3, 4]);

        const filters = async () => {
            await app.click('[class*="searchResultsWrap"] button', "Filters");
            await app.wanted(WINDOW, "Not In");
        };
        await filters();
        await app.click(await app.run(() => "#" + CSS.escape([...document.querySelectorAll('[role="dialog"] input')].find(one => document.getElementById(one.getAttribute("aria-labelledby"))?.textContent.startsWith("Not In")).id)));
        await app.type("cle");
        await app.click('[role="option"]', "cleo_x");
        await app.click(WINDOW, "Filters");
        await app.click(WINDOW + " button", "Apply Filters");
        await becomes(app.windows, []);
        await becomes(results, [0, 1, 3, 4]);
        assert.ok(app.asked.filter(({ url }) => url.endsWith("/search/tabs")).every(({ body }) => !body.includes(dmOf(2))), "Discord is not told which");

        await filters();
        await app.click(WINDOW + " button", "Clear Filters");
        await app.click(WINDOW + " button", "Apply Filters");
        await becomes(results, [0, 1, 2, 3, 4]);
    },

    async "a fake message added where everything is hidden is there, and stays"(open) {
        const app = await open({ path });
        await app.choose(DM, "Ada", "Hide Options", "Hide Messages");
        await becomes(said(app), []);
        await app.choose(DM, "Ada", "Fake Options", "Add Fake Message");
        await app.click(WINDOW + " button", "-1d");
        await app.click(WINDOW + " textarea");
        await app.type("made up");
        await app.click(WINDOW + " button", "Add Message");
        await becomes(said(app), ["made up"]);

        await app.load();
        await becomes(said(app), ["made up"]);
        await app.choose(DM, "Ada", "Hide Options", "Unhide Messages");
        await becomes(async () => (await said(app)()).toSorted(), [...ALL, "made up"].toSorted());
        assert.deepEqual(app.sent(), []);
    },

    async "the button above a message shows while Ctrl is held"(open) {
        const app = await open({ path });
        const ctrl = type => app.page.send("Input.dispatchKeyEvent", { type, key: "Control", code: "ControlLeft", windowsVirtualKeyCode: 17, modifiers: type === "keyUp" ? 0 : 2 });
        const button = '[aria-label="Hide Message"]';
        await app.hover(CHAT + MESSAGE, "great");
        await app.wanted('[aria-label="Add Reaction"]');
        assert.equal(await app.find(button), null);
        await ctrl("rawKeyDown");
        await app.click(button);
        await ctrl("keyUp");
        await becomes(said(app), without("great"));
    },

    async "the arrow up edits, and +:heart: reacts to, the last message you can see"(open) {
        const app = await open({ path });
        const box = '[role="textbox"][aria-label^="Message"]';
        await hide(app, "found it");
        await hide(app, "see you soon");
        await becomes(said(app), without("found it", "see you soon"));

        await app.click(box);
        await app.key("ArrowUp");
        await becomes(async () => (await app.texts('[id^="chat-messages-"] [role="textbox"]')), ["yes, after six"]);
        await app.key("Escape");
        await app.click(box);
        await app.type("+:heart: ");
        await app.key("Enter");
        await becomes(async () => app.sent().map(line => line.replace(/\?.*$/, "")), [`PUT /channels/${ADA}/messages/${app.account.messages[ADA][3].id}/reactions/%E2%9D%A4%EF%B8%8F/%40me`]);
    },

    async "everything hidden is on the list in settings, and comes back from there"(open) {
        const app = await open({ path });
        await hide(app, "great");
        await app.choose(DM, "Cleo", "Hide Options", "Hide Messages");
        const rows = () => app.texts('[class*="vc-chm-chat"]');
        await app.run(() => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings("reqord_messages_panel"));
        await app.click('[role="tab"], button', "Hidden");
        await becomes(async () => (await app.texts('[class*="vc-chm-chat"] [class*="name"]')), ["Ada", "Cleo"]);
        await app.click('[aria-label="Unhide All Here"]');
        await becomes(async () => (await rows()).length, 1);
        await app.click("button", "Unhide All");
        await app.wanted("div", "Nothing hidden");
        await app.key("Escape");
        await becomes(said(app), ALL);
        assert.deepEqual(app.sent(), []);
    },

    async "switched off, the chat is Discord's own again"(open) {
        const app = await open({ path });
        const own = () => app.run(() => ["MessageStore", "ReferencedMessageStore", "ChannelPinsStore", "RecentMentionsStore", "SavedMessagesStore", "SearchMessageStore"]
            .flatMap(name => Object.getOwnPropertyNames(window.Vencord.Webpack.findStore(name)).filter(key => /^(get|has|is)[A-Z]/.test(key)).map(key => name + "." + key)));
        const before = await own();
        await hide(app, "great");
        await becomes(said(app), without("great"));
        await app.plugin("HideMessages", false);
        await becomes(said(app), ALL);
        assert.deepEqual((await own()).filter(key => !before.includes(key)), []);
        await app.plugin("HideMessages", true);
        await becomes(said(app), without("great"));
        assert.deepEqual(await own(), before, "nothing is left behind or put on twice");
    }
});

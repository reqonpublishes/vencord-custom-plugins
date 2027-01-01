// Fake Messages, Fake Calls, Fake Time and Inspect Messages in the real app
import assert from "node:assert/strict";

import { becomes, DM, live, MESSAGE, stays, WINDOW } from "./app.mjs";
import { ADA, ALL, answered, BOX, CHAT, flip, FOUND, found, from, path, pick, retype, ROW, said, search, setTime, times } from "./chat.mjs";
import { dmOf, person } from "./world.mjs";

const HOUR = 3_600_000;

const fake = (app, text, entry) => app.choose(CHAT + MESSAGE, text, "Fake Options", entry);
const press = (app, button) => app.click(WINDOW + " button", button);
/** The chat with these put in after one of its messages */
const after = (text, ...more) => ALL.toSpliced(ALL.indexOf(text) + 1, 0, ...more);

/** Fill in the window that is open, and close it */
async function write(app, text, button) {
    await retype(app, text);
    await press(app, button);
    // with BetterSettings on, Discord loses a click in the first moment after a window closes
    await stays(app.windows, [], undefined, 300);
}

live("Fakes", {
    async "a fake message goes where it was added, and so do replies and changes to it"(open) {
        const app = await open({ path });
        await fake(app, "great", "Add Fake Message");
        await write(app, "made up", "Add");
        await becomes(said(app), after("great", "made up"));

        await fake(app, "made up", "Fake Reply");
        await write(app, "an answer", "Add");
        await becomes(said(app), after("great", "made up", "an answer"));
        await becomes(answered(app), ["made up"]);

        await fake(app, "made up", "Edit Fake Message");
        await write(app, "another text", "Save");
        await becomes(said(app), after("great", "another text", "an answer"));
        await becomes(answered(app), ["another text"]);

        await app.load();
        await stays(said(app), after("great", "another text", "an answer"));
        await becomes(answered(app), ["another text"]);
        await fake(app, "another text", "Remove Fake Message");
        await becomes(said(app), after("great", "an answer"));
        await app.key("z", { ctrl: true });
        await becomes(said(app), after("great", "another text", "an answer"));
        assert.deepEqual(app.sent(), []);
    },

    async "what Discord itself does with a fake message stays on this PC"(open) {
        const app = await open({ path });
        const reactions = () => app.run(row => document.querySelectorAll(row + ' [class*="reactionInner"]').length, ROW);
        await fake(app, "see you soon", "Add Fake Message");
        await pick(app, "You");
        await write(app, "mine", "Add");
        await becomes(said(app), [...ALL, "mine"]);

        await app.click(BOX);
        await app.type("+:heart: ");
        await app.key("Enter");
        await becomes(reactions, 1);
        await app.click(BOX);
        await app.key("ArrowUp");
        await app.wanted(WINDOW, "Edit Fake Message");
        await write(app, "mine too", "Save");
        await becomes(said(app), [...ALL, "mine too"]);

        await app.choose(CHAT + MESSAGE, "mine too", "Forward");
        await app.wanted(WINDOW, "Forward To");
        await app.click(WINDOW + ' [class*="vc-cp-row-click"]', "Cleo");
        await press(app, "Send");
        await app.load("/channels/@me/" + dmOf(2));
        await becomes(said(app), [...ALL, "mine too"]);
        await app.load(path);
        await becomes(said(app), [...ALL, "mine too"]);
        await becomes(reactions, 1);

        await app.choose(CHAT + MESSAGE, "mine too", "Delete Message");
        await app.click(WINDOW + " button", "Delete");
        await becomes(said(app), ALL);
        assert.deepEqual(app.sent(), []);
    },

    // MessageLogger asks for a message while that is being made
    async "with MessageLogger on, Go to Message leads to a fake one"(open) {
        const app = await open({ path, plugins: { MessageLogger: true } });
        await fake(app, "great", "Add Fake Message");
        await write(app, "made up", "Add");
        await fake(app, "made up", "Fake Reply");
        await write(app, "an answer", "Add");
        await app.load("/channels/@me/" + dmOf(2));

        await app.run(() => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings("reqord_messages_panel"));
        await app.click('[role="tab"]', "Fake messages");
        await app.wanted('[class~="vc-cp-entry"]', "made up");
        await app.run(() => document.querySelector('[class~="vc-cp-entry"] [aria-label="Go to Message"]').click());
        await becomes(said(app), after("great", "made up", "an answer"));
        await becomes(app.windows, []);
        assert.deepEqual(app.sent(), []);
    },

    async "a fake call reads like a real one, and its Join does nothing"(open) {
        const app = await open({ path });
        const said = async () => (await app.texts(CHAT + MESSAGE)).filter(text => /call/.test(text)).map(text => text.replace(/ ?—.*$/, ""));
        const JOIN = `${CHAT}${MESSAGE} [class*="actionAnchor"]`;
        await fake(app, "great", "Add Fake Call");
        await press(app, "Add");
        await becomes(said, ["Ada started a call that lasted 5 minutes."]);
        assert.deepEqual(await app.texts(JOIN), []);

        await app.choose(CHAT + MESSAGE, "started a call", "Fake Options", "Edit Fake Call");
        await app.wanted(WINDOW, "Edit Fake Call");
        await pick(app, "Ongoing");
        await press(app, "Save");
        await becomes(said, ["Ada started a call."]);
        const voice = () => app.ask("RTCConnectionStore", "getState");
        const before = await voice();
        await app.click(JOIN);
        await stays(voice, before);
        assert.deepEqual([await app.windows(), app.sent()], [[], []]);

        await app.load();
        await stays(said, ["Ada started a call."]);
        await app.choose(CHAT + MESSAGE, "started a call", "Fake Options", "Remove Fake Call");
        await becomes(said, []);
        assert.deepEqual(app.sent(), []);
    },

    async "a chat moved in time shows that everywhere, from the moment it is there"(open) {
        const app = await open({ path });
        await becomes(said(app), ALL);
        const real = await times(app)();
        const moved = Object.fromEntries(Object.entries(real).map(([text, at]) => [text, at + HOUR]));
        await app.choose(DM, "Ada", "Fake Options", "Fake Time");
        await app.wanted(WINDOW, "Fake Time");
        await setTime(app, real["see you soon"] + HOUR);
        await press(app, "Apply");
        await becomes(times(app), moved);

        // What is added goes by what shows
        await fake(app, "found it", "Add Fake Message");
        await pick(app, "Ada");
        await write(app, "made up", "Add");
        await becomes(said(app), after("found it", "made up"));
        const withFake = times => ({ ...times, "made up": times["found it"] + 60_000 });
        await becomes(times(app), withFake(moved));

        await app.load();
        await stays(times(app), withFake(moved));
        await app.choose(DM, "Ada", "Fake Options", "Change Fake Time");
        await press(app, "Reset");
        await becomes(times(app), withFake(real));
        assert.deepEqual(app.sent(), []);
    },

    async "a changed message shows that to you, and what it says stays what is edited"(open) {
        const app = await open({ path });
        const changed = ALL.with(4, "never said");
        const highlighted = () => app.run(row => [...document.querySelectorAll(row + ' [class*="mentioned"]')].map(one => one.querySelector('[id^="message-content-"]').textContent), ROW);
        await app.choose(CHAT + MESSAGE, "found it", "Inspect Message");
        await app.wanted(WINDOW, "Mentions you");
        await flip(app, "Mentions you");
        await write(app, "never said", "Apply");
        await becomes(said(app), changed);
        await becomes(highlighted, ["never said"]);

        await app.click(BOX);
        await app.key("ArrowUp");
        await becomes(() => app.texts(ROW + ' [role="textbox"]'), ["found it"]);
        await app.key("Escape");

        await app.load();
        await stays(said(app), changed);
        assert.deepEqual((await app.seen()).filter(row => /found it/.test(row)), [], "never on screen while loading");
        await app.real("MESSAGE_CREATE", from(app.account, person(0), "what do you mean?", Date.now(), { type: 19, message_reference: { type: 0, channel_id: ADA, message_id: app.account.messages[ADA][4].id }, referenced_message: app.account.messages[ADA][4] }));
        await becomes(answered(app), ["never said"]);

        await app.choose(CHAT + MESSAGE, "never said", "Inspect Message");
        await press(app, "Revert");
        await becomes(said(app), [...ALL, "what do you mean?"]);
        await becomes(answered(app), ["found it"]);
        assert.deepEqual(app.sent(), []);
    },

    async "search goes by what shows"(open) {
        const app = await open({ path });
        await fake(app, "great", "Add Fake Message");
        await write(app, "never there", "Add");
        await app.choose(CHAT + MESSAGE, "bring the red one", "Inspect Message");
        await write(app, "never said", "Apply");

        const results = () => found(app, () => app.texts(FOUND + MESSAGE));
        await search(app, "never");
        await becomes(results, ["never said", "never there"]);
        await app.click('[aria-label="Clear"], [aria-label="Clear search"]');
        await search(app, "e");
        await becomes(results, ["see you soon", "never said", "never there", "great", "yes, after six", "are you around later?"]);
    }
});

// Hide Call and Call Length in the real app
import assert from "node:assert/strict";

import { becomes, DM, live } from "./app.mjs";
import { ADA, from, path, said } from "./chat.mjs";
import { dmOf, person, world } from "./world.mjs";

const PANEL = '[class*="rtcConnectionStatus"], [class*="connection_"]';
const CALL = '[class*="callContainer"]';
const MINUTE = 60_000;

/** An app in a call with Ada that she started this many minutes ago. The chat has the message that says so */
async function inCall(open, minutes = 10) {
    const account = world();
    const started = Date.now() - minutes * MINUTE;
    const message = from(account, person(0), "", started, { type: 3, call: { participants: [person(0)], ended_timestamp: null } });
    account.messages[ADA].push(message);
    const app = await open({ account, path });

    const state = { user_id: person(0), channel_id: ADA, session_id: "hers", deaf: false, mute: false, self_deaf: false, self_mute: false, self_video: false, suppress: false, request_to_speak_timestamp: null };
    app.join = async () => {
        await app.real("CALL_CREATE", { channel_id: ADA, message_id: message.id, region: "us-east", ringing: [], ongoing_rings: {}, voice_states: [state] });
        await app.run(id => window.Vencord.Webpack.findByProps("selectVoiceChannel").selectVoiceChannel(id), ADA);
        await becomes(() => app.ask("SelectedChannelStore", "getVoiceChannelId"), ADA);
    };
    await app.join();
    return app;
}

const isThere = (app, selector) => async () => (await app.run(selector => [...document.querySelectorAll(selector)].filter(one => one.getClientRects().length).length, selector)) > 0;
const starts = app => async () => (await said(app)()).filter(text => /started a call/.test(text)).length;

live("Calls", {
    async "the call you are in is out of sight everywhere, and goes on"(open) {
        const app = await inCall(open);
        await becomes(isThere(app, PANEL), true);
        await becomes(isThere(app, CALL), true);
        await becomes(starts(app), 1);

        await app.choose(DM, "Ada", "Hide Options", "Hide Call");
        await becomes(isThere(app, PANEL), false);
        await becomes(isThere(app, CALL), false);
        await becomes(starts(app), 0);
        assert.equal(await app.ask("SelectedChannelStore", "getVoiceChannelId"), ADA, "you are still in it");

        await app.showHidden();
        await becomes(isThere(app, PANEL), true);
        await becomes(isThere(app, CALL), true);
        await app.hideAgain();
        await becomes(isThere(app, PANEL), false);
        await app.choose(DM, "Ada", "Hide Options", "Unhide Call");
        await becomes(isThere(app, PANEL), true);
        await becomes(starts(app), 1);
    },

    async "only that call is hidden, and only a chat with a call has it in its menu"(open) {
        const app = await inCall(open);
        await app.rightClick(DM, "Cleo");
        await app.openEntry("Hide Options", "Hide DM");
        assert.ok(!(await app.menu()).includes("Hide Call"));
        await app.key("Escape");
        await app.key("Escape");
        await app.choose(DM, "Ada", "Hide Options", "Hide Call");
        await becomes(isThere(app, PANEL), false);
        await app.run(id => window.Vencord.Webpack.findByProps("selectVoiceChannel").selectVoiceChannel(id), dmOf(2));
        await becomes(isThere(app, PANEL), true);
    },

    async "how long the call has been going, also after a reload"(open) {
        const app = await inCall(open, 82);
        const long = async () => /1h 2[23]m \d+s/.test((await app.texts(PANEL)).join(" "));
        await becomes(long, true);
        await app.load();
        await app.join();
        await becomes(long, true);
        await app.plugin("CallLength", false);
        await becomes(long, false);
    }
});

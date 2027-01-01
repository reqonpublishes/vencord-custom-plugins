// Hide DMs and Quiet DMs in the real app
import assert from "node:assert/strict";

import { becomes, DM, live, stays, WINDOW, YOU } from "./app.mjs";
import { dmOf, message, person, world } from "./world.mjs";

const ALL = ["Ada", "Benny", "Cleo", "Dan", "Eve", "Finn", "Gus", "Hana", "Group"];
const without = (...names) => ALL.filter(name => !names.includes(name));

const user = (account, n) => account.ready.users.find(one => one.id === person(n));
const says = (account, n, content = "hello") => message(dmOf(n), user(account, n), content, Date.now(), { channel_type: 1 });
const youSay = (account, n) => message(dmOf(n), account.ready.users[0], "hello", Date.now(), { channel_type: 1 });

live("DMs", {
    async "a hidden DM is gone, and still is after a reload"(open) {
        const app = await open();
        await becomes(app.dms, ALL);
        await app.choose(DM, "Cleo", "Hide Options", "Hide DM");
        await becomes(app.dms, without("Cleo"));

        await app.load();
        await stays(app.dms, without("Cleo"));
        assert.deepEqual((await app.seen()).filter(row => row === "Cleo"), [], "never on screen while loading");

        await app.showHidden();
        await becomes(app.dms, ALL);
        await app.hideAgain();
        await becomes(app.dms, without("Cleo"));
        assert.deepEqual(app.sent(), []);
    },

    async "what is unread in a hidden DM is not counted, and is there once it is back"(open) {
        const app = await open({ account: world({ unread: [dmOf(1)] }) });
        const badges = () => app.run(() => [...document.querySelectorAll('[data-list-item-id^="guildsnav___3"]')].map(one => one.textContent.trim()));
        await becomes(app.title, "(3) Discord | Friends");
        assert.equal((await badges()).length, 1, "it is on the server bar");
        await app.choose(DM, "Benny", "Hide Options", "Hide DM");
        await becomes(app.title, "(1) Discord | Friends");
        await becomes(badges, []);

        await app.real("MESSAGE_CREATE", says(app.account, 1));
        await stays(app.dms, without("Benny"), "a message does not bring it back");
        await stays(app.title, "(1) Discord | Friends");

        await app.showHidden();
        await becomes(app.dms, ["Benny", ...without("Benny")], "with the newest message, at the top");
        await becomes(app.title, "(4) Discord | Friends");
    },

    async "opening a hidden DM brings it back"(open) {
        const app = await open();
        for (const name of ["Ada", "Dan"]) await app.choose(DM, name, "Hide Options", "Hide DM");
        await becomes(app.dms, without("Ada", "Dan"));

        // Message on a friend, with Quiet DMs: it opens in the list and you stay where you are
        await app.click('[aria-label="Message Ada"]');
        await becomes(app.dms, without("Dan"));
        assert.equal(await app.path(), "/channels/@me");

        // a link or a notification
        await app.run(id => window.Vencord.Webpack.Common.NavigationRouter.transitionTo("/channels/@me/" + id), dmOf(3));
        await becomes(app.dms, ALL);
    },

    async "Message goes to the DM with Quiet DMs off"(open) {
        const app = await open({ plugins: { QuietDMs: false } });
        await app.choose(DM, "Ada", "Hide Options", "Hide DM");
        await becomes(app.dms, without("Ada"));
        await app.click('[aria-label="Message Ada"]');
        await becomes(app.dms, ALL);
        await becomes(() => app.run(() => location.pathname), "/channels/@me/" + dmOf(0));
    },

    async "hiding the DM you are in goes back to Friends"(open) {
        const app = await open({ path: "/channels/@me/" + dmOf(3) });
        await becomes(async () => (await app.messages()).length, 6);
        await app.choose(DM, "Dan", "Hide Options", "Hide DM");
        await stays(app.dms, without("Dan"));
        assert.equal(await app.run(() => location.pathname), "/channels/@me");
    },

    async "a DM hidden here, then closed and opened again on the phone, is still found"(open) {
        const app = await open();
        await app.choose(DM, "Cleo", "Hide Options", "Hide DM");
        await becomes(app.dms, without("Cleo"));

        const { recipient_ids, ...channel } = app.account.ready.private_channels[2];
        const whole = { ...channel, recipients: [user(app.account, 2)] };
        await app.real("CHANNEL_DELETE", whole);
        await app.real("CHANNEL_CREATE", whole);
        await app.real("MESSAGE_CREATE", youSay(app.account, 2));
        await stays(app.dms, without("Cleo"));
        await app.showHidden();
        await becomes(app.dms, ["Cleo", ...without("Cleo")]);
    },

    async "a DM that is new during a share is there"(open) {
        const account = world({ dms: 6 });
        const app = await open({ account });
        const before = await app.dms();
        await app.share(true);
        await app.real("CHANNEL_CREATE", { id: dmOf(8), type: 1, last_message_id: null, flags: 0, recipients: [user(account, 8)] });
        await app.real("MESSAGE_CREATE", says(account, 8));
        await becomes(app.dms, ["Ivy", ...before]);
    },

    async "a DM that is new during a share waits until it is over, if you want that"(open) {
        const account = world({ dms: 6 });
        const app = await open({ account, plugins: { PluginHub: { off: [], hideNewWhileSharing: true } } });
        const before = await app.dms();
        await app.share(true);
        await app.real("CHANNEL_CREATE", { id: dmOf(8), type: 1, last_message_id: null, flags: 0, recipients: [user(account, 8)] });
        await app.real("MESSAGE_CREATE", says(account, 8));
        await stays(app.dms, before);
        await app.share(false);
        await becomes(app.dms, ["Ivy", ...before]);
    },

    async "a share hides again what was showing"(open) {
        const app = await open();
        await app.choose(DM, "Cleo", "Hide Options", "Hide DM");
        await app.showHidden();
        await becomes(app.dms, ALL);
        await app.share(true);
        await becomes(app.dms, without("Cleo"));
        await app.share(false);
        await stays(app.dms, without("Cleo"));
    },

    async "Show Hidden is there while you share your screen, and not when that looks like plain Discord"(open) {
        const app = await open();
        await app.choose(DM, "Cleo", "Hide Options", "Hide DM");
        await app.share(true);
        await app.showHidden();
        await becomes(app.dms, ALL);

        // a share through Discord, with Streamer Mode already on
        await app.run(() => {
            const store = window.Vencord.Webpack.findStore("ApplicationStreamingStore");
            store.getCurrentUserActiveStream = () => ({ streamType: "call" });
            store.emitChange();
        });
        await becomes(app.dms, without("Cleo"));
        await app.showHidden();
        await becomes(app.dms, ALL);

        // which hides them again, as there is nothing left to do it with
        await app.run(() => void (window.Vencord.Settings.plugins.PluginHub.sharePlain = true));
        await becomes(app.dms, without("Cleo"));
        await app.openMenu(YOU);
        assert.ok(!(await app.menu()).some(entry => /Show Hidden|Hide Again/.test(entry)));
    },

    async "the window hides and unhides with a click, and says when the plugin is off"(open) {
        const app = await open();
        const window = () => app.run(() => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings("vencord_additional_settings_panel"));
        await app.plugin("HideDMs", false);
        await window();
        await app.click('[class*="vc-cp-module-name"]', "Hide DMs");
        await app.click(WINDOW + ' [aria-label="Hide Cleo"]');
        await app.click(WINDOW + " button", "Turn On");
        await becomes(app.dms, without("Cleo"));
        await app.click(WINDOW + ' [aria-label="Hide Dan"]');
        await becomes(app.dms, without("Cleo", "Dan"));
        await app.click(WINDOW + ' [aria-label="Unhide Cleo"]');
        await becomes(app.dms, without("Dan"));
    },

    async "switched off, the list is Discord's own again"(open) {
        const app = await open();
        const own = () => app.run(() => ["ChannelStore", "PrivateChannelSortStore", "PrivateChannelReadStateStore", "ReadStateStore", "CallStore", "IncomingCallStore"]
            .flatMap(name => Object.getOwnPropertyNames(window.Vencord.Webpack.findStore(name)).filter(key => /^(get|has|is)[A-Z]/.test(key)).map(key => name + "." + key)));
        const before = await own();
        await app.choose(DM, "Cleo", "Hide Options", "Hide DM");
        await becomes(app.dms, without("Cleo"));
        await app.plugin("HideDMs", false);
        await becomes(app.dms, ALL);
        await app.plugin("HideDMs", true);
        await becomes(app.dms, without("Cleo"));
        assert.deepEqual(await own(), before, "nothing is left behind or put on twice");
    },

    async "a call from a hidden DM does not ring"(open) {
        const app = await open();
        const ringing = () => app.run(() => window.Vencord.Webpack.findStore("IncomingCallStore").hasIncomingCalls());
        const call = n => ({ channel_id: dmOf(n), message_id: "1400000000000000001", region: "us-east", ringing: [app.account.ready.user.id], ongoing_rings: { [app.account.ready.user.id]: person(n) }, voice_states: [{ user_id: person(n), channel_id: dmOf(n), session_id: "x", deaf: false, mute: false, self_deaf: false, self_mute: false, self_video: false, suppress: false, request_to_speak_timestamp: null }] });
        await app.choose(DM, "Cleo", "Hide Options", "Hide DM");
        await becomes(app.dms, without("Cleo"));
        await app.real("CALL_CREATE", call(2));
        await stays(ringing, false);
        await app.real("CALL_CREATE", call(3));
        await becomes(ringing, true, "anybody else still rings");
    },

    async "PinDMs keeps a hidden DM out of its categories too"(open) {
        const app = await open({ plugins: { PinDMs: true } });
        await app.choose(DM, "Cleo", "Pin DMs", "Add Category");
        await app.click(WINDOW + " button", "Create");
        // the pinned one is in the category, above the rest
        await becomes(app.dms, ["Cleo", ...without("Cleo")]);
        for (const name of ["Cleo", "Dan"]) await app.choose(DM, name, "Hide Options", "Hide DM");
        await becomes(app.dms, without("Cleo", "Dan"));
        await app.load();
        await stays(app.dms, without("Cleo", "Dan"));
        assert.deepEqual((await app.seen()).filter(row => /^(Cleo|Dan)$/.test(row)), [], "never on screen while loading");
        await app.showHidden();
        await becomes(app.dms, ["Cleo", ...without("Cleo")]);
    }
});

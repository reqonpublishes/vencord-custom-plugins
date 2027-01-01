// Reqord Settings in the real app: its switches, and Screen Share Protection
import assert from "node:assert/strict";

import { becomes, DM, live, MESSAGE, PERSON, stays, WINDOW, YOU } from "./app.mjs";
import { CHAT, path, retype, said } from "./chat.mjs";

const HOME = "vencord_additional_settings_panel";
const openPage = app => app.run(page => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings(page), HOME);
/** Flip a plugin's switch on the page */
const flip = (app, label) => app.run(label => {
    const name = [...document.querySelectorAll('[class*="vc-cp-module-name"]')].find(one => one.textContent === label);
    name.closest('[class~="vc-cp-module"]').querySelector('input, [role="switch"]').click();
}, label);

live("Reqord Settings", {
    async "a press on a plugin with a list goes to that list"(open) {
        const app = await open();
        for (const [label, tab] of [["Fake Messages", "Fake messages"], ["Hide Messages", "Hidden"]]) {
            await openPage(app);
            await app.click('[class*="vc-cp-module-name"]', label);
            await becomes(() => app.texts('[role="dialog"] [role="tab"][aria-selected="true"]'), [tab]);
        }
    },

    async "a plugin switched off there does nothing while Discord loads either"(open) {
        const app = await open();
        await app.choose(DM, "Hana", "Fake Options", "Fake Incoming Request");
        await becomes(app.title, "(2) Discord | Friends");

        await openPage(app);
        await flip(app, "Fake Friends");
        await app.key("Escape");
        await becomes(app.title, "(1) Discord | Friends");

        await app.load();
        await stays(app.title, "(1) Discord | Friends");
        assert.deepEqual((await app.seen()).filter(line => line.startsWith("(2)")), [], "not for a moment");

        // and it is there as soon as it is switched on again, with no reload
        await openPage(app);
        await flip(app, "Fake Friends");
        await app.key("Escape");
        await becomes(app.title, "(2) Discord | Friends");
    },

    async "looking like plain Discord takes Reqord and Vencord out of the settings, open or not"(open) {
        const app = await open({ plugins: { PluginHub: { off: [], sharePlain: true } } });
        const ours = () => app.run(() => [...document.querySelectorAll('[role="dialog"] :is(h3, [data-settings-sidebar-item], [class*="versionHash"])')]
            .filter(one => one.getClientRects().length && /Reqord|Vencord/i.test(one.textContent + one.dataset.settingsSidebarItem)).length);
        const at = () => app.run(() => document.querySelector('[data-settings-sidebar-item]:has([aria-current="page"])')?.dataset.settingsSidebarItem);
        await openPage(app);
        await becomes(async () => await ours() > 5, true);

        await app.share(true);
        await becomes(ours, 0);
        await becomes(at, "account_panel");
        await app.key("Escape");
        await becomes(app.windows, []);
        await app.run(() => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings("account_panel"));
        await becomes(at, "account_panel");
        await stays(ours, 0);
        await app.key("Escape");
        await becomes(app.windows, []);

        await app.share(false);
        await openPage(app);
        await becomes(async () => await ours() > 5, true);
    },

    async "Plain Discord on your own account hides Reqord and Vencord until it is switched off there, also after a restart"(open) {
        const app = await open();
        const ours = () => app.run(() => [...document.querySelectorAll('[role="dialog"] :is(h3, [data-settings-sidebar-item])')]
            .filter(one => one.getClientRects().length && /Reqord|Vencord/i.test(one.textContent + one.dataset.settingsSidebarItem)).length);
        await app.choose(DM, "Hana", "Hide Options", "Hide DM");
        const gone = async () => !(await app.dms()).includes("Hana");
        await app.showHidden();
        await becomes(gone, false);

        await app.choose(YOU, undefined, "Plain Discord");
        await becomes(gone, true, "what showed for a moment is hidden again");
        for (let restarted = 0; restarted < 2; restarted++) {
            await app.key("Escape");
            await app.run(() => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings("account_panel"));
            await becomes(() => app.run(() => !!document.querySelector('[data-settings-sidebar-item="account_panel"]')), true);
            await stays(ours, 0);
            await app.key("Escape");
            await becomes(app.windows, []);
            await stays(gone, true);
            if (!restarted) await app.load();
        }

        await app.openMenu(YOU);
        assert.deepEqual((await app.menu()).filter(entry => /Show Hidden|Hide Again|Plain Discord/.test(entry)), ["Plain Discord"]);
        await app.key("Escape");
        await app.choose(YOU, undefined, "Plain Discord");
        await app.key("Escape");
        await openPage(app);
        await becomes(async () => await ours() > 5, true);
        await becomes(gone, true);
    },

    async "Plain Discord leaves everything fake where it is, also with dates on the requests"(open) {
        const app = await open({ path, plugins: { SortFriendRequests: { showDates: true } } });
        await app.choose(CHAT + MESSAGE, "great", "Fake Options", "Add Fake Message");
        await retype(app, "made up");
        await app.click(WINDOW + " button", "Add");
        await stays(app.windows, [], undefined, 300);
        const made = async () => (await said(app)()).includes("made up");
        await becomes(made, true);
        await app.choose(DM, "Hana", "Fake Options", "Fake Incoming Request");

        const names = () => app.texts('[class*="peopleList"] [class*="username"]');
        const dates = () => app.texts('[class*="vc-sortFriendRequests-date"]');
        const toRequests = async () => {
            await app.click('[href="/channels/@me"]');
            await app.tab("Pending");
        };
        await toRequests();
        await becomes(async () => (await names()).some(name => name.startsWith("Hana")), true);
        const all = await names();
        await becomes(async () => (await dates()).length > 0, true);

        await app.choose(YOU, undefined, "Plain Discord");
        await app.key("Escape");
        await becomes(dates, []);
        await stays(names, all);
        await app.load();
        await toRequests();
        await stays(names, all);
        await becomes(dates, []);
        await app.load(path);
        await becomes(made, true);
    },

    async "with Streamer Mode on, what is hidden is out of sight from the start"(open) {
        const app = await open();
        await app.choose(DM, "Hana", "Hide Options", "Hide DM");
        await app.tab("All");
        await app.choose(PERSON, "Dan", "Hide Options", "Hide Friend");
        await openPage(app);
        for (const label of ["Hide DMs", "Hide Friends"]) await flip(app, label);
        await app.key("Escape");
        await becomes(async () => (await app.dms()).includes("Hana"), true);
        await app.share(true);
        await becomes(async () => (await app.dms()).includes("Hana"), false);
        await becomes(async () => (await app.friends()).includes("Dan"), false);
        await app.wait(1500); // Discord takes a moment to save that it is on

        await app.load();
        await stays(async () => (await app.dms()).includes("Hana"), false);
        assert.deepEqual((await app.seen()).filter(line => /Hana/.test(line)), [], "not for a moment");
        await app.share(false);
        await becomes(async () => (await app.dms()).includes("Hana"), true);
    }
});

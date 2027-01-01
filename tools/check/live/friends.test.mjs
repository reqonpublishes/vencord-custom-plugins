// Hide Friends and Fake Friends in the real app
import assert from "node:assert/strict";

import { becomes, DM, ENTRY, live, PERSON, SERVER, stays, WINDOW } from "./app.mjs";
import { pick } from "./chat.mjs";
import { dmOf, person, world } from "./world.mjs";

const ALL = ["Ada", "Benny", "Cleo", "Dan"];
const without = (...names) => ALL.filter(name => !names.includes(name));

const user = (n, name) => ({ id: person(n), username: name.toLowerCase() + "_x", global_name: name, discriminator: "0", avatar: null, public_flags: 0 });
const relationship = (n, type, name) => ({ id: person(n), type, nickname: null, ...name && { user: user(n, name), since: "2026-12-30T10:00:00Z", should_notify: true } });

live("Friends", {
    async "the faked number of requests is also over the list on Pending, with ImplicitRelationships on too"(open) {
        for (const plugins of [{}, { ImplicitRelationships: true }]) {
            const app = await open({ plugins: { PluginHub: { off: [] }, FakeNotifications: { friends: 99 }, ...plugins } });
            const titles = async () => [...new Set(await app.texts('[class*="peopleColumn"] :is(h2, h3)'))];
            await app.tab("Pending100");
            await becomes(titles, ["Received — 100", "Sent — 1"]);
            await app.tab("All");
            await becomes(titles, ["All friends — 4"]);
            await app.tab("Pending100");
            await becomes(titles, ["Received — 100", "Sent — 1"]);
            await app.plugin("FakeNotifications", false);
            await app.tab("All");
            await app.tab("Pending1");
            await becomes(titles, ["Received — 1", "Sent — 1"]);
        }
    },

    async "somebody hidden is gone everywhere, and still is after a reload"(open) {
        const app = await open();
        await app.tab("All");
        await becomes(app.friends, ALL);
        await app.choose(PERSON, "Dan", "Hide Options", "Hide Friend");
        await becomes(app.friends, without("Dan"));

        await app.tab("Pending");
        await becomes(app.friends, ["Eve", "Finn"]);
        await app.choose(PERSON, "Eve", "Hide Options", "Hide Friend Request");
        await becomes(app.friends, ["Finn"]);
        assert.ok((await app.tabs()).includes("Pending"), "no number on the tab");
        await becomes(app.title, "• Discord | Friends");

        await app.load();
        await app.tab("All");
        await stays(app.friends, without("Dan"));
        await app.tab("Pending");
        await stays(app.friends, ["Finn"]);
        assert.deepEqual((await app.seen()).filter(row => /^(Dan|Eve)\w+_x/.test(row)), [], "never on screen while loading");

        await app.showHidden();
        await becomes(app.friends, ["Eve", "Finn"]);
        await becomes(app.title, "(1) Discord | Friends");
        await app.hideAgain();
        await becomes(app.friends, ["Finn"]);
        await becomes(app.title, "• Discord | Friends");
        assert.deepEqual(app.sent(), []);
    },

    async "fakes look like the real thing, and Discord is told nothing"(open) {
        const app = await open();
        await app.tab("All");
        await app.choose(DM, "Hana", "Fake Options", "Fake Friend");
        await becomes(app.friends, [...ALL, "Hana"]);

        await app.tab("Pending");
        await app.choose(DM, "Hana", "Fake Options", "Remove Fake Friend");
        await app.choose(DM, "Hana", "Fake Options", "Fake Incoming Request");
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn", "Hana"]);
        await becomes(app.title, "(2) Discord | Friends");

        await app.choose(DM, "Hana", "Fake Options", "Remove Fake Request");
        await app.choose(DM, "Hana", "Fake Options", "Fake Outgoing Request");
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn", "Hana"]);
        await becomes(app.title, "(1) Discord | Friends");
        assert.deepEqual(app.sent(), []);
    },

    async "a fake block folds away what they said, and Unblock ends it"(open) {
        const app = await open({ path: "/channels/@me/" + dmOf(0) });
        await becomes(async () => (await app.messages()).length, 6);
        const before = await app.messages();
        await app.choose(DM, "Ada", "Fake Options", "Fake Block");
        // yours stay
        await becomes(app.messages, ["yes, after six", "found it"]);
        await app.choose(DM, "Ada", "Unblock");
        await becomes(app.messages, before);
        assert.equal(await app.ask("RelationshipStore", "getRelationshipType", person(0)), 1);
        assert.deepEqual(app.sent(), []);
    },

    async "the buttons on a fake work, here only"(open) {
        const app = await open();
        await app.tab("Pending");

        await app.choose(DM, "Hana", "Fake Options", "Fake Incoming Request");
        await app.click('[aria-label="Accept friend request from Hana"]');
        await becomes(app.friends, ["Eve", "Finn"]);
        await app.tab("All");
        await becomes(app.friends, [...ALL, "Hana"]);

        await app.choose(DM, "Hana", "Remove Friend");
        await app.click(WINDOW + " button", "Remove Friend");
        await becomes(app.friends, ALL);

        await app.tab("Pending");
        await app.choose(DM, "Hana", "Fake Options", "Fake Incoming Request");
        await app.click('[aria-label="Ignore friend request from Hana"]');
        await becomes(app.friends, ["Eve", "Finn"]);
        await app.choose(DM, "Hana", "Fake Options", "Fake Outgoing Request");
        await app.click('[aria-label="Cancel friend request to Hana"]');
        await becomes(app.friends, ["Eve", "Finn"]);
        assert.deepEqual(app.sent(), []);
    },

    async "the same buttons on real people go to Discord"(open) {
        const app = await open();
        const sent = () => app.sent().map(line => line.replace(/ \{.*/, ""));
        await app.tab("Pending");
        await app.click('[aria-label="Accept friend request from Eve"]');
        await becomes(sent, [`PUT /users/@me/relationships/${person(4)}`]);
        await app.click('[aria-label="Cancel friend request to Finn"]');
        await becomes(sent, [`PUT /users/@me/relationships/${person(4)}`, `DELETE /users/@me/relationships/${person(5)}`]);
        await app.choose(DM, "Gus", "Unblock");
        await becomes(() => sent().slice(2), [`DELETE /users/@me/relationships/${person(6)}`]);

        // a fake friend can really be blocked
        await app.choose(DM, "Hana", "Fake Options", "Fake Friend");
        await app.choose(DM, "Hana", "Block");
        await app.click(WINDOW + " button", "Block");
        await becomes(() => sent().slice(3), [`PUT /users/@me/relationships/${person(7)}`]);
    },

    async "somebody faked by user ID is there after a reload"(open) {
        const zoe = { ...user(77, "Zoe"), id: "200000000000000077" };
        const app = await open({ api: ({ method }, url) => method === "GET" && url.pathname.endsWith("/users/" + zoe.id) ? zoe : undefined });
        await app.run(() => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings("vencord_additional_settings_panel"));
        await app.click('[class*="vc-cp-module-name"]', "Fake Friends");
        const rows = () => app.texts(WINDOW + ' [class~="vc-cp-row-name"]');
        const add = async (id, kind) => {
            await pick(app, kind);
            await app.click(WINDOW + ' input[aria-label="Who"]');
            await app.type(id);
        };
        await add(person(0), "Friend");
        await app.wanted(WINDOW, "Ada");
        await app.key("Enter");
        await app.wanted(WINDOW, "Already your friend");
        await app.run(box => document.querySelector(box).select(), WINDOW + ' input[aria-label="Who"]');
        await app.type(zoe.id);
        await app.wanted(WINDOW, "Zoe");
        await app.key("Enter");
        await becomes(rows, ["Zoe"]);
        await add(person(8), "Incoming request");
        await app.click(WINDOW + " button", "Add");
        await becomes(async () => (await rows()).sort(), ["Ivy", "Zoe"]);
        await app.load();
        await app.tab("All");
        await becomes(app.friends, [...ALL, "Zoe"]);
        await app.tab("Pending");
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn", "Ivy"]);
        assert.deepEqual(app.sent(), []);
    },

    async "what really happens ends a fake, and hiding somebody who is no friend any more"(open) {
        const app = await open();
        const says = plugin => app.run(name => window.Vencord.Plugins.plugins[name].hubStatus(), plugin);
        await app.tab("All");
        await app.choose(PERSON, "Dan", "Hide Options", "Hide Friend");
        await becomes(app.friends, without("Dan"));
        await app.real("RELATIONSHIP_REMOVE", relationship(3, 1));
        await becomes(() => says("HideFriends"), 0);
        await app.real("RELATIONSHIP_ADD", relationship(3, 1, "Dan"));
        await becomes(app.friends, ALL, "friends again is a new friend, who was never hidden");

        await app.tab("Pending");
        await app.choose(DM, "Hana", "Fake Options", "Fake Incoming Request");
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn", "Hana"]);
        await app.real("RELATIONSHIP_ADD", relationship(7, 3, "Hana"));
        await becomes(() => says("FakeFriends"), 0);
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn", "Hana"]);
        await app.real("RELATIONSHIP_REMOVE", relationship(7, 3));
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn"]);
    },

    async "fake requests from many people in a server, with a date, are there again after a reload"(open) {
        const account = world();
        const role = "600000000000000001";
        account.ready.guilds[0].roles.push({ ...account.ready.guilds[0].roles[0], id: role, name: "Artists", position: 1, permissions: "0" });
        const members = Array.from({ length: 120 }, (_, i) => ({
            user: { ...user(0, "Guest " + i), id: String(300000000000000000n + BigInt(i)), username: "guest" + i }, roles: i < 30 ? [role] : [],
            nick: null, joined_at: "2024-01-01T00:00:00+00:00", premium_since: null, pending: false, mute: false, deaf: false, communication_disabled_until: null, avatar: null, flags: 0
        }));
        // who they are is only said when Discord asks
        account.ready.not_loaded = members;
        const app = await open({ account });
        await app.real("GUILD_MEMBERS_CHUNK", { guild_id: account.ready.guilds[0].id, members, chunk_index: 0, chunk_count: 1, not_found: [] });

        await app.choose(SERVER(0), undefined, "Fake Options", "Fake Friend Requests");
        await app.wanted(WINDOW + " button", "Select All 120");
        const ticked = () => app.run(() => document.querySelectorAll('[role="dialog"] [role="checkbox"][aria-checked="true"]').length);
        const press = (nth, shiftKey) => app.run((nth, shiftKey) => document.querySelectorAll('[role="dialog"] [role="checkbox"]')[nth].dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey })), nth, shiftKey);
        await press(0, false);
        await becomes(ticked, 1);
        await press(9, true);
        await becomes(ticked, 10, "everyone in between");
        await app.click(WINDOW + " button", "Select All 120");
        await app.click(WINDOW + " button", "Unselect All 120");
        await becomes(ticked, 0);
        await app.click(WINDOW + ' [aria-label="Search members"]');
        await app.type("artists");
        await app.click(WINDOW + " button", "Select All 30");
        await app.click(WINDOW + " button", "Add 30 Requests");
        await becomes(app.windows, []);
        await app.tab("Pending");
        const titles = async () => [...new Set(await app.texts('[class*="peopleColumn"] :is(h2, h3)'))];
        await becomes(titles, ["Received — 31", "Sent — 1"]);

        const times = () => app.run(() => {
            const { RelationshipStore } = window.Vencord.Webpack.Common;
            return Object.entries(RelationshipStore.getSinces()).filter(([id]) => id.startsWith("3000000")).map(([, since]) => Date.parse(since)).sort();
        });
        const before = await times();
        assert.equal(before.length, 30);
        assert.ok(before.every(at => at <= Date.now() && at > Date.now() - 8 * 24 * 3_600_000), "within the last week");

        await app.load();
        await app.tab("Pending");
        await becomes(titles, ["Received — 31", "Sent — 1"]);
        assert.deepEqual(await times(), before);
        assert.equal(app.asked.filter(({ url }) => /\/users\/3000000/.test(url)).length, 0, "nobody is asked about one at a time");

        // one of them gets another date
        await app.run(() => window.Vencord.Webpack.Common.SettingsRouter.openUserSettings("vencord_additional_settings_panel"));
        await app.click('[class*="vc-cp-module-name"]', "Fake Friends");
        await app.click(WINDOW + ' [aria-label="Change Date"]');
        await app.wanted(WINDOW, "Request sent");
        await app.click(WINDOW + " button", "Now");
        await app.click(WINDOW + " button", "Apply");
        await becomes(async () => (await times()).filter(at => !before.includes(at) && at > Date.now() - 60_000).length, 1);
        assert.equal((await times()).length, 30);
        assert.deepEqual(app.sent(), []);

    },

    async "scrolling down the people of a server loads the next ones, and only then"(open) {
        const account = world();
        account.ready.guilds[0].made_up_list = Array.from({ length: 450 }, (_, i) => ({
            user: { ...user(0, "Guest " + i), id: String(300000000000000000n + BigInt(i)), username: "guest" + i }, roles: [],
            nick: null, joined_at: "2024-01-01T00:00:00+00:00", premium_since: null, pending: false, mute: false, deaf: false, communication_disabled_until: null, avatar: null, flags: 0
        }));
        const app = await open({ account });
        const loaded = () => app.run(() => Object.keys(window.Vencord.Webpack.Common.UserStore.getUsers()).filter(id => id.startsWith("3000000")).length);
        await app.choose(SERVER(0), undefined, "Fake Options", "Fake Friend Requests");
        await becomes(loaded, 99);
        await stays(loaded, 99, "no more without scrolling", 2500);

        const scroll = () => app.run(() => { const box = document.querySelector('[role="dialog"] [aria-label="Members"]'); box.scrollTop = box.scrollHeight; });
        for (let tries = 0; tries < 30 && await loaded() < 450; tries++) {
            await scroll();
            await app.wait(500);
        }
        assert.equal(await loaded(), 450);
        await app.wanted(WINDOW + " button", "Select All 450");
        await stays(() => app.texts(WINDOW + " button", undefined).then(all => all.includes("Load More")), false, "that was the last of them");
        assert.deepEqual(app.sent(), []);
    },

    async "people in a server are found by name, several at once, and fake requests show who is online"(open) {
        const account = world();
        account.ready.not_loaded = ["Emmy", "CNC Bunny", "Emma", "Zed"].map((name, i) => ({
            user: { ...user(0, name), id: String(300000000000000000n + BigInt(i)), username: name.toLowerCase().replace(" ", ""), avatar: i ? null : "a_" + "0".repeat(32), public_flags: i === 2 ? 64 : 0 }, roles: [], made_up_status: ["dnd", "online", undefined, "idle"][i],
            nick: null, joined_at: "2024-01-01T00:00:00+00:00", premium_since: null, pending: false, mute: false, deaf: false, communication_disabled_until: null, avatar: null, flags: 0
        }));
        const app = await open({ account, plugins: { PluginHub: { off: [] }, FakeNotifications: { friends: 1498 } } });
        const badge = () => app.run(() => window.Vencord.Webpack.Common.RelationshipStore.getPendingCount());
        await becomes(badge, 1499);
        const people = async () => (await app.texts(WINDOW + ' [role="checkbox"]', '[class*="person-name"]')).sort();
        const status = name => app.run(name => window.Vencord.Webpack.Common.PresenceStore.getStatus(name), name);
        const searched = () => app.run(() => (window.__searched ?? []).filter(query => /emm|cnc/.test(query)));

        await app.choose(SERVER(0), undefined, "Fake Options", "Fake Friend Requests");
        await app.click(WINDOW + ' [aria-label="Search members"]');
        await app.type("emm, cnc bunny");
        await becomes(people, ["CNC Bunny", "Emma", "Emmy"]);
        await stays(searched, ["emm", "cnc bunny"], "each name once, and not at every key", 1500);
        const filter = name => app.click(`[aria-label="Filters"] [aria-label="${name}"]`);
        await app.click(WINDOW + " button", "Filters");
        await filter("Nitro");
        await becomes(people, ["Emmy"], "an animated picture is only there with Nitro");
        await filter("Avatar Decoration");
        await becomes(people, ["Emmy"], "either of the two");
        await filter("Online");
        await becomes(people, [], "and online as well");
        await filter("Do Not Disturb");
        await becomes(people, ["Emmy"], "or do not disturb");
        await filter("Nitro");
        await filter("Avatar Decoration");
        await becomes(people, ["CNC Bunny", "Emmy"]);
        await filter("Online");
        await filter("Do Not Disturb");
        await filter("HypeSquad Bravery");
        await becomes(people, ["Emma"]);
        await filter("HypeSquad Bravery");
        await filter("Online");
        await filter("Do Not Disturb");
        await becomes(people, ["CNC Bunny", "Emmy"]);
        await app.click(WINDOW + " button", "Filters: 2");
        await app.click(WINDOW + " button", "Select All 2");
        await app.click(WINDOW + " button", "Add 2 Requests");
        await becomes(app.windows, []);

        // starting on a chat, Discord is asked nothing more than without any of this
        await app.load("/channels/@me/" + dmOf(0));
        await stays(() => app.run(() => window.__askedWho ?? 0), 0, "nobody is asked about", 6000);

        // and on the friends list they are there, without opening the server
        await app.load();
        await app.tab("Pending");
        await becomes(async () => (await app.friends()).sort(), ["CNC Bunny", "Emmy", "Eve", "Finn"]);
        assert.equal(await badge(), 1500, "never more than Discord has, so the made-up part gets smaller");
        await becomes(() => status("300000000000000000"), "dnd");
        await becomes(() => status("300000000000000001"), "online");
        await app.wanted('[class*="peopleColumn"] [aria-label*="Do Not Disturb"]');
        assert.deepEqual(app.sent(), []);
    },

    async "switched off, the list is Discord's own again"(open) {
        const app = await open();
        const own = () => app.run(() => Object.getOwnPropertyNames(window.Vencord.Webpack.Common.RelationshipStore).filter(name => /^(get|is)[A-Z]/.test(name)));
        await app.tab("All");
        await app.choose(PERSON, "Dan", "Hide Options", "Hide Friend");
        await app.choose(DM, "Hana", "Fake Options", "Fake Friend");
        await becomes(app.friends, [...without("Dan"), "Hana"]);
        await app.plugin("HideFriends", false);
        await becomes(app.friends, [...ALL, "Hana"]);
        await app.plugin("FakeFriends", false);
        await becomes(app.friends, ALL);
        await app.plugin("FakeNotifications", false);
        assert.deepEqual(await own(), [], "every answer is Discord's own");
        await app.plugin("HideFriends", true);
        await becomes(app.friends, without("Dan"));
        await app.plugin("FakeFriends", true);
        await becomes(app.friends, [...without("Dan"), "Hana"]);
    },

    async "a request that comes in during a share waits until it is over, if you want that"(open) {
        const app = await open({ plugins: { PluginHub: { off: [], hideNewWhileSharing: true } } });
        await app.tab("Pending");
        await becomes(app.friends, ["Eve", "Finn"]);
        await app.share(true);
        await stays(app.friends, ["Eve", "Finn"], "the ones from before stay");
        await app.real("RELATIONSHIP_ADD", relationship(8, 3, "Ivy"));
        await stays(app.friends, ["Eve", "Finn"]);
        await app.share(false);
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn", "Ivy"]);
    },

    async "a request that comes in during a share is there"(open) {
        const app = await open();
        await app.tab("Pending");
        await app.share(true);
        await app.real("RELATIONSHIP_ADD", relationship(8, 3, "Ivy"));
        await becomes(async () => (await app.friends()).sort(), ["Eve", "Finn", "Ivy"]);
    },

    async "Vencord's own friends plugins do not notice anything"(open) {
        const account = world();
        account.ready.consents.personalization.consented = true;
        const close = [7, 8, 3].map((n, i) => ({
            other_user_id: person(n), is_friend: false, communication_rank: i + 1, communication_probability: .5, dm_probability: .5, dm_rank: i, vc_probability: .1, vc_rank: i, server_message_probability: .1, server_message_rank: i
        }));
        const app = await open({
            account,
            api: (_, url) => url.pathname.endsWith("/affinities/v2/users") ? { user_affinities: close } : undefined,
            plugins: { ImplicitRelationships: true, RelationshipNotifier: { notices: true, friends: true, friendRequestCancels: true, offlineRemovals: true } }
        });
        const told = () => app.run(() => [...document.querySelectorAll('[class*="notice"],[class*="vc-notification"]')].map(one => one.textContent).filter(text => /friend/i.test(text)));

        await app.tab("All");
        await app.choose(PERSON, "Dan", "Hide Options", "Hide Friend");
        await app.choose(DM, "Hana", "Fake Options", "Fake Friend");
        await becomes(app.friends, [...without("Dan"), "Hana"]);
        assert.ok(!(await app.tabs()).includes("Implicit"), "its tab would list somebody hidden");
        await app.showHidden();
        await becomes(async () => (await app.tabs()).includes("Implicit"), true);
        await app.hideAgain();

        // it looks for people who left while you were away a few seconds after loading
        await app.load();
        await stays(told, [], "nobody is gone", 7000);
        await app.real("RELATIONSHIP_REMOVE", relationship(2, 1));
        await becomes(async () => (await told()).some(text => /Cleo|cleo/.test(text)), true, "somebody who really left is still told");
    },

    async "the menu for somebody hidden offers to show them"(open) {
        const app = await open();
        await app.choose(DM, "Dan", "Hide Options", "Hide Friend");
        await app.rightClick(DM, "Dan");
        assert.ok((await app.menu()).includes("Add Friend"), "Discord's own menu has nothing about them being a friend");
        await app.openEntry("Hide Options", "Unhide Friend");
        await app.click(ENTRY, "Unhide Friend");
        await app.tab("All");
        await becomes(app.friends, ALL);
    }
});

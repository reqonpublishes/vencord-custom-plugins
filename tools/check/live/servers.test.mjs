// Hide Servers in the real app
import assert from "node:assert/strict";

import { becomes, CHANNEL, live, SERVER, stays } from "./app.mjs";
import { ME, room, serverOf, textOf, voiceOf, world } from "./world.mjs";

const ALL = ["Server 1", "Server 2", "Server 3", "Server 4"];
const without = (...names) => ALL.filter(name => !names.includes(name));

const hideServer = (app, n) => app.choose(SERVER(n), undefined, "Hide Options", "Hide Server");
const hideChannel = (app, id) => app.choose(CHANNEL(id), undefined, "Hide Options", "Hide Channel");

/** Three things on the bar: a server, a folder with two in it, and another server */
const WORK = '[data-list-item-id="guildsnav___77"]';
const withFolder = () => world({ folders: [{ ids: [serverOf(0)] }, { ids: [serverOf(1), serverOf(2)], id: 77, name: "Work" }, { ids: [serverOf(3)] }] });
async function openFolder(app) {
    await app.click(WORK);
    await becomes(app.servers, ALL);
}

/** An account whose first server is yours, with a category in it */
const CLIPS = "600000000000000001", FUNNY = "600000000000000002", SCARY = "600000000000000003", TALK = "600000000000000004";
function withCategory(change = () => { }) {
    const account = world();
    const [server] = account.ready.guilds;
    server.properties.owner_id = ME;
    server.channels.push(room(CLIPS, 4, "Clips", 0), room(FUNNY, 0, "funny", 1, CLIPS), room(SCARY, 0, "scary", 2, CLIPS), room(TALK, 2, "Talk", 2, CLIPS));
    change(server, account);
    return account;
}
const CHANNELS = ["general", "Voice", "Clips:", "funny", "scary", "Talk"];
const but = (...names) => CHANNELS.filter(name => !names.includes(name));

/** The servers in the order they were last saved in on Discord's side */
function savedOrder(app) {
    const { body } = app.asked.findLast(({ method, url }) => method === "PATCH" && /settings-proto\/1$/.test(url)) ?? {};
    if (!body) return null;

    const saved = Buffer.from(JSON.parse(body).settings, "base64");
    const places = ALL.map((name, n) => {
        const id = Buffer.alloc(8);
        id.writeBigUInt64LE(BigInt(serverOf(n)));
        return [saved.indexOf(id), name];
    });
    return places.filter(([at]) => at >= 0).sort(([a], [b]) => a - b).map(([, name]) => name);
}

live("Servers", {
    async "a hidden server is gone, and still is after a reload"(open) {
        const app = await open();
        await becomes(app.servers, ALL);
        await hideServer(app, 1);
        await becomes(app.servers, without("Server 2"));

        await app.load();
        await stays(app.servers, without("Server 2"));
        assert.deepEqual((await app.seen()).filter(row => /Server 2/.test(row)), [], "never on screen while loading");

        await app.showHidden();
        await becomes(app.servers, ALL);
        await app.hideAgain();
        await becomes(app.servers, without("Server 2"));
        assert.deepEqual(app.sent(), []);

        await app.plugin("HideServers", false);
        await becomes(app.servers, ALL);
        await app.plugin("HideServers", true);
        await becomes(app.servers, without("Server 2"));
    },

    async "a folder goes once every server in it is hidden"(open) {
        const app = await open({ account: withFolder() });
        const folders = () => app.run(folder => [...document.querySelectorAll(folder)].filter(one => one.getClientRects().length).length, WORK);
        await becomes(folders, 1);
        await openFolder(app);
        await hideServer(app, 1);
        await becomes(app.servers, without("Server 2"));
        assert.equal(await folders(), 1);
        await hideServer(app, 2);
        await becomes(app.servers, ["Server 1", "Server 4"]);
        await becomes(folders, 0);
        await app.showHidden();
        await becomes(folders, 1);
        await becomes(app.servers, ALL);
    },

    async "moving the others keeps a hidden server in its place on Discord's side"(open) {
        const app = await open({ account: withFolder() });
        await openFolder(app);
        await hideServer(app, 0);
        await hideServer(app, 1);
        await app.choose(SERVER(3), undefined, "Move to...", "First in List");
        await becomes(async () => savedOrder(app), ["Server 1", "Server 4", "Server 2", "Server 3"]);
        await app.showHidden();
        await becomes(app.servers, ["Server 1", "Server 4", "Server 2", "Server 3"]);
    },

    async "keyboard shortcuts go past a hidden server"(open) {
        const app = await open();
        const at = n => `/channels/${serverOf(n)}/${textOf(n)}`;
        await hideServer(app, 1);
        await app.server(0);
        await becomes(app.path, at(0));
        await app.key("ArrowDown", { ctrl: true, alt: true });
        await becomes(app.path, at(2));
        await app.key("ArrowUp", { ctrl: true, alt: true });
        await becomes(app.path, at(0));
        await app.key("4", { ctrl: true }, "Digit4");
        await becomes(app.path, at(3), "the third one on the bar, after your DMs");
    },

    async "a server you join during a share is there"(open) {
        const account = world({ guilds: 3 });
        const joined = structuredClone(world().ready.guilds[3]);
        const app = await open({ account, plugins: { PluginHub: { off: [], hideNewWhileSharing: true } } });
        await becomes(app.servers, without("Server 4"));
        await app.share(true);
        await app.real("GUILD_CREATE", { ...joined, members: [], presences: [], voice_states: [], activity_instances: [] });
        await becomes(async () => (await app.servers()).sort(), ALL);
        await app.load();
        await becomes(async () => (await app.servers()).sort(), without("Server 4"), "it was never on the made-up account");
    },

    async "a hidden channel is gone from its server's list"(open) {
        const app = await open({ account: withCategory() });
        await app.server(0);
        await becomes(app.channels, CHANNELS);
        await hideChannel(app, FUNNY);
        await becomes(app.channels, but("funny"));
        await hideChannel(app, voiceOf(0));
        await becomes(app.channels, but("funny", "Voice"));

        await app.load(`/channels/${serverOf(0)}/${textOf(0)}`);
        await stays(app.channels, but("funny", "Voice"));
        assert.deepEqual((await app.seen()).filter(row => /funny|Voice/.test(row)), [], "never on screen while loading");

        await app.showHidden();
        await becomes(app.channels, CHANNELS);
        await app.hideAgain();
        await becomes(app.channels, but("funny", "Voice"));
        assert.deepEqual(app.sent(), []);
    },

    async "a category goes once every channel in it is hidden, open or collapsed"(open) {
        const app = await open({ account: withCategory() });
        await app.server(0);
        for (const id of [FUNNY, SCARY]) await hideChannel(app, id);
        await becomes(app.channels, but("funny", "scary"));
        await app.click(CHANNEL(CLIPS));
        await becomes(app.channels, ["general", "Voice", "Clips:"], "collapsed, with one still in it");
        await app.click(CHANNEL(CLIPS));
        await hideChannel(app, TALK);
        await becomes(app.channels, ["general", "Voice"]);

        await app.showHidden();
        await becomes(app.channels, CHANNELS);
        await app.click(CHANNEL(CLIPS));
        await becomes(app.channels, ["general", "Voice", "Clips:"]);
        await app.hideAgain();
        await becomes(app.channels, ["general", "Voice"]);

        await app.plugin("HideServers", false);
        await becomes(app.channels, ["general", "Voice", "Clips:"]);
    },

    async "voice channels that are not on your channel list, kept apart below it"(open) {
        const app = await open({
            account: withCategory((server, account) => {
                server.properties.features.push("COMMUNITY");
                account.ready.user_guild_settings.entries.push({
                    guild_id: server.id, flags: 16384, hide_muted_channels: false, message_notifications: 3, mobile_push: true, mute_config: null, mute_scheduled_events: false,
                    muted: false, notify_highlights: 0, suppress_everyone: false, suppress_roles: false, version: 1,
                    channel_overrides: [textOf(0), FUNNY].map(id => ({ channel_id: id, flags: 4096, collapsed: false, message_notifications: 3, mute_config: null, muted: false }))
                });
            })
        });
        /** How often something is written in the list. A category's name is not a row down there */
        const times = text => app.run(text => [...document.querySelectorAll("nav *")].filter(one => !one.children.length && one.textContent === text && one.getClientRects().length).length, text);
        await app.server(0);
        await becomes(app.channels, ["general", "Clips:", "funny"]);
        await app.click("button", "Show All");
        await becomes(app.channels, ["general", "Clips:", "funny", "Voice", "Talk"]);
        assert.equal(await times("Clips"), 2);

        await hideChannel(app, TALK);
        await becomes(app.channels, ["general", "Clips:", "funny", "Voice"]);
        assert.equal(await times("Clips"), 1, "the name above it is gone too");
        assert.equal(await times("Hide Voice Channels"), 1);
        await hideChannel(app, voiceOf(0));
        await becomes(app.channels, ["general", "Clips:", "funny"]);
        assert.equal(await times("Hide Voice Channels") + await times("Show All"), 0, "nothing left to show");

        await app.showHidden();
        await becomes(app.channels, ["general", "Clips:", "funny", "Voice", "Talk"]);
        assert.equal(await times("Clips"), 2);
    },

    async "moving a channel past a hidden one saves what it does without the plugin"(open) {
        const saved = {};
        for (const hidden of [false, true]) {
            const app = await open({ account: withCategory(), api: ({ method, path }) => method === "PATCH" && /^\/guilds\/\d+\/channels$/.test(path) ? {} : undefined });
            await app.server(0);
            await becomes(app.channels, CHANNELS);
            if (hidden) await hideChannel(app, FUNNY);
            await app.choose(CHANNEL(SCARY), undefined, "Move to...", "First in Category");
            await becomes(async () => app.sent().length, 1);
            saved[hidden] = app.sent()[0];
        }
        assert.match(saved.false, new RegExp(FUNNY));
        assert.equal(saved.true, saved.false);
    }
});

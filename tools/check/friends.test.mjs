// Hide Friends and Fake Friends, on a small Discord of their own. See README.md for how to run these.

import assert from "node:assert/strict";
import { test } from "node:test";
import { setImmediate as turn, setTimeout as wait } from "node:timers/promises";

import { fakeDiscord } from "./discord.mjs";
import { fakeDisk, gate } from "./disk.mjs";
import { loadTogether } from "./load.mjs";

const NONE = 0, FRIEND = 1, BLOCKED = 2, INCOMING = 3, OUTGOING = 4;

const PEOPLE = [
    { id: "1", type: FRIEND, nickname: "Benny", since: "2024-01-01", note: "met at work", originApplicationId: "77" },
    { id: "2", type: FRIEND },
    { id: "3", type: INCOMING, since: "2026-12-01" },
    { id: "4", type: OUTGOING },
    { id: "5", type: BLOCKED },
    { id: "6", type: INCOMING, isSpamRequest: true },
    { id: "7", type: INCOMING, userIgnored: true },
    { id: "8", type: FRIEND, userIgnored: true }
];

/** Everything that was put off for a moment, done */
const settle = async () => { for (let i = 0; i < 10; i++) await turn(); };

/** Everything Discord itself holds about people, for seeing that none of it changed */
const heldBy = ({ types, nicknames, sinces, notes, apps, spam, ignored, ignoredRequests }) => structuredClone({
    types: [...types].sort(), nicknames, sinces, notes, apps, spam: [...spam].sort(), ignored: [...ignored].sort(), ignoredRequests: [...ignoredRequests].sort()
});

/** Discord started up with both plugins in it, or the ones named, and these already on their lists */
async function open({ hidden = [], requests = [], fakes = {}, disk = fakeDisk(), people = PEOPLE, on = ["hide", "fake"], options = {}, plugins = {}, actions, now = () => performance.now(), before = () => { }, meet = () => { } } = {}) {
    const named = ids => Object.fromEntries(ids.map(id => [id, `saved ${id}`]));
    if (hidden.length || requests.length) disk.data.set("HideFriends_State", { hidden: named(hidden), hiddenWas: {}, dismissed: named(requests) });
    if (Object.keys(fakes).length) disk.data.set("FakeFriends_State", fakes);

    const discord = fakeDiscord({ relationships: people, loading: true });
    if (actions) discord.actions = actions;
    const { RelationshipStore, FriendRequestsStore, UserProfileStore } = discord.stores;
    const store = { persist: true, userMenu: true, profileMenu: true, hideImplicit: true, ...options };
    const asked = [];

    const [hidePlugin, hide, fakePlugin, fake, share] = await loadTogether(
        ["hideFriends/index.tsx", "hideFriends/store.ts", "fakeFriends/index.tsx", "fakeFriends/store.ts", "_shared/share.ts"],
        {
            modules: {
                ...discord.modules,
                "@webpack/common": { ...discord.modules["@webpack/common"], UserUtils: { getUser: async id => (asked.push(id), meet(id)) } },
                "@api/DataStore": disk,
                "@api/Settings": { definePluginSettings: () => ({ store }), migratePluginSettings() { } },
                "@api/PluginManager": { isPluginEnabled: () => true },
                "@utils/types": { default: plugin => plugin, StartAt: {} }
            },
            globals: {
                Vencord: { Plugins: { plugins } },
                performance: { now },
                // "in a moment" is the next turn here, and anything longer passes a lot faster
                setTimeout: (run, ms) => ms ? setTimeout(run, ms / 50).unref() : setImmediate(run)
            }
        }
    );

    before(discord);
    if (on.includes("hide")) hidePlugin.default.start();
    if (on.includes("fake")) fakePlugin.default.start();
    discord.load();
    await settle(); // they read their lists while Discord is still loading
    discord.connect();
    await settle();

    return {
        discord, disk, hide, fake, share, asked,
        hidePlugin: hidePlugin.default, fakePlugin: fakePlugin.default,
        friends: RelationshipStore, requests: FriendRequestsStore, profiles: UserProfileStore,
        /** What was said to Discord's stores since it connected */
        said: () => discord.said.filter(({ type }) => !type.startsWith("CONNECTION_OPEN")),
        /** Something really happened, as Discord's server tells it */
        real: (type, relationship) => discord.dispatch({ type: `RELATIONSHIP_${type}`, relationship }),
        saved: key => disk.data.get(key)
    };
}

/** Who Discord shows as what */
const shownAs = store => Object.fromEntries([...store.getMutableRelationships()].sort());
const incoming = store => store.getIncomingRequests().map(one => one.userId).sort();
const outgoing = store => store.getOutgoingRequests().map(one => one.userId).sort();

// ---------------------------------------------------------------- hiding

test("Hide Friends: a hidden friend is nobody, whichever way Discord asks", async () => {
    const { friends, hide, profiles } = await open();
    profiles.friends = [{ key: "1", user: { id: "1" } }, { key: "2", user: { id: "2" } }];
    hide.hide("1");
    await settle();

    assert.equal(friends.getRelationshipType("1"), NONE);
    assert.equal(friends.isFriend("1"), false);
    assert.deepEqual(friends.getFriendIDs(), ["2", "8"]);
    assert.equal(friends.getFriendCount(), 2);
    assert.equal(friends.getMutableRelationships().has("1"), false);
    assert.equal(friends.getRelationshipCount(), 7);
    for (const what of ["getNickname", "getSince", "getNote", "getOriginApplicationId"]) assert.equal(friends[what]("1"), undefined, what);
    assert.equal("1" in friends.getSinces(), false);
    assert.deepEqual([profiles.getMutualFriends("x").map(one => one.key), profiles.getMutualFriendsCount("x")], [["2"], 1]);

    // Discord compares what it gets with what it had, so the same thing has to be the same one
    for (const what of ["getFriendIDs", "getMutableRelationships", "getSinces", "getBlockedOrIgnoredIDs"]) assert.equal(friends[what](), friends[what](), what);
});

test("Hide Friends: a hidden request is out of the lists and the numbers, each kind out of its own", async () => {
    const { friends, requests, hide } = await open();
    assert.deepEqual([friends.getPendingCount(), friends.getSpamCount(), friends.getPendingIgnoredCount()], [1, 1, 1]);
    assert.deepEqual(incoming(requests), ["3"]);

    hide.hide("3");
    await settle();
    assert.deepEqual([friends.getPendingCount(), friends.getSpamCount(), friends.getPendingIgnoredCount()], [0, 1, 1]);
    assert.deepEqual(incoming(requests), [], "also where Discord looks only when something comes in");

    hide.hide("6", "7");
    await settle();
    assert.deepEqual([friends.getPendingCount(), friends.getSpamCount(), friends.getPendingIgnoredCount()], [0, 0, 0]);
    assert.equal(friends.isSpam("6"), false);

    hide.unhideAll();
    await settle();
    assert.deepEqual([friends.getPendingCount(), friends.getSpamCount(), friends.getPendingIgnoredCount()], [1, 1, 1]);
    assert.deepEqual(incoming(requests), ["3"]);
});

test("Friends: nothing Discord holds is ever changed, and all it is told is what it already has", async () => {
    const { discord, friends, hide, fake, said } = await open();
    const before = heldBy(friends);
    const true_ = Object.fromEntries(PEOPLE.map(({ id, ...rest }) => [id, { nickname: undefined, since: undefined, note: undefined, originApplicationId: undefined, isSpamRequest: false, userIgnored: false, ...rest }]));

    const steps = [
        () => hide.hide("1", "3", "6", "7", "8"), () => hide.show(true), () => hide.show(false),
        () => fake.fakeAs("9", "friended"), () => fake.fakeAs("9", "blocked"), () => fake.fakeAs("2", "blocked"), () => fake.fakeAs("8", "incoming"),
        () => fake.unfakeAll(), () => hide.unhideAll()
    ];
    for (const step of steps) {
        step();
        await settle();
        assert.deepEqual(heldBy(friends), before, String(step));
    }

    for (const { type, relationship: { id, ...rest } } of said()) {
        assert.equal(type, "RELATIONSHIP_UPDATE");
        assert.deepEqual(rest, true_[id] ?? { type: NONE, nickname: undefined, since: undefined, note: undefined, originApplicationId: undefined, isSpamRequest: false, userIgnored: false });
    }
    assert.ok(said().length);
    assert.deepEqual(discord.sent, []);
    assert.equal(discord.isPaused(), false);
});

test("Friends: nobody hidden shows for a moment as Discord starts, and nothing is said", async () => {
    const seen = [];
    const { said, friends } = await open({
        hidden: ["1"], requests: ["3"], fakes: { friended: { 9: "nine" } },
        before: ({ stores }) => stores.RelationshipStore.addChangeListener(() => seen.push(shownAs(stores.RelationshipStore)))
    });

    assert.ok(seen.length);
    for (const at of seen) assert.deepEqual([at[1], at[3], at[9]], [undefined, undefined, FRIEND]);
    assert.deepEqual(said(), []);
    assert.equal(friends.getPendingCount(), 0);
});

test("Friends: with both switched off, Discord gives its own answers again", async () => {
    const { friends, profiles, requests, hidePlugin, fakePlugin, saved } = await open({ hidden: ["1"], requests: ["3"], fakes: { friended: { 9: "nine" } } });

    hidePlugin.stop();
    await settle();
    assert.deepEqual(shownAs(friends), { 1: 1, 2: 1, 3: 3, 4: 4, 5: 2, 6: 3, 7: 3, 8: 1, 9: 1 });
    assert.deepEqual(incoming(requests), ["3"]);

    fakePlugin.stop();
    await settle();
    assert.deepEqual(shownAs(friends), { 1: 1, 2: 1, 3: 3, 4: 4, 5: 2, 6: 3, 7: 3, 8: 1 });
    assert.deepEqual([Object.getOwnPropertyNames(friends), Object.getOwnPropertyNames(profiles)].flat().filter(name => /^(is|get)/.test(name)), []);
    assert.equal(friends.getMutableRelationships(), friends.types);

    hidePlugin.start();
    fakePlugin.start();
    await settle();
    assert.deepEqual(shownAs(friends), { 2: 1, 4: 4, 5: 2, 6: 3, 7: 3, 8: 1, 9: 1 }, "and the lists were kept");
    assert.deepEqual(Object.keys(saved("HideFriends_State").hidden), ["1"]);
});

test("Hide Friends: Show Hidden shows everybody for now, and Hide Again puts them away", async () => {
    const { friends, requests, hide, hidePlugin, saved } = await open({ hidden: ["1"], requests: ["3"] });

    hidePlugin.hubShow(true);
    await settle();
    assert.equal(hidePlugin.hubShowing(), true);
    assert.deepEqual([friends.isFriend("1"), friends.getNickname("1"), friends.getPendingCount(), incoming(requests)], [true, "Benny", 1, ["3"]]);

    hide.hide("2");
    await settle();
    assert.equal(friends.isFriend("2"), true, "one hidden meanwhile is only noted");

    hidePlugin.hubShow(false);
    await settle();
    assert.deepEqual(friends.getFriendIDs(), ["8"]);
    assert.deepEqual([friends.getPendingCount(), incoming(requests)], [0, []]);
    assert.deepEqual(Object.keys(saved("HideFriends_State").hidden), ["1", "2"]);
});

test("Hide Friends: undo takes back exactly what was done", async () => {
    const { friends, hide, saved } = await open({ hidden: ["1"] });

    const undoAll = hide.hideAll();
    await settle();
    assert.deepEqual(friends.getFriendIDs(), []);
    undoAll();
    await settle();
    assert.deepEqual(friends.getFriendIDs(), ["2", "8"], "one that was hidden before stays hidden");

    const undoOne = hide.unhide("1");
    await settle();
    assert.equal(friends.isFriend("1"), true);
    undoOne();
    await settle();
    assert.equal(friends.isFriend("1"), false);
    assert.equal(saved("HideFriends_State").hidden[1], "saved 1");
});

test("Hide Friends: a request that comes in during a share is out of sight until it ends", async () => {
    const { friends, requests, hide, share, real, saved } = await open();
    share.askOfShare({ hideNew: true });
    await settle();
    assert.deepEqual(incoming(requests), ["3"], "one from before is not new");

    real("ADD", { id: "9", type: INCOMING });
    await settle();
    assert.deepEqual([incoming(requests), friends.getPendingCount(), friends.getRelationshipType("9")], [["3"], 1, NONE]);
    assert.deepEqual(hide.hiddenRequests(), ["9"], "but listed, with a way back");

    hide.unhide("9");
    await settle();
    assert.deepEqual(incoming(requests), ["3", "9"]);

    // taken back and sent again, it is new again
    real("REMOVE", { id: "9", type: INCOMING });
    real("ADD", { id: "9", type: INCOMING });
    await settle();
    assert.deepEqual(incoming(requests), ["3"]);

    share.askOfShare({ hideNew: false });
    await settle();
    assert.deepEqual([incoming(requests), friends.getPendingCount()], [["3", "9"], 2]);
    assert.deepEqual(saved("HideFriends_State"), { hidden: {}, hiddenWas: {}, dismissed: {} }, "none of that is ever written down");
});

test("Hide Friends: once it is really over, or they ask again, they are off the list", async () => {
    const { friends, requests, hide, real } = await open({ hidden: ["1"], requests: ["3"] });

    real("UPDATE", { id: "1", type: FRIEND, nickname: "Ben" });
    await settle();
    assert.equal(friends.isFriend("1"), false, "a new nickname from your phone changes nothing");

    real("REMOVE", { id: "1", type: FRIEND });
    real("REMOVE", { id: "3", type: INCOMING });
    await settle();
    assert.deepEqual([hide.friends(), hide.hiddenRequests()], [[], []]);

    real("ADD", { id: "1", type: FRIEND });
    real("ADD", { id: "3", type: INCOMING });
    await settle();
    assert.equal(friends.isFriend("1"), true);
    assert.deepEqual(incoming(requests), ["3"]);

    // accepted on the phone
    hide.hide("3");
    real("ADD", { id: "3", type: FRIEND });
    await settle();
    assert.equal(friends.isFriend("3"), true);
});

test("Friends: connecting as somebody else takes nobody off the lists", async () => {
    const { discord, friends, disk } = await open({ hidden: ["1"], requests: ["3"], fakes: { friended: { 9: "nine" }, incoming: {}, pending: {}, blocked: {}, blockedWas: {}, made: { 9: { since: "2026-01-01" } } } });
    const before = structuredClone(Object.fromEntries(disk.data));

    discord.connect([{ id: "20", type: FRIEND }, { id: "9", type: FRIEND }]);
    await settle();
    assert.deepEqual(shownAs(friends), { 9: 1, 20: 1 });
    discord.connect();
    await settle();

    assert.deepEqual(shownAs(friends), { 2: 1, 4: 4, 5: 2, 6: 3, 7: 3, 8: 1, 9: 1 });
    assert.deepEqual(Object.fromEntries(disk.data), before);
});

// ---------------------------------------------------------------- faking

test("Fake Friends: each fake shows the way the real thing would", async () => {
    const { friends, requests, fake } = await open();

    fake.fakeAs("9", "friended");
    await settle();
    assert.deepEqual([friends.isFriend("9"), friends.getFriendCount(), friends.getFriendIDs().includes("9")], [true, 4, true]);
    assert.ok(Date.now() - new Date(friends.getSince("9")) < 5000, "since now");

    fake.fakeAs("9", "incoming");
    await settle();
    assert.deepEqual([friends.getRelationshipType("9"), friends.isUnfilteredPendingIncoming("9"), friends.getPendingCount(), friends.getFriendCount(), incoming(requests)], [INCOMING, true, 2, 3, ["3", "9"]]);

    fake.fakeAs("9", "pending");
    await settle();
    assert.deepEqual([friends.getRelationshipType("9"), friends.getOutgoingCount(), friends.getPendingCount(), outgoing(requests)], [OUTGOING, 2, 1, ["4", "9"]]);

    fake.fakeAs("9", "blocked");
    await settle();
    assert.deepEqual([friends.isBlocked("9"), friends.isBlockedOrIgnored("9"), friends.getBlockedIDs(), friends.getBlockedOrIgnoredIDs().has("9")], [true, true, ["5", "9"], true]);
    assert.deepEqual([friends.isBlockedForMessage({ author: { id: "9" } }), friends.isBlockedForMessage({ author: { id: "2" }, interactionMetadata: { user: { id: "9" } } })], [true, true]);

    fake.unfake("9");
    await settle();
    assert.deepEqual(shownAs(friends), { 1: 1, 2: 1, 3: 3, 4: 4, 5: 2, 6: 3, 7: 3, 8: 1 });
});

test("Fake Friends: a real friend faked as blocked, and somebody you ignore faked as a friend", async () => {
    const { friends, fake } = await open();

    fake.fakeAs("8", "blocked");
    await settle();
    assert.deepEqual([friends.isFriend("8"), friends.isBlocked("8"), friends.isIgnored("8"), friends.getIgnoredIDs(), friends.getFriendCount()], [false, true, false, ["7"], 2]);

    fake.fakeAs("7", "friended");
    await settle();
    assert.deepEqual([friends.isFriend("7"), friends.isIgnored("7"), friends.getPendingIgnoredCount(), friends.getIgnoredIDs()], [true, true, 0, ["7"]]);

    fake.unfakeAll();
    await settle();
    assert.deepEqual([friends.isFriend("8"), friends.getIgnoredIDs().sort(), friends.getPendingIgnoredCount()], [true, ["7", "8"], 1]);
});

test("Fake Friends: its buttons are answered here, and real ones go to Discord", async () => {
    const { discord, friends, fake, saved } = await open();
    const { actions, sent } = discord;
    const worked = [];
    const done = () => void worked.push(1);

    fake.fakeAs("9", "incoming");
    await actions.addRelationship({ userId: "9" }, done);
    assert.equal(fake.fakeOf("9"), "friended", "Accept");
    await actions.updateRelationship("9", "Niner");
    await settle();
    assert.deepEqual([friends.getNickname("9"), saved("FakeFriends_State").made[9].nickname], ["Niner", "Niner"]);
    await actions.removeRelationship("9", {}, done);
    assert.equal(fake.fakeOf("9"), null, "Remove Friend");

    for (const kind of ["incoming", "pending", "blocked"]) {
        fake.fakeAs("9", kind);
        await actions.removeRelationship("9");
        assert.equal(fake.fakeOf("9"), null, kind);
    }
    fake.fakeAs("9", "pending");
    await actions.addRelationship({ userId: "9" });
    assert.equal(fake.fakeOf("9"), "pending", "Add Friend on somebody you already asked does nothing");
    assert.deepEqual([sent, worked.length], [[], 2]);

    actions.addRelationship({ userId: "3" }, done);
    actions.removeRelationship("2");
    actions.updateRelationship("1", "Ben");
    actions.addRelationship({ userId: "9", type: BLOCKED });
    assert.deepEqual(sent, [["add", { userId: "3" }], ["remove", "2"], ["rename", "1", "Ben"], ["add", { userId: "9", type: BLOCKED }]]);
});

test("Fake Friends: a real friend you remove while they are faked is only no longer faked", async () => {
    const { discord, friends, fake } = await open({ fakes: { friended: { 2: "two", 9: "nine" } } });
    assert.equal(friends.isFriend("2"), true);

    discord.actions.removeRelationship("2");
    assert.deepEqual(discord.sent, [["remove", "2"]], "they really are one, so the fake has nothing to say");
    assert.equal(fake.fakeOf("2"), "friended");
});

test("Friends: Add Friend on somebody hidden brings them back, faked meanwhile or not", async () => {
    const { discord, friends, hide, fake } = await open({ hidden: ["1", "2"] });

    await discord.actions.addRelationship({ userId: "1" });
    await settle();
    assert.equal(friends.isFriend("1"), true);

    fake.fakeAs("2", "incoming");
    await settle();
    assert.equal(friends.getRelationshipType("2"), INCOMING, "a fake counts before a hide");
    await discord.actions.addRelationship({ userId: "2" });
    await settle();
    assert.deepEqual([friends.isFriend("2"), fake.fakeOf("2"), hide.friends()], [true, null, []]);
    assert.deepEqual(discord.sent, []);
});

test("Fake Friends: nothing fake is shown while its buttons cannot be caught", async () => {
    const plain = () => ({ addRelationship() { }, removeRelationship() { }, updateRelationship() { } });
    const stuck = Object.defineProperties({}, Object.fromEntries(Object.entries(plain()).map(([name, value]) => [name, { get: () => value, set() { } }])));
    const half = plain();
    Object.defineProperty(half, "updateRelationship", { value() { }, writable: false });

    for (const actions of [Object.freeze(plain()), stuck, half]) {
        const { addRelationship, removeRelationship } = actions;
        const { friends, fake, fakePlugin, said } = await open({ actions, fakes: { friended: { 9: "nine" } } });

        fake.fakeAs("10", "incoming");
        await settle();
        assert.deepEqual([friends.getRelationshipType("9"), friends.getRelationshipType("10"), said()], [NONE, NONE, []]);
        assert.match(fakePlugin.hubProblem(), /Nothing fake is shown/);
        assert.deepEqual([actions.addRelationship, actions.removeRelationship], [addRelationship, removeRelationship], "half of it is taken out again");
    }
});

test("Fake Friends: fakes turn up by themselves once their buttons are caught", async () => {
    const actions = {};
    const { discord, friends, requests, fakePlugin } = await open({ actions, fakes: { friended: { 9: "nine" }, incoming: { 10: "ten" } } });
    assert.deepEqual([friends.isFriend("9"), incoming(requests), fakePlugin.hubProblem()], [false, ["3"], ""]);

    // there later than the rest, the way much of Discord is
    Object.assign(actions, { addRelationship() { }, removeRelationship() { }, updateRelationship() { } });
    discord.load();
    await settle();
    assert.deepEqual([friends.isFriend("9"), incoming(requests)], [true, ["10", "3"]]);
});

test("Fake Friends: buttons are still caught while a long list is on its way out", async () => {
    const ids = Array.from({ length: 60 }, (_, i) => String(100 + i));
    // Every step is slow enough that it takes several turns
    let clock = 0;
    const { discord, friends, fake, fakePlugin, requests } = await open({ now: () => clock += 5, fakes: { incoming: Object.fromEntries(ids.map(id => [id, id])) } });
    const { actions, sent } = discord;
    assert.equal(incoming(requests).length, 61);

    fakePlugin.stop();
    assert.ok(incoming(requests).length > 1, "some are still on screen");
    assert.equal(discord.isPaused(), true, "and nothing is drawn half way");

    await actions.addRelationship({ userId: "159" });
    await actions.removeRelationship("158");
    assert.deepEqual(sent, []);
    fake.unfakeAll(); // emptied before it is done

    for (let i = 0; i < 500 && incoming(requests).length > 1; i++) await turn();
    await settle();
    assert.deepEqual([incoming(requests), discord.isPaused(), shownAs(friends)[159]], [["3"], false, undefined]);

    actions.addRelationship({ userId: "157" });
    assert.equal(sent.length, 1, "once they are all gone, buttons are real again");
});

test("Fake Friends: something real between you takes the place of the fake", async () => {
    const { friends, fake, real, requests } = await open({ fakes: { incoming: { 9: "nine" }, friended: { 10: "ten" }, blocked: { 2: "two" } } });

    real("ADD", { id: "9", type: INCOMING, since: "2026-12-30" });
    real("ADD", { id: "10", type: INCOMING });
    await settle();
    assert.deepEqual([fake.fakeOf("9"), fake.fakeOf("10"), friends.getPendingCount(), incoming(requests)], [null, null, 3, ["10", "3", "9"]]);

    real("UPDATE", { id: "2", type: FRIEND, nickname: "Two" });
    assert.equal(fake.fakeOf("2"), "blocked", "a nickname is not that");
    real("ADD", { id: "2", type: BLOCKED });
    assert.equal(fake.fakeOf("2"), null);
});

test("Fake Friends: only what would show is offered", async () => {
    const { fake, hide } = await open();
    const offered = id => ["friended", "incoming", "pending", "blocked"].filter(kind => fake.wouldShow(id, kind));

    assert.deepEqual(offered("9"), ["friended", "incoming", "pending", "blocked"]);
    assert.deepEqual(offered("1"), ["blocked"], "a friend cannot be asking to be one");
    assert.deepEqual(offered("3"), ["friended", "pending", "blocked"]);
    assert.deepEqual(offered("5"), ["friended", "incoming", "pending"]);
    hide.hide("1");
    assert.deepEqual(offered("1"), ["incoming", "pending", "blocked"], "a hidden one can");
});

test("Fake Friends: Discord is asked who somebody is when it has not heard of them", async () => {
    const unknown = new Set(["9", "10"]);
    const { discord, asked, fake, said } = await open({
        fakes: { friended: { 9: "nine", 10: "ten", 11: "eleven", 1: "one" } },
        before: ({ stores }) => stores.UserStore.getUser = id => unknown.has(id) ? undefined : { id, username: `user${id}` },
        meet: id => id === "10" && unknown.delete(id)
    });
    assert.equal(fake.infoOf("9").name, "nine", "until then they go by their name from when they were faked");

    discord.connect(); // connected again while it is at it
    assert.deepEqual(asked, ["9"]);
    for (let i = 0; i < 100 && asked.length < 2; i++) await wait(5);
    await settle();
    assert.deepEqual(asked, ["9", "10"], "each of them once, one after the other");
    assert.deepEqual(said().map(one => one.relationship.id), ["10"], "and it looks again at whoever it knows now");
    assert.deepEqual(discord.sent, []);
});

// ---------------------------------------------------------------- what is saved

test("Friends: a failed move of old fakes is tried again, and loses none", async () => {
    const disk = fakeDisk({ HideFriends_State: { hidden: { 1: "a" }, blocked: { 2: "b" }, pending: { 9: 1735689600000 } } });
    disk.failWrites = 1;
    const { friends, hide, fake, saved } = await open({ disk });
    hide.hide("8");
    for (let i = 0; i < 100 && !saved("FakeFriends_State"); i++) await wait(10);
    await settle();

    assert.deepEqual([fake.fakeOf("2"), fake.fakeOf("9"), friends.isFriend("1"), friends.isFriend("8")], ["blocked", "pending", false, false]);
    assert.deepEqual(saved("FakeFriends_State").blocked, { 2: "b" });
    assert.equal(friends.getSince("9"), "2025-01-01T00:00:00.000Z", "from when it was made");
    assert.deepEqual([Object.keys(saved("HideFriends_State").hidden), "blocked" in saved("HideFriends_State")], [["1", "8"], false]);
});

test("Friends: what a share hid with an older version comes back", async () => {
    const disk = fakeDisk({ HideFriends_Known: ["1:1"], HideFriends_Known_Lent: ["3:3"] });
    const { requests, saved } = await open({ disk, hidden: ["1"], requests: ["3"] });
    assert.deepEqual(incoming(requests), ["3"]);
    assert.deepEqual([Object.keys(saved("HideFriends_State").hidden), saved("HideFriends_State").dismissed, disk.data.has("HideFriends_Known")], [["1"], {}, false]);
});

test("Friends: a sync that replaced the lists shows nobody for a moment first", async () => {
    const { disk, friends, hide, fake, real, hidePlugin, fakePlugin } = await open({ hidden: ["1", "2"], fakes: { friended: { 9: "nine" } } });
    const seen = [];
    friends.addChangeListener(() => seen.push([friends.isFriend("1"), friends.isFriend("9")]));

    disk.data.set("HideFriends_State", { hidden: { 1: "one" }, dismissed: { 3: "three" } });
    disk.data.set("FakeFriends_State", { friended: { 9: "nine" }, blocked: { 8: "eight" } });
    const { promise, open: read } = gate();
    disk.gate = promise;
    hidePlugin.dataChanged();
    fakePlugin.dataChanged();
    // it all has to be worked out again while that is being read
    real("UPDATE", { id: "8", type: FRIEND, nickname: "Eight" });
    await settle();
    assert.deepEqual([friends.isFriend("1"), friends.isFriend("2"), friends.isFriend("9")], [false, false, true]);
    read();
    await settle();

    assert.deepEqual([hide.friends(), hide.hiddenRequests(), fake.listed("blocked")], [["1"], ["3"], ["8"]]);
    assert.deepEqual([friends.isFriend("2"), friends.isBlocked("8"), friends.getPendingCount()], [true, true, 0]);
    assert.ok(seen.length && seen.every(([one, nine]) => !one && nine));
});

test("Friends: Keep after restart off leaves nothing on disk", async () => {
    const { hide, fake, disk } = await open({ options: { persist: false } });
    hide.hide("1");
    fake.fakeAs("9", "friended");
    await settle();
    assert.equal(disk.writes, 0);
});

// ---------------------------------------------------------------- beside other plugins

test("Friends: Implicit Relationships writes on the list it is given, and hidden people stay who they are", async () => {
    const { friends, hide, fake } = await open({ hidden: ["1"] });
    fake.fakeAs("9", "friended");
    await settle();

    // everybody it takes for a stranger
    const list = friends.getMutableRelationships();
    for (const id of ["1", "9", "30", "31"]) if (friends.getRelationshipType(id) === NONE) list.set(id, 5);
    friends.emitChange();

    assert.deepEqual(shownAs(friends), { 2: 1, 3: 3, 4: 4, 5: 2, 6: 3, 7: 3, 8: 1, 9: 1, 30: 5, 31: 5 });
    assert.equal(friends.types.get("1"), FRIEND);
    hide.unhideAll();
    fake.unfakeAll();
    await settle();
    assert.deepEqual(shownAs(friends), { 1: 1, 2: 1, 3: 3, 4: 4, 5: 2, 6: 3, 7: 3, 8: 1, 30: 5, 31: 5 });
});

test("Friends: Fake Notifications has the last word on the number, from what is shown", async () => {
    const { friends, hide, fake } = await open({
        // what its patch makes of Discord's own
        before: ({ stores: { RelationshipStore: store } }) => {
            const { getPendingCount } = Object.getPrototypeOf(store);
            Object.getPrototypeOf(store).vcRealPendingCount = getPendingCount;
            Object.getPrototypeOf(store).getPendingCount = function () { return this.vcRealPendingCount() ? 50 : 0; };
        }
    });
    assert.equal(friends.getPendingCount(), 50);
    hide.hide("3");
    assert.equal(friends.getPendingCount(), 0);
    fake.fakeAs("9", "incoming");
    assert.equal(friends.getPendingCount(), 50);
});

test("Friends: Relationship Notifier writes down only who is really there", async () => {
    let written;
    const notifier = { started: true, flux: { RELATIONSHIP_UPDATE: () => void (written = Object.keys(shownAs(friends))) } };
    const { friends, hide, fake, real } = await open({ hidden: ["1"], plugins: { RelationshipNotifier: notifier } });

    fake.fakeAs("9", "friended");
    hide.show(true);
    await settle();
    assert.deepEqual(written, ["2", "3", "4", "5", "6", "7", "8"]);
    assert.deepEqual([friends.isFriend("1"), friends.isFriend("9")], [true, true]);

    written = null;
    real("REMOVE", { id: "2", type: FRIEND });
    await settle();
    assert.deepEqual(written, ["3", "4", "5", "6", "7", "8"]);
});

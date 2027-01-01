/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get } from "@api/DataStore";
import { Logger } from "@utils/Logger";
import { FluxDispatcher, GuildMemberStore, GuildStore, UserStore, UserUtils } from "@webpack/common";

import { truly } from "../_shared/answers";
import { listen } from "../_shared/events";
import { guardButtons, isGuarded, problem as buttonsProblem } from "../_shared/friends/buttons";
import { FAKE_KEY, FAKE_LISTS, moveFakes, Was } from "../_shared/friends/move";
import { BLOCKED, FRIEND, INCOMING, nameOf, OUTGOING, Part, problem as friendsProblem, realType, switchPart, takePart, typeWithout } from "../_shared/friends/people";
import { changed } from "../_shared/friends/refresh";
import type { Item } from "../_shared/Listed";
import { isLoaded, onLoaded } from "../_shared/loaded";
import { personOf } from "../_shared/people";
import { saved } from "../_shared/saved";
import { timeOf } from "../_shared/snowflake";

/**
 * Somebody faked is nothing new to Discord. They only show as a friend, a request or blocked on this
 * computer - see _shared/friends. Their buttons are answered here and never sent.
 */

const logger = new Logger("FakeFriends");

export type Fake = "friended" | "incoming" | "pending" | "blocked";

/** What each is called */
export const NAMES: Record<Fake, string> = { friended: "Friend", incoming: "Incoming request", pending: "Outgoing request", blocked: "Blocked" };

/** What each fake shows somebody as */
const TYPE: Record<Fake, number> = { friended: FRIEND, incoming: INCOMING, pending: OUTGOING, blocked: BLOCKED };
const FAKES = Object.keys(TYPE) as Fake[];

/** What goes with a fake: since when, what they were called then, and the nickname you gave them */
interface Made {
    since: string;
    name?: string;
    nickname?: string;
    /** The server they were picked from. Discord can be asked there who many of them are at once */
    server?: string;
}

interface Lists {
    /** userId -> what they were called when they were faked */
    friended: Record<string, string>;
    incoming: Record<string, string>;
    blocked: Record<string, string>;
    /** userId -> when that was, in ms */
    pending: Record<string, number>;
    /** What somebody faked as blocked really was. For the phone, which goes by it */
    blockedWas: Record<string, Was>;
    made: Record<string, Made>;
}

const blank = (): Lists => ({ friended: {}, incoming: {}, pending: {}, blocked: {}, blockedWas: {}, made: {} });
let lists = blank();

/** The lists as they were, while they are being read again: who is on screen stays so meanwhile */
let previous: Lists | null = null;
const inEffect = () => previous ?? lists;

/** Everybody on them, friends first */
export const listed = () => FAKES.flatMap(fake => Object.keys(lists[fake]));

// ---------------------------------------------------------------- who is faked

/** Which fake somebody is, if any. Only ever one: a person shows as one thing at a time */
export const fakeOf = (id: string): Fake | null => FAKES.find(fake => id in inEffect()[fake]) ?? null;

const everybody = () => FAKES.flatMap(fake => Object.keys(inEffect()[fake]));

/** Whether somebody shows as what they were faked as, and is not really that by now */
function isFaked(id: string): boolean {
    const fake = fakeOf(id);
    return !!fake && running && isGuarded() && TYPE[fake] !== realType(id);
}

const part: Part = {
    rank: 1,
    people: everybody,

    // Not before their buttons are kept from reaching Discord
    as(id, real) {
        const fake = isGuarded() && fakeOf(id);
        return fake && TYPE[fake] !== real ? TYPE[fake] : null;
    },

    about: id => fakeOf(id) ? inEffect().made[id] : undefined,

    /** Something real between you takes the place of what was made up */
    news(id, event) {
        const fake = fakeOf(id);
        const real = realType(id);

        if (fake && (real === TYPE[fake] || (event === "RELATIONSHIP_ADD" && real))) unfake(id);
    },

    /** Accept */
    add(id) {
        if (!isFaked(id) || fakeOf(id) !== "incoming") return false;

        // A friend you hid, who comes back by this
        if (realType(id) === FRIEND) unfake(id);
        else fakeAs(id, "friended");
        return true;
    },

    /** Decline, Cancel, Remove Friend and Unblock */
    remove(id) {
        if (!isFaked(id)) return false;

        unfake(id);
        return true;
    },

    rename(id, nickname) {
        if (!isFaked(id)) return false;

        lists.made[id] = { ...lists.made[id], nickname: nickname || undefined };
        disk.save();
        changed(id);
        return true;
    }
};
takePart(part);

/** Whether a fake would show anything, given what they are. A friend cannot be asking to be one */
export function wouldShow(id: string, fake: Fake): boolean {
    return realType(id) !== TYPE[fake] && (fake === "blocked" || typeWithout(part, id) !== FRIEND);
}

// ---------------------------------------------------------------- persistence

const disk = saved<Partial<Lists>>({
    key: FAKE_KEY,
    logger,
    async read() {
        await moveFakes();
        return get(FAKE_KEY);
    },
    take(stored) {
        // Somebody faked while this was being read stays as that. With the rest from before they
        // would be two things at once
        const mine = new Set(listed());

        for (const name of [...FAKE_LISTS, "made"] as const) {
            const rest = Object.entries(stored[name] ?? {}).filter(([id]) => !mine.has(id));
            lists[name] = { ...Object.fromEntries(rest), ...lists[name] } as any;
        }
    },
    current: () => lists,
    clear() {
        previous ??= lists;
        lists = blank();
    }
});

/** Why somebody cannot be faked as that: what they really are to you */
export function already(id: string): string {
    switch (realType(id)) {
        case BLOCKED: return "Already blocked";
        case INCOMING: return "Already sent you a request";
        case OUTGOING: return "Already got a request from you";
        default: return "Already your friend";
    }
}

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => disk.problem() || buttonsProblem() || friendsProblem();

export async function load() {
    await disk.load();

    // From before that was kept, or from the phone
    const without = listed().filter(id => !lists.made[id]);
    for (const id of without) {
        lists.made[id] = { since: new Date(lists.pending[id] ?? Date.now()).toISOString() };
    }
    if (without.length) disk.save();

    previous = null;
    changed();
    void meetAll();
}

/** What is saved was replaced by a sync */
export function reload() {
    disk.invalidate();
    void load();
}

// ---------------------------------------------------------------- faking

/** Change what the lists say about these people. Hands back how to undo exactly that */
function edit(ids: string[], run: (id: string) => void) {
    const names = [...FAKE_LISTS, "made"] as const;
    const before = ids.map(id => names.map(name => lists[name][id]));

    const clear = (id: string) => {
        for (const from of [lists, previous]) for (const name of names) delete from?.[name][id];
    };
    const done = () => {
        disk.save();
        changed();
    };

    for (const id of ids) {
        clear(id);
        run(id);
    }
    done();

    return () => {
        ids.forEach((id, i) => {
            clear(id);
            names.forEach((name, j) => {
                if (before[i][j] !== undefined) (lists[name] as any)[id] = before[i][j];
            });
        });
        done();
    };
}

/** Show these people as this, in place of whatever else was faked about them. Each since the time `times` has for them, or now */
export const fakeAll = (ids: string[], fake: Fake, times?: ReadonlyMap<string, number>, server?: string) => edit(ids, id => {
    const name = nameOf(id);
    const at = times?.get(id) ?? Date.now();
    lists.made[id] = { since: new Date(at).toISOString(), name, server };

    if (fake === "pending") lists.pending[id] = at;
    else lists[fake][id] = name;

    if (fake === "blocked") lists.blockedWas[id] = {
        type: realType(id),
        nickname: truly("RelationshipStore", "getNickname", id) ?? null,
        since: truly("RelationshipStore", "getSince", id) ?? null
    };
});

export const fakeAs = (id: string, fake: Fake) => fakeAll([id], fake);

/** A time for each of these people, anywhere between two. Never one from before their account was made */
export function timesBetween(ids: string[], a: number, b: number): Map<string, number> {
    const [first, last] = a < b ? [a, b] : [b, a];
    return new Map(ids.map(id => {
        const from = Math.min(Math.max(first, timeOf(id)), last);
        return [id, Math.round(from + Math.random() * (last - from))];
    }));
}

/** Since when somebody shows as what they were faked as */
export const sinceOf = (id: string) => Date.parse(lists.made[id]?.since) || Date.now();

/** Show them as that since another time */
export function changeSince(id: string, at: number): () => void {
    const fake = fakeOf(id);
    if (!fake) return () => { };

    const { made: { [id]: made }, [fake]: { [id]: said }, blockedWas: { [id]: was } } = lists;
    return edit([id], () => {
        lists.made[id] = { ...made, since: new Date(at).toISOString() };
        (lists[fake] as any)[id] = fake === "pending" ? at : said;
        if (was) lists.blockedWas[id] = was;
    });
}

export const unfake = (...ids: string[]) => edit(ids, () => { });

/** Somebody faked as the list shows them */
export function infoOf(id: string): Item {
    const { name, tag, image } = personOf(id, lists.made[id]?.name ?? lists.friended[id] ?? lists.incoming[id] ?? lists.blocked[id]);
    return { id, name, image, detail: `${tag} · ${NAMES[fakeOf(id)!]}` };
}

// ---------------------------------------------------------------- on and off

let running = false;

/** Who was asked about since Discord started. An account that is gone is not asked about again */
const asked = new Set<string>();
let meeting = false;

/**
 * Discord leaves somebody it has never heard of out of its lists: it has no name or picture for
 * them. So it is asked who they are: those picked from a server all together, the way a chat there
 * would, and then whoever is left the way opening their profile would, one at a time.
 */
async function meetAll() {
    if (meeting || !running || !isLoaded()) return;
    meeting = true;

    await meetMembers();
    while (running && isLoaded()) {
        const id = everybody().find(one => !asked.has(one) && !UserStore.getUser(one));
        if (!id) break;

        asked.add(id);
        await UserUtils.getUser(id).catch(() => { });
        if (UserStore.getUser(id)) changed(id);

        await wait(1000);
    }

    meeting = false;
}

/** How many people Discord can be asked about in one go */
const AT_ONCE = 100;

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

/** How old what is known about who is online may be when the requests are looked at, in ms */
const STATUS_AGE = 5 * 60_000;
let statusAt = 0;

/** A server somebody faked is in */
const serverOf = (id: string) => [inEffect().made[id]?.server, ...GuildMemberStore.memberOf(id) ?? []].find(server => server && GuildStore.getGuild(server));

/** Who they are, and whether they are online. Discord only knows that of people in a server you have opened */
async function meetMembers() {
    const isOld = Date.now() - statusAt > STATUS_AGE;
    if (isOld) statusAt = Date.now();

    const byServer = new Map<string, string[]>();
    for (const id of everybody()) {
        const server = serverOf(id);
        if (!server || (UserStore.getUser(id) ? !isOld : asked.has(server + id))) continue;

        asked.add(server + id);
        byServer.set(server, [...byServer.get(server) ?? [], id]);
    }
    if (!byServer.size) return;

    for (const [server, ids] of byServer) {
        for (let at = 0; at < ids.length; at += AT_ONCE) {
            // Not in the middle of something Discord is telling its stores about
            await wait(1000);
            if (!running || !isLoaded()) return;
            FluxDispatcher.dispatch({ type: "GUILD_MEMBERS_REQUEST", guildIds: [server], userIds: ids.slice(at, at + AT_ONCE), presences: true } as any);
        }
    }
    // for the last answer to come in
    await wait(5000);
}

/** Who some of them are came in */
function onMembers({ chunks }: any) {
    const met = (chunks as any[]).flatMap(({ members }) => members.map(({ user }: any) => user.id as string)).filter(id => asked.has(inEffect().made[id]?.server + id) && fakeOf(id));
    if (met.length) changed(...met);
}

let stopLoaded = () => { };
let stopMembers = () => { };
let stopLooking = () => { };
let stopConnected = () => { };

export function start() {
    running = true;

    guardButtons(changed);
    switchPart(part, true);
    stopLoaded = onLoaded(() => void meetAll());
    stopMembers = listen("GUILD_MEMBERS_CHUNK_BATCH", onMembers);
    stopLooking = listen("FRIENDS_SET_SECTION", () => void meetAll());
    // Connecting again starts with nobody's status
    stopConnected = listen("CONNECTION_OPEN", () => void (statusAt = 0));

    if (disk.isLoaded()) {
        changed();
        void meetAll();
    } else void load();
}

export function stop() {
    running = false;

    stopLoaded();
    stopMembers();
    stopLooking();
    stopConnected();
    switchPart(part, false);
    changed();
}

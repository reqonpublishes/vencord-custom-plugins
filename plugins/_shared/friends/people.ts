/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { UserStore } from "@webpack/common";

import { answersFor, leavingOut, reworked, truly } from "../answers";
import { storeNamed } from "../stores";

/**
 * Who shows as a friend, a request, blocked, or nobody at all.
 *
 * Hide Friends and Fake Friends each have a say in that. What somebody really is stays with Discord,
 * untouched. Only what Discord is told when it asks is different - see answers.ts. So switching
 * either plugin off shows everybody as they are, with nothing to put back.
 */

/** What somebody can be, by Discord's own numbers */
export const NONE = 0;
export const FRIEND = 1;
export const BLOCKED = 2;
export const INCOMING = 3;
export const OUTGOING = 4;

/** How many people can be waiting for an answer from you. Discord drops the oldest ones after that */
export const MOST_REQUESTS = 1500;

/** One plugin's say */
export interface Part {
    /** When both have something to say about somebody, the lower one counts */
    rank: number;
    /** Everybody on its lists */
    people(): Iterable<string>;
    /** What to show somebody as, given what they really are. Null when it has nothing to say */
    as(id: string, real: number): number | null;
    /** For somebody it added: since when, and your nickname for them */
    about?(id: string): { since?: string; nickname?: string; } | undefined;
    /** Discord itself just said something about somebody, in this event */
    news?(id: string, event: string): void;
    /** Add, Accept, Remove, Decline, Unblock or a new nickname for somebody. True when it is dealt with */
    add?(id: string): boolean;
    remove?(id: string): boolean;
    rename?(id: string, nickname?: string | null): boolean;
}

/** Every plugin that has a say, the ones that count first in front */
export const parts: Part[] = [];

export function takePart(part: Part) {
    parts.push(part);
    parts.sort((a, b) => a.rank - b.rank);
}

/** The ones that are switched on */
const on = new Set<Part>();

/** Goes up whenever a plugin may have something else to say */
let version = 0;

/** Set while everybody on any list is to be nobody, whatever they show as - see withNobody */
let nobody = false;

/** What somebody really is, whatever they show as */
export const realType = (id: string): number => truly("RelationshipStore", "getRelationshipType", id) ?? NONE;

// ---------------------------------------------------------------- who shows as what

let people = new Map<string, number>();
let from = { version: -1, real: -1 };

/** Set while nothing real changes, whatever Discord's store says - see sayingAgain */
let steady = false;

/** Goes up whenever that was worked out again */
let round = 0;

/** How far that moves each of the numbers Discord keeps */
const none = () => ({ pending: 0, spam: 0, ignored: 0, outgoing: 0, friends: 0 });
let moved = none();

/**
 * Everybody who shows as something else right now, and as what.
 *
 * Discord asks thousands of times, so it is worked out only when a list or something real changed.
 */
export function shown(): ReadonlyMap<string, number> {
    const real: number = storeNamed("RelationshipStore")?.getVersion() ?? -1;
    if (from.version === version && (steady || from.real === real)) return people;

    from = { version, real };
    round++;
    people = new Map();
    moved = none();

    for (const part of parts) {
        if (!on.has(part)) continue;

        for (const id of part.people()) {
            if (people.has(id)) continue;

            const type = realType(id);
            const as = nobody ? NONE : part.as(id, type);
            if (as === null) continue;

            people.set(id, as);
            count(id, type, as);
        }
    }

    return people;
}

function count(id: string, type: number, as: number) {
    if (type === FRIEND) moved.friends--;
    if (type === OUTGOING) moved.outgoing--;
    if (type === INCOMING) {
        if (truly("RelationshipStore", "isSpam", id)) moved.spam--;
        else if (truly("RelationshipStore", "isIgnored", id)) moved.ignored--;
        else moved.pending--;
    }

    if (as === FRIEND) moved.friends++;
    if (as === OUTGOING) moved.outgoing++;
    if (as === INCOMING) moved.pending++;
}

/** Whether this is somebody a plugin added: a friend, a request or a block that is not real */
export const isAdded = (id: string) => (shown().get(id) ?? NONE) !== NONE;

/** What somebody would show as without this plugin */
export function typeWithout(part: Part, id: string): number {
    const real = realType(id);
    for (const other of parts) {
        const as = other !== part && on.has(other) ? other.as(id, real) : null;
        if (as !== null) return as;
    }
    return real;
}

/** A list may have changed: work it out again the next time somebody asks */
export const lookAgain = () => void version++;

/**
 * Tell Discord again what it knows already. It counts that as a change, and everybody would be worked
 * out again for each one: with a thousand of them, a million.
 */
export function sayingAgain(run: () => void) {
    shown();
    steady = true;
    try {
        run();
    } finally {
        steady = false;
        from.real = storeNamed("RelationshipStore")?.getVersion() ?? -1;
    }
}

/** Run something that is to see nobody who is on any of the lists */
export function withNobody(run: () => void) {
    nobody = true;
    lookAgain();
    try {
        run();
    } finally {
        nobody = false;
        lookAgain();
    }
}

// ---------------------------------------------------------------- what Discord is told

/**
 * Everybody, as they show.
 *
 * Vencord's ImplicitRelationships writes on the one it is given, so what is put on this goes on
 * Discord's own as well. Not for somebody who shows as something else: it only takes them for a
 * stranger because of that, and would write over what they really are.
 */
class Everybody extends Map<string, number> {
    constructor(private real: Map<string, number>, private others: ReadonlyMap<string, number>) {
        super();
        for (const [id, type] of real) if (!others.has(id)) super.set(id, type);
        for (const [id, type] of others) if (type !== NONE) super.set(id, type);
    }

    set(id: string, type: number) {
        if (this.others.has(id)) return this;
        this.real.set(id, type);
        return super.set(id, type);
    }

    delete(id: string) {
        if (this.others.has(id)) return false;
        this.real.delete(id);
        return super.delete(id);
    }
}

const made = new WeakMap<object, { round: number; size?: number; out: any; }>();

/** One of Discord's lists made over. The same one is handed back until something changed, as Discord does */
function madeOver<T extends object>(real: T, make: (others: ReadonlyMap<string, number>) => T): T {
    const others = shown();
    if (!others.size || !real) return real;

    const size = (real as any).size ?? (real as any).length;
    const before = made.get(real);
    if (before?.round === round && before.size === size) return before.out;

    const out = make(others);
    made.set(real, { round, size, out });
    return out;
}

const withType = (type: number) => (real: string[]) => madeOver(real, others => [
    ...real.filter(id => !others.has(id)),
    ...[...others].filter(([, as]) => as === type).map(([id]) => id)
]);

/** Somebody you ignore stays ignored, unless they show as blocked or as asking to be your friend */
const canBeIgnored = (id: string) => ![BLOCKED, INCOMING].includes(shown().get(id)!);

const about = (id: string) => parts.map(part => on.has(part) && part.about?.(id)).find(Boolean) || undefined;

const answers = answersFor("Friends");

function changeAnswers() {
    const is = (type: number) => (real: boolean, id: string) => {
        const as = shown().get(id);
        return as === undefined ? real : as === type;
    };
    const unlessChanged = (real: any, id: string) => shown().has(id) ? undefined : real;
    const plus = (which: keyof typeof moved) => (n: number) => {
        shown();
        return Math.max(0, n + moved[which]);
    };

    answers.change("RelationshipStore", "getRelationshipType", (real, id) => shown().get(id) ?? real);
    answers.change("RelationshipStore", "isFriend", is(FRIEND));
    answers.change("RelationshipStore", "isBlocked", is(BLOCKED));
    answers.change("RelationshipStore", "isUnfilteredPendingIncoming", is(INCOMING));
    answers.change("RelationshipStore", "isIgnored", (real, id) => real && canBeIgnored(id));
    answers.change("RelationshipStore", "isSpam", (real, id) => real && !shown().has(id));

    answers.change("RelationshipStore", "isBlockedForMessage", (_, message) => {
        const as = shown().get(message?.author?.id);
        if (as === BLOCKED) return true;

        // It also counts who used a command, and who is on a scoreboard. Those it asks itself about
        return reworked("RelationshipStore", "isBlockedForMessage", as === undefined ? message : Object.create(message, { author: { value: null } }));
    });

    answers.change("RelationshipStore", "getNickname", (real, id) => shown().has(id) ? about(id)?.nickname : real);
    answers.change("RelationshipStore", "getSince", (real, id) => shown().has(id) ? about(id)?.since : real);
    answers.change("RelationshipStore", "getNote", unlessChanged);
    answers.change("RelationshipStore", "getOriginApplicationId", unlessChanged);

    answers.change("RelationshipStore", "getMutableRelationships", real => madeOver(real, others => new Everybody(real, others)));
    answers.change("RelationshipStore", "getFriendIDs", withType(FRIEND));
    answers.change("RelationshipStore", "getBlockedIDs", withType(BLOCKED));
    answers.change("RelationshipStore", "getIgnoredIDs", (real: string[]) => madeOver(real, () => real.filter(canBeIgnored)));
    answers.change("RelationshipStore", "getBlockedOrIgnoredIDs", (real: Set<string>) => madeOver(real, others => new Set([
        ...[...real].filter(id => !others.has(id) || (canBeIgnored(id) && truly("RelationshipStore", "isIgnored", id))),
        ...[...others].filter(([, as]) => as === BLOCKED).map(([id]) => id)
    ])));
    answers.change("RelationshipStore", "getSinces", (real: Record<string, string>) => madeOver(real, others => {
        const out = { ...real };
        for (const id of others.keys()) {
            const since = about(id)?.since;
            if (since) out[id] = since;
            else delete out[id];
        }
        return out;
    }));

    answers.change("RelationshipStore", "getFriendCount", plus("friends"));
    answers.change("RelationshipStore", "getOutgoingCount", plus("outgoing"));
    answers.change("RelationshipStore", "getSpamCount", plus("spam"));
    answers.change("RelationshipStore", "getPendingIgnoredCount", plus("ignored"));
    answers.change("RelationshipStore", "getRelationshipCount", function () { return this.getMutableRelationships().size; });

    // Fake Notifications moves the number on the badge, and keeps the real one under a name of its
    // own. That one is changed then, so that it moves what shows here
    answers.when("RelationshipStore", store => typeof store.vcRealPendingCount === "function"
        ? answers.changeOn(store, "vcRealPendingCount", plus("pending"))
        : answers.change("RelationshipStore", "getPendingCount", plus("pending")));

    // Somebody who shows as no friend of yours is no Mutual Friend on other people's profiles either
    answers.change("UserProfileStore", "getMutualFriends", leavingOut(() => (shown(), round), one => {
        const as = shown().get(one?.user?.id ?? one?.key ?? one?.id);
        return as !== undefined && as !== FRIEND;
    }));
    // How many there are comes before the list does, and is right once that is there
    answers.change("UserProfileStore", "getMutualFriendsCount", function (n, ...asked) {
        return this.getMutualFriends(...asked)?.length ?? n;
    });
}

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const { problem } = answers;

/** A plugin was switched on or off. With neither on, Discord gets its own answers again */
export function switchPart(part: Part, next: boolean) {
    if (next === on.has(part)) return;

    const first = !on.size;
    if (next) on.add(part);
    else on.delete(part);
    lookAgain();

    if (first) changeAnswers();
    if (!on.size) answers.giveBack();
}

// ---------------------------------------------------------------- names

/** What somebody is called, to be kept with them on a list */
export function nameOf(id: string): string {
    const user: any = UserStore.getUser(id);
    return user?.globalName || user?.username || id;
}

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";

import { eachStore, storeNamed, whenStore } from "./stores";

/**
 * Changing what Discord is told, without changing anything it holds.
 *
 * Everything Discord draws, it asks one of its stores for: which DMs there are, who is a friend,
 * how many messages are waiting. Here the answer is changed on its way out and nothing else.
 * What the store holds stays as Discord left it, so there is nothing to put back: once an answer
 * is no longer changed, Discord shows exactly what it always had. Nothing can be lost on the way,
 * and nothing is ever said to Discord, not even to its own app.
 */

/** What Reqord Settings says when something this needs is not there, or does not work */
export const CHANGED = "Discord changed something this needs. Parts of it may not work until it is updated.";

/** Given the real answer, and after it whatever was asked, what to answer instead */
export type Change = (this: any, answer: any, ...asked: any[]) => any;

interface One {
    run: Change;
    logger: Logger;
    failed: boolean;
}

interface Held {
    changes: One[];
    real(this: any, ...asked: any[]): any;
    ours(this: any, ...asked: any[]): any;
    /** Take ours off again, once nothing changes this answer any more */
    release(): void;
}

interface On {
    /** What is changed on it right now, by the name of what is asked */
    all: Map<string, Held>;
    /**
     * Above 0 while it works out a real answer. A store asks itself for other answers on the way,
     * and keeps some of what it works out, so nothing on it is changed until it is done.
     */
    honest: number;
}

const held = new WeakMap<object, On>();

const has = (on: object, key: string) => Object.prototype.hasOwnProperty.call(on, key);

/** Put ours in front of one answer. Null when there is no such thing to ask */
function hold(on: any, method: string): Held | null {
    const here = held.get(on) ?? held.set(on, { all: new Map(), honest: 0 }).get(on)!;

    // Still there from before - unless whoever put theirs over ours took both off
    const before = here.all.get(method);
    if (before && has(on, method)) return before;

    if (typeof on[method] !== "function") return null;

    // Something another plugin put here stays, underneath ours
    const theirs = Object.getOwnPropertyDescriptor(on, method);

    const entry: Held = {
        changes: [],
        real(...asked) {
            return (theirs ? theirs.value : Object.getPrototypeOf(on)[method]).apply(this, asked);
        },
        ours(...asked) {
            if (here.honest) return entry.real.apply(this, asked);

            let answer: any;
            here.honest++;
            try {
                answer = entry.real.apply(this, asked);
            } finally {
                here.honest--;
            }

            for (const one of entry.changes) {
                try {
                    answer = one.run.call(this, answer, ...asked);
                } catch (e) {
                    // Discord gets the real answer rather than an error, and it is said once: this
                    // can be asked thousands of times a second
                    if (!one.failed) one.logger.error(`Could not change ${method}`, e);
                    one.failed = true;
                }
            }

            return answer;
        },
        release() {
            // Somebody else put theirs over ours since: it stays, passing everything on
            if (entry.changes.length || on[method] !== entry.ours) return;

            if (theirs) Object.defineProperty(on, method, theirs);
            else delete on[method];
            here.all.delete(method);
        }
    };

    on[method] = entry.ours;
    here.all.set(method, entry);
    return entry;
}

/** What a store answers with nothing on it changed */
export function truly(store: string, method: string, ...asked: any[]): any {
    const on = storeNamed(store, method);
    const here = on && held.get(on);
    if (!here) return on?.[method](...asked);

    here.honest++;
    try {
        return on[method](...asked);
    } finally {
        here.honest--;
    }
}

/** Do something while these stores answer whoever asks with nothing on them changed */
export function whileTrue<T>(stores: readonly string[], run: () => T): T {
    const all = stores.flatMap(store => held.get(storeNamed(store)) ?? []);

    for (const here of all) here.honest++;
    try {
        return run();
    } finally {
        for (const here of all) here.honest--;
    }
}

/** What a store works out itself, from everything else on it as that is changed */
export function reworked(store: string, method: string, ...asked: any[]): any {
    const on = storeNamed(store, method);
    return (held.get(on)?.all.get(method)?.real ?? on[method]).apply(on, asked);
}

/**
 * Make something else of an answer, and hand out that same one for as long as nothing changed.
 *
 * Discord compares what it gets with what it had, and a new one every time it asks would have it
 * draw forever. `version` is a number that goes up whenever `make` may come to something else.
 */
export function remade(version: () => number, make: (answer: any, ...asked: any[]) => any): Change {
    const made = new WeakMap<object, { at: number; stamp: number; as: any; }>();

    return (answer, ...asked) => {
        if (answer === null || typeof answer !== "object") return answer;

        const at = version();
        // Some are changed in place. Those count their changes, or have another length then
        const stamp = answer.version ?? answer.size ?? answer.length;

        const before = made.get(answer);
        if (before?.at === at && before.stamp === stamp) return before.as;

        const as = make(answer, ...asked);
        made.set(answer, { at, stamp, as });
        return as;
    };
}

/** Make something else of one thing, and hand out that same one for as long as `key` is the same */
export function once<K>(make: (one: any, key: K) => any) {
    const made = new WeakMap<object, { key: K; as: any; }>();

    return (one: any, key: K) => {
        const before = made.get(one);
        if (before && before.key === key) return before.as;

        const as = make(one, key);
        made.set(one, { key, as });
        return as;
    };
}

/** Leave things out of a list or a set. `version` goes up whenever `gone` may say something else */
export const leavingOut = (version: () => number, gone: (one: any) => boolean): Change => remade(version, list => {
    const isSet = list instanceof Set;
    if (!isSet && !Array.isArray(list)) return list;

    const kept = [...list].filter(one => !gone(one));
    return kept.length === (isSet ? list.size : list.length) ? list : isSet ? new Set(kept) : kept;
});

/** What one plugin changes, so all of it can be given back together */
export function answersFor(plugin: string) {
    const logger = new Logger(plugin);

    let taken: (() => void)[] = [];
    let made: One[] = [];
    /** Whether something to change was not there on what there was to hold */
    let missing = false;
    /** The answers of Discord's stores that are to be changed, by store and method */
    let wanted: [store: string, method: string][] = [];

    /** Change an answer of anything there is to hold: a store, or another plugin */
    function changeOn(on: any, method: string, run: Change) {
        const entry = hold(on, method);
        if (!entry) return void (missing = true);

        const one: One = { run, logger, failed: false };
        entry.changes.push(one);
        made.push(one);

        taken.push(() => {
            entry.changes = entry.changes.filter(other => other !== one);
            entry.release();
        });
    }

    /** Do something with one of Discord's stores: now, or as soon as Discord makes it */
    const when = (store: string, run: (on: any) => void, method?: string) => void taken.push(whenStore(store, run, method));

    /** Change an answer of one of Discord's stores, or of each when there are more of that name */
    function change(store: string, method: string, run: Change) {
        wanted.push([store, method]);
        taken.push(eachStore(store, on => changeOn(on, method, run), method));
    }

    /** Everything back to the real answers. A store that turns up after this is left alone */
    function giveBack() {
        for (const undo of taken) undo();
        taken = [];
        made = [];
        missing = false;
        wanted = [];
    }

    /** Whether Discord has a store of that name, but none that can be asked this */
    const isLost = ([store, method]: [string, string]) => !!storeNamed(store) && !storeNamed(store, method);

    return {
        when,
        change,
        changeOn,
        giveBack,
        /** What is wrong, for Reqord Settings. Empty when nothing is */
        problem: () => missing || made.some(one => one.failed) || wanted.some(isLost) ? CHANGED : ""
    };
}

export type Answers = ReturnType<typeof answersFor>;

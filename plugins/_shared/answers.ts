/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { filters, onceReady, waitFor } from "@webpack";
import { Flux, FluxDispatcher } from "@webpack/common";

/**
 * Changing what Discord is told, without changing anything it holds.
 *
 * Everything Discord draws, it asks one of its stores for: which DMs there are, who is a friend,
 * how many messages are waiting. Here the answer is changed on its way out and nothing else.
 * What the store holds stays as Discord left it, so there is nothing to put back: once an answer
 * is no longer changed, Discord shows exactly what it always had. Nothing can be lost on the way,
 * and nothing is ever said to Discord, not even to its own app.
 */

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

const found = new Map<string, any>();

/** Whether Discord has started. Before that its stores can only be waited for, not looked for */
let started = false;
void Promise.resolve(onceReady).then(() => void (started = true));

/**
 * One of Discord's stores, by its name. The real one: put on a lazy stand-in, a change would stay
 * on the stand-in, and Discord asks the real one.
 */
export function storeNamed(name: string): any {
    if (!found.has(name)) {
        if (!started) return null;

        const store = (Flux as any).Store?.getAll?.().find((one: any) => one.getName() === name);
        if (!store) return null;
        found.set(name, store);
    }

    return found.get(name);
}

const waiting = new Map<string, ((store: any) => void)[]>();

/** Run something with one of Discord's stores: now, or once it is made. Some are not until first needed */
export function whenStore(name: string, run: (store: any) => void) {
    const store = storeNamed(name);
    if (store) return run(store);

    // Waited for once, however many want it: what is waited for is looked for in all of Discord's code
    const others = waiting.get(name);
    if (others) return void others.push(run);
    waiting.set(name, [run]);

    waitFor(filters.byStoreName(name), made => {
        found.set(name, made);
        const all = waiting.get(name) ?? [];
        waiting.delete(name);
        for (const one of all) one(made);
    });
}

/** What a store answers with nothing on it changed */
export function truly(store: string, method: string, ...asked: any[]): any {
    const on = storeNamed(store);
    const here = on && held.get(on);
    if (!here) return on?.[method]?.(...asked);

    here.honest++;
    try {
        return on[method]?.(...asked);
    } finally {
        here.honest--;
    }
}

/** What a store works out itself, from everything else on it as that is changed */
export function reworked(store: string, method: string, ...asked: any[]): any {
    const on = storeNamed(store);
    return (held.get(on)?.all.get(method)?.real ?? on[method]).apply(on, asked);
}

/** Do several things and let Discord draw once at the end, rather than after each */
export function batched(run: () => void) {
    const emitter = (Flux as any).Emitter;

    // While Discord is telling its stores about something, it already waits until the end of that
    if (typeof emitter?.batched !== "function" || (FluxDispatcher as any).isDispatching?.()) run();
    else emitter.batched(run);
}

/** Have Discord ask these stores again, because their answers are not what they were */
export function redraw(...stores: string[]) {
    batched(() => {
        for (const name of stores) storeNamed(name)?.emitChange?.();
    });
}

/**
 * Leave things out of a list, a set, or anything else that can be gone through.
 *
 * As long as nothing changed, the same one is handed back. Discord compares what it gets with what
 * it had, and a new list every time it asks would have it draw forever. `version` is a number that
 * goes up whenever `gone` may say something else.
 */
export function leavingOut(version: () => number, gone: (one: any) => boolean): Change {
    const made = new WeakMap<object, { at: number; size: number; kept: any; }>();

    return list => {
        const isSet = list instanceof Set;
        if (!isSet && !Array.isArray(list)) return list;

        const at = version();
        const size = isSet ? list.size : list.length;
        const before = made.get(list);
        if (before?.at === at && before.size === size) return before.kept;

        const kept = [...list].filter(one => !gone(one));
        const out = kept.length === size ? list : isSet ? new Set(kept) : kept;

        made.set(list, { at, size, kept: out });
        return out;
    };
}

/** What one plugin changes, so all of it can be given back together */
export function answersFor(plugin: string) {
    const logger = new Logger(plugin);

    let taken: (() => void)[] = [];
    let missing: string[] = [];

    /** Goes up when everything is given back, so a store that turns up after that is left alone */
    let round = 0;

    /** Change an answer of anything there is to hold: a store, or another plugin */
    function changeOn(on: any, method: string, run: Change) {
        const entry = hold(on, method);
        if (!entry) return void missing.push(method);

        const one: One = { run, logger, failed: false };
        entry.changes.push(one);

        taken.push(() => {
            entry.changes = entry.changes.filter(other => other !== one);
            entry.release();
        });
    }

    /** Do something with one of Discord's stores: now, or as soon as Discord makes it */
    function when(store: string, run: (on: any) => void) {
        const mine = round;
        whenStore(store, on => void (mine === round && run(on)));
    }

    /** Change an answer of one of Discord's stores */
    const change = (store: string, method: string, run: Change) => when(store, on => changeOn(on, method, run));

    /** Everything back to the real answers */
    function giveBack() {
        round++;
        for (const undo of taken) undo();
        taken = [];
        missing = [];
    }

    return {
        when,
        change,
        changeOn,
        giveBack,
        /** What is wrong, for Reqord Settings. Empty when nothing is */
        problem: () => missing.length ? "Discord changed something this needs. Parts of it may not work until it is updated." : ""
    };
}

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { moduleListeners, onceReady, waitFor } from "@webpack";
import { FluxDispatcher } from "@webpack/common";

/**
 * Discord's stores, by their name. Everything it draws, it asks one of these for.
 *
 * Each goes on a list of Discord's own as it is made: most while Discord is loading, some once what
 * they are for is first opened. That list is what is gone by here. Vencord looks for them in what
 * each piece of Discord's code hands out, and one in seven is never handed out, so it is not found
 * that way until Discord has started.
 */

let flux: any = null;
waitFor(["connectStores", "Store"], (found: any) => void (flux = found));

/** All of each name, as Discord uses a few names for more than one */
const known = new Map<string, any[]>();

interface Wanted {
    name: string;
    method?: string;
    run(store: any): void;
    /** Every store of that name, rather than the first */
    all?: boolean;
}
const waiting = new Set<Wanted>();
let looked = 0;

const canAnswer = (store: any, method?: string) => !method || typeof store[method] === "function";

/** Take in what was made since the last look, and hand it to whoever waits for it */
function look() {
    for (const all: any[] = flux?.Store.getAll() ?? []; looked < all.length;) {
        const store = all[looked++];
        const name = store.getName();
        known.set(name, [...known.get(name) ?? [], store]);

        for (const one of [...waiting]) {
            if (one.name !== name || !canAnswer(store, one.method)) continue;
            if (!one.all) waiting.delete(one);
            one.run(store);
        }
    }

    if (!waiting.size) moduleListeners.delete(look);
}

/**
 * One of Discord's stores: the first of that name, or the first that can be asked `method`.
 * Null until it is made, and when Discord has none like it.
 */
export function storeNamed(name: string, method?: string): any {
    const find = () => known.get(name)?.find(store => canAnswer(store, method));
    const store = find();
    if (store) return store;

    look();
    return find() ?? null;
}

function wait(one: Wanted): () => void {
    look();
    const there = (known.get(one.name) ?? []).filter(store => canAnswer(store, one.method));

    if (one.all || !there.length) {
        waiting.add(one);
        // Called each time another piece of Discord's code has run
        moduleListeners.add(look);
    }
    for (const store of one.all ? there : there.slice(0, 1)) one.run(store);

    return () => void waiting.delete(one);
}

/** Do something with one of Discord's stores: now, or as soon as it is made. Hand back what this gives to stop waiting */
export const whenStore = (name: string, run: (store: any) => void, method?: string) => wait({ name, method, run });

/** Do something with every store of that name, now and later. Discord uses a few names for more than one */
export const eachStore = (name: string, run: (store: any) => void, method?: string) => wait({ name, method, run, all: true });

/** Whether Discord has started. It asks its stores for everything as it does */
let started = false;
void Promise.resolve(onceReady).then(() => void (started = true));

export const hasStarted = () => started;

/** Do something once Discord has started, and Vencord every one of its plugins */
export const onceStarted = (run: () => void) => void Promise.resolve(onceReady).then(() => setTimeout(run, 0));

/** Do several things and let Discord draw once at the end, rather than after each */
export function batched(run: () => void) {
    const emitter = flux?.Emitter;

    // While Discord is telling its stores about something, it already waits until the end of that
    if (typeof emitter?.batched !== "function" || (FluxDispatcher as any).isDispatching?.()) run();
    else emitter.batched(run);
}

/** Have Discord ask these stores again, because their answers are not what they were */
export function redraw(...stores: string[]) {
    // Nothing is drawn yet, and it asks for all of it once it is
    if (!started) return;

    look();
    batched(() => {
        for (const name of stores) for (const store of known.get(name) ?? []) store.emitChange?.();
    });
}

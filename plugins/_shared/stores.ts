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

const known = new Map<string, any>();
const waiting = new Map<string, ((store: any) => void)[]>();
let looked = 0;

/** Take in what was made since the last look, and hand it to whoever waits for it */
function look() {
    for (const all: any[] = flux?.Store.getAll() ?? []; looked < all.length;) {
        const store = all[looked++];
        const name = store.getName();
        if (known.has(name)) continue;

        known.set(name, store);
        const others = waiting.get(name) ?? [];
        waiting.delete(name);
        for (const run of others) run(store);
    }

    if (!waiting.size) moduleListeners.delete(look);
}

/** One of Discord's stores. Null until it is made, and when Discord has none of that name */
export function storeNamed(name: string): any {
    if (!known.has(name)) look();
    return known.get(name) ?? null;
}

/** Do something with one of Discord's stores: now, or as soon as it is made */
export function whenStore(name: string, run: (store: any) => void) {
    const store = storeNamed(name);
    if (store) return run(store);

    waiting.set(name, [...waiting.get(name) ?? [], run]);
    // Called each time another piece of Discord's code has run
    moduleListeners.add(look);
}

/** Whether Discord has started. It asks its stores for everything as it does */
let started = false;
void Promise.resolve(onceReady).then(() => void (started = true));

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

    batched(() => {
        for (const name of stores) storeNamed(name)?.emitChange?.();
    });
}

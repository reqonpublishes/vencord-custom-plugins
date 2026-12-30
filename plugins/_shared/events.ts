/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { waitFor } from "@webpack";

/**
 * Hearing what Discord says, from the first thing it says.
 *
 * Discord draws its lists once before Vencord calls it ready. Whatever has to be right by then
 * begins while Discord's code is still loading, when there is nothing to listen to yet.
 */

type Hear = (action: any) => void;

let dispatcher: any = null;

/** What is to be heard once there is something to listen to */
const early = new Set<readonly [string, Hear]>();

waitFor(["dispatch", "subscribe"], (found: any) => {
    dispatcher = found;
    for (const one of early) found.subscribe(...one);
    early.clear();
});

/** Told whenever this happens, after Discord's own stores were. Hand back what this gives to stop */
export function listen(event: string, hear: Hear): () => void {
    const one = [event, hear] as const;
    if (dispatcher) dispatcher.subscribe(...one);
    else early.add(one);

    return () => {
        early.delete(one);
        dispatcher?.unsubscribe(...one);
    };
}

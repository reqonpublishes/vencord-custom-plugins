/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { waitFor } from "@webpack";

/**
 * Hearing what Discord says, from the first thing it says.
 *
 * Discord draws its lists once before Vencord calls it ready. Whatever has to be right by then
 * begins while Discord's code is still loading, when there is nothing to listen to yet.
 */

type Hear = (action: any) => void;
type Look = (action: any) => boolean | void;

let dispatcher: any = null;

/** What is to be heard once there is something to listen to */
const early = new Set<readonly [string, Hear]>();

/** Who looks at everything before anything hears it */
const looking = new Set<Look>();

waitFor(["dispatch", "subscribe"], (found: any) => {
    dispatcher = found;
    for (const one of early) found.subscribe(...one);
    early.clear();
    if (looking.size) lookFirst();
});

let looksFirst = false;

/** Discord goes on asking for good, so it is only ever given this one, for all of them */
function lookFirst() {
    if (looksFirst || !dispatcher) return;
    looksFirst = true;

    dispatcher.addInterceptor((action: any) => {
        for (const look of looking) {
            try {
                if (look(action)) return true;
            } catch (e) {
                new Logger("Events").error(`Could not look at ${action?.type}`, e);
            }
        }
        return false;
    });
}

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

/**
 * Look at everything Discord is about to say, before any of its own code hears it. Give true and it
 * is never said. Hand back what this gives to stop.
 */
export function lookAt(look: Look): () => void {
    looking.add(look);
    lookFirst();
    return () => void looking.delete(look);
}

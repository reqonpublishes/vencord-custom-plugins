/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { waitFor } from "@webpack";

/**
 * Whether Discord has sent everything it sends on connecting.
 *
 * It comes in two parts, up to a second apart, and lists such as your DMs are not whole until the
 * second. Watched from the moment Discord's code loads, so a plugin switched on later still knows.
 */
let whole = false;

const listeners = new Set<() => void>();

const tell = () => {
    for (const run of [...listeners]) run();
};

waitFor(["dispatch", "subscribe"], (dispatcher: any) => {
    dispatcher.subscribe("CONNECTION_OPEN_SUPPLEMENTAL", () => {
        whole = true;
        tell();
    });

    // Signed out, or on the way to another account: its lists are not these
    dispatcher.subscribe("LOGOUT", () => {
        whole = false;
        tell();
    });
});

export const isLoaded = () => whole;

/** Told each time Discord has sent everything, and when you sign out. Hand back what this gives to stop */
export function onLoaded(run: () => void) {
    listeners.add(run);
    return () => void listeners.delete(run);
}

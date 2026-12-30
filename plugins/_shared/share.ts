/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { isLoaded, onLoaded } from "./loaded";

/**
 * What Screen Share Protection asks of the other plugins while your screen is shown to somebody.
 *
 * Reqord Settings says so here, and the others read it. While that is off nothing is ever asked,
 * and they carry on as usual.
 */
const asked = {
    /** Keep menu entries and buttons out of sight */
    hideButtons: false,
    /** Keep what turns up during the share out of sight until it ends */
    hideNew: false
};

const listeners = new Set<() => void>();

export const hidesButtons = () => asked.hideButtons;
export const hidesNew = () => asked.hideNew;

/** Told whenever either of them changes. Hand back what this gives to stop */
export function onShare(run: () => void) {
    listeners.add(run);
    return () => void listeners.delete(run);
}

/** For Reqord Settings: a share began, ended, or is to be treated differently */
export function askOfShare(next: Partial<typeof asked>) {
    const was = { ...asked };
    Object.assign(asked, next);
    if (was.hideButtons === asked.hideButtons && was.hideNew === asked.hideNew) return;

    for (const run of [...listeners]) run();
}

/**
 * What turned up on a list since the share began.
 *
 * What was there is noted as the share starts, and anything else is new. That is only ever in
 * memory: a share never writes on what you hid yourself, so nothing it hid can be left behind once
 * it is over.
 *
 * `list` gives the ids on the list now, and `changed` is told whenever what counts as new does.
 */
export function newWhileSharing(list: () => Iterable<string>, changed: () => void) {
    let before: Set<string> | null = null;
    let stops: (() => void)[] = [];

    function look() {
        // Not until Discord has sent the whole list, or everything on it would look new
        const next = hidesNew() && isLoaded();
        if (next === !!before) return;

        before = next ? new Set(list()) : null;
        changed();
    }

    return {
        start() {
            stops = [onShare(look), onLoaded(look)];
            look();
        },
        stop() {
            for (const stop of stops) stop();
            stops = [];
            before = null;
        },
        /** Whether this one turned up during the share. Only for ids that belong on the list */
        isNew: (id: string) => !!before && !before.has(id),
        /** You opened these, wrote in them or asked for them back: not new any more */
        know(...ids: string[]) {
            const fresh = before ? ids.filter(id => !before!.has(id)) : [];
            if (!fresh.length) return;

            for (const id of fresh) before!.add(id);
            changed();
        },
        /** Gone from the list. Should it come back during the share, it is new */
        forget: (id: string) => void before?.delete(id)
    };
}

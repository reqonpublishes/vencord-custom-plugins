/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";
import { MessageRequestStore, RelationshipStore } from "@webpack/common";

import { MOST_REQUESTS } from "../_shared/friends/people";
import { storeNamed } from "../_shared/stores";
import { settings } from "./settings";

/** Somebody who asked to be your friend, by Discord's own number */
const INCOMING = 3;

export type Which = "friends" | "requests";

/** Off means every badge reads true, whatever has been set */
let active = false;

/**
 * How far a badge is moved, or nothing when it has been left alone.
 *
 * Kept as a difference rather than as the number to show, because a badge that counts is
 * still a badge: set it to a hundred while thirty are really waiting and the next request
 * should make it a hundred and one, not leave it stuck. A difference does that by itself.
 */
export function shiftFor(which: Which): number | null {
    const value = settings.store[which];
    return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The highest number a badge can have on Discord */
export const mostOf = (which: Which) => which === "friends" ? MOST_REQUESTS : 9_999_999;

/** What a badge says when there are really this many. At the limit, more requests take the place of made-up ones */
export function shownFor(which: Which, real: number): number {
    const moved = Math.max(0, real + (shiftFor(which) ?? 0));
    return Math.min(moved, Math.max(real, mostOf(which)));
}

/** What a badge would say with this plugin out of the way */
export function realCount(which: Which): number {
    try {
        const store: any = which === "friends" ? RelationshipStore : MessageRequestStore;
        const real = which === "friends" ? store.vcRealPendingCount?.() : store.vcRealRequestsCount?.();
        return Number(real) || 0;
    } catch {
        return 0;
    }
}

/**
 * Tell the badges to look again.
 *
 * Changing what a count answers does not make anything ask for it, so a badge would sit on
 * the number it last read until something else happened to redraw it.
 */
export function nudge() {
    for (const store of [RelationshipStore, MessageRequestStore] as any[]) {
        try {
            store?.emitChange?.();
        } catch { /* not on this build */ }
    }
}

/** Say what a badge should read; how far it moved is worked out from what is really there */
export function setShown(which: Which, wanted: number | null) {
    settings.store[which] = wanted === null ? null : wanted - realCount(which);
    nudge();
}

migratePluginSettings("FakeNotifications", "CustomPluginFakeNotifications");

export default definePlugin({
    name: "FakeNotifications",
    description: "Set the numbers on your request badges",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** How many badges are set, for Reqord Settings */
    hubStatus: () => (["friends", "requests"] as const).filter(which => shiftFor(which) !== null).length,

    // Patched inside the functions themselves rather than wrapped from outside. Something
    // that keeps hold of the function and calls it later walks straight past a wrapper - that
    // is how a badge came to show the real number beside a tab showing the invented one - and
    // nothing can walk past code that is part of the function.
    //
    // The original body is kept as a method of its own, so the real count is still there to
    // be asked for and the invented one is that plus however far it was moved.
    patches: [
        {
            find: "getPendingCount(){",
            replacement: {
                match: /getPendingCount\(\)\{/,
                replace: "getPendingCount(){return $self.shown(\"friends\",this.vcRealPendingCount());}vcRealPendingCount(){"
            }
        },
        {
            find: "getMessageRequestsCount(){",
            replacement: {
                match: /getMessageRequestsCount\(\)\{/,
                replace: "getMessageRequestsCount(){return $self.shown(\"requests\",this.vcRealRequestsCount());}vcRealRequestsCount(){"
            }
        },
        // The same count decides whether Message Requests is there at all, and a badge set to
        // 0 would leave no way to the real ones. NoPendingCount changes this too, for the same
        // reason, so there is nothing wrong when it got here first.
        {
            find: ".getSpamChannelsCount();return",
            noWarn: true,
            replacement: {
                match: /(?<=getSpamChannelsCount\(\);return )(\i)\.getMessageRequestsCount\(\)/,
                replace: "$self.waiting($1)"
            }
        },
        // Received, over the requests on the Pending tab. Vencord's ImplicitRelationships turns the
        // case for Pending into one for Blocked, and Pending says All Friends then. It is written here
        // in a way that one leaves alone, and it works whichever of the two gets here first.
        {
            find: "#{intl::FRIENDS_ALL_HEADER}",
            replacement: {
                match: /case (\i\.\i)\.(?:PENDING|BLOCKED):(if\(0===\i\)return.{0,90}?count:)(\i)\.toString\(\)/,
                replace: "case $1.BLOCKED:case $1[\"PENDING\"]:$2$self.received($3).toString()"
            }
        }
    ],

    /** How many requests there are to open Message Requests for: never fewer than there really are */
    waiting(store: any) {
        return Math.max(Number(store.getMessageRequestsCount()) || 0, Number(store.vcRealRequestsCount?.()) || 0);
    },

    /** How many requests it says over the list: what the badge says, unless a search left some out */
    received(listed: number) {
        if (!active || shiftFor("friends") === null) return listed;

        const all = storeNamed("FriendsStore")?.getState().rows.filter("PENDING").filter((row: any) => row.type === INCOMING);
        return all?.length === listed ? RelationshipStore.getPendingCount() : listed;
    },

    shown(which: Which, real: number) {
        // The patch is part of Discord's code for as long as the window lives, so stopping
        // the plugin cannot take it out. It answers with the truth instead.
        if (!active) return real;

        return shiftFor(which) === null ? real : shownFor(which, Number(real) || 0);
    },

    /** Whether Discord loaded with the patches in, which is the only time they can go in */
    patchesLive() {
        return typeof (RelationshipStore as any)?.vcRealPendingCount === "function";
    },

    start() {
        active = true;
        nudge();
    },

    stop() {
        active = false;
        nudge();
    }
});

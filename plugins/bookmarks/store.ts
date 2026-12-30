/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { IconUtils, UserStore } from "@webpack/common";

import { saved } from "../_shared/saved";

const KEY = "Bookmarks_People";

const logger = new Logger("Bookmarks");

export interface Bookmark {
    id: string;
    /** as Discord last had them, for when it no longer has them loaded */
    username: string;
    name: string;
    avatar: string | null;
    addedAt: number;
}

let held: Bookmark[] = [];

const listeners = new Set<() => void>();

/** Told whenever the list changes, so the page showing it can draw again */
export function onChange(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

function tell() {
    for (const listener of listeners) listener();
}

const disk = saved<Bookmark[]>({
    key: KEY,
    logger,
    take(stored) {
        if (!Array.isArray(stored)) return;

        // anybody bookmarked while this was being read goes after the rest, not instead of them
        const ids = new Set(held.map(one => one.id));
        held = [...stored.filter(one => one?.id && !ids.has(one.id)), ...held];
        tell();
    },
    current: () => held,
    clear: () => void (held = [])
});

export const { load, problem } = disk;

// The list in the window is there with the plugin off as well
setTimeout(() => void load(), 0);

function changed() {
    disk.save();
    tell();
}

export const all = () => held;
export const count = () => held.length;
export const isBookmarked = (id?: string | null) => !!id && held.some(one => one.id === id);

/**
 * Remember somebody, along with enough to show them by.
 *
 * Closing a conversation is the point of bookmarking it, and once it is closed Discord may
 * stop keeping that person in memory. Their name and picture are written down here so the
 * list still reads as people rather than as numbers.
 *
 * Hands back how to undo it.
 */
export function add(user: any) {
    if (!isBookmarked(user.id)) {
        held = [...held, { id: user.id, ...detailsOf(realUser(user.id) ?? user), addedAt: Date.now() }];
        changed();
    }
    return () => void remove(user.id);
}

/** Somebody as they really are: what Inspect Profiles shows them as is not to be written down */
function realUser(id: string): any {
    const inspect = (window as any).Vencord?.Plugins?.plugins?.InspectProfiles;
    return inspect?.started && inspect.realUser ? inspect.realUser(id) : UserStore.getUser(id);
}

const detailsOf = (user: any) => ({
    username: user.username ?? "unknown",
    name: user.globalName ?? user.username ?? "Unknown user",
    avatar: user.avatar ?? null
});

/** Write down the newest name and picture of everybody Discord has loaded */
export function refresh() {
    let found = false;

    const next = held.map(one => {
        const user = realUser(one.id);
        if (!user?.username) return one;

        const now = detailsOf(user);
        if (now.username === one.username && now.name === one.name && now.avatar === one.avatar) return one;

        found = true;
        return { ...one, ...now };
    });
    if (!found) return;

    held = next;
    changed();
}

/** Hands back how to undo it */
export function remove(...ids: string[]) {
    const gone = held.filter(one => ids.includes(one.id));
    held = held.filter(one => !ids.includes(one.id));
    changed();

    return () => {
        held = [...held, ...gone.filter(one => !isBookmarked(one.id))];
        changed();
    };
}

/** Somebody on the list as they are now. For one Discord has not loaded that is how it last had them */
export function describe(bookmark: Bookmark) {
    const user: any = UserStore.getUser(bookmark.id);
    return {
        id: bookmark.id,
        name: (user ? user.globalName ?? user.username : bookmark.name) as string,
        username: (user ?? bookmark).username as string,
        image: IconUtils.getUserAvatarURL(user ?? bookmark, false, 64)
    };
}

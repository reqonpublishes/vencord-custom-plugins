/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { findByPropsLazy } from "@webpack";
import { IconUtils, UserStore } from "@webpack/common";

import { saved } from "../_shared/saved";

const KEY = "Bookmarks_People";

const logger = new Logger("Bookmarks");

const ChannelActions = findByPropsLazy("openPrivateChannel", "ensurePrivateChannel");

/**
 * Open the DM with somebody, making Discord reopen it if it was closed.
 *
 * Asked for the way Discord's own Message buttons ask. The shape of that call has changed
 * between builds: it used to take the person, and now takes a description with the person
 * inside. Handing the old shape to the new function is not an error - it reads as a
 * conversation with nobody in it, and Discord obligingly creates an empty group. So which
 * shape this build wants is read off the function, and if that cannot be told, nothing is
 * opened at all.
 */
export function openDM(userId?: string) {
    if (!userId) return;

    try {
        const actions: any = ChannelActions;
        const source = String(actions.openPrivateChannel);

        if (source.includes("recipientIds")) actions.openPrivateChannel({ recipientIds: [userId] });
        else if (typeof actions.getOrEnsurePrivateChannel === "function") {
            // One or the other, never both. Selecting answers nothing, so chaining the two
            // with ?? would make the old-shape call every time - the empty group above.
            actions.getOrEnsurePrivateChannel(userId)
                .then((channelId: string) => {
                    if (typeof actions.selectPrivateChannel === "function") actions.selectPrivateChannel(channelId);
                    else actions.openPrivateChannel(userId);
                })
                .catch((e: unknown) => logger.error("Could not open the DM", e));
        } else logger.warn("Could not tell how this build opens a DM, so nothing was opened");
    } catch (e) {
        logger.error("Could not open the DM", e);
    }
}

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
    keeps: () => true,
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
 */
export function add(user: any) {
    if (!user?.id || isBookmarked(user.id)) return;

    held = [...held, { id: user.id, ...detailsOf(realUser(user.id) ?? user), addedAt: Date.now() }];
    changed();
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

export function remove(id: string) {
    if (!isBookmarked(id)) return;

    held = held.filter(one => one.id !== id);
    changed();
}

/**
 * Somebody on the list as they are now, falling back to how Discord last had them - which
 * refresh() keeps up to date.
 */
export function describe(bookmark: Bookmark): { name: string; username: string; image: string; } {
    const user: any = UserStore.getUser(bookmark.id);

    if (user) {
        return {
            name: user.globalName ?? user.username,
            username: user.username,
            image: user.getAvatarURL?.(undefined, 80) ?? ""
        };
    }

    let image = "";
    try {
        image = IconUtils.getUserAvatarURL({ id: bookmark.id, avatar: bookmark.avatar } as any, false, 80) ?? "";
    } catch { /* drawn with no picture, which is still a row */ }

    return { name: bookmark.name, username: bookmark.username, image };
}

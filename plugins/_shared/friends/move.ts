/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, set } from "@api/DataStore";

/** Where each plugin keeps its lists, and which ones. The phone and Cloud Sync go by these names */
export const HIDE_KEY = "HideFriends_State";
export const FAKE_KEY = "FakeFriends_State";
export const HIDE_LISTS = ["hidden", "hiddenWas", "dismissed"] as const;
export const FAKE_LISTS = ["friended", "incoming", "pending", "blocked", "blockedWas"] as const;

/** What somebody really was when they were put on a list. The phone puts them back from it */
export interface Was {
    type: number;
    nickname?: string | null;
    since?: string | null;
}

const pick = (from: Record<string, any>, names: readonly string[]) => Object.fromEntries(names.map(name => [name, from[name] ?? {}]));

let moving: Promise<void> | null = null;

/**
 * Fakes used to be kept with Hide Friends. Before either plugin reads its lists they are moved to
 * Fake Friends' own place, once.
 */
export function moveFakes(): Promise<void> {
    return moving ??= (async () => {
        const old = await get<Record<string, any>>(HIDE_KEY);
        if (!old || !FAKE_LISTS.some(name => Object.keys(old[name] ?? {}).length)) return;

        if (await get(FAKE_KEY) === undefined) await set(FAKE_KEY, pick(old, FAKE_LISTS));
        await set(HIDE_KEY, pick(old, HIDE_LISTS));
    })().catch(e => {
        // Not gone past: the next save of Hide Friends would write over the only copy of the
        // fakes. Whoever is reading tries again, and this with it.
        moving = null;
        throw e;
    });
}

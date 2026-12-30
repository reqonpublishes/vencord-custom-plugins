/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { findByCodeLazy } from "@webpack";

import { realOutbox } from "./presence";
import { realProfile, wholeLookOf } from "./rewrite";
import { Look } from "./store";

const fetchProfile = findByCodeLazy("USER_PROFILE_FETCH_START");
const fetchOutbox = findByCodeLazy("CONTENT_INVENTORY_FETCH_OUTBOX_START");

/**
 * Ask for whatever of somebody's profile has not arrived yet: the full profile, for the bio,
 * badges and colours, and the games under Recent activity. The same requests opening their
 * profile makes, and only the ones not made already.
 */
export async function loadWhole(userId: string) {
    await Promise.allSettled([
        realProfile(userId) ? null : fetchProfile?.(userId),
        realOutbox(userId) ? null : fetchOutbox?.(userId)
    ]);
}

/**
 * The parts of a profile Steal can copy, so it can copy all of it or only some.
 *
 * Every part is on until switched off. Whatever is left out is simply not in the preset, so
 * wearing it keeps your own of that part.
 */
export const PARTS: { id: string; label: string; fields: (keyof Look)[]; }[] = [
    { id: "names", label: "Names", fields: ["globalName", "username"] },
    { id: "about", label: "About me & pronouns", fields: ["bio", "pronouns"] },
    { id: "date", label: "Member since", fields: ["memberSince"] },
    { id: "pictures", label: "Avatar & banner", fields: ["avatar", "banner", "themeColors"] },
    { id: "badges", label: "Badges & Nitro", fields: ["badges", "premiumType"] },
    { id: "collectibles", label: "Collectibles", fields: ["decoration", "decorationSku", "nameplate", "nameplateSku", "nameplatePalette", "profileEffect", "profileFrame", "fontId", "effectId", "nameColors"] },
    { id: "connections", label: "Connections", fields: ["connections"] },
    { id: "status", label: "Status", fields: ["status", "customStatus"] },
    { id: "activity", label: "Activity", fields: ["activities", "recentActivity"] },
    { id: "board", label: "Board", fields: ["widgets"] },
];

const store = () => Settings.plugins.InspectProfiles as any;

/** The parts switched off, kept rather than the parts on so a new part starts on */
const skipped = (): string[] => store()?.stealSkip ?? [];

export const copiedParts = () => PARTS.map(({ id }) => id).filter(id => !skipped().includes(id));
export const copyParts = (ids: string[]) => void (store().stealSkip = PARTS.map(({ id }) => id).filter(id => !ids.includes(id)));

/** Somebody's profile with what is changed about it, and only the chosen parts in it */
export function stealLook(userId: string, changes: Look): Look | null {
    const whole = wholeLookOf(userId);
    if (!whole) return null;

    const left = new Set<string>(PARTS.filter(({ id }) => skipped().includes(id)).flatMap(({ fields }) => fields));
    return Object.fromEntries(Object.entries({ ...whole, ...changes }).filter(([key]) => !left.has(key)));
}

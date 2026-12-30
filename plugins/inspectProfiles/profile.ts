/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { classNameFactory } from "@api/Styles";

import { realKeys } from "./badges";
import { realActivities, realStatus } from "./presence";
import { realProfile, realUser } from "./rewrite";
import { CustomStatus, Look, NOTHING } from "./store";

export const cl = classNameFactory("vc-cip-");

/** What every part of the window is given: whose profile it is, what is changed on it, and how to change more */
export interface Edit {
    userId: string;
    look: Look;
    set: (change: Partial<Look> | ((before: Look) => Partial<Look>)) => void;
}

const CDN = "https://cdn.discordapp.com";

export const badgeIcon = (icon: string) => `${CDN}/badge-icons/${icon}.png`;
export const plainAvatar = (id: string) => `${CDN}/embed/avatars/${Number((BigInt(id) >> 22n) % 6n)}.png`;

const pictureOf = (kind: string, id: string, hash: string | null | undefined, size: number) =>
    hash ? `${CDN}/${kind}/${id}/${hash}.${hash.startsWith("a_") ? "gif" : "png"}?size=${size}` : null;

/** What somebody really looks like */
export function realOf(id: string) {
    const user = realUser(id);
    const profile = realProfile(id);

    return {
        user,
        profile,
        name: (user?.globalName ?? user?.username ?? "Unknown") as string,
        avatar: pictureOf("avatars", id, user?.avatar, 256) ?? plainAvatar(id),
        banner: pictureOf("banners", id, profile?.banner ?? user?.banner, 600),
        badges: realKeys(profile?.badges ?? []),
        since: (user?.createdAt?.getTime?.() ?? Date.now()) as number
    };
}

/** The dot on somebody's picture as this has it: the changed one, or the real one */
export function statusOf(id: string, look: Look): NonNullable<Look["status"]> {
    const real = realStatus(id);
    return look.status ?? (real === "offline" ? "invisible" : real as any);
}

export function customStatusOf(id: string, look: Look): CustomStatus | null {
    if (look.customStatus === NOTHING) return null;
    if (look.customStatus) return look.customStatus as CustomStatus;

    const real = realActivities(id).find(activity => activity?.type === 4);
    return real ? { text: real.state, emoji: real.emoji } : null;
}

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { IconUtils, RelationshipStore, UserStore } from "@webpack/common";

export const myId = (): string | undefined => UserStore.getCurrentUser()?.id;

/** Somebody the way a list or a window shows them: by the name you gave them, if you did */
export function personOf(id: string): { name: string; tag: string; image: string | null; } {
    const user: any = UserStore.getUser(id);
    return {
        name: RelationshipStore.getNickname(id) || (user?.globalName ?? user?.username ?? "Unknown user"),
        tag: user ? "@" + user.username : id,
        image: user ? IconUtils.getUserAvatarURL(user, false, 64) : null
    };
}

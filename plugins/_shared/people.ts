/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChannelStore, IconUtils, PrivateChannelSortStore, RelationshipStore, UserStore } from "@webpack/common";

import { truly } from "./answers";
import type { FaceItem } from "./pick";

const DM = 1;

export const myId = (): string | undefined => UserStore.getCurrentUser()?.id;

/**
 * Somebody the way a list or a window shows them: by the name you gave them, if you did. While
 * Discord does not know them they go by `known`, what they were called before.
 */
export function personOf(id: string, known = "Unknown user"): { name: string; tag: string; image: string | null; } {
    const user: any = UserStore.getUser(id);
    return {
        name: RelationshipStore.getNickname(id) || (user?.globalName ?? user?.username ?? known),
        tag: user ? "@" + user.username : id,
        image: user ? IconUtils.getUserAvatarURL(user, false, 128) : null
    };
}

export const faceOf = (id: string): FaceItem => {
    const { name, image } = personOf(id);
    return { id, label: id === myId() ? "You" : name, image };
};

/** Whoever is on the other end of a DM, for each of these chats that is one */
const recipientsOf = (channelIds: string[]) => channelIds.flatMap(id => {
    const channel: any = ChannelStore.getChannel(id);
    return channel?.type === DM ? channel.recipients as string[] : [];
});

const matches = (id: string, words: string) => {
    const { name, tag } = personOf(id);
    return `${name} ${tag}`.toLowerCase().includes(words);
};

/**
 * People by name, tag or ID, those you talk to first. With nothing typed only them and your friends.
 *
 * Somebody hidden is not among them, as this can be open while your screen is shared.
 */
export function findPeople(words: string, test: (id: string) => boolean = () => true, most = 20): string[] {
    if (UserStore.getUser(words)) return test(words) ? [words] : [];

    const near = [
        ...recipientsOf((PrivateChannelSortStore as any).getPrivateChannelIds?.() ?? []),
        ...(RelationshipStore as any).getFriendIDs?.() ?? []
    ];
    const isNear = new Set(near);
    const fits = (id: string) => (!words || matches(id, words)) && id !== myId() && test(id);

    const found = [...isNear].filter(fits);
    if (words && found.length < most) {
        const hidden = new Set([
            ...recipientsOf(truly("PrivateChannelSortStore", "getPrivateChannelIds") ?? []),
            ...truly("RelationshipStore", "getFriendIDs") ?? []
        ].filter(id => !isNear.has(id)));

        for (const id of Object.keys(UserStore.getUsers())) {
            if (found.length >= most) break;
            if (!isNear.has(id) && !hidden.has(id) && fits(id)) found.push(id);
        }
    }
    return found.slice(0, most);
}

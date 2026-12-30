/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { closeAllModals } from "@utils/modal";
import { ChannelStore, FluxDispatcher, GuildStore, IconUtils, NavigationRouter, PrivateChannelSortStore } from "@webpack/common";

import { GroupIcon } from "./icons";
import { personOf } from "./people";
import type { FaceItem } from "./pick";

interface Place {
    name: string;
    /** The server a channel is in */
    server?: string;
    /** The person's for a DM, the server's for a channel */
    image?: string | null;
}

/** A chat as a list shows it */
export function placeOf(channelId: string): Place {
    const channel: any = ChannelStore.getChannel(channelId);
    if (!channel) return { name: "Unknown chat" };

    const people: string[] = channel.recipients ?? [];
    if (channel.isDM()) return personOf(people[0]);
    if (channel.isGroupDM()) return { name: channel.name || people.map(id => personOf(id).name).join(", ") || "Group DM" };

    const guild: any = GuildStore.getGuild(channel.guild_id);
    return {
        name: `#${channel.name}`,
        server: guild?.name,
        image: guild?.icon && IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 64 })
    };
}

/** Your DMs with these words in their name, as your list has them */
export const findChats = (words: string, test: (id: string) => boolean = () => true): FaceItem[] =>
    ((PrivateChannelSortStore as any).getPrivateChannelIds() as string[])
        .filter(test)
        .map(id => ({ id, ...placeOf(id) }))
        .filter(({ name }) => name.toLowerCase().includes(words))
        .map(({ id, name, image }) => ({ id, label: name, image, icon: GroupIcon }));

/** Whether you are on the Friends page, whichever of its tabs is open */
export const onFriendsPage = () => location.pathname === "/channels/@me";

/** Go to a chat, or to one message in it, from anywhere */
export function openChat(channelId: string, messageId?: string) {
    closeAllModals();
    // Settings are on a layer of their own, over the chats
    FluxDispatcher.dispatch({ type: "LAYER_POP_ALL" });
    NavigationRouter.transitionTo(["/channels", ChannelStore.getChannel(channelId)?.guild_id || "@me", channelId, messageId].filter(Boolean).join("/"));
}

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChannelStore, GuildStore, IconUtils } from "@webpack/common";

import { personOf } from "./people";

/**
 * A conversation as a list shows it: what it is called, where it is, and its picture - the
 * person for a DM, the server for a channel.
 */
export function placeOf(channelId: string): { name: string; detail?: string; image?: string | null; } {
    const channel: any = ChannelStore.getChannel(channelId);
    if (!channel) return { name: "A conversation not loaded yet" };

    try {
        const people: string[] = channel.recipients ?? [];
        if (channel.isDM?.()) {
            const { name, image } = personOf(people[0]);
            return { name, detail: "Direct message", image };
        }
        if (channel.isGroupDM?.()) return { name: channel.name || people.map(id => personOf(id).name).join(", ") || "Group DM", detail: "Group DM" };

        const guild: any = GuildStore.getGuild(channel.guild_id);
        return {
            name: "#" + channel.name,
            detail: guild?.name,
            image: guild?.icon ? IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 64 }) : null
        };
    } catch {
        return { name: channel.name ? "#" + channel.name : "A conversation" };
    }
}

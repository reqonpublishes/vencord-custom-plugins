/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { FluxDispatcher, GuildChannelStore } from "@webpack/common";

import { storeNamed } from "../_shared/stores";

/**
 * The member list next to a chat, scrolled from somewhere else.
 *
 * Discord only knows the part of it that was on screen, a hundred lines at a time. Each time you get
 * to the end of what there is, another hundred are asked for, exactly as scrolling that list does.
 * Only ever then, and never the whole server by itself.
 *
 * The list is in the order of the alphabet, so they come from anywhere in it: the first few hundred
 * of a big server would all have a name with an A.
 */
const LINES = 100;

/** How long to wait for an answer, and the least time between two of them, in ms */
const PATIENCE = 4000;
const PAUSE = 1000;

/** The least time between two names asked about, in ms */
const SEARCH_PAUSE = 1000;

const wait = (ms: number) => new Promise(done => setTimeout(done, ms));

export function memberList(guildId: string) {
    const channelId: string | undefined = GuildChannelStore.getDefaultChannel(guildId)?.id;
    const store = storeNamed("ChannelMemberStore");

    const look = () => store.getProps(guildId, channelId) as { groups: { index: number; count: number; }[]; rows: unknown[]; };
    const ask = (...starts: number[]) => FluxDispatcher.dispatch({
        type: "GUILD_SUBSCRIPTIONS_CHANNEL", guildId, channelId, ranges: starts.map(start => [start, start + LINES - 1])
    } as any);

    /** The first lines of the parts asked for already */
    const asked = new Set<number>();

    /** The first lines of all others. Until the first part is in, nobody knows how many there are */
    const left = () => {
        const end = look().groups.at(-1);
        const lines = end ? end.index + end.count + 1 : 1;
        return Array.from({ length: Math.ceil(lines / LINES) }, (_, i) => i * LINES).filter(start => !asked.has(start));
    };

    const searched = new Set<string>();

    return {
        /** Whether Discord was not asked about this name here yet */
        isNew: (name: string) => name.length > 1 && !searched.has(name),

        /** Ask who has a name starting with this, and whether they are online, as writing @name in a chat there does */
        async find(name: string) {
            searched.add(name);
            FluxDispatcher.dispatch({ type: "GUILD_MEMBERS_REQUEST", guildIds: [guildId], query: name, limit: LINES, presences: true } as any);
            await wait(SEARCH_PAUSE);
        },

        hasMore: () => !!channelId && !!store && (!asked.size || !!left().length),

        /** Another hundred. Done once they are in */
        async more() {
            const parts = left();
            const start = asked.size ? parts[Math.floor(Math.random() * parts.length)] : 0;
            asked.add(start);
            // Discord always keeps the first ones as well
            ask(...new Set([0, start]));

            await wait(PAUSE + Math.random() * 500);
            for (const end = Date.now() + PATIENCE; Date.now() < end && !look().rows[start]; ) await wait(100);
        },

        /** Back to only the first ones, as in a chat just opened */
        close() {
            if (asked.size > 1) ask(0);
        }
    };
}

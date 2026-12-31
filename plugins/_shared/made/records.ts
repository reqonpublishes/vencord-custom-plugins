/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { MessageCache, UserStore } from "@webpack/common";

import { whileTrue } from "../answers";
import { changed, SHOWS_MESSAGES } from "../shown";

/** Whoever something is from that Discord has not heard of yet */
const strangers = new Set<string>();

/** Discord heard of more people. They show by their name from now on */
function look() {
    const known = [...strangers].filter(id => UserStore.getUser(id));
    if (!known.length) return;

    for (const id of known) strangers.delete(id);
    if (!strangers.size) UserStore.removeChangeListener(look);
    changed();
}

/** Somebody, the way a message from Discord's server names them */
export function rawUser(id: string) {
    const user: any = UserStore.getUser(id);
    if (user) {
        return {
            id: user.id,
            username: user.username,
            global_name: user.globalName ?? null,
            discriminator: user.discriminator ?? "0",
            avatar: user.avatar ?? null,
            bot: !!user.bot,
            public_flags: user.publicFlags ?? 0
        };
    }

    if (!strangers.size) UserStore.addChangeListener(look);
    strangers.add(id);
    return { id, username: "unknown", global_name: null, discriminator: "0", avatar: null, bot: false, public_flags: 0 };
}

/** A message the way Discord's server sends one, with nothing in it but what is given */
export const rawMessage = (one: { id: string; channel_id: string; timestamp: string; author: any; [other: string]: any; }) => ({
    type: 0,
    content: "",
    edited_timestamp: null,
    mentions: [],
    mention_roles: [],
    mention_everyone: false,
    attachments: [],
    embeds: [],
    components: [],
    reactions: [],
    pinned: false,
    tts: false,
    flags: 0,
    ...one
});

/**
 * What Discord makes of a message from its server. A chat of its own is handed the message and it is
 * taken back out, so it is made by the same code as every other one, and none of Discord's chats
 * ever hears of it.
 *
 * MessageLogger asks for the message of that id on the way. The answer would be this one, which is
 * only just being made: it would be made again and again until Discord hangs.
 */
export const recordOf = (raw: any): any => whileTrue(SHOWS_MESSAGES, () => new (MessageCache as any)(raw.channel_id).receiveMessage(raw, false).get(raw.id));

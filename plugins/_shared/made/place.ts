/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { chatOf } from "../messages";
import { asShown, madeIn, movedBy } from "../shown";
import { compareIds, idAt } from "../snowflake";
import { isMade } from ".";

/** The messages of a chat that are loaded, oldest first, with the time each shows */
function timesIn(channelId: string) {
    const chat = chatOf(channelId);
    if (!chat?.ready) return [];

    return [...chat._before?._messages ?? [], ...chat._array, ...chat._after?._messages ?? [], ...madeIn(channelId)]
        // One still being sent has no id of its own yet
        .filter(({ id }) => /^\d+$/.test(id))
        .sort((a, b) => compareIds(a.id, b.id))
        .map(message => ({ id: message.id, at: +new Date(asShown(message).timestamp) }));
}

/** A millisecond, in ids */
const MOMENT = 1n << 22n;

/** An id halfway between two, so there is room on both sides for more. Or right next to the one there is */
function between(before?: string, after?: string): bigint {
    if (!before) return BigInt(after!) - MOMENT;
    if (!after) return BigInt(before) + MOMENT;

    const middle = (BigInt(before) + BigInt(after)) / 2n;
    return middle > BigInt(before) ? middle : middle + 1n;
}

/**
 * Where in a chat something goes that is to show as sent at this moment: its id, and the time it was
 * then really sent.
 *
 * Discord sorts a chat by id, which says when a message was really sent. What a message shows can
 * say something else, when it was changed or its chat was moved to another time. One added at 4:53
 * goes after what shows 4:52 and before what shows 4:54, whenever those were really sent.
 *
 * `by` is the message it was added from. With changed times the same moment can be in several places,
 * and then it goes to the one nearest to that.
 */
export function placeAt(channelId: string, at: number, by?: string): { id: string; sentAt: number; } {
    const around = timesIn(channelId);
    const natural = idAt(at - movedBy(channelId, idAt(at)));

    // Each place is said by what comes after it
    const later = around.findIndex(one => compareIds(one.id, natural) > 0);
    const own = later === -1 ? around.length : later;
    const near = by ? around.findIndex(one => one.id === by) + 1 || own : own;

    const fits = (place: number) => (around[place - 1]?.at ?? -Infinity) <= at && (around[place]?.at ?? Infinity) > at;
    const [place = own] = [...around.keys(), around.length]
        .filter(fits)
        .sort((a, b) => Math.abs(a - near) - Math.abs(b - near));

    // Discord only keeps one of each id
    let id = place === own ? BigInt(natural) : between(around[place - 1]?.id, around[place]?.id);
    while (isMade(channelId, String(id)) || around.some(one => one.id === String(id))) id++;

    return { id: String(id), sentAt: at - movedBy(channelId, String(id)) };
}

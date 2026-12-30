/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { MessageCache, MessageStore } from "@webpack/common";

/** Ids are numbers too long for a plain number: longer is newer, then the digits decide */
const newer = (a: string, b: string) => a.length !== b.length ? a.length > b.length : a > b;

/**
 * The record Discord keeps for a raw message, made by Discord's own code: an empty copy of the
 * conversation is handed the message, and the record is taken back out. Nothing is kept.
 */
function recordOf(cache: any, raw: any) {
    const empty = cache.mutate((copy: any) => {
        copy._array = [];
        copy._map = {};
        copy.hasMoreBefore = false;
        copy.hasMoreAfter = false;
        copy.hasFetched = false;
    }, true);

    return empty.receiveMessage(raw, false).get(raw.id);
}

/** Into a list that runs oldest first, where its id puts it */
function insert(list: any[], map: Record<string, any>, record: any) {
    map[record.id] = record;

    let at = list.length;
    while (at > 0 && newer(String(list[at - 1].id), record.id)) at--;
    list.splice(at, 0, record);
}

/**
 * Into one of the stretches Discord set aside, if it reaches that far. Past its end the next
 * page comes from the server, and the interceptor puts it in then.
 */
function intoStretch(stretch: any, record: any, before: boolean) {
    const list: any[] = stretch?._messages;
    if (!Array.isArray(list)) return;

    const edge = before ? list[0] : list[list.length - 1];
    const reaches = stretch._wasAtEdge || (edge && (before ? !newer(edge.id, record.id) : !newer(record.id, edge.id)));
    if (reaches) insert(list, stretch._map, record);
}

/**
 * The time Fake Time shows for this conversation, the way it would have moved a message that
 * arrived. Nothing is dispatched here, so it is asked directly.
 */
function asShown(raw: any) {
    try {
        const time = (window as any).Vencord?.Plugins?.plugins?.FakeTime;
        return time?.started && typeof time.moveRaw === "function" ? time.moveRaw(raw) : raw;
    } catch {
        return raw;
    }
}

/**
 * Put messages into a conversation Discord already holds, each where its date puts it.
 *
 * Discord holds a conversation in three parts: what is on screen, and the stretches above and
 * below it that it has fetched and set aside. Scrolling takes from those without asking the
 * server again, so a message that is not in the right one is missing when it is scrolled to,
 * until Discord is restarted.
 *
 * Nothing is dispatched. Discord ignores a message that arrives while the chat is scrolled up,
 * and anywhere but the open chat an arrival marks it unread.
 *
 * Where nothing is held there is nothing to do: the interceptor adds them as the pages arrive.
 */
export function placeIn<T extends { id: string; }>(channelId: string, list: T[], toRaw: (one: T) => any): boolean {
    const cache: any = (MessageCache as any).get?.(channelId);
    if (!cache?.ready) return false;

    const held = (id: string) => !!(cache._map?.[id] || cache._before?.has(id) || cache._after?.has(id));
    const records = list
        .filter(one => !held(one.id))
        .map(one => recordOf(cache, asShown(toRaw(one))))
        .filter(Boolean);
    if (!records.length) return false;

    const next = cache.mutate((copy: any) => {
        for (const record of records) {
            const first = copy._array[0];
            const last = copy._array[copy._array.length - 1];

            if (first && copy.hasMoreBefore && newer(String(first.id), record.id)) intoStretch(copy._before, record, true);
            else if (last && copy.hasMoreAfter && newer(record.id, String(last.id))) intoStretch(copy._after, record, false);
            else insert(copy._array, copy._map, record);
        }
    }, true);

    MessageCache.commit(next);
    MessageStore.emitChange();
    return true;
}

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { compareIds } from "../snowflake";
import { asShown, each, isAway, madeIn } from "./parts";

/** What only goes through the messages there are. Everything else a chat can be asked, it answers itself */
const READS = new Set([
    "constructor", "toArray", "forEach", "reduce", "some", "filter", "map", "forAll", "findOldest", "findNewest",
    "get", "getByIndex", "getAfter", "getManyAfter", "getManyBefore", "hasAnyAfter", "has", "indexOf"
]);

const others = new WeakMap<object, string[]>();

/** The names of that everything else */
function othersOf(chat: any): string[] {
    const kind = Object.getPrototypeOf(chat);
    let names = others.get(kind);
    if (!names) {
        names = [];
        for (let from = kind; from && from !== Object.prototype; from = Object.getPrototypeOf(from)) {
            for (const [name, { value }] of Object.entries(Object.getOwnPropertyDescriptors(from))) {
                if (typeof value === "function" && !READS.has(name)) names.push(name);
            }
        }
        others.set(kind, names);
    }
    return names;
}

const byId = (list: any[]) => Object.fromEntries(list.map(message => [message.id, message]));
const isSame = (a: any[], b: any[]) => a.length === b.length && a.every((one, i) => one === b[i]);

/** The made up ones in between the others, each where its id puts it */
function together(list: any[], made: any[]): any[] {
    if (!made.length) return list;

    const all = [...list];
    let at = all.length;
    for (const one of [...made].reverse()) {
        while (at > 0 && compareIds(all[at - 1].id, one.id) > 0) at--;
        all.splice(at, 0, one);
    }
    return all;
}

/**
 * A chat the way it shows: with what is made up in between, what is changed changed, and without what
 * is hidden. The messages next to a hidden one join up as if it was never sent.
 *
 * It is still the real one underneath. How far that is loaded, what comes before and after, and
 * everything that would change it is left to the real one, so scrolling back and new messages work
 * as they always do.
 */
export function asSeen(chat: any): any {
    const { channelId, _array: list, hasMoreBefore, hasMoreAfter } = chat;
    const first = list[0];
    const last = list.at(-1);

    // Hidden from here on, all the way back. This is where the chat starts then
    let isStart = false;
    if (first) each("startsAt", startsAt => void (isStart ||= startsAt(first)));

    // One that belongs with messages that are not loaded waits until they are
    const made = !chat.ready ? [] : madeIn(channelId).filter(({ id }) =>
        (isStart || !hasMoreBefore || (first && compareIds(id, first.id) > 0))
        && (!hasMoreAfter || (last && compareIds(id, last.id) < 0)));

    const see = (messages: any[]) => messages.map(asShown).filter(message => !isAway(message, channelId));
    const shown = see(together(list, made));

    // Discord sets some aside when many are loaded, and has them again when you scroll there
    const aside = ["_before", "_after"].map(name => {
        const was: any[] = chat[name]?._messages ?? [];
        return { name, was, now: see(was) };
    });

    const isStartHere = isStart && hasMoreBefore;
    if (!isStartHere && isSame(shown, list) && aside.every(({ was, now }) => isSame(was, now))) return chat;

    const seen = Object.create(chat);
    for (const name of othersOf(chat)) seen[name] = chat[name].bind(chat);

    seen._array = shown;
    seen._map = byId(shown);
    // Discord keeps what it worked out about a chat for as long as this is the same one
    seen.membershipVersion = {};
    for (const { name, was, now } of aside) {
        if (!isSame(was, now)) seen[name] = Object.assign(Object.create(chat[name]), { _messages: now, _map: byId(now) });
    }
    if (isStartHere) seen.hasMoreBefore = false;

    return seen;
}

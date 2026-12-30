/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { findByPropsLazy } from "@webpack";
import { MessageCache, MessageStore, ReadStateStore, SelectedChannelStore, UserStore } from "@webpack/common";

import { listen, lookAt } from "../_shared/events";
import { isMade } from "../_shared/made";
import { chatOf } from "../_shared/messages";
import { compareIds, idAt, timeOf } from "../_shared/snowflake";
import { hasStarted, storeNamed } from "../_shared/stores";
import { Hides, hidesId, hidesIn } from "./hidden";
import { isAway, isAwayForWord, isHiding } from "./shown";

/**
 * The two kinds of hidden message that a chat does not even load:
 *
 * - Somebody's new message with a hidden word in it. Were Discord told about it, it would play a
 *   sound, show a notification with the word in it, and mark the chat as unread.
 * - The middle of a long hidden stretch. Scrolling back goes from one end of it to the other, rather
 *   than through hundreds of messages with nothing to show for it.
 *
 * What a loaded chat is missing this way is kept track of here. When any of it is not hidden any more
 * that chat is loaded again, the way Discord does it when you open one.
 *
 * And the other way round, a chat with nothing in it but hidden messages is loaded further.
 */

const Loader = findByPropsLazy("fetchMessages", "jumpToPresent");

interface Gap {
    /** The message it was asked from, which is loaded */
    from: string;
    /** How far everything after it (or before it, going back) is hidden */
    to: string;
    back: boolean;
}

interface Missing {
    messages: Map<string, any>;
    gaps: Gap[];
}

const missing = new Map<string, Missing>();

function missingIn(channelId: string): Missing {
    let one = missing.get(channelId);
    if (!one) missing.set(channelId, one = { messages: new Map(), gaps: [] });
    return one;
}

/** The last message that was kept out of each chat, loaded or not. Discord does not know there was one */
const lastKeptOut = new Map<string, string>();

export const keptOutOf = (channelId: string) => lastKeptOut.get(channelId);

// ---------------------------------------------------------------- long stretches

/** Where the hidden messages next to this one end. The same id when there are none, null when they go all the way back */
function endOf({ upTo, ranges }: Hides, from: string, back: boolean): string | null {
    let at = from;

    for (;;) {
        if (upTo !== null && back && compareIds(at, upTo) <= 0) return null;
        if (upTo !== null && !back && compareIds(at, upTo) < 0) {
            at = upTo;
            continue;
        }

        const inside = ranges.find(([first, last]) => back
            ? compareIds(first, at) < 0 && compareIds(at, last) <= 0
            : compareIds(first, at) <= 0 && compareIds(at, last) < 0);
        if (!inside) return at;
        at = back ? inside[0] : inside[1];
    }
}

/**
 * The messages that show anyway from one message to another, not counting the first of the two. In the
 * order you come across them. What is made up is there without loading anything, so it is not one.
 */
const sparedBetween = (channelId: string, { spared }: Hides, { from, to, back }: { from: string; to: string | null; back: boolean; }) => [...spared]
    .filter(id => !isMade(channelId, id) && (back
        ? compareIds(id, from) < 0 && (to === null || compareIds(id, to) >= 0)
        : compareIds(id, from) > 0 && (to === null || compareIds(id, to) <= 0)))
    .sort((a, b) => back ? compareIds(b, a) : compareIds(a, b));

/** Whether all of a gap is still out of sight, so nobody misses it */
function isStillAway(channelId: string, gap: Gap) {
    const hides = isHiding() && hidesIn(channelId);
    if (!hides) return false;

    const end = endOf(hides, gap.from, gap.back);
    if (end !== null && (gap.back ? compareIds(end, gap.to) > 0 : compareIds(end, gap.to) < 0)) return false;

    return sparedBetween(channelId, hides, gap).every(id => chatOf(channelId)?.has(id));
}

/**
 * What Discord is about to ask its server for, more of a chat before or after some message. When the
 * next ones are all hidden, it asks for those past them.
 */
export function ask(channelId: string, query: any): any {
    const back = !!query?.before;
    const from: string | undefined = query?.before ?? query?.after;
    if (!from || !isHiding()) return query;

    const hides = hidesIn(channelId);
    if (!hides) return query;

    const end = endOf(hides, from, back);
    // One in there shows, so that has to come along. Or where it ends is made up, and that id is never
    // sent. The time right before or after it is as good
    const [stop = end !== null && isMade(channelId, end) ? end : null] = sparedBetween(channelId, hides, { from, to: end, back });
    const to = stop === null ? end : idAt(timeOf(stop) + (back ? 1 : -1));
    if (to === null || (back ? compareIds(to, from) >= 0 : compareIds(to, from) <= 0)) return query;

    missingIn(channelId).gaps.push({ from, to, back });
    return { ...query, [back ? "before" : "after"]: to };
}

/**
 * Where going to a message ends up. In a hidden stretch that is where it ends, so you see what comes
 * right after it. Or right before it, when it goes on to the newest.
 */
function placeFor(channelId: string, hides: Hides, id: string): string {
    if (!hidesId(hides, id)) return id;

    const newest = ReadStateStore.lastMessageId(channelId);
    const last = endOf(hides, id, false)!;
    const end = newest && compareIds(last, newest) >= 0 ? endOf(hides, id, true) : last;

    return end === null || isMade(channelId, end) ? id : end;
}

/** Discord keeps this many of a chat on screen. With more, it sets aside what is far from what you are looking at */
const MANY = 120;

/** Discord is about to load some of a chat: its newest messages, what is around one, or more of it */
export function toLoad(load: any): any {
    const { channelId, jump, limit, truncate } = load ?? {};
    const hides = isHiding() && hidesIn(channelId);
    if (!hides) return load;

    return {
        ...load,
        ...jump?.messageId && { jump: { ...jump, messageId: placeFor(channelId, hides, jump.messageId) } },
        // Hidden ones are not on screen. Were they counted, it would set aside some that are. What it
        // looks at is whether this is there, whatever it says
        truncate: (MessageStore.getMessages(channelId) as any).length + limit > MANY ? truncate : undefined
    };
}

// ---------------------------------------------------------------- nothing to show

/** How many times in a row each chat was loaded further without anything that shows */
const tries = new Map<string, number>();
const MOST = 5;

/**
 * Discord loads more of a chat as you scroll. One with nothing to show has nothing to scroll, so more
 * of it is asked for here: what comes after, or else what was before. Not without end, as a word can
 * hide nearly all there is. From then on more is loaded when you scroll, as ever.
 */
function loadOn(channelId: string) {
    if (!isHiding() || !isOpen(channelId)) return;

    const chat: any = MessageStore.getMessages(channelId);
    if (!chat.ready || chat.cached || chat.loadingMore) return;
    if (chat.length) return void tries.delete(channelId);

    const from = chat.hasMoreAfter ? chat.last() : chat.hasMoreBefore && chat.first();
    const tried = tries.get(channelId) ?? 0;
    if (!from || tried >= MOST) return;

    tries.set(channelId, tried + 1);
    Loader.fetchMessages({ channelId, limit: 50, [chat.hasMoreAfter ? "after" : "before"]: from.id });
}

/** Once Discord is done with what it is doing, which can be loading more itself */
const soon = (channelId?: string | null) => void (channelId && setTimeout(loadOn, 0, channelId));

// ---------------------------------------------------------------- new messages

/** Whether to keep a new message from Discord. Not your own: it waits for that, to take the place of the one it drew while sending */
function keepOut({ message }: any): boolean {
    if (!message?.id || !isAwayForWord(message)) return false;
    if (message.author?.id === UserStore.getCurrentUser()?.id) return false;

    lastKeptOut.set(message.channel_id, message.id);
    // A chat that is not loaded gets it from the server once you open it
    if (chatOf(message.channel_id)?.ready) missingIn(message.channel_id).messages.set(message.id, message);
    return true;
}

/** An edit can take the word out again. Discord does not know the message, so the chat has to be loaded again */
function onEdited({ message }: any) {
    const { messages } = missing.get(message?.channel_id) ?? {};
    const before = messages?.get(message.id);
    if (!before) return;

    const now = { ...before, ...message };
    messages!.set(message.id, now);
    if (isAway(now)) return;

    // Not while you are reading something older: that would take you away from it
    if (chatOf(message.channel_id)?.hasPresent()) setTimeout(() => loadAgain(message.channel_id), 0);
    else messages!.delete(message.id);
}

// ---------------------------------------------------------------- loading a chat again

/** Whether you are looking at a chat, or at a thread in the sidebar next to it */
function isOpen(channelId: string) {
    const now = SelectedChannelStore.getChannelId();
    return channelId === now || channelId === storeNamed("ChannelSectionStore")?.getCurrentSidebarChannelId?.(now);
}

function loadAgain(channelId: string) {
    missing.delete(channelId);
    if (!chatOf(channelId)?.ready) return;

    if (isOpen(channelId)) Loader.fetchMessages({ channelId, limit: 50 });
    // Discord loads it when you next go there
    else (MessageCache as any).clear(channelId);
}

/** Something else is hidden now. Load the chats again that are missing what is not */
export function bringBack() {
    for (const [channelId, { messages, gaps }] of [...missing]) {
        if (gaps.every(gap => isStillAway(channelId, gap)) && [...messages.values()].every(message => isAway(message, channelId))) continue;

        loadAgain(channelId);
    }

    if (hasStarted()) soon(SelectedChannelStore.getChannelId());
}

let stops: (() => void)[] = [];

export function startMissing() {
    stops = [
        lookAt(action => action.type === "MESSAGE_CREATE" && keepOut(action)),
        listen("MESSAGE_UPDATE", onEdited),
        listen("LOAD_MESSAGES_SUCCESS", ({ channelId, isBefore, isAfter }) => {
            // Loaded from its newest message, or around some message. All of it is new then
            if (!isBefore && !isAfter) {
                missing.delete(channelId);
                tries.delete(channelId);
            }
            soon(channelId);
        }),
        // More of what it had set aside
        listen("LOAD_MESSAGES_SUCCESS_CACHED", ({ channelId }) => soon(channelId)),
        listen("CHANNEL_SELECT", ({ channelId }) => soon(channelId))
    ];
}

export function stopMissing() {
    for (const stop of stops) stop();
    stops = [];
}

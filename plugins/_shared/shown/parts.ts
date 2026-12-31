/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";

import { once } from "../answers";
import { guarded, whenGuarded } from "../guard";
import { isMade } from "../made";
import { chatOf } from "../messages";
import { compareIds } from "../snowflake";
import { redraw } from "../stores";

/**
 * What each plugin has to say about the messages you see: it adds some, gives one another text,
 * moves its time, or hides it.
 *
 * All of them go through here in that order, so they always come to the same thing together, however
 * many of them are on and whichever started first. Nothing of it is ever put in what Discord holds.
 */
export interface Part {
    /** Whose it is, for the log */
    plugin: string;
    /** What is made up in a chat, each with its own id. Every one of them has to be noted with the guard */
    adds?(channelId: string): any[];
    /** A message with something in it changed. The same one when nothing is */
    rewrites?(message: any): any;
    /** How much later a message shows than it was sent, in milliseconds */
    moves?(channelId: string, id: string): number;
    /** Whether a message is out of sight. It is given the way it would show */
    hides?(message: any, channelId: string): boolean;
    /** Whether everything before this message is out of sight, all the way back */
    startsAt?(message: any): boolean;
    /** The message a reply answers, for when Discord has not loaded that */
    quotes?(channelId: string, id: string): any;
    /** Whether a message is only left out of search */
    skips?(message: any): boolean;
    /** Everything made up that a search can find, in every chat */
    findable?(): any[];
    /** The real messages that show another text, as they really are */
    rewritten?(): any[];
}

export const parts = new Set<Part>();
export const failed = new Set<Part>();

/** Goes up whenever anything may show in another way than before */
let version = 0;
export const shownVersion = () => version;

/** Something was hidden, changed or added. Call changed() after it, once it is all done */
export const touch = () => void version++;

/** Whoever Discord asks for a message */
export const SHOWS_MESSAGES = [
    "MessageStore", "ReferencedMessageStore", "ChannelPinsStore", "RecentMentionsStore", "NotificationsInboxStore",
    "SavedMessagesStore", "ThreadMessageStore", "ForumPostMessagesStore", "SearchMessageStore"
];

/** Something shows in another way: have Discord ask for its messages again */
export function changed() {
    touch();
    redraw(...SHOWS_MESSAGES);
}

/** Ask every part that has something to say about this. One that fails is left out, and the others go on */
export function each<K extends keyof Part>(what: K, run: (say: NonNullable<Part[K]>) => void) {
    for (const part of parts) {
        const say = part[what];
        if (!say) continue;

        try {
            run(say);
        } catch (e) {
            // Once is enough: this is asked for every message there is
            if (!failed.has(part)) new Logger(part.plugin).error(`Could not work out what shows (${what})`, e);
            failed.add(part);
        }
    }
}

/** How much later a message shows than it was sent, in milliseconds */
export function movedBy(channelId: string, id: string): number {
    let ms = 0;
    each("moves", moves => void (ms += moves(channelId, id)));
    return ms;
}

/** Whether a message is out of sight */
export function isAway(message: any, channelId: string = message?.channel_id): boolean {
    let away = false;
    each("hides", hides => void (away ||= hides(message, channelId)));
    return away;
}

// ---------------------------------------------------------------- one message

/** Another one of a message, with these things on it different. Discord never changes one it has */
export const withChange = (message: any, fields: object) => typeof message.merge === "function"
    ? message.merge(fields)
    : Object.assign(Object.create(Object.getPrototypeOf(message)), message, fields);

/** The ones that were made here */
const ours = new WeakSet();

/**
 * A message as Discord really has it. Whatever is sent to Discord is taken from this one, never from
 * the one on screen.
 *
 * Discord also makes a new one out of the one on screen at times. That one still says what it came from.
 */
export function realOf(message: any): any {
    if (!message?.vcReal) return message;
    if (ours.has(message)) return message.vcReal;
    return chatOf(message.channel_id)?.get(message.id, true) ?? message.vcReal;
}

/** The same kind of time, this much later */
function later(time: any, ms: number) {
    if (time === null || time === undefined) return time;
    if (typeof time === "string") return new Date(+new Date(time) + ms).toISOString();
    return typeof time.clone === "function" ? time.clone().add(ms) : new Date(+time + ms);
}

const moved = once((message: any, ms: number) => withChange(message, {
    timestamp: later(message.timestamp, ms),
    editedTimestamp: later(message.editedTimestamp, ms),
    ...message.call?.endedTimestamp && { call: { ...message.call, endedTimestamp: later(message.call.endedTimestamp, ms) } }
}));

/** A message the way it shows. The same one when there is nothing different about it */
export function asShown(message: any): any {
    const real = realOf(message);
    if (!real?.id) return message;

    let as = real;
    each("rewrites", rewrites => void (as = rewrites(as) ?? as));

    const ms = movedBy(real.channel_id, real.id);
    if (ms) as = moved(as, ms);

    if (as !== real && !ours.has(as)) {
        as.vcReal = real;
        ours.add(as);
    }
    return as;
}

// ---------------------------------------------------------------- made up ones

let waiting = false;

/** Whether nothing made up can be sent to Discord. If it still can, all is asked for again once it can not */
export function isSafe(): boolean {
    if (guarded()) return true;

    if (!waiting) {
        waiting = true;
        whenGuarded(() => parts.size > 0 || (waiting = false), () => {
            waiting = false;
            changed();
        });
    }
    return false;
}

/** What is made up in a chat, oldest first, before anything on it is changed. Nothing until none of it can be sent to Discord */
export function madeIn(channelId: string): any[] {
    const made: any[] = [];
    each("adds", adds => void made.push(...adds(channelId)));
    return made.length && isSafe() ? made.sort((a, b) => compareIds(a.id, b.id)) : [];
}

/** Something made up, the way it shows. Undefined for the id of anything else */
export function madeNamed(channelId: string, id: string): any {
    const one = isMade(channelId, id) && madeIn(channelId).find(made => made.id === id);
    return one ? asShown(one) : undefined;
}

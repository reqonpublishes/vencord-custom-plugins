/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { truly } from "../_shared/answers";
import { isMade } from "../_shared/made";
import { asShown } from "../_shared/shown";
import { compareIds } from "../_shared/snowflake";
import { hidesId, hidesIn, touch } from "./hidden";
import { hasWord, Rule } from "./words";

/**
 * Which messages are out of sight. They stay exactly as Discord has them, loaded and in their place:
 * _shared/shown leaves them out of what Discord is told there is to show. So there is nothing to put
 * back, and Show Hidden or switching this off shows all of them at once.
 */

/** Whether the plugin is on. While it is off a hide only goes on the list */
let on = false;

/** Show Hidden: everything is shown for now, with the plugin left on */
let showing = false;

export const isOn = () => on;
export const isShowing = () => showing;
/** Whether what is hidden is out of sight right now */
export const isHiding = () => on && !showing;

export function turn(next: boolean, show = false) {
    on = next;
    showing = show;
    touch();
}

// ---------------------------------------------------------------- one message

/** What was found out about a message, for as long as the words stay the same. Discord never changes one, it makes another */
const found = new WeakMap<object, { rules: Rule[]; has: boolean; }>();

function isCaught(rules: Rule[], message: any): boolean {
    if (!rules.length) return false;

    const before = found.get(message);
    if (before?.rules === rules) return before.has;

    const has = hasWord(rules, message);
    found.set(message, { rules, has });
    return has;
}

/** A thread starts with a copy of the message it was made from */
const THREAD_STARTER = 21;
const isStarter = (message: any) => message?.type === THREAD_STARTER;

/** The message a thread starts with. When Discord has not loaded that, only its id is known */
function startOf(message: any) {
    const at = message.messageReference ?? message.message_reference;
    if (!at) return null;
    const start = truly("ReferencedMessageStore", "getMessageByReference", at)?.message;
    return start ? asShown(start) : { id: at.message_id, channel_id: at.channel_id };
}

/** Whether you hid a message, in any of the ways there are */
export function isHidden(message: any, channelId: string = message?.channel_id): boolean {
    if (!message?.id || !channelId) return false;

    const hides = hidesIn(channelId);
    if (hides && (hidesId(hides, message.id) || isCaught(hides.rules, message))) return true;

    return isStarter(message) && isHidden(startOf(message));
}

/** Whether it is out of sight right now */
export const isAway = (message: any, channelId?: string) => isHiding() && isHidden(message, channelId);

/** Whether that is for a word in it */
export function isAwayForWord(message: any) {
    const hides = isHiding() && hidesIn(message.channel_id);
    return !!hides && isCaught(hides.rules, message);
}

// ---------------------------------------------------------------- a chat

/**
 * Whether all that was sent before this message is hidden, with none in there that shows anyway.
 * What is made up is there without loading anything, so that does not count.
 */
export function isFirstToShow(message: any): boolean {
    const { upTo, spared } = (isHiding() && hidesIn(message.channel_id)) || {};
    return !!upTo && compareIds(message.id, upTo) <= 0
        && ![...spared!].some(id => compareIds(id, message.id) < 0 && !isMade(message.channel_id, id));
}

/** The last message that shows, where Discord would take the last one there is */
export const lastShown = (chat: any) => chat?._array?.at(-1);

// ---------------------------------------------------------------- replies

const DELETED = { state: 2 };

/** What the line above a reply is drawn from. For a hidden message, what Discord says for a deleted one */
export const quote = (props: any) => props?.referencedMessage?.vcHidden
    ? { ...props, referencedMessage: DELETED, repliedAuthor: null, isReplySpineClickable: false }
    : props;

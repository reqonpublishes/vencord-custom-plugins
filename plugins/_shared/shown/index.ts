/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { MessageStore } from "@webpack/common";

import { answersFor, CHANGED, once, remade, reworked } from "../answers";
import { guarded } from "../guard";
import { hasStarted } from "../stores";
import { asSeen } from "./chat";
import { asShown, changed, each, failed, isAway, madeNamed, Part, parts, realOf, shownVersion, withChange } from "./parts";
import { asFound, countFound } from "./search";

export { asShown, changed, isAway, isSafe, madeIn, movedBy, type Part, realOf, SHOWS_MESSAGES, shownVersion, touch, withChange } from "./parts";

/**
 * Every message Discord is told about, wherever it asks: chats, replies, pins, the inbox, saved
 * messages, search. Discord's own are never changed, so there is nothing to put back. The moment a
 * plugin has nothing more to say, they show exactly as they are.
 */
const answers = answersFor("Messages");

/** What each has to say about messages. Hand back what this gives to stop */
export function takePart(part: Part): () => void {
    if (!parts.size) changeAnswers();
    parts.add(part);
    failed.delete(part);
    changed();

    return () => {
        if (!parts.delete(part)) return;
        if (!parts.size) answers.giveBack();
        changed();
    };
}

/** What is wrong with one of them right now, for Reqord Settings. Empty when nothing is */
export function problemOf(part: Part): string {
    // Nothing made up shows as long as it could be sent to Discord
    const isKept = part.adds && hasStarted() && !guarded();
    return failed.has(part) || (parts.has(part) && isKept) ? CHANGED : parts.has(part) ? answers.problem() : "";
}

/** The messages there are to see in a chat, oldest first */
export const seenIn = (channelId: string): any[] => MessageStore.getMessages(channelId)?._array ?? [];

// ---------------------------------------------------------------- replies

const LOADED = 0;
const NOT_LOADED = 1;

const NOTHING_IN_IT = { content: "", attachments: [], embeds: [], components: [], stickerItems: [], stickers: [], messageSnapshots: [], poll: undefined };

const loaded = once((message: any, answer: any) => ({ ...answer, state: LOADED, message }));

/**
 * A hidden message as the line above a reply to it gets it: still there, but with nothing in it.
 *
 * Discord also asks who wrote it when you edit or send that reply, and tells its server whether to
 * mention them. So it is never said to be deleted: Hide Messages only draws it like that.
 */
const emptied = once((message: any, answer: any) => ({ ...answer, state: LOADED, vcHidden: true, message: withChange(message, NOTHING_IN_IT) }));

/** What the line above a reply is drawn from */
function quoted(answer: any, channelId: string, id: string): any {
    const show = (message: any, real: any) => {
        const as = asShown(message);
        if (isAway(as)) return emptied(as, real);
        return real && as === message ? real : loaded(as, real);
    };

    const made = madeNamed(channelId, id);
    if (made) return show(made, null);
    if (answer?.message) return show(answer.message, answer);

    let kept: any;
    if (!answer || answer.state === NOT_LOADED) each("quotes", quotes => void (kept ??= quotes(channelId, id)));
    return kept ? show(kept, null) : answer;
}

// ---------------------------------------------------------------- lists

/** A list of messages, or of things with one on them, the way they show */
const listed = (messageOf: (one: any) => any, put: (one: any, message: any) => any) => remade(shownVersion, list => {
    if (!Array.isArray(list)) return list;

    const all = list.map(one => {
        const message = messageOf(one);
        // Only its id is known when it was not loaded
        const as = message?.content === undefined ? message : asShown(message);
        return { one: as === message ? one : put(one, as), away: isAway(as) };
    });
    const now = all.filter(({ away }) => !away).map(({ one }) => one);

    return now.length === list.length && now.every((one, i) => one === list[i]) ? list : now;
});

const messages = () => listed(message => message, (_, message) => message);
const withMessage = () => listed(one => one?.message, (one, message) => ({ ...one, message }));

// ---------------------------------------------------------------- what Discord is told

function changeAnswers() {
    answers.change("MessageStore", "getMessages", remade(shownVersion, asSeen));
    answers.change("MessageStore", "getMessage", (message, channelId, id) => message ? asShown(message) : madeNamed(channelId, id) ?? message);
    // The last one of yours that shows, but with what it really says: this is what you go on to edit
    answers.change("MessageStore", "getLastEditableMessage", (_, channelId) => realOf(reworked("MessageStore", "getLastEditableMessage", channelId)));

    answers.change("ReferencedMessageStore", "getMessageByReference", (answer, at) => quoted(answer, at?.channel_id, at?.message_id));
    answers.change("ReferencedMessageStore", "getMessage", quoted);

    // Pinned messages. Discord keeps the same one of these, and puts another list in it
    const pins = withMessage();
    answers.change("ChannelPinsStore", "getPins", answer => {
        const items = pins(answer?.items);
        return items === answer?.items ? answer : { ...answer, items };
    });

    // The inbox: mentions, and everything else that is new
    answers.change("RecentMentionsStore", "getMentions", messages());
    answers.change("RecentMentionsStore", "getSettingsFilteredMentions", messages());
    answers.change("NotificationsInboxStore", "getInboxMessages", withMessage());

    // Saved messages and reminders
    for (const method of ["getSavedMessages", "getMessageBookmarks", "getMessageReminders"]) {
        answers.change("SavedMessagesStore", method, listed(
            ({ message, saveData }) => message ?? { id: saveData?.messageId, channel_id: saveData?.channelId },
            (one, message) => ({ ...one, message })
        ));
    }

    // The newest message of a thread, under the message it is on, and the first one of a forum post
    const shownOrNone = (message: any) => {
        const as = message && asShown(message);
        return as && isAway(as) ? null : as;
    };
    answers.change("ThreadMessageStore", "getMostRecentMessage", shownOrNone);
    const first = once((answer: any, firstMessage: any) => ({ ...answer, firstMessage }));
    answers.change("ForumPostMessagesStore", "getMessage", answer => {
        if (!answer?.firstMessage) return answer;
        const as = shownOrNone(answer.firstMessage);
        return as === answer.firstMessage ? answer : first(answer, as);
    });

    answers.change("SearchMessageStore", "getMessage", message => message && asShown(message));
    answers.change("SearchMessageStore", "getMessages", asFound);
    answers.change("SearchMessageStore", "getTotalCount", countFound);
}

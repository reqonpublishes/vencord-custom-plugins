/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Answers, leavingOut, remade, truly } from "../_shared/answers";
import { compareIds } from "../_shared/snowflake";
import { Hides, hidesId, hidesIn, hidesVersion, touch } from "./hidden";
import { hasWord, Rule } from "./words";

/**
 * Hidden messages stay exactly as Discord has them: loaded, and in their place. Only what Discord is
 * told when it asks for messages to show is different. The ones next to a hidden one join up as if it
 * was never sent, there is nothing to put back, and Show Hidden or switching this off shows all of
 * them at once.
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
    return truly("ReferencedMessageStore", "getMessageByReference", at)?.message ?? { id: at.message_id, channel_id: at.channel_id };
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

/** What goes through the messages there are. Everything else a chat can be asked, it answers itself */
const THROUGH = new Set([
    "constructor", "toArray", "forEach", "reduce", "some", "filter", "map", "indexOf", "getByIndex",
    "getAfter", "getManyAfter", "getManyBefore", "hasAnyAfter"
]);

const others = new WeakMap<object, string[]>();

/** The names of that everything else */
function othersOf(chat: any): string[] {
    const from = Object.getPrototypeOf(chat);
    let names = others.get(from);
    if (!names) {
        names = Object.getOwnPropertyNames(from).filter(name => !THROUGH.has(name) && typeof Object.getOwnPropertyDescriptor(from, name)!.value === "function");
        others.set(from, names);
    }
    return names;
}

/** Whether all that was sent before this message is hidden, with none in there that shows anyway */
const isFirstToShow = ({ upTo, spared }: Hides, message: any) =>
    upTo !== null && !!message && compareIds(message.id, upTo) <= 0 && ![...spared].some(id => compareIds(id, message.id) < 0);

/**
 * A chat's messages without the hidden ones.
 *
 * It is still the real one underneath. How far that is loaded, what comes before and after, and
 * everything that would change it is left to the real one, so scrolling back and new messages work
 * as they always do.
 */
function withoutHidden(chat: any): any {
    const { channelId, _array: list } = chat;
    const hides = hidesIn(channelId);
    if (!isHiding() || (!hides && !list.some(isStarter))) return chat;

    const away = (message: any) => isAway(message, channelId);
    const kept = list.filter((message: any) => !away(message));
    // Discord sets some aside when many are loaded, and has them again when you scroll there
    const aside = [...chat._before?._messages ?? [], ...chat._after?._messages ?? []];
    const isStart = !!hides && isFirstToShow(hides, list[0]);
    if (kept.length === list.length && !isStart && !aside.some(away)) return chat;

    const shown = Object.create(chat);
    for (const name of othersOf(chat)) shown[name] = chat[name].bind(chat);

    shown._array = kept;
    shown.has = (id: string, andAside?: boolean) => chat.has(id, andAside) && !away(chat.get(id, true));
    shown.forAll = (run: any, self: any) => chat.forAll((message: any, ...more: any[]) => away(message) ? undefined : run.call(self, message, ...more));
    shown.findOldest = (test: any) => chat.findOldest((message: any) => !away(message) && test(message));
    shown.findNewest = (test: any) => chat.findNewest((message: any) => !away(message) && test(message));
    // Hidden from here on, all the way back. This is where the chat starts now
    if (isStart) shown.hasMoreBefore = false;

    return shown;
}

/** The last message that shows, where Discord would take the last one there is */
export const lastShown = (chat: any) => chat?._array?.at(-1);

// ---------------------------------------------------------------- replies

const NOTHING_IN_IT = { content: "", attachments: [], embeds: [], components: [], stickerItems: [], stickers: [], messageSnapshots: [], poll: undefined };

/**
 * A hidden message as the line above a reply to it gets it: still there, but with nothing in it.
 *
 * Discord also asks who wrote it when you edit or send that reply, and tells its server whether to
 * mention them. So it is never said to be deleted: quote() below only draws it like that.
 */
const emptied = remade(hidesVersion, answer => ({ ...answer, vcHidden: true, message: answer.message.merge?.(NOTHING_IN_IT) ?? answer.message }));

const DELETED = { state: 2 };

/** What the line above a reply is drawn from. For a hidden message, what Discord says for a deleted one */
export const quote = (props: any) => props?.referencedMessage?.vcHidden
    ? { ...props, referencedMessage: DELETED, repliedAuthor: null, isReplySpineClickable: false }
    : props;

// ---------------------------------------------------------------- what Discord is told

export function changeAnswers(answers: Answers) {
    answers.change("MessageStore", "getMessages", remade(hidesVersion, withoutHidden));
    answers.change("ReferencedMessageStore", "getMessageByReference", answer => isAway(answer?.message) ? emptied(answer) : answer);

    // Pinned messages. Discord keeps the same one of these, and puts another list in it
    const pins = leavingOut(hidesVersion, pin => isAway(pin?.message));
    answers.change("ChannelPinsStore", "getPins", answer => answer?.items ? { ...answer, items: pins(answer.items) } : answer);

    // The inbox: mentions, and everything else that is new
    answers.change("RecentMentionsStore", "getMentions", leavingOut(hidesVersion, message => isAway(message)));
    answers.change("RecentMentionsStore", "getSettingsFilteredMentions", leavingOut(hidesVersion, message => isAway(message)));
    answers.change("NotificationsInboxStore", "getInboxMessages", leavingOut(hidesVersion, one => isAway(one?.message)));

    // Saved messages and reminders
    const isSavedAway = ({ message, saveData }: any) => isAway(message ?? { id: saveData?.messageId, channel_id: saveData?.channelId });
    answers.change("SavedMessagesStore", "getSavedMessages", leavingOut(hidesVersion, isSavedAway));
    answers.change("SavedMessagesStore", "getMessageBookmarks", leavingOut(hidesVersion, isSavedAway));
    answers.change("SavedMessagesStore", "getMessageReminders", leavingOut(hidesVersion, isSavedAway));

    // The newest message of a thread, under the message it is on, and the first one of a forum post
    answers.change("ThreadMessageStore", "getMostRecentMessage", message => isAway(message) ? null : message);
    const noFirst = remade(hidesVersion, answer => ({ ...answer, firstMessage: null }));
    answers.change("ForumPostMessagesStore", "getMessage", answer => isAway(answer?.firstMessage) ? noFirst(answer) : answer);
}

/** Whoever these are asked of, to be asked again when something else is hidden */
export const SHOWS_MESSAGES = [
    "MessageStore", "ReferencedMessageStore", "ChannelPinsStore", "RecentMentionsStore", "NotificationsInboxStore",
    "SavedMessagesStore", "ThreadMessageStore", "ForumPostMessagesStore"
];

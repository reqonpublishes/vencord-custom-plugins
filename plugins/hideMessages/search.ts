/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Answers, leavingOut, truly } from "../_shared/answers";
import { compareIds } from "../_shared/snowflake";
import { redraw } from "../_shared/stores";
import { chatIds, everywhere, hiddenIn, hidesAnything, hidesVersion, touch } from "./hidden";
import { isAway, isHiding } from "./shown";

/**
 * What is left out of search results: what is hidden, the chats you left out of search, and those in
 * the Not In filter of the search you are looking at.
 *
 * The server answers a search, and it has never heard of any of that. searchFill.ts can ask it for
 * more to make up for what is left out.
 */

/** The chats in the Not In filter. Never saved: they go when the search is cleared */
let notIn = new Set<string>();

export const chatsNotIn = () => [...notIn];

export function setNotIn(ids: string[]) {
    notIn = new Set(ids);
    touch();
    redraw("SearchMessageStore");
}

const isOff = (channelId: string) => notIn.has(channelId) || (isHiding() && hiddenIn(channelId).offSearch);

/** Whether there is anything to leave out */
export const searchFiltering = () => !!notIn.size || (isHiding() && hidesAnything());

/** Whether a result is left out */
export const hiddenInSearch = (message: any) => isOff(message?.channel_id) || isAway(message);

/**
 * The chats that are left out as a whole, or up to and including `before` when they are hidden that
 * far. Those can be counted on the server, which keeps the pages full and the count right.
 */
export const searchCuts = (): { channelId: string; before?: string; }[] => [...new Set([...notIn, ...chatIds()])].flatMap(channelId => {
    if (isOff(channelId)) return [{ channelId }];
    const { upTo } = hiddenIn(channelId);
    return isHiding() && upTo !== null ? [{ channelId, before: upTo }] : [];
});

/** Whether a result is left out for its chat, the way searchCuts() counts them */
export function cutFromSearch(message: any): boolean {
    if (!message?.id) return false;
    if (isOff(message.channel_id)) return true;

    const { upTo } = hiddenIn(message.channel_id);
    return isHiding() && upTo !== null && compareIds(message.id, upTo) <= 0;
}

/**
 * Whether a search is for a word that is hidden in every chat. All it finds is hidden then, and there
 * is no point in reading through thousands of results to find that out.
 */
export function queryIsHidden(content: unknown): boolean {
    if (!isHiding() || typeof content !== "string" || !content) return false;
    if (chatIds().some(id => hiddenIn(id).allowed)) return false;

    const text = content.toLowerCase();
    return everywhere().some(({ word, span }) => !span && text.includes(word));
}

export function changeSearch(answers: Answers) {
    answers.change("SearchMessageStore", "getMessages", leavingOut(hidesVersion, message => hiddenInSearch(message)));
    answers.change("SearchMessageStore", "getTotalCount", (total, search) => {
        const loaded: any[] = truly("SearchMessageStore", "getMessages", search) ?? [];
        return total && Math.max(0, total - loaded.filter(hiddenInSearch).length);
    });
}

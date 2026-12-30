/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { redraw } from "../_shared/stores";
import { hiddenIn, touch } from "./hidden";
import { isHiding } from "./shown";

/** The chats left out of search results as a whole: those you hid from search, and those in its Not In filter */

/** The chats in the Not In filter. Never saved: they go when the search is cleared */
let notIn = new Set<string>();

export const chatsNotIn = () => [...notIn];

export function setNotIn(ids: string[]) {
    notIn = new Set(ids);
    touch();
    redraw("SearchMessageStore");
}

/** Whether a chat is left out */
export const isOff = (channelId: string) => notIn.has(channelId) || (isHiding() && hiddenIn(channelId).offSearch);

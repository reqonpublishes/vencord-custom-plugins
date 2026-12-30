/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { ChannelStore, ReadStateStore } from "@webpack/common";

import { answersFor } from "../_shared/answers";
import { isMadeUp } from "../_shared/guard";
import { onMade } from "../_shared/made";
import { loadedIn } from "../_shared/messages";
import { compareIds, idNow } from "../_shared/snowflake";
import { redraw } from "../_shared/stores";
import * as hidden from "./hidden";
import { bringBack, keptOutOf, startMissing, stopMissing } from "./missing";
import { changeSearch } from "./search";
import { changeAnswers, isOn, isShowing, SHOWS_MESSAGES, turn } from "./shown";

/**
 * Switching it on and off, and hiding a whole chat.
 *
 * This begins while Discord is still loading, or it would draw what is hidden once first.
 */

const answers = answersFor("HideMessages");

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => hidden.problem() || answers.problem();

/** Something else is out of sight: have Discord ask for its messages again */
function changed() {
    redraw(...SHOWS_MESSAGES, "SearchMessageStore");
    bringBack();
}

hidden.onHides(changed);
onMade(hidden.spare);

/** The newest message in a chat. In a server Discord is not always told, so there it is the time it is now */
function newestIn(channelId: string): string {
    const channel = ChannelStore.getChannel(channelId);
    const newest = [channel?.lastMessageId, ReadStateStore.lastMessageId(channelId), keptOutOf(channelId)]
        .filter((id): id is string => !!id && !isMadeUp(id))
        .sort(compareIds)
        .at(-1);

    const now = idNow();
    if (!newest) return now;
    return channel?.isPrivate() || compareIds(newest, now) > 0 ? newest : now;
}

/** Everything in a chat until now. What is sent after this shows */
export function hideChat(channelId: string) {
    const upTo = newestIn(channelId);
    // Made up for a later time, or not sent yet
    const later = loadedIn(channelId).filter(message => compareIds(message.id, upTo) > 0);

    return hidden.hideUpTo(channelId, upTo, later);
}

/** Show Hidden, and Hide Again */
export function show(next: boolean) {
    if (!isOn() || next === isShowing()) return;

    turn(true, next);
    changed();
}

export async function start() {
    turn(true);
    changeAnswers(answers);
    changeSearch(answers);
    startMissing();
    changed();

    await hidden.load();
}

export function stop() {
    turn(false);
    stopMissing();
    answers.giveBack();
    changed();
}

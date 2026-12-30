/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { answersFor } from "../_shared/answers";
import { type Made, madeList } from "../_shared/made/list";
import { rawMessage, rawUser } from "../_shared/made/records";
import { myId } from "../_shared/people";
import { redraw } from "../_shared/stores";
import { openEditCall } from "./CallModal";

export interface FakeCall extends Made {
    /** In milliseconds */
    startedAt: number;
    /** Null while it is still going */
    endedAt: number | null;
    /** Everybody who was on it. Without you it reads as a missed one */
    participants: string[];
}

/**
 * A call as Discord's server sends one. How long it lasted is not in it: Discord works that out from
 * when it began and ended, and one with no end counts up by itself.
 */
const rawCall = ({ id, channelId, authorId, startedAt, endedAt, participants }: FakeCall) => rawMessage({
    id,
    type: 3,
    channel_id: channelId,
    timestamp: new Date(startedAt).toISOString(),
    author: rawUser(authorId),
    call: { ended_timestamp: endedAt === null ? null : new Date(endedAt).toISOString(), participants }
});

/** Every fake call, by the chat it is in */
export const calls = madeList<FakeCall>({
    plugin: "FakeCalls",
    key: "FakeCalls_Added",
    raw: rawCall,
    edit: one => openEditCall(one),
    changed: (one, { timestamp }) => timestamp === undefined ? one : {
        ...one,
        startedAt: timestamp,
        endedAt: one.endedAt === null ? null : one.endedAt + timestamp - one.startedAt
    }
});

export const isMissed = ({ endedAt, participants }: FakeCall) => endedAt !== null && !participants.includes(myId()!);

/** Whether this is a fake call that is still going */
const isLive = (channelId: string, messageId: string) => calls.find(channelId, messageId)?.endedAt === null;

const answers = answersFor("FakeCalls");

/**
 * Keep the Join button on a fake call from joining anything.
 *
 * It is Discord's own, and with no call there it would start one and ring the other person. So a
 * click anywhere in what a fake call that is still going says is stopped before Discord hears of
 * it. The buttons that come up above a message are not in there, and work as ever.
 */
function swallow(event: MouseEvent) {
    const says = (event.target as Element | null)?.closest?.('[id^="message-content-"]');
    const [channelId, messageId] = says?.closest('[id^="chat-messages-"]')?.id.slice("chat-messages-".length).split("-") ?? [];
    if (!channelId || !messageId || !isLive(channelId, messageId)) return;

    event.stopPropagation();
    event.preventDefault();
}

let unhear = () => { };

export function start() {
    // The Join button is not part of the message: Discord asks whether that call is going right now.
    // Only that one question is answered, so nothing rings and the real call buttons stay true.
    answers.change("CallStore", "isCallActive", (active, channelId, messageId) => active || (messageId != null && isLive(channelId, messageId)));
    unhear = calls.onChange(() => redraw("CallStore"));
    window.addEventListener("click", swallow, true);

    return calls.start();
}

export function stop() {
    window.removeEventListener("click", swallow, true);
    unhear();
    answers.giveBack();
    calls.stop();
}

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => calls.problem() || answers.problem();

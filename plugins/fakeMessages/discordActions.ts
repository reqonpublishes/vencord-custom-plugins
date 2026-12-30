/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { waitFor } from "@webpack";

import { openEditMessage } from "./MessageModal";
import { messages } from "./store";

type Act = (...asked: any[]) => any;

/**
 * Discord's own Edit, Delete and Reply, for a fake message. Each of them asks Discord's server to do
 * something with a message it has never heard of. So for a fake one they do the same thing here.
 *
 * Each is given what Discord asked for, and says whether that was about a fake one.
 */
const OURS: Record<string, (...asked: any[]) => { answer: any; } | null> = {
    // The button above a message, the menu entry and the up arrow all come here
    startEditMessageRecord: (channelId, message) => edit(channelId, message?.id),
    startEditMessage: (channelId, messageId) => edit(channelId, messageId),

    // Once Discord has asked whether you are sure, or right away with Shift held
    deleteMessage(channelId, messageId) {
        const one = messages.find(channelId, messageId);
        if (!one) return null;

        messages.remove(one);
        return { answer: Promise.resolve() };
    },

    // A reply is sent with what it answers. With nothing there it goes as a normal message
    getSendMessageOptionsForReply: reply => messages.find(reply?.channel?.id, reply?.message?.id) ? { answer: {} } : null
};

function edit(channelId: string, messageId: string) {
    const one = messages.find(channelId, messageId);
    if (!one) return null;

    openEditMessage(one);
    return { answer: undefined };
}

let actions: Record<string, Act> | null = null;
let running = false;

/** What was there before, and what is there now */
const swapped = new Map<string, { real: Act; ours: Act; }>();

function swap() {
    if (!actions || !running) return;

    for (const [name, act] of Object.entries(OURS)) {
        const real = actions[name];
        if (typeof real !== "function" || swapped.has(name)) continue;

        const ours: Act = function (this: any, ...asked) {
            const done = act(...asked);
            // Discord looks at how many things it was given, so they go on exactly as they came
            return done ? done.answer : real.apply(this, asked);
        };
        actions[name] = ours;
        swapped.set(name, { real, ours });
    }
}

waitFor(["startEditMessageRecord", "deleteMessage", "getSendMessageOptionsForReply"], (found: any) => {
    actions = found;
    swap();
});

export function startActions() {
    running = true;
    swap();
}

export function stopActions() {
    running = false;
    for (const [name, { real, ours }] of swapped) {
        // Somebody else's over ours stays, and passes everything on
        if (actions![name] !== ours) continue;
        actions![name] = real;
        swapped.delete(name);
    }
}

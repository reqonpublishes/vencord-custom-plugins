/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { waitFor } from "@webpack";
import { Flux, FluxDispatcher } from "@webpack/common";

import { redraw, truly } from "../answers";
import { lookAgain, NONE, parts, realType, shown, withNobody } from "./people";

/**
 * Having Discord look again at somebody who shows as something else now.
 *
 * Its lists ask as they are drawn, so those are right at once. Other parts of it - messages, who is
 * online, search - work out what they show ahead of time, and only look at somebody again when
 * something comes in about them. So what Discord already has about that person is said once more.
 * Nothing it holds changes by that. It looks, asks, and gets what is to be shown.
 *
 * None of it is needed as Discord starts or reconnects: it works everything out anew then.
 */

const logger = new Logger("Friends");

/** What was said here, so it is not taken for news. And whether that person is nothing to Discord */
const ours = new WeakMap<object, boolean>();

/** What everybody was last seen as by all of Discord */
const told = new Map<string, number>();

/** Who is still to be looked at again */
const waiting = new Set<string>();
let busy = false;

/** Who was fake a moment ago, for as long as that may still be on screen somewhere */
const leaving = new Set<string>();
export const isLeaving = (id: string) => leaving.has(id);

/** Whether Discord has connected. There is nothing to look at again before that */
let connected = false;

function note(id: string) {
    const as = shown().get(id);
    if (as === undefined) told.delete(id);
    else told.set(id, as);
}

/** The lists changed. Name whoever is to be looked at again even though they show as the same */
export function changed(...again: string[]) {
    lookAgain();
    if (!connected) return;

    const now = shown();
    for (const id of again) told.delete(id);
    for (const id of new Set([...told.keys(), ...now.keys()])) {
        if (told.get(id) === now.get(id)) continue;

        waiting.add(id);
        if ((told.get(id) ?? NONE) !== NONE) leaving.add(id);
    }

    redraw("RelationshipStore", "UserProfileStore");
    if (busy || !waiting.size) return;

    // After whatever Discord is telling its stores about right now, not in the middle of it
    busy = true;
    if ((FluxDispatcher as any).isDispatching?.()) setTimeout(lookAtAll, 0);
    else lookAtAll();
}

/** How long to go on before the window gets a turn, in ms. Each person takes Discord about 2 */
const BURST = 8;

function lookAtAll() {
    // Drawn once, at the end. Or after this long, should anything stop half way
    const emitter = (Flux as any).Emitter;
    emitter?.pause?.(3000);

    const began = performance.now();
    for (const id of waiting) {
        waiting.delete(id);
        try {
            lookAt(id);
        } catch (e) {
            logger.error("Could not have Discord look at somebody again", e);
        }
        if (performance.now() - began > BURST) break;
    }

    if (waiting.size) return void setTimeout(lookAtAll, 0);

    busy = false;
    leaving.clear();
    emitter?.resume?.();
    tidyNotifier();
}

function lookAt(id: string) {
    if (told.get(id) === shown().get(id)) return;
    note(id);

    const action = {
        type: "RELATIONSHIP_UPDATE",
        relationship: {
            id,
            type: realType(id),
            nickname: truly("RelationshipStore", "getNickname", id),
            since: truly("RelationshipStore", "getSince", id),
            note: truly("RelationshipStore", "getNote", id),
            isSpamRequest: truly("RelationshipStore", "isSpam", id),
            userIgnored: truly("RelationshipStore", "isIgnored", id),
            originApplicationId: truly("RelationshipStore", "getOriginApplicationId", id)
        }
    };

    ours.set(action, !truly("RelationshipStore", "getMutableRelationships").has(id));
    FluxDispatcher.dispatch(action as any);
}

/**
 * Vencord's RelationshipNotifier writes down who your friends are, and at the next start tells you
 * who is gone. That would be everybody who was fake, or only shown for a while. So whenever it may
 * have written one of them down, it is made to write its list again without them.
 */
function tidyNotifier() {
    const notifier = (window as any).Vencord?.Plugins?.plugins?.RelationshipNotifier;
    if (notifier?.started) withNobody(() => notifier.flux?.RELATIONSHIP_UPDATE?.({}));
}

/** Something about somebody. Discord has looked at them by the time it gets here */
function onEvent(action: any) {
    const id = action.relationship?.id;
    if (!id) return;

    if (ours.has(action)) {
        // Nothing to Discord, so it had no entry for them and gets none
        if (ours.get(action)) truly("RelationshipStore", "getMutableRelationships").delete(id);
        return;
    }

    waiting.delete(id);
    note(id);
    for (const part of parts) part.news?.(id, action.type);
    setTimeout(tidyNotifier, 0);
}

waitFor(["dispatch", "subscribe"], (dispatcher: any) => {
    dispatcher.subscribe("RELATIONSHIP_ADD", onEvent);
    dispatcher.subscribe("RELATIONSHIP_UPDATE", onEvent);
    dispatcher.subscribe("RELATIONSHIP_REMOVE", onEvent);

    // All requests cleared at once, or all of one kind
    dispatcher.subscribe("RELATIONSHIP_PENDING_INCOMING_REMOVED", ({ type }: any) => {
        for (const id of [...told.keys()]) {
            if (!waiting.has(id)) note(id);
            for (const part of parts) part.news?.(id, type);
        }
    });

    dispatcher.subscribe("CONNECTION_OPEN", () => {
        connected = true;
        for (const id of [...told.keys(), ...shown().keys()]) if (!waiting.has(id)) note(id);

        // It writes its list down a while after this
        setTimeout(tidyNotifier, 10_000);
    });
});

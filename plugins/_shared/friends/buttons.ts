/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { waitFor } from "@webpack";

import { FRIEND, isAdded, parts } from "./people";
import { isLeaving } from "./refresh";

/**
 * Keeping the buttons of anything fake from reaching Discord.
 *
 * A fake request has a real Accept button, and pressing it would send that person a real one. That
 * must never happen. So every press comes by here first, and the plugin that added somebody answers
 * it, the way the real thing would look from this side. Nothing fake is shown without this.
 */

const logger = new Logger("Friends");

/** Discord's own three ways to change what somebody is to you, and what each is to a plugin here */
const WAYS = { addRelationship: "add", removeRelationship: "remove", updateRelationship: "rename" } as const;
type Way = keyof typeof WAYS;

let installed = false;
let broken = false;
const waiting = new Set<() => void>();

export const isGuarded = () => installed;

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => broken ? "Discord changed something this needs. Nothing fake is shown until it is updated." : "";

const idIn = (target: any): string | undefined => typeof target === "string" ? target : target?.userId ?? target?.id;

/** Whether a press is dealt with here, rather than by Discord */
function isAnswered(way: Way, [target, more]: any[]): boolean {
    const id = idIn(target);

    // Blocking and ignoring come this way as well, and those are real things to ask for
    if (!id || (way === "addRelationship" && target.type != null && target.type !== FRIEND)) return false;

    // Whatever a plugin makes of it, a press on somebody fake never goes on to Discord
    let answered = isAdded(id) || isLeaving(id);

    for (const part of parts) {
        try {
            if (part[WAYS[way]]?.(id, more)) answered = true;
        } catch (e) {
            logger.error("Could not answer a press on somebody", e);
        }
    }

    return answered;
}

function guarded(way: Way, real: (...asked: any[]) => any) {
    return function (this: any, ...asked: any[]) {
        if (!isAnswered(way, asked)) return real.apply(this, asked);

        // What Discord does once it worked: add(who, done), remove(who, where, done)
        const done = asked[way === "addRelationship" ? 1 : 2];
        if (typeof done === "function") done();
        return Promise.resolve();
    };
}

/** All of them or none: half of this would be no better than nothing, and twice would be worse */
function install(actions: any) {
    const ways = (Object.keys(WAYS) as Way[]).filter(way => typeof actions[way] === "function");
    const real = ways.map(way => actions[way]);
    const ours = ways.map((way, i) => guarded(way, real[i]));

    try {
        ways.forEach((way, i) => actions[way] = ours[i]);
        // some properties take a new value without a word and keep the old one
        installed = ways.every((way, i) => actions[way] === ours[i]);
    } catch (e) {
        logger.error("Could not guard the friend buttons", e);
    }

    broken = !installed;
    if (installed) return;

    ways.forEach((way, i) => {
        try {
            if (actions[way] === ours[i]) actions[way] = real[i];
        } catch { /* with nothing fake on screen it passes everything on */ }
    });
}

let asked = false;

/** Put it in, and say so once it is. It is left in: with nothing fake it passes everything on */
export function guardButtons(ready?: () => void) {
    if (installed) return ready?.();
    if (ready) waiting.add(ready);

    if (asked) return;
    asked = true;

    waitFor(["addRelationship", "removeRelationship"], actions => {
        install(actions);
        if (!installed) return;

        for (const run of waiting) run();
        waiting.clear();
    });
}

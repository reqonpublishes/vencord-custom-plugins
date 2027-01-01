/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";

import { offList } from "../_shared/atLoad";
import { lookAt } from "../_shared/events";
import { askOfShare } from "../_shared/share";
import { hasStarted, onceStarted, storeNamed, whenStore } from "../_shared/stores";
import { force, isView, usable } from "./hub";
import { lookingPlain, lookNormal, lookPlain } from "./plain";

/** What is chosen for a share, read fresh each time */
const chosen = (): any => Settings.plugins.PluginHub ?? {};

/** The plugins this switched on for a share, so only those are switched back off after it. Null without one */
let raised: string[] | null = null;

/** The settings are told of a change whether Plugin Hub is on or not, and only one that is on looks after a share */
let watching = false;

const listeners = new Set<() => void>();

/** Told whenever protection starts or stops, begins to look plain, or is through with switching plugins */
export function onProtectionChange(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

function tell() {
    for (const listener of [...listeners]) listener();
}

/** Whether everything is held on right now because somebody else sees the screen */
export const isProtecting = () => raised !== null;

/** What was switched on for the share running now, and nothing when there is none */
export const raisedForShare = (): string[] => raised ?? [];

/** Whether your screen is shared through Discord right now */
export const isSharing = () => !!storeNamed("ApplicationStreamingStore")?.getCurrentUserActiveStream?.();

/**
 * Whether somebody else can see this screen: it is shared through Discord, or Streamer Mode is on, which
 * Discord switches on by itself when it sees OBS or another recorder running.
 */
const beingWatched = () => isSharing()
    || (chosen().streamerMode !== false && !!storeNamed("StreamerModeStore")?.enabled);

/**
 * Hold the Inspect and Hide plugins on while the screen is shown, and let go when it stops.
 *
 * Those you switched off are the ones that matter: off means the real friends and the real messages are
 * on screen. The fake ones are left as they are, as they have nothing to hide. What you switched off is
 * not rewritten, so the end of the share leaves everything as it was, and so does a restart in the
 * middle of one.
 *
 * Nothing says that it happened. That would be on the screen too.
 */
function check(): boolean {
    const want = chosen().shareProtection !== false && beingWatched();
    if (want === isProtecting()) return false;

    if (want) {
        const off = offList();
        raised = usable().filter(entry => isView(entry) && entry.section !== "fake" && off.includes(entry.plugin)).map(({ plugin }) => plugin);
        spread(raised, true);
    } else {
        spread(end(), false);
    }
    return true;
}

/** The share is over. Hands back what was held on for it, without what you switched on yourself meanwhile */
function end(): string[] {
    const mine = raised ?? [];
    raised = null;

    const off = offList();
    return mine.filter(name => off.includes(name));
}

/** Whether this share is to look like plain Discord, with nothing on screen that says otherwise */
export const isPlainShare = () => isProtecting() && chosen().sharePlain === true;

/** Switched on by you, on a right-click of yourself */
const isPlainByHand = () => watching && chosen().plain === true;

/** Tell the other plugins what this share asks of them, and look as plain as it is to look */
function settle() {
    const on = isProtecting();
    askOfShare({ hideButtons: on || isPlainByHand(), hideNew: on && chosen().hideNewWhileSharing === true });

    const isPlain = () => isPlainShare() || isPlainByHand();
    if (!isPlain()) lookNormal();
    else onceStarted(() => {
        if (!isPlain() || lookingPlain()) return;
        lookPlain();
        tell();
    });

    tell();
}

/** Whether it was shared the last time that was looked at */
let shared = false;

/**
 * Whether a share began or ended is looked at whenever Discord says anything about either. One that
 * begins with Streamer Mode on switches nothing, as that has all been done, and is still told of.
 */
function look() {
    const was = shared;
    shared = isSharing();

    if (check()) settle();
    else if (was !== shared) tell();
}

/** What is chosen for a share changed */
export function refresh() {
    if (!watching) return;
    check();
    settle();
}

/** Which run of switching is the current one, so a share that ends at once cancels its own start */
let turn = 0;

/** The order they are switched in: what gives most away goes first */
const FIRST = ["HideDMs", "HideFriends", "HideServers", "HideMessages"];
const orderOf = (name: string) => FIRST.indexOf(name) + 1 || FIRST.length + 1;

/**
 * Switch plugins one at a time, giving the window a turn between each. All at once, nothing could draw
 * until the last has finished.
 *
 * Not while Discord is still loading: nothing is on screen yet, and the first of it has to be right.
 */
function spread(names: string[], on: boolean) {
    const mine = ++turn;
    const waiting = [...names].sort((a, b) => orderOf(a) - orderOf(b));

    const next = () => {
        if (mine !== turn) return;

        const name = waiting.shift();
        if (!name) return tell();

        force(name, on);
        step();
    };
    // This is called from inside Discord telling its stores about the share, and switching plugins is
    // more telling of the same kind, which can't be started from in there
    const step = () => hasStarted() ? void setTimeout(next, 0) : next();

    step();
}

/** What says that somebody else can see this screen */
const WATCHED = ["ApplicationStreamingStore", "StreamerModeStore"];

let stops: (() => void)[] = [];

export function startProtection() {
    watching = true;

    stops = [
        ...WATCHED.map(name => whenStore(name, store => store.addChangeListener(look))),
        // Streamer Mode can be on from the last time. Looked at right before Discord draws anything
        lookAt(action => void (action.type === "CONNECTION_OPEN" && look()))
    ];

    look();
    if (isPlainByHand()) settle();
}

export function stopProtection() {
    watching = false;

    for (const stop of stops) stop();
    stops = [];
    for (const name of WATCHED) storeNamed(name)?.removeChangeListener(look);

    // As if the share had ended, and all at once: nothing of this is left running to finish it later
    turn++;
    for (const name of end()) force(name, false);
    settle();
}

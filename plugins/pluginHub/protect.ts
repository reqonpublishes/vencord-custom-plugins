/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Settings } from "@api/Settings";
import { Logger } from "@utils/Logger";

import { offList } from "../_shared/atLoad";
import { lookAt } from "../_shared/events";
import { askOfShare } from "../_shared/share";
import { hasStarted, onceStarted, storeNamed, whenStore } from "../_shared/stores";
import { force, isOn, isView, setOn, usable } from "./hub";
import { lookingPlain, lookNormal, lookPlain } from "./plain";

const logger = new Logger("PluginHub");

/** The protection settings, read fresh each time */
const opt = (): any => Settings.plugins.PluginHub ?? {};

/** The plugins this switched on for a share, so only those are switched back off after it */
let raised: string[] | null = null;

/** The plugins left alone during the share running now, as they were when last looked at */
let skipped: string[] = [];

/**
 * Whether Plugin Hub is running and so watching for shares.
 *
 * The settings below are told of changes whether or not it is, and a share must not be
 * taken hold of by a plugin that is switched off.
 */
let watching = false;

const listeners = new Set<() => void>();

/** Told whenever protection starts or stops, so the settings page can say so */
export function onProtectionChange(listener: () => void) {
    listeners.add(listener);
    return () => void listeners.delete(listener);
}

/** Whether everything is being held on right now because the screen is being shown */
export const isProtecting = () => raised !== null;

/** What was switched on for the share running now, and nothing when there is none */
export const raisedForShare = (): string[] => raised ?? [];

/**
 * Whether somebody else can see this screen.
 *
 * Two things say so. Sharing your screen or a window through Discord is one. The other is
 * Streamer Mode, which Discord switches on by itself when it sees OBS or another recorder
 * running - so recording outside Discord is caught the same way Discord catches it.
 */
const beingWatched = () => !!storeNamed("ApplicationStreamingStore")?.getCurrentUserActiveStream?.()
    || (opt().streamerMode !== false && !!storeNamed("StreamerModeStore")?.enabled);

/**
 * Hold every plugin on while the screen is shown, and let go when it stops.
 *
 * The plugins you had switched off are the ones that matter: off means the real friends list
 * and the real messages are on screen, which is exactly what should not be on a stream. They
 * are started for the length of the share and stopped again after it, and which ones you had
 * off is not rewritten - so ending the share, or Discord restarting in the middle of one,
 * leaves everything as you set it.
 *
 * Nothing is shown when it happens. A notice saying what was just hidden would be on the
 * stream too.
 */
export function check() {
    if (!watching) return;

    const want = opt().shareProtection !== false && beingWatched();
    if (want === isProtecting()) return;

    // Decided here, done a moment later. This is called from inside Discord telling its
    // stores about the share, and switching plugins is more telling of the same kind - which
    // cannot be started from in there, and is a lot to do in one go at the moment a stream
    // is trying to start.
    if (want) {
        // The ones that are off. Nothing is written down about these being switched: what
        // you chose stays exactly as you left it.
        const skip: string[] = opt().shareSkip ?? [];
        skipped = [...skip];
        raised = usable().filter(({ plugin }) => offList().includes(plugin) && !skip.includes(plugin)).filter(isView).map(entry => entry.plugin);

        askHideNew();
        spread(raised, true);
        if (opt().sharePlain) onceStarted(() => isProtecting() && lookPlain());
    } else {
        const mine = raised ?? [];
        raised = null;
        askHideNew();
        lookNormal();

        // Only the ones still meant to be off. Anything switched on by hand during the
        // share was a decision, and is left alone.
        release(mine.filter(name => offList().includes(name)));
    }

    mark();
    for (const listener of listeners) listener();
}

/**
 * Let go of what was held on for a share that is over.
 *
 * Asked to leave them on: then they are on, as if switched on by hand, and anything still
 * waiting to be started is started now rather than by a queue that has been called off.
 */
function release(names: string[], now = false) {
    if (opt().shareRestore === false) {
        cancel();
        for (const name of names) setOn(name, true);
    } else if (now) {
        cancel();
        for (const name of names) force(name, false);
    } else {
        spread(names, false);
    }
}

/** Which run of switching is the current one, so a share that ends at once cancels its own start */
let turn = 0;

/** What the current run has still to switch, so more can join it rather than replace it */
let waiting: string[] = [];

/** Call off whatever run is part way through */
function cancel() {
    turn++;
    waiting = [];
}

/** The order they are switched in: what gives most away goes first */
const FIRST = ["HideDMs", "HideFriends", "HideServers", "FakeNotifications", "HideMessages"];

/**
 * Switch plugins one at a time, giving the window a turn between each.
 *
 * All at once is everything each of them does on starting, back to back, with nothing able
 * to draw until the last has finished. One at a time is the same work and the window stays
 * alive through it. A share takes far longer than this to reach anybody's screen.
 *
 * Not while Discord is still loading: nothing is on screen yet, and the first of it has to be right.
 */
function spread(names: string[], on: boolean) {
    const mine = ++turn;
    waiting = [...names].sort((a, b) => (FIRST.indexOf(a) + 1 || 99) - (FIRST.indexOf(b) + 1 || 99));

    const next = () => {
        if (mine !== turn) return;

        const name = waiting.shift();
        if (!name) {
            for (const listener of listeners) listener();
            return;
        }

        try {
            force(name, on);
        } catch (e) {
            logger.error("Screen share protection could not switch " + name, e);
        }

        if (hasStarted()) setTimeout(next, 0);
        else next();
    };

    if (hasStarted()) setTimeout(next, 0);
    else next();
}

/** Ask the hide plugins to keep what turns up out of sight until the share is over, or not to */
function askHideNew() {
    askOfShare({ hideNew: isProtecting() && opt().hideNewWhileSharing === true });
}

/** Whether this page is taken out of the settings sidebar right now */
export const pageHidden = () => isProtecting() && (opt().shareHidePage === true || opt().sharePlain === true);

/** A protection setting changed: say again what is hidden, for a share already running */
export function refresh() {
    if (!watching) return;

    check();

    if (isProtecting()) {
        askHideNew();
        widen();

        // switched during a share: takes effect at once
        if (opt().sharePlain && !lookingPlain()) lookPlain();
        if (!opt().sharePlain && lookingPlain()) lookNormal();
    }

    mark();
    for (const listener of listeners) listener();
}

/**
 * A plugin taken off the skip list in the middle of a share is switched on for the rest of it.
 *
 * Only the ones just taken off, and only if they are off - so one you switched off by hand
 * during the share is not overruled by an unrelated change. One just put on the skip list is
 * left as it is until the share ends, which is when it would have been let go anyway.
 */
function widen() {
    const skip: string[] = opt().shareSkip ?? [];
    const freed = skipped.filter(name => !skip.includes(name));
    skipped = [...skip];

    const held = raised;
    if (!held || !freed.length) return;

    const more = usable()
        .filter(entry => isView(entry) && freed.includes(entry.plugin) && !isOn(entry.plugin) && !held.includes(entry.plugin))
        .map(entry => entry.plugin);
    if (!more.length) return;

    held.push(...more);

    // Joined onto whatever the share's start has still to do, rather than calling it off.
    spread([...waiting, ...more], true);
}

/** Ask the other plugins to keep their menu entries and buttons out of sight, unless Ctrl is held */
function mark() {
    askOfShare({ hideButtons: isProtecting() && opt().shareHideMenus !== false });
}

/** What says that somebody else can see this screen */
const WATCHED = ["ApplicationStreamingStore", "StreamerModeStore"];

let stops: (() => void)[] = [];

export function startProtection() {
    watching = true;

    stops = [
        ...WATCHED.map(name => whenStore(name, store => store.addChangeListener(check))),
        // Streamer Mode can be on from the last time. Looked at right before Discord draws anything
        lookAt(action => void (action.type === "CONNECTION_OPEN" && check()))
    ];

    check();
}

export function stopProtection() {
    watching = false;

    for (const stop of stops) stop();
    stops = [];
    for (const name of WATCHED) storeNamed(name)?.removeChangeListener(check);

    // Whatever a share's start has still to switch on is called off, so nothing is started
    // after this plugin has gone.
    cancel();
    lookNormal();

    // let go of whatever is being held, as if the share had ended - at once, since nothing of
    // this plugin's is left running to finish it later
    if (raised) {
        const mine = raised;
        raised = null;

        askHideNew();

        release(mine.filter(name => offList().includes(name)), true);
    }

    mark();
    for (const listener of listeners) listener();
}

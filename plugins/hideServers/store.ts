/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { GuildStore, IconUtils, SortedGuildStore } from "@webpack/common";

import { answersFor, leavingOut, redraw } from "../_shared/answers";
import { clearOldShare } from "../_shared/oldShare";
import { saved } from "../_shared/saved";
import { settings } from "./settings";

const logger = new Logger("HideServers");

const KEY = "HideServers_Hidden";

/** guildId -> the name it had when hidden, so the list of them reads as names */
let hidden = new Map<string, string>();

/** The list as it was, while it is being read again: what is out of sight stays so meanwhile */
let previous: Map<string, string> | null = null;
const inEffect = () => previous ?? hidden;

let styleEl: HTMLStyleElement | null = null;
let running = false;

export const isHidden = (guildId?: string | null) => !!guildId && inEffect().has(guildId);

/** Whether a server is out of sight right now: hidden, and not being shown for the moment */
export const isAway = (guildId?: string | null) => running && isHidden(guildId);

export const count = () => hidden.size;
export const names = () => [...hidden.entries()];

// ---------------------------------------------------------------- persistence

const disk = saved<[string, string][] | Record<string, string>>({
    key: KEY,
    logger,
    keeps: () => settings.store.persist,
    take(stored) {
        hidden = new Map([...(Array.isArray(stored) ? stored : Object.entries(stored)), ...hidden]);
    },
    current: () => [...hidden],
    clear() {
        previous ??= hidden;
        hidden = new Map();
    }
});

/** The list changed: save it, and draw it */
function save() {
    disk.save();
    changed();
}

/** What is wrong right now, for Reqord Settings. Empty when nothing is */
export const problem = () => disk.problem() || answers.problem();

export async function load() {
    await disk.load();

    await clearOldShare("HideServers_Known", logger, ids => {
        for (const id of ids) hidden.delete(id);
        disk.save();
    });

    previous = null;
    if (running) changed();
}

/** What is saved was replaced by a sync */
export function reload() {
    disk.invalidate();
    void load();
}

/** "Keep after restart" was switched on or off */
export const keepSaved = disk.keep;
export const forgetSaved = disk.forget;

// ---------------------------------------------------------------- other people's profiles

const answers = answersFor("HideServers");

/** Goes up whenever something else may be out of sight */
let version = 0;

/** Something else is out of sight now: draw the bar again, and any profile that is open */
function changed() {
    version++;
    paint();
    redraw("UserProfileStore");
}

/** A server off the bar would still be a Mutual Server on the profile of everybody in it */
const withoutHidden = leavingOut(() => version, one => isAway(one?.guild?.id ?? one?.id ?? one?.guildId));

// ---------------------------------------------------------------- the list on screen

/** Put on the row of every hidden server. One plain rule hides whatever carries it */
const GONE = "vc-chs-gone";
const MARKED = `.${GONE} { display: none !important; }`;

let observer: MutationObserver | null = null;
let watched: Element | null = null;
let recheck: ReturnType<typeof setInterval> | null = null;
let queued = false;

/** How many repaints a second is still Discord redrawing its bar rather than a loop */
const MOST_REPAINTS = 40;
let repaints = 0;
let windowBegan = 0;
/** Set once the marking has been given up on for this session */
let tripped = false;

const bar = () => document.querySelector('[data-list-id="guildsnav"]');
const itemFor = (id: string | number) => document.querySelector(`[data-list-item-id="guildsnav___${id}"]`);

/** The rows that should be off the bar right now */
function wanted(): Set<Element> {
    const rows = new Set<Element>();
    if (!running || !inEffect().size) return rows;

    for (const id of inEffect().keys()) {
        // A server on the bar, and the same server inside an open folder.
        const row = itemFor(id)?.closest('[class*="listItem"]');
        if (row) rows.add(row);
    }

    // A folder with nothing left showing in it is an empty box on the bar, so it goes too.
    try {
        for (const folder of (SortedGuildStore as any).getGuildFolders?.() ?? []) {
            const ids: string[] = folder?.guildIds ?? [];
            if (folder?.folderId == null || !ids.length || !ids.every(isHidden)) continue;

            const group = itemFor(folder.folderId)?.closest('[class*="folderGroup"]');
            if (group) rows.add(group);
        }
    } catch { /* the bar is still right without it, bar an empty folder */ }

    return rows;
}

/**
 * Take the hidden servers off the bar.
 *
 * Drawn out of the list rather than taken out of the client. A conversation can be closed
 * and handed back from what was written down; a server cannot - removing one takes its
 * channels, members and roles with it and leaves nothing to rebuild it from, so a hide would
 * only be undoable by restarting. Hiding the row leaves the server exactly as it is: still
 * joined, still receiving, still there the moment you show it again.
 *
 * The rows are found and marked rather than matched by a rule that reaches up from the
 * server's id. That rule needs :has, which makes the browser reconsider it whenever anything
 * under the bar changes - cheap for one server, and the dearest thing on the page for
 * thirty. A class on the row costs nothing to match and nothing while the bar sits still.
 */
function paint() {
    // Not drawn yet, as Discord starts: a rule is there before the bar is, so nothing hidden shows
    // for a moment first
    if (tripped || !bar()) return paintByRule();
    if (styleEl && styleEl.textContent !== MARKED) styleEl.textContent = MARKED;

    const rows = wanted();

    for (const row of document.querySelectorAll("." + GONE)) {
        if (!rows.has(row)) row.classList.remove(GONE);
    }
    for (const row of rows) {
        if (!row.classList.contains(GONE)) row.classList.add(GONE);
    }

    watch();
}

/**
 * The slower way of doing the same thing, for while there is no bar to mark, and for the day
 * marking the rows goes wrong.
 *
 * One rule that reaches up from each hidden server's id to its row. It needs nothing kept in
 * step with the page, so it cannot get into an argument with whatever else is changing the
 * bar - which is the one way the marking above could.
 */
function paintByRule() {
    if (!styleEl) return;

    const rules = [`.${GONE}`];
    if (running) {
        for (const id of inEffect().keys()) rules.push(`[class*="listItem"]:has([data-list-item-id="guildsnav___${id}"])`);

        try {
            for (const folder of (SortedGuildStore as any).getGuildFolders?.() ?? []) {
                const ids: string[] = folder?.guildIds ?? [];
                if (folder?.folderId == null || !ids.length || !ids.every(isHidden)) continue;

                rules.push(`[class*="folderGroup"]:has([data-list-item-id="guildsnav___${folder.folderId}"])`);
            }
        } catch { /* the bar is still right without it, bar an empty folder */ }
    }

    const text = rules.join(",\n") + " { display: none !important; }";
    if (styleEl.textContent !== text) styleEl.textContent = text;
}

/** Mark again, once, after whatever is changing the bar has finished changing it */
function repaintSoon() {
    if (queued || tripped) return;

    // Marking a row is itself a change to the bar, so this is told about its own work. It
    // settles at once when nothing else is involved. If something else keeps undoing it, the
    // two would go round for ever and take the window with them - so a run of repaints far
    // past anything a real redraw causes ends the watching, and the rule takes over.
    const now = performance.now();
    if (now - windowBegan > 1000) {
        windowBegan = now;
        repaints = 0;
    }
    if (++repaints > MOST_REPAINTS) {
        tripped = true;
        observer?.disconnect();
        observer = null;
        watched = null;
        paintByRule();
        return;
    }

    queued = true;
    queueMicrotask(() => {
        queued = false;
        if (running) paint();
    });
}

/**
 * Keep the marks on as Discord redraws the bar.
 *
 * A folder opening adds rows that were not there to mark, and React writing a row's classes
 * again takes ours off with them. Both are changes inside the bar, so the bar is the only
 * thing watched, and only while something is hidden.
 */
function watch() {
    const nav = running && inEffect().size && !tripped ? bar() : null;
    if (nav === watched && (!nav || observer)) return;

    observer?.disconnect();
    observer = null;
    watched = nav;
    if (!nav) return;

    observer = new MutationObserver(repaintSoon);
    observer.observe(nav, { childList: true, subtree: true, attributes: true, attributeFilter: ["class"] });
}

export function start() {
    // Once: a second start would add a second sheet and a second timer, and stop only knows
    // how to take away one of each.
    if (running) return;
    running = true;

    styleEl = document.createElement("style");
    styleEl.id = "vc-chs-hidden";
    document.head.append(styleEl);

    answers.change("UserProfileStore", "getMutualGuilds", withoutHidden);
    changed();

    // The bar does not exist yet when Discord is still loading, and is built again if the
    // whole interface is. Looked for now and then, which costs nothing once it is found.
    recheck = setInterval(() => {
        if (inEffect().size && !watched?.isConnected) paint();
    }, 500);
}

export function stop() {
    if (!running) return;
    running = false;

    if (recheck) clearInterval(recheck);
    recheck = null;

    observer?.disconnect();
    observer = null;
    watched = null;

    for (const row of document.querySelectorAll("." + GONE)) row.classList.remove(GONE);
    styleEl?.remove();
    styleEl = null;

    answers.giveBack();
    changed();
}

// ---------------------------------------------------------------- hiding and showing

export function nameOf(guildId: string): string {
    return (GuildStore.getGuild(guildId) as any)?.name ?? hidden.get(guildId) ?? guildId;
}

/** A hidden server as the settings list draws it */
export function infoOf(guildId: string): { name: string; image: string | null; detail: string; } {
    const guild: any = GuildStore.getGuild(guildId);
    if (!guild) return { name: hidden.get(guildId) || guildId, image: null, detail: "Not loaded on this device" };

    let image: string | null = null;
    try {
        image = guild.icon ? IconUtils.getGuildIconURL({ id: guild.id, icon: guild.icon, size: 64 }) ?? null : null;
    } catch { /* no icon is fine: the row falls back to the first letter */ }

    return { name: guild.name, image, detail: "Still joined · hidden from the server list" };
}

export function hideServer(guildId: string) {
    hidden.set(guildId, nameOf(guildId));
    save();
}

export function showServer(guildId: string) {
    if (hidden.delete(guildId)) save();
}

/** Every server at once, bar the one you are standing in */
export function hideAll(except?: string | null) {
    let ids: string[] = [];
    try {
        ids = (SortedGuildStore as any).getFlattenedGuildIds?.() ?? Object.keys(GuildStore.getGuilds());
    } catch {
        ids = Object.keys(GuildStore.getGuilds());
    }

    for (const id of ids) if (id !== except && !hidden.has(id)) hidden.set(id, nameOf(id));
    save();
}

export function showAll() {
    hidden = new Map();
    save();
}

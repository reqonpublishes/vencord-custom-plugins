/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { get, update } from "@api/DataStore";
import { Logger } from "@utils/Logger";

import { Adapter, ADAPTERS, overlay } from "./adapters";
import { merge, oneFakeEach, same } from "./merge";
import { isKept, isPluginEnabled, settings } from "./settings";
import { Changed, codeOf, fetchShelf, isCode, recordOf, sendShelf, Shelf } from "./shelf";

const logger = new Logger("CloudSync");

/**
 * Only the plugins you asked to share, and only the ones enabled in Vencord.
 *
 * A plugin switched off on Vencord's Plugins page is left out in both directions: nothing of
 * its is sent, and nothing is written for it, so what the cloud holds for it stays as the
 * other device left it. One that is only paused from Additional Settings still counts - it
 * is still yours, just not being applied.
 */
function picked(): Adapter[] {
    return ADAPTERS.filter(adapter => settings.store[adapter.option ?? adapter.shelfKey] !== false && isPluginEnabled(adapter.plugin));
}

/**
 * The picked ones that keep what they hold on disk.
 *
 * One with "Keep after restart" off is left out both ways, and said to be: it never reads
 * the disk, so what was fetched for it would be reported as synced while nothing changed.
 */
const chosen = () => picked().filter(adapter => isKept(adapter.plugin));

/** Picked, but left out because "Keep after restart" is off for them */
const notKept = () => picked().filter(adapter => !isKept(adapter.plugin)).map(adapter => adapter.label);

function code(): string {
    const held = codeOf(settings.store.link ?? "");
    if (!held) throw new Error("No sync code yet - make one first");
    if (!isCode(held)) throw new Error("A sync code is 16 to 80 letters or numbers");

    return held;
}

/** The buttons are in two places, and two syncs at once would work from each other's leftovers */
let busy = false;

async function alone<T>(run: () => Promise<T>): Promise<T> {
    if (busy) throw new Error("A sync is already going");

    busy = true;
    try {
        return await run();
    } finally {
        busy = false;
    }
}

/** How a part is told apart from the others: two plugins can share a record */
const partOf = (adapter: Adapter) => adapter.option ?? adapter.shelfKey;

/**
 * What each part was when this computer and the cloud last agreed, which is how a later sync
 * tells what was added from what was taken off - see merge.ts. Only good for one code.
 */
const BASE_KEY = "CloudSync_Base";

interface Base {
    code: string;
    parts: Record<string, Record<string, any>>;
}

async function readBase(where: string): Promise<Base["parts"]> {
    const held = await get<Base>(BASE_KEY);
    return held?.code === where ? recordOf(held.parts) ?? {} : {};
}

async function saveBase(where: string, parts: Base["parts"]) {
    try {
        await update<Base>(BASE_KEY, held => ({ code: where, parts: { ...held?.code === where && held.parts, ...parts } }));
    } catch (e) {
        // The sync itself is done. With an older one to go by, the next keeps something that
        // was taken off rather than losing anything.
        logger.error("Could not remember this sync", e);
    }
}

/** How many times a send is redone because another device got in first */
const TRIES = 4;

/** Read the shelf, change it and send it back - from the start again if it changed meanwhile */
async function changeShelf<T>(where: string, change: (shelf: Shelf) => Promise<{ next: Shelf; result: T; }>) {
    for (let tries = 1; ; tries++) {
        const { shelf, rev } = await fetchShelf(where);
        const { next, result } = await change(shelf);

        try {
            return { at: await sendShelf(where, { ...next, from: "desktop", merges: true }, rev), next, result };
        } catch (e) {
            if (!(e instanceof Changed) || tries === TRIES) throw e;
        }
    }
}

/** Save one part here and have its plugin show it. Says whether there was anything to save */
async function apply(adapter: Adapter, held: Record<string, any>): Promise<boolean> {
    if (!await adapter.write(held)) return false;

    // Straight after its own write, so there is next to no gap in which a change made here
    // could save the old list over the new one.
    restart([adapter.plugin]);
    return true;
}

const couldNotSave = (failed: string[], saved: string[]) =>
    new Error(`Could not save ${failed.join(", ")}.` + (saved.length ? ` Synced ${saved.join(", ")}.` : ""));

/**
 * Put this computer and the cloud together, keeping what each of them changed.
 *
 * The cloud is sent the result before anything is saved here. If it stops in between, the
 * next sync finds the cloud ahead and carries on from there.
 */
export const syncNow = () => alone(async (): Promise<{ at: string | null; synced: string[]; skipped: string[]; }> => {
    const where = code();
    const base = await readBase(where);

    const { at, next, result: parts } = await changeShelf(where, async shelf => {
        const plugins = { ...shelf.plugins };
        const parts: { adapter: Adapter; ours: Record<string, any>; }[] = [];

        for (const adapter of chosen()) {
            const ours = await adapter.read() ?? {};
            const theirs = recordOf(plugins[adapter.shelfKey]);
            if (!theirs && !Object.keys(ours).length) continue;

            const merged = merge(shelf.merges ? base[partOf(adapter)] : null, ours, theirs ?? {});
            plugins[adapter.shelfKey] = adapter.plugin === "FakeFriends" ? oneFakeEach(merged, ours) : merged;
            parts.push({ adapter, ours });
        }

        return { next: { ...shelf, plugins }, result: parts };
    });

    const synced: string[] = [];
    const failed: string[] = [];
    const agreed: Base["parts"] = {};

    for (const { adapter, ours } of parts) {
        const cloud = next.plugins[adapter.shelfKey];

        try {
            // Sending takes a moment, and something may have been changed here meanwhile. It
            // is kept, and goes up with the next sync.
            const now = await adapter.read() ?? {};
            const changed = same(now, ours) ? cloud : merge(ours, now, cloud);
            const names = (adapter.fields ?? Object.keys(changed)).filter(name => name in changed);

            if (names.some(name => !same(changed[name], now[name]))) await apply(adapter, changed);

            agreed[partOf(adapter)] = cloud;
            synced.push(adapter.label);
        } catch (e) {
            logger.error("Could not save what was synced for " + adapter.label, e);
            failed.push(adapter.label);
        }
    }

    await saveBase(where, agreed);
    if (failed.length) throw couldNotSave(failed, synced);

    return { at, synced, skipped: notKept() };
});

/**
 * Put what this client has onto the shelf.
 *
 * What is already there is read first. Everything this client owns is replaced outright, so
 * something unhidden here does not come back on the next fetch - and everything it does not
 * own is left exactly as the phone wrote it.
 */
export const sendUp = () => alone(async (): Promise<{ at: string | null; sent: string[]; skipped: string[]; }> => {
    const where = code();

    const { at, next, result: sent } = await changeShelf(where, async shelf => {
        const plugins = { ...shelf.plugins };
        const sent: Adapter[] = [];

        for (const adapter of chosen()) {
            const ours = await adapter.read();
            if (!ours) continue;

            // Onto what is being sent rather than what was fetched: two plugins can share a record
            plugins[adapter.shelfKey] = overlay(recordOf(plugins[adapter.shelfKey]) ?? {}, ours);
            sent.push(adapter);
        }

        return { next: { ...shelf, plugins }, result: sent };
    });

    await saveBase(where, Object.fromEntries(sent.map(adapter => [partOf(adapter), next.plugins[adapter.shelfKey]])));
    return { at, sent: sent.map(adapter => adapter.label), skipped: notKept() };
});

/**
 * Take what is on the shelf and make this client match it.
 *
 * Each plugin is restarted afterwards rather than asked to reload: stopping and starting is
 * the lifecycle Vencord itself uses when you toggle one, so it reads its storage again on
 * the way up and everything it registered on the way down is rebuilt. Without it the new
 * data sits on disk while the old data is still on screen.
 */
export const bringDown = () => alone(async (): Promise<{ at: string | null; applied: string[]; skipped: string[]; }> => {
    const where = code();
    const { at, shelf } = await fetchShelf(where);

    const applied: string[] = [];
    const failed: string[] = [];
    const agreed: Base["parts"] = {};

    for (const adapter of chosen()) {
        const held = recordOf(shelf.plugins[adapter.shelfKey]);
        if (!held) continue;

        try {
            // Nothing of this plugin's in it: left exactly as it is, and not said to be synced
            if (!await apply(adapter, held)) continue;

            applied.push(adapter.label);
            agreed[partOf(adapter)] = held;
        } catch (e) {
            // One that cannot be saved is no reason to leave out the rest. Each is written in
            // one go, so a failed one still has what it had.
            logger.error("Could not save what was fetched for " + adapter.label, e);
            failed.push(adapter.label);
        }
    }

    await saveBase(where, agreed);
    if (failed.length) throw couldNotSave(failed, applied);

    return { at, applied, skipped: notKept() };
});

function restart(names: string[]) {
    // Through the global rather than imported - importing the plugin manager from a plugin
    // is a circular dependency, and Vencord's own commons dodge it the same way.
    const PM: any = (window as any).Vencord?.Plugins;
    if (!PM?.plugins) return;

    for (const name of names) {
        const plugin = PM.plugins[name];
        if (!plugin) continue;

        try {
            // Stopped with what it was holding, so the screen goes back to how Discord has
            // it - and only then told that the saved copy is new, so starting reads that.
            const running = !!plugin.started;
            if (running) PM.stopPlugin(plugin);

            plugin.dataChanged?.();
            if (running) PM.startPlugin(plugin);
        } catch (e) {
            logger.error("Could not restart " + name + " after a fetch", e);
        }
    }
}

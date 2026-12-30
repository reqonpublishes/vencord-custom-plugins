/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";

import { clearOldShare } from "./oldShare";
import { saved } from "./saved";

interface Options {
    key: string;
    logger: Logger;
    /** Whether the list is kept on disk at all - "Keep after restart" */
    keeps(): boolean;
    /** Something else is on the list now: these, or anything after it was read again */
    changed(ids?: string[]): void;
    /** Where an older version noted what it hid for a screen share. Those come off the list */
    oldShare?: string;
}

/**
 * A list of what you hid, kept on disk.
 *
 * Each is there by its id, with something to know it by once Discord no longer does, such as its
 * name. The list only says what you hid. What is out of sight because of it is up to the plugin.
 */
export function hiddenList<T>({ key, logger, keeps, changed, oldShare }: Options) {
    let list = new Map<string, T>();

    /** The list as it was, while it is being read again: what is out of sight stays so meanwhile */
    let previous: Map<string, T> | null = null;

    /** Taken off since the last read began, so what that brings does not put them back on */
    const off = new Set<string>();

    const disk = saved<[string, T][] | Record<string, T>>({
        key,
        logger,
        keeps,
        take(stored) {
            list = new Map([...(Array.isArray(stored) ? stored : Object.entries(stored)), ...list]);
            for (const id of off) list.delete(id);
        },
        current: () => [...list],
        clear() {
            previous ??= list;
            list = new Map();
            off.clear();
        }
    });

    async function read() {
        await disk.load();
        if (oldShare) {
            await clearOldShare(oldShare, logger, ids => {
                for (const id of ids) list.delete(id);
                disk.save();
            });
        }

        previous = null;
        changed();
    }

    /** Read once. Whoever asks for it again waits for that same time */
    let reading: Promise<void> | null = null;
    const load = () => reading ??= read();

    /** What these say from now on, or nothing to take them off. Hands back how to undo exactly that */
    function put(ids: string[], what: (id: string) => T | undefined): () => void {
        if (!ids.length) return () => { };
        const before = new Map(ids.map(id => [id, list.get(id)]));

        for (const id of ids) {
            const next = what(id);
            if (next !== undefined) {
                list.set(id, next);
                off.delete(id);
                continue;
            }

            list.delete(id);
            previous?.delete(id);
            off.add(id);
        }

        disk.save();
        changed(ids);
        return () => void put(ids, id => before.get(id));
    }

    return {
        has: (id?: string | null) => !!id && (list.has(id) || !!previous?.has(id)),
        get: (id: string) => list.get(id),
        ids: () => [...list.keys()],
        size: () => list.size,

        add: put,
        remove: (ids: string[]) => put(ids, () => undefined),

        load,
        /** What is saved was replaced by a sync */
        reload() {
            disk.invalidate();
            reading = null;
            void load();
        },

        /** "Keep after restart" was switched on or off */
        keep: (next: boolean) => next ? disk.keep() : disk.forget(),

        /** What is wrong with reading or saving right now, for Reqord Settings. Empty when nothing is */
        problem: disk.problem
    };
}

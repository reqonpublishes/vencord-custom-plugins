/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { del, get, set } from "@api/DataStore";
import { Logger } from "@utils/Logger";

/** How long to wait before each new try, in ms. The last one repeats for reads */
const WAITS = [250, 1000, 5000, 15_000];

/**
 * Keep trying something until it works or is no longer wanted.
 *
 * Says whether it worked. A failure is never taken for an empty answer: that is what would
 * let the next save write an empty list over everything that could not be read.
 */
export async function tryUntil(what: string, logger: Logger, wanted: () => boolean, attempt: () => Promise<void>, failed?: () => void): Promise<boolean> {
    for (let tries = 0; wanted(); tries++) {
        try {
            await attempt();
            return true;
        } catch (e) {
            if (!wanted()) return false;

            // the first few say what is wrong; after that it is the same thing every 15 seconds
            if (tries < WAITS.length) logger.error(`Could not read ${what}, trying again`, e);
            failed?.();
            await new Promise(resolve => setTimeout(resolve, WAITS[Math.min(tries, WAITS.length - 1)]));
        }
    }

    return false;
}

interface Options<T> {
    key: string;
    logger: Logger;
    /** whether it is kept on disk at all - "Keep after restart" */
    keeps(): boolean;
    /** read what is saved, for a plugin that has an older key to look under too */
    read?(): Promise<T | null | undefined>;
    /**
     * Add what was saved to what is in memory. Memory only ever holds changes made since the
     * read began, so wherever both have something, memory's is the newer one. Can be called
     * again after failing part way, so it has to be safe to repeat.
     */
    take(stored: T): void;
    /** what to save: everything, as it is now */
    current(): T;
    /** empty what is in memory, because what is saved was replaced */
    clear(): void;
}

/**
 * Something a plugin keeps on disk.
 *
 * Read once, then trusted, and never written before it has been read. A change made while the
 * read is still going is kept and saved with the rest as soon as it is done.
 */
export function saved<T>({ key, logger, keeps, read = () => get<T>(key), take, current, clear }: Options<T>) {
    let loaded = false;
    let loading: Promise<void> | null = null;

    /** Goes up when what is saved is replaced, so a read or a save from before it is dropped */
    let round = 0;
    /** Goes up on every write, so only the newest one is tried again */
    let writes = 0;

    let queued = false;
    let dirty = false;
    let trouble = "";

    /** A start that comes while a read is going waits for that same read */
    function load(): Promise<void> {
        if (loaded) return Promise.resolve();
        if (loading) return loading;

        const mine = round;
        const wanted = () => mine === round;

        return loading = (async () => {
            // Nothing on disk to read when it is not being kept, and what is in memory is the
            // only copy there is. Switched off during the wait, the same goes.
            await tryUntil(key, logger, () => wanted() && keeps(), async () => {
                const stored = await read();
                if (wanted() && keeps() && stored != null) take(stored);
            }, () => void (trouble = "Saved data could not be read. Trying again."));

            // replaced meanwhile: whoever is waiting wants the new one
            if (!wanted()) return load();

            loaded = true;
            loading = null;
            trouble = "";
            if (dirty) save();
        })();
    }

    function write(tries = 0) {
        if (!loaded || !keeps()) return;

        dirty = false;
        const mine = ++writes;

        (async () => set(key, current()))().then(
            () => {
                if (mine === writes) trouble = "";
            },
            e => {
                logger.error(`Could not save ${key}`, e);
                if (mine !== writes) return;

                trouble = "Your latest changes could not be saved.";
                if (tries < WAITS.length) setTimeout(() => mine === writes && write(tries + 1), WAITS[tries]);
            }
        );
    }

    /**
     * Save, once, after whatever is making changes has finished: a change to fifty things asks
     * fifty times. Before the read is done it waits for that instead.
     */
    function save() {
        dirty = true;
        if (!keeps()) return;
        if (!loaded) return void load();
        if (queued) return;

        queued = true;
        const mine = round;
        queueMicrotask(() => {
            queued = false;
            if (mine === round) write();
        });
    }

    /**
     * What is saved was replaced - a sync from the cloud. Read again straight away rather than
     * at the next start: a plugin that is off can still be changed from its settings, and that
     * has to be a change to the new list. A save still waiting is of the old one, so it goes.
     */
    function invalidate() {
        if (!keeps()) return;

        round++;
        writes++;
        loaded = false;
        loading = null;
        dirty = false;
        trouble = "";
        clear();
        void load();
    }

    /** "Keep after restart" was switched on: save what there is now, not at the next change */
    function keep() {
        // after the setting itself has changed
        setTimeout(save, 0);
    }

    /** "Keep after restart" was switched off: nothing is left behind on disk */
    function forget() {
        writes++;
        trouble = "";
        del(key).catch(e => logger.error(`Could not delete ${key}`, e));
    }

    return {
        load,
        save,
        invalidate,
        keep,
        forget,
        isLoaded: () => loaded,
        /** What is wrong with reading or saving right now, for Additional Settings. Empty when nothing is */
        problem: () => trouble
    };
}

export type Saved = ReturnType<typeof saved>;

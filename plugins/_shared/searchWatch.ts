/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";
import { waitFor } from "@webpack";

interface Search {
    query: Record<string, any>;
    offset: number;
}

/** What the search about to start asks for, from the moment Discord works it out */
let next: Search | null = null;

/** The plugins that have been told of it */
let told = new Set<string>();

let watching = false;

/**
 * Learn what each search asks for.
 *
 * Discord's search says only which searches started, not what they ask for - and that is all
 * that tells which results something made up or rewritten belongs among. Discord works the
 * search out from what was typed and hands it to whoever asked for the search, the moment
 * before it says the search started. Each search is asked for through here, so that is where
 * it is listened for. Nothing about the search itself changes.
 */
export function watchSearches() {
    if (watching) return;
    watching = true;

    waitFor(m => typeof m?.fetchTabMessages === "function" && typeof m?.fetchMessages === "function", actions => {
        for (const key of ["fetchTabMessages", "fetchMessages"]) {
            const real = actions[key];
            actions[key] = function (this: any, opts: any) {
                try {
                    const offset = Number(opts?.pagination?.offset) || 0;
                    const theirs = opts?.onFetchStart;
                    opts = {
                        ...opts,
                        onFetchStart(started: any) {
                            if (started?.searchQuery) {
                                next = { query: { ...started.searchQuery }, offset };
                                told = new Set();
                            }
                            return theirs?.(started);
                        }
                    };
                } catch (e) {
                    new Logger("Search").error("Could not listen to a search", e);
                }
                return real.apply(this, [opts, ...[...arguments].slice(1)]);
            };
        }
    });
}

/** At a search's start, what it asked for and which page. Once for each plugin, and null when it was not heard */
export function searchStarted(plugin: string): Search | null {
    if (told.has(plugin)) return null;

    told.add(plugin);
    return next;
}

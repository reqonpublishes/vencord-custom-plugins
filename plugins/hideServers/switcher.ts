/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";

import { settings } from "./settings";
import { count, isHidden } from "./store";

const logger = new Logger("HideServers");

let running = false;
export const setSwitcher = (on: boolean) => void (running = on);

/**
 * Take hidden servers, and the channels in them, out of what the quick switcher (Ctrl+K) found.
 *
 * Done to the results before Discord works out which one is selected, not as they are drawn:
 * it picks by place in the list, so leaving rows out of the drawing alone would have Enter
 * open something other than the row that is lit up. The list itself is changed, as Discord
 * does when it puts a heading on top.
 *
 * A channel hidden by itself is left in. Only the channel list leaves those out.
 */
export function leaveOutHidden(results: any) {
    if (!running || !settings.store.switcher || !count() || !Array.isArray(results)) return;

    try {
        const kept = results.filter(({ record }) => !isHidden(record?.id) && !isHidden(record?.guild_id));
        if (kept.length === results.length) return;

        // a heading with nothing left under it goes as well
        const isHeading = (result: any) => result?.type === "HEADER";
        const out = kept.filter((result, i) => !isHeading(result) || (i + 1 < kept.length && !isHeading(kept[i + 1])));

        results.splice(0, results.length, ...out);
    } catch (e) {
        logger.error("Could not take hidden servers out of the quick switcher", e);
    }
}

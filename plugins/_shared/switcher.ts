/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Logger } from "@utils/Logger";

const logger = new Logger("QuickSwitcher");

/**
 * Where the quick switcher (Ctrl+K) settles on its results, before it picks the selected one.
 *
 * A plugin with this patch has a `leaveOutHidden(results, typed)` of its own. More than one can have
 * it: each goes in after the last. Made anew for each, because Vencord writes the plugin's name in.
 */
export const switcherPatch = () => ({
    find: 'static displayName="QuickSwitcherStore"',
    replacement: {
        match: /(?<=\i=(\i);(?:Vencord\.Plugins\.plugins\["\w+"\]\.\w+\(\i,\i\);)*)(?=var \i=\1,\i=(\i);switch\(\i\)\{case \i\.\i\.USER_GLOBAL:)/,
        replace: "$self.leaveOutHidden($1,$2);"
    }
});

const isHeading = (result: any) => result?.type === "HEADER";

/**
 * Take results out of what the quick switcher found.
 *
 * Done to the results before Discord works out which one is selected, not as they are drawn: it
 * picks by place in the list, so leaving rows out of the drawing alone would have Enter open
 * something other than the row that is lit up. The list itself is changed, as Discord does when it
 * puts a heading on top.
 */
export function leaveOutResults(results: any, gone: (result: any) => boolean) {
    if (!Array.isArray(results)) return;

    try {
        const kept = results.filter(result => isHeading(result) || !gone(result));
        if (kept.length === results.length) return;

        // A heading with nothing left under it goes as well
        results.splice(0, results.length, ...kept.filter((result, i) => !isHeading(result) || (i + 1 < kept.length && !isHeading(kept[i + 1]))));
    } catch (e) {
        logger.error("Could not leave hidden results out", e);
    }
}

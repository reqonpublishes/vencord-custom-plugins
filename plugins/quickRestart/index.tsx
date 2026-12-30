/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { migratePluginSettings } from "@api/Settings";
import definePlugin, { StartAt } from "@utils/types";

/** Set once a restart was asked for: this window is on its way out */
let restarting = false;

/** When Discord was on screen after it loaded, or 0 while it is not yet */
let drawnAt = 0;

function noteWhenDrawn() {
    const watcher = new MutationObserver(look);
    watcher.observe(document, { childList: true, subtree: true });

    function look() {
        if (!document.querySelector('[data-list-id="guildsnav"]')) return;
        drawnAt = Date.now();
        watcher.disconnect();
    }
    look();
}

/**
 * Ctrl+R and Ctrl+Shift+R, caught before Discord sees them.
 *
 * Discord's own way downloads the whole app again. This keeps what it already has, and everything
 * still starts anew: 3 to 4 seconds on PTB, where that took 17 or more. Pressed again while Discord is
 * loading, or just after it is back, it does nothing, or each press would start it all over.
 */
function onKeyDown(event: KeyboardEvent) {
    if (!event.ctrlKey || event.altKey || event.metaKey || event.key.toLowerCase() !== "r") return;

    event.preventDefault();
    event.stopPropagation();
    if (event.repeat || restarting || !drawnAt || Date.now() - drawnAt < 1500) return;

    restarting = true;
    location.reload();
}

migratePluginSettings("QuickRestart", "CustomPluginQuickRestart", "CustomQuickRestart");

export default definePlugin({
    name: "QuickRestart",
    description: "Ctrl+R restarts Discord much faster",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // At once, so Ctrl+R pressed while Discord is still loading is caught too
    startAt: StartAt.Init,

    start() {
        window.addEventListener("keydown", onKeyDown, true);
        noteWhenDrawn();
    },

    stop() {
        window.removeEventListener("keydown", onKeyDown, true);
    }
});

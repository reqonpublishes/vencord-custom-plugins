/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import definePlugin, { StartAt } from "@utils/types";

import { onceStarted } from "../_shared/stores";
import { applyOffList } from "./hub";
import { isProtecting, onProtectionChange, raisedForShare, startProtection, stopProtection } from "./protect";
import { ACCOUNT_MENU, endShowing, quickToggles } from "./quick";
import { sayChoices, settings } from "./settings";
import { addSection, removeSection } from "./sidebar";

let running = false;
let unwatch = () => { };

export default definePlugin({
    name: "PluginHub",
    description: "All of these plugins in one place: Reqord Settings",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,
    // Streamer Mode can be on as Discord starts, and what is hidden has to be then too
    startAt: StartAt.Init,

    settings,

    // Show Hidden goes in its right-click menu on your account, next to the options that are always there
    dependencies: ["AccountPanelServerProfile"],

    contextMenus: {
        [ACCOUNT_MENU]: quickToggles
    },

    start() {
        running = true;
        addSection();
        sayChoices();
        unwatch = onProtectionChange(() => isProtecting() && endShowing());
        startProtection();
        onceStarted(() => running && applyOffList(raisedForShare()));
    },

    stop() {
        running = false;
        stopProtection();
        unwatch();
        sayChoices(false);
        removeSection();
    }
});

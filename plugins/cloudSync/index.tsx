/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { migratePluginSettings } from "@api/Settings";
import definePlugin from "@utils/types";

import { settings } from "./settings";
import { codeOf } from "./shelf";
import { SyncPanel } from "./SyncPanel";

migratePluginSettings("CloudSync", "CustomPluginSync");

export default definePlugin({
    name: "CloudSync",
    description: "Sync these plugins with your phone",
    authors: [{ name: "reqon", id: 497562304498368513n }],
    enabledByDefault: true,

    settings,

    /** What is on the Sync page in Reqord Settings */
    hubPage: SyncPanel,

    start() {
        // Older versions kept the whole link. Only the code at its end is needed
        settings.store.link = codeOf(settings.store.link);
    }
});

/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings, Settings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { ADAPTERS, partOf } from "./adapters";
import { SyncPanel } from "./SyncPanel";

/** Whether Vencord has a plugin switched on. Without that there is nothing of it to sync */
export const isPluginEnabled = (name: string) => !!Settings.plugins[name]?.enabled;

/** Whether each thing is synced, all of it to start with */
const parts: Record<string, { type: OptionType.CUSTOM; default: boolean; }> =
    Object.fromEntries(ADAPTERS.map(adapter => [partOf(adapter), { type: OptionType.CUSTOM, default: true }]));

/** All of it is set on the Sync page */
export const settings = definePluginSettings({
    sync: {
        type: OptionType.COMPONENT,
        component: SyncPanel
    },
    // The sync code. It was a whole link once, and is still called that
    link: { type: OptionType.CUSTOM, default: "" },
    lastSync: { type: OptionType.CUSTOM, default: null as { at: number; } | null },
    ...parts
});

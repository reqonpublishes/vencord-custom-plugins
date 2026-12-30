/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { SettingsTab, wrapTab } from "@components/settings/tabs/BaseTab";

import { pluginOf } from "../hub";

/** Nothing on it happens by itself, so there is nothing to switch off */
function Sync() {
    const { hubPage: Panel } = pluginOf("CloudSync");
    return <SettingsTab><Panel /></SettingsTab>;
}

export const SyncPage = wrapTab(Sync, "Sync");

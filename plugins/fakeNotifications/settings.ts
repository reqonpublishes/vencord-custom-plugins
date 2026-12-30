/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { CountsPanel } from "./CountsPanel";

export const settings = definePluginSettings({
    counts: {
        type: OptionType.COMPONENT,
        component: CountsPanel
    },
    // How far each badge is moved from the real number. Null leaves it alone
    friends: { type: OptionType.CUSTOM, default: null as number | null },
    requests: { type: OptionType.CUSTOM, default: null as number | null }
});

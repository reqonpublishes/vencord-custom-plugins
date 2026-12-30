/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import type { Rank } from "./powers";
import { RankPicker } from "./RankPicker";

export const settings = definePluginSettings({
    ranks: {
        type: OptionType.COMPONENT,
        component: RankPicker
    },
    rank: { type: OptionType.CUSTOM, default: "trial" as Rank },
    showLocked: {
        type: OptionType.BOOLEAN,
        displayName: "Show locked actions",
        description: "Greyed out, with the rank they need",
        default: true
    }
});

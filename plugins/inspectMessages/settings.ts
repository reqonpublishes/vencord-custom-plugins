/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { EditedPanel } from "./EditedPanel";

export const settings = definePluginSettings({
    list: {
        type: OptionType.COMPONENT,
        component: EditedPanel
    }
});

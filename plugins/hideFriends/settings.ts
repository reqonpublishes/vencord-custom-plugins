/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { HiddenList } from "./HiddenList";
import { hasImplicit, paintImplicit } from "./store";

export const settings = definePluginSettings({
    list: {
        type: OptionType.COMPONENT,
        component: HiddenList
    },
    hideImplicit: {
        type: OptionType.BOOLEAN,
        displayName: "Hide the Implicit tab",
        description: "The one next to All in Friends",
        default: true,
        // Only there with Vencord's ImplicitRelationships
        hidden: () => !hasImplicit(),
        // after the setting itself has changed
        onChange: () => setTimeout(paintImplicit, 0)
    }
});

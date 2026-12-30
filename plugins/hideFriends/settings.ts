/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

import { menuChips } from "../_shared/ui";
import { HiddenList } from "./HiddenList";
import { forgetSaved, keepSaved, paintImplicit } from "./store";

export const settings = definePluginSettings({
    menus: {
        type: OptionType.COMPONENT,
        component: menuChips(() => settings, "Show in menus", "Which menus show Hide Friend.", [{ key: "userMenu", label: "People" }, { key: "profileMenu", label: "Profiles" }])
    },
    userMenu: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Show when you right-click someone",
        default: true
    },
    profileMenu: {
        type: OptionType.BOOLEAN,
        hidden: true,
        description: "Show in the ... menu on a profile",
        default: true
    },
    persist: {
        type: OptionType.BOOLEAN,
        displayName: "Keep after restart",
        description: "Hidden friends stay hidden after a restart.",
        default: true,
        // switching it off should not leave the old list sitting on disk
        onChange: (value: boolean) => value ? keepSaved() : forgetSaved()
    },
    hideImplicit: {
        type: OptionType.BOOLEAN,
        displayName: "Hide the Implicit tab",
        description: "Removes the Implicit tab ImplicitRelationships adds to Friends.",
        default: true,
        // after the setting itself has changed
        onChange: () => setTimeout(paintImplicit, 0)
    },
    people: {
        type: OptionType.COMPONENT,
        component: HiddenList
    }
});
